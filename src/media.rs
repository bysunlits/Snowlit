use std::path::Path;

use chrono::Utc;
use image::ImageFormat;
use serde::Serialize;
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;

use crate::error::{AppError, AppResult};

const MAX_UPLOAD_BYTES: usize = 12 * 1024 * 1024; // 12MB

#[derive(Debug, Serialize)]
pub struct UploadedMedia {
    pub url: String,
    pub sha256: String,
    pub mime_type: String,
    pub size_bytes: i64,
}

pub async fn store_uploaded_image(
    db: &SqlitePool,
    upload_dir: &Path,
    orig_name: &str,
    raw_bytes: Vec<u8>,
) -> AppResult<UploadedMedia> {
    if raw_bytes.is_empty() {
        return Err(AppError::BadRequest("上传文件为空".into()));
    }
    if raw_bytes.len() > MAX_UPLOAD_BYTES {
        return Err(AppError::BadRequest("图片大小超过 12MB 限制".into()));
    }

    // Validate & normalize image on blocking thread pool
    let processed = tokio::task::spawn_blocking(move || -> Result<(Vec<u8>, &'static str, &'static str), String> {
        let format = image::guess_format(&raw_bytes)
            .map_err(|_| "不支持的图片格式（支持 PNG / JPEG / WebP / GIF）".to_string())?;

        // Pass GIF through intact to keep animations
        if format == ImageFormat::Gif {
            return Ok((raw_bytes, "gif", "image/gif"));
        }

        let img = image::load_from_memory(&raw_bytes)
            .map_err(|_| "图片解码失败，文件可能已损坏".to_string())?;

        // Resize ultra-large images to max 2560px width while preserving aspect ratio
        let img = if img.width() > 2560 {
            img.resize(2560, u32::MAX, image::imageops::FilterType::Lanczos3)
        } else {
            img
        };

        // Keep WebP as-is if already compact, otherwise re-encode cleanly
        if format == ImageFormat::WebP {
            return Ok((raw_bytes, "webp", "image/webp"));
        }

        let mut out = std::io::Cursor::new(Vec::new());
        if format == ImageFormat::Png {
            // Re-encode PNG (strips metadata/EXIF) or WebP lossless
            img.write_to(&mut out, ImageFormat::WebP)
                .map_err(|e| format!("图片编码失败: {}", e))?;
            Ok((out.into_inner(), "webp", "image/webp"))
        } else {
            img.write_to(&mut out, ImageFormat::Jpeg)
                .map_err(|e| format!("图片编码失败: {}", e))?;
            Ok((out.into_inner(), "jpg", "image/jpeg"))
        }
    })
    .await
    .map_err(|e| AppError::Internal(e.into()))?
    .map_err(AppError::BadRequest)?;

    let (bytes, ext, mime_type) = processed;
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    let sha256 = hex::encode(hasher.finalize());
    let file_name = format!("{}.{}", &sha256[..20], ext);
    let url = format!("/uploads/{}", file_name);
    let size_bytes = bytes.len() as i64;

    // Deduplicate if already uploaded
    if let Some((existing_path, existing_mime, existing_size)) = sqlx::query_as::<_, (String, String, i64)>(
        "SELECT storage_path, mime_type, size_bytes FROM media WHERE sha256 = ?",
    )
    .bind(&sha256)
    .fetch_optional(db)
    .await?
    {
        return Ok(UploadedMedia {
            url: format!("/uploads/{}", existing_path),
            sha256,
            mime_type: existing_mime,
            size_bytes: existing_size,
        });
    }

    tokio::fs::create_dir_all(upload_dir)
        .await
        .map_err(|e| AppError::Internal(e.into()))?;
    let dest = upload_dir.join(&file_name);
    tokio::fs::write(&dest, &bytes)
        .await
        .map_err(|e| AppError::Internal(e.into()))?;

    let now = Utc::now().to_rfc3339();
    sqlx::query(
        "INSERT INTO media (sha256, orig_name, mime_type, size_bytes, storage_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&sha256)
    .bind(orig_name.chars().take(180).collect::<String>())
    .bind(mime_type)
    .bind(size_bytes)
    .bind(&file_name)
    .bind(&now)
    .execute(db)
    .await?;

    Ok(UploadedMedia {
        url,
        sha256,
        mime_type: mime_type.to_string(),
        size_bytes,
    })
}
