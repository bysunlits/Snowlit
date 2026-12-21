use axum::{
    extract::{Multipart, Path, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use serde_json::json;

use crate::{
    auth::{verify_write_csrf, OwnerSession},
    db::{self, UpsertPostInput},
    error::{AppError, AppResult},
    markdown, media,
    site::{self, SiteSettingsInput},
    state::AppState,
};

#[derive(Debug, Deserialize)]
pub struct UpsertPostPayload {
    #[serde(default)]
    pub slug: String,
    pub title: String,
    #[serde(default)]
    pub summary: String,
    #[serde(default = "default_category")]
    pub category: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub weather: String,
    #[serde(default)]
    pub pull_quote: String,
    #[serde(default)]
    pub code_preview: String,
    pub content_md: String,
    #[serde(default)]
    pub is_pinned: bool,
    #[serde(default = "default_status")]
    pub status: String,
}

fn default_category() -> String {
    "tech".into()
}

fn default_status() -> String {
    "draft".into()
}

#[derive(Debug, Deserialize)]
pub struct PreviewPayload {
    pub content_md: String,
}

fn validate_post_payload(p: UpsertPostPayload) -> AppResult<UpsertPostInput> {
    if p.title.trim().is_empty() {
        return Err(AppError::BadRequest("文章标题不能为空".into()));
    }
    if p.content_md.trim().is_empty() {
        return Err(AppError::BadRequest("文章正文不能为空".into()));
    }
    let category = match p.category.as_str() {
        "tech" | "essay" | "private" => p.category,
        _ => {
            return Err(AppError::BadRequest(
                "分类必须是 tech、essay 或 private".into(),
            ))
        }
    };
    let status = match p.status.as_str() {
        "draft" | "published" => p.status,
        _ => return Err(AppError::BadRequest("状态必须是 draft 或 published".into())),
    };
    let tags: Vec<String> = p
        .tags
        .into_iter()
        .map(|t| t.trim().trim_start_matches('#').to_string())
        .filter(|t| !t.is_empty())
        .take(12)
        .collect();

    Ok(UpsertPostInput {
        slug: p.slug,
        title: p.title,
        summary: p.summary,
        category,
        tags,
        weather: p.weather,
        pull_quote: p.pull_quote,
        code_preview: p.code_preview,
        content_md: p.content_md,
        is_pinned: p.is_pinned,
        status,
    })
}

pub async fn list_posts(
    State(state): State<AppState>,
    _session: OwnerSession,
) -> AppResult<impl IntoResponse> {
    let posts = db::list_all_posts_admin(&state.db).await?;
    Ok(Json(json!({ "items": posts })))
}

pub async fn get_post(
    State(state): State<AppState>,
    _session: OwnerSession,
    Path(id): Path<i64>,
) -> AppResult<impl IntoResponse> {
    let post = db::get_post_by_id(&state.db, id)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Json(post))
}

pub async fn create_post(
    State(state): State<AppState>,
    headers: HeaderMap,
    session: OwnerSession,
    Json(payload): Json<UpsertPostPayload>,
) -> AppResult<impl IntoResponse> {
    verify_write_csrf(&headers, &session, &state.config)?;
    let input = validate_post_payload(payload)?;
    let created = db::create_post(&state.db, input).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

pub async fn update_post(
    State(state): State<AppState>,
    headers: HeaderMap,
    session: OwnerSession,
    Path(id): Path<i64>,
    Json(payload): Json<UpsertPostPayload>,
) -> AppResult<impl IntoResponse> {
    verify_write_csrf(&headers, &session, &state.config)?;
    let input = validate_post_payload(payload)?;
    let updated = db::update_post(&state.db, id, input).await?;
    Ok(Json(updated))
}

pub async fn delete_post(
    State(state): State<AppState>,
    headers: HeaderMap,
    session: OwnerSession,
    Path(id): Path<i64>,
) -> AppResult<impl IntoResponse> {
    verify_write_csrf(&headers, &session, &state.config)?;
    db::delete_post(&state.db, id).await?;
    Ok(Json(json!({ "ok": true, "deleted_id": id })))
}

pub async fn preview_markdown(
    State(state): State<AppState>,
    headers: HeaderMap,
    session: OwnerSession,
    Json(payload): Json<PreviewPayload>,
) -> AppResult<impl IntoResponse> {
    verify_write_csrf(&headers, &session, &state.config)?;
    let rendered = markdown::render_markdown(&payload.content_md);
    Ok(Json(json!({
        "html": rendered.html,
        "toc": rendered.toc,
        "reading_minutes": rendered.reading_minutes
    })))
}

pub async fn upload_image(
    State(state): State<AppState>,
    headers: HeaderMap,
    session: OwnerSession,
    mut multipart: Multipart,
) -> AppResult<impl IntoResponse> {
    verify_write_csrf(&headers, &session, &state.config)?;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("解析上传表单失败: {}", e)))?
    {
        if field.name() == Some("file") {
            let orig_name = field.file_name().unwrap_or("image.png").to_string();
            let bytes = field
                .bytes()
                .await
                .map_err(|e| AppError::BadRequest(format!("读取上传文件失败: {}", e)))?;
            let uploaded = media::store_uploaded_image(
                &state.db,
                &state.config.upload_dir,
                &orig_name,
                bytes.to_vec(),
            )
            .await?;
            return Ok((StatusCode::CREATED, Json(uploaded)));
        }
    }

    Err(AppError::BadRequest("未找到名为 file 的上传字段".into()))
}

pub async fn update_site(
    State(state): State<AppState>,
    headers: HeaderMap,
    session: OwnerSession,
    Json(payload): Json<SiteSettingsInput>,
) -> AppResult<impl IntoResponse> {
    verify_write_csrf(&headers, &session, &state.config)?;
    let saved = site::save(&state.db, payload).await?;
    Ok(Json(json!({
        "ok": true,
        "projects": saved.projects.len(),
        "stack_layers": saved.stack.len()
    })))
}
