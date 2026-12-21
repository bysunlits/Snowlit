use serde::{Deserialize, Serialize};
use sqlx::FromRow;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TocItem {
    pub id: String,
    pub title: String,
    pub level: u8,
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct PostRow {
    pub id: i64,
    pub slug: String,
    pub title: String,
    pub summary: String,
    pub category: String,
    pub tags_json: String,
    pub weather: String,
    pub pull_quote: String,
    pub code_preview: String,
    pub content_md: String,
    pub content_html: String,
    pub toc_json: String,
    pub reading_minutes: i64,
    pub is_pinned: i64,
    pub status: String,
    pub resonance_count: i64,
    pub published_at: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PostView {
    pub id: i64,
    pub slug: String,
    pub title: String,
    pub summary: String,
    pub category: String,
    pub is_essay: bool,
    pub is_private: bool,
    pub tags: Vec<String>,
    pub weather: String,
    pub pull_quote: String,
    pub code_preview: String,
    pub content_md: String,
    pub content_html: String,
    pub toc: Vec<TocItem>,
    pub reading_minutes: i64,
    pub is_pinned: bool,
    pub status: String,
    pub resonance_count: i64,
    pub published_at: String,
    pub display_date: String,
    pub updated_at: String,
}

impl From<PostRow> for PostView {
    fn from(r: PostRow) -> Self {
        let tags: Vec<String> = serde_json::from_str(&r.tags_json).unwrap_or_default();
        let toc: Vec<TocItem> = serde_json::from_str(&r.toc_json).unwrap_or_default();
        let raw_date = if !r.published_at.is_empty() {
            &r.published_at
        } else {
            &r.created_at
        };
        let display_date = raw_date
            .get(0..10)
            .unwrap_or(raw_date)
            .replace('-', ".");

        Self {
            id: r.id,
            slug: r.slug,
            title: r.title,
            summary: r.summary,
            is_essay: r.category == "essay",
            is_private: r.category == "private",
            category: r.category,
            tags,
            weather: r.weather,
            pull_quote: r.pull_quote,
            code_preview: r.code_preview,
            content_md: r.content_md,
            content_html: r.content_html,
            toc,
            reading_minutes: r.reading_minutes,
            is_pinned: r.is_pinned != 0,
            status: r.status,
            resonance_count: r.resonance_count,
            published_at: r.published_at,
            display_date,
            updated_at: r.updated_at,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct PostNeighbor {
    pub slug: String,
    pub title: String,
    pub category: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SearchHit {
    pub slug: String,
    pub title: String,
    pub summary: String,
    pub category: String,
    pub tags: Vec<String>,
    pub display_date: String,
    pub reading_minutes: i64,
}

#[derive(Debug, Clone, FromRow)]
#[allow(dead_code)]
pub struct SessionRow {
    pub token_hash: String,
    pub github_id: i64,
    pub github_login: String,
    pub csrf_token: String,
    pub user_agent: String,
    pub created_at: i64,
    pub last_seen_at: i64,
    pub expires_at: i64,
}

#[derive(Debug, Clone, Default)]
pub struct HeroAssets {
    pub has_avif: bool,
    pub has_webp: bool,
    pub lqip_data_uri: String,
}

impl HeroAssets {
    pub fn detect() -> Self {
        let base = std::path::Path::new("static/img");
        let has_avif = base.join("hero-1920.avif").exists();
        let has_webp = base.join("hero-1920.webp").exists();
        let lqip_data_uri = std::fs::read_to_string(base.join("hero-lqip.txt"))
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        Self {
            has_avif,
            has_webp,
            lqip_data_uri,
        }
    }
}
