use std::path::Path;
use std::str::FromStr;
use std::time::Duration;

use chrono::Utc;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::SqlitePool;

use crate::{
    error::AppResult,
    markdown::{render_markdown, slugify},
    models::{PostNeighbor, PostRow, PostView, SearchHit},
};

pub async fn init_pool(database_url: &str) -> anyhow::Result<SqlitePool> {
    // Ensure parent directory exists for file-backed SQLite URLs
    if let Some(path_part) = database_url.strip_prefix("sqlite://") {
        let file_path = path_part.split('?').next().unwrap_or(path_part);
        if file_path != ":memory:" {
            if let Some(parent) = Path::new(file_path).parent() {
                if !parent.as_os_str().is_empty() {
                    tokio::fs::create_dir_all(parent).await?;
                }
            }
        }
    }

    let opts = SqliteConnectOptions::from_str(database_url)?
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal)
        .foreign_keys(true)
        .busy_timeout(Duration::from_secs(5));

    let pool = SqlitePoolOptions::new()
        .max_connections(8)
        .connect_with(opts)
        .await?;

    sqlx::migrate!("./migrations").run(&pool).await?;
    crate::site::seed_if_missing(&pool).await?;

    Ok(pool)
}

pub async fn list_published_posts(db: &SqlitePool) -> AppResult<Vec<PostView>> {
    let rows = sqlx::query_as::<_, PostRow>(
        "SELECT * FROM posts
         WHERE status = 'published'
         ORDER BY is_pinned DESC, published_at DESC, id DESC",
    )
    .fetch_all(db)
    .await?;
    Ok(rows.into_iter().map(PostView::from).collect())
}

pub async fn list_all_posts_admin(db: &SqlitePool) -> AppResult<Vec<PostView>> {
    let rows = sqlx::query_as::<_, PostRow>(
        "SELECT * FROM posts
         ORDER BY updated_at DESC, id DESC",
    )
    .fetch_all(db)
    .await?;
    Ok(rows.into_iter().map(PostView::from).collect())
}

pub async fn get_published_post_by_slug(db: &SqlitePool, slug: &str) -> AppResult<Option<PostView>> {
    let row = sqlx::query_as::<_, PostRow>(
        "SELECT * FROM posts WHERE slug = ? AND status = 'published'",
    )
    .bind(slug)
    .fetch_optional(db)
    .await?;
    Ok(row.map(PostView::from))
}

pub async fn get_post_by_id(db: &SqlitePool, id: i64) -> AppResult<Option<PostView>> {
    let row = sqlx::query_as::<_, PostRow>("SELECT * FROM posts WHERE id = ?")
        .bind(id)
        .fetch_optional(db)
        .await?;
    Ok(row.map(PostView::from))
}

pub async fn get_post_neighbors(
    db: &SqlitePool,
    current_slug: &str,
) -> AppResult<(Option<PostNeighbor>, Option<PostNeighbor>)> {
    let rows = sqlx::query_as::<_, (String, String, String)>(
        "SELECT slug, title, category FROM posts
         WHERE status = 'published'
         ORDER BY is_pinned DESC, published_at DESC, id DESC",
    )
    .fetch_all(db)
    .await?;

    let pos = rows.iter().position(|(s, _, _)| s == current_slug);
    let Some(idx) = pos else {
        return Ok((None, None));
    };

    let prev = if idx > 0 {
        let (slug, title, category) = &rows[idx - 1];
        Some(PostNeighbor {
            slug: slug.clone(),
            title: title.clone(),
            category: category.clone(),
        })
    } else {
        None
    };

    let next = if idx + 1 < rows.len() {
        let (slug, title, category) = &rows[idx + 1];
        Some(PostNeighbor {
            slug: slug.clone(),
            title: title.clone(),
            category: category.clone(),
        })
    } else {
        None
    };

    Ok((prev, next))
}

pub async fn increment_resonance(db: &SqlitePool, slug: &str) -> AppResult<i64> {
    let row = sqlx::query_as::<_, (i64,)>(
        "UPDATE posts SET resonance_count = resonance_count + 1
         WHERE slug = ? AND status = 'published'
         RETURNING resonance_count",
    )
    .bind(slug)
    .fetch_one(db)
    .await?;
    Ok(row.0)
}

pub async fn search_published_posts(
    db: &SqlitePool,
    query: &str,
    category: Option<&str>,
    tag: Option<&str>,
) -> AppResult<Vec<SearchHit>> {
    let q = query.trim();
    let rows: Vec<PostRow> = if q.is_empty() {
        sqlx::query_as::<_, PostRow>(
            "SELECT * FROM posts
             WHERE status = 'published'
             ORDER BY is_pinned DESC, published_at DESC, id DESC
             LIMIT 60",
        )
        .fetch_all(db)
        .await?
    } else {
        // Prefer FTS5 prefix match; fall back to LIKE for CJK substrings
        let fts_terms: Vec<String> = q
            .split_whitespace()
            .map(|w| {
                let clean: String = w.chars().filter(|c| *c != '"' && *c != '*').collect();
                format!("\"{}\"*", clean)
            })
            .filter(|t| t != "\"\"*")
            .collect();

        let like_pattern = format!("%{}%", q);
        if !fts_terms.is_empty() {
            let fts_query = fts_terms.join(" ");
            let fts_rows = sqlx::query_as::<_, PostRow>(
                "SELECT p.* FROM posts p
                 JOIN posts_fts f ON f.rowid = p.id
                 WHERE p.status = 'published' AND posts_fts MATCH ?
                 ORDER BY rank, p.published_at DESC
                 LIMIT 40",
            )
            .bind(&fts_query)
            .fetch_all(db)
            .await
            .unwrap_or_default();

            if !fts_rows.is_empty() {
                fts_rows
            } else {
                sqlx::query_as::<_, PostRow>(
                    "SELECT * FROM posts
                     WHERE status = 'published'
                       AND (title LIKE ? OR summary LIKE ? OR tags_json LIKE ? OR content_md LIKE ?)
                     ORDER BY is_pinned DESC, published_at DESC
                     LIMIT 40",
                )
                .bind(&like_pattern)
                .bind(&like_pattern)
                .bind(&like_pattern)
                .bind(&like_pattern)
                .fetch_all(db)
                .await?
            }
        } else {
            Vec::new()
        }
    };

    let cat_filter = category.filter(|c| !c.is_empty() && *c != "all");
    let tag_filter = tag.filter(|t| !t.is_empty()).map(|t| t.to_lowercase());

    let hits = rows
        .into_iter()
        .map(PostView::from)
        .filter(|p| {
            if let Some(c) = cat_filter {
                if p.category != c {
                    return false;
                }
            }
            if let Some(ref tf) = tag_filter {
                if !p.tags.iter().any(|t| t.to_lowercase() == *tf) {
                    return false;
                }
            }
            true
        })
        .map(|p| SearchHit {
            slug: p.slug,
            title: p.title,
            summary: p.summary,
            category: p.category,
            tags: p.tags,
            display_date: p.display_date,
            reading_minutes: p.reading_minutes,
        })
        .collect();

    Ok(hits)
}

#[derive(Debug)]
pub struct UpsertPostInput {
    pub slug: String,
    pub title: String,
    pub summary: String,
    pub category: String,
    pub tags: Vec<String>,
    pub weather: String,
    pub pull_quote: String,
    pub code_preview: String,
    pub content_md: String,
    pub is_pinned: bool,
    pub status: String,
}

pub async fn create_post(db: &SqlitePool, input: UpsertPostInput) -> AppResult<PostView> {
    let rendered = render_markdown(&input.content_md);
    let slug = if input.slug.trim().is_empty() {
        slugify(&input.title)
    } else {
        slugify(&input.slug)
    };
    let tags_json = serde_json::to_string(&input.tags).unwrap_or_else(|_| "[]".into());
    let toc_json = serde_json::to_string(&rendered.toc).unwrap_or_else(|_| "[]".into());
    let now = Utc::now().to_rfc3339();
    let published_at = if input.status == "published" {
        now.clone()
    } else {
        String::new()
    };

    let row = sqlx::query_as::<_, PostRow>(
        "INSERT INTO posts (
            slug, title, summary, category, tags_json, weather, pull_quote, code_preview,
            content_md, content_html, toc_json, reading_minutes, is_pinned, status,
            resonance_count, published_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
         RETURNING *",
    )
    .bind(&slug)
    .bind(input.title.trim())
    .bind(input.summary.trim())
    .bind(&input.category)
    .bind(&tags_json)
    .bind(input.weather.trim())
    .bind(input.pull_quote.trim())
    .bind(input.code_preview.trim())
    .bind(&input.content_md)
    .bind(&rendered.html)
    .bind(&toc_json)
    .bind(rendered.reading_minutes)
    .bind(if input.is_pinned { 1_i64 } else { 0_i64 })
    .bind(&input.status)
    .bind(&published_at)
    .bind(&now)
    .bind(&now)
    .fetch_one(db)
    .await?;

    Ok(PostView::from(row))
}

pub async fn update_post(db: &SqlitePool, id: i64, input: UpsertPostInput) -> AppResult<PostView> {
    let existing = sqlx::query_as::<_, PostRow>("SELECT * FROM posts WHERE id = ?")
        .bind(id)
        .fetch_one(db)
        .await?;

    let rendered = render_markdown(&input.content_md);
    let slug = if input.slug.trim().is_empty() {
        existing.slug.clone()
    } else {
        slugify(&input.slug)
    };
    let tags_json = serde_json::to_string(&input.tags).unwrap_or_else(|_| "[]".into());
    let toc_json = serde_json::to_string(&rendered.toc).unwrap_or_else(|_| "[]".into());
    let now = Utc::now().to_rfc3339();
    let published_at = if input.status == "published" && existing.published_at.is_empty() {
        now.clone()
    } else {
        existing.published_at
    };

    let row = sqlx::query_as::<_, PostRow>(
        "UPDATE posts SET
            slug = ?, title = ?, summary = ?, category = ?, tags_json = ?,
            weather = ?, pull_quote = ?, code_preview = ?,
            content_md = ?, content_html = ?, toc_json = ?, reading_minutes = ?,
            is_pinned = ?, status = ?, published_at = ?, updated_at = ?
         WHERE id = ?
         RETURNING *",
    )
    .bind(&slug)
    .bind(input.title.trim())
    .bind(input.summary.trim())
    .bind(&input.category)
    .bind(&tags_json)
    .bind(input.weather.trim())
    .bind(input.pull_quote.trim())
    .bind(input.code_preview.trim())
    .bind(&input.content_md)
    .bind(&rendered.html)
    .bind(&toc_json)
    .bind(rendered.reading_minutes)
    .bind(if input.is_pinned { 1_i64 } else { 0_i64 })
    .bind(&input.status)
    .bind(&published_at)
    .bind(&now)
    .bind(id)
    .fetch_one(db)
    .await?;

    Ok(PostView::from(row))
}

pub async fn delete_post(db: &SqlitePool, id: i64) -> AppResult<()> {
    let res = sqlx::query("DELETE FROM posts WHERE id = ?")
        .bind(id)
        .execute(db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(crate::error::AppError::NotFound);
    }
    Ok(())
}
