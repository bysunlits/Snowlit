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
    let first_boot = crate::site::seed_if_missing(&pool).await?;
    if first_boot {
        seed_sample_posts_if_empty(&pool).await?;
    }

    Ok(pool)
}

/// Seed two starter posts (one tech note, one essay) strictly once on first boot
/// so freshly deployed instances immediately preview the reading layout and cards.
/// Existing databases and owners who delete the starter posts will never be re-seeded.
async fn seed_sample_posts_if_empty(db: &SqlitePool) -> anyhow::Result<()> {
    let count = sqlx::query_as::<_, (i64,)>("SELECT COUNT(*) FROM posts")
        .fetch_one(db)
        .await?;
    if count.0 > 0 {
        return Ok(());
    }

    let starter_posts = [
        UpsertPostInput {
            slug: "welcome-to-snowlit".into(),
            title: "欢迎使用 Snowlit：写作台、终端与自定义指南".into(),
            summary: "这是一篇首次启动自动生成的示例技术文章，用来展示首页卡片代码预览、服务端语法高亮、自动目录以及内置终端的交互效果。".into(),
            category: "tech".into(),
            tags: vec!["Snowlit".into(), "Rust".into(), "Guide".into()],
            weather: String::new(),
            pull_quote: String::new(),
            code_preview: "// 按 Alt+L（或点击右下角 >_ 按钮）呼出终端\n/login   // GitHub OAuth 登录为站长\nnew      // 打开分屏写作台发布文章".into(),
            content_md: r#"## 1. 这是一篇示例文章

当你第一次启动 **Snowlit** 时，系统会自动写入一篇「技术日常」与一篇「生活随笔」作为默认样例，方便你直观预览首页卡片、目录导航与阅读排版。

登录后打开 `/studio` 即可编辑或删除它们；后续删空文章后重启服务，示例文章也不会被重复写回。

## 2. 服务端预渲染与代码高亮

Snowlit 会在写入文章时用 Rust（`pulldown-cmark` + `syntect` + `ammonia`）完成 Markdown 渲染、目录提取与 XSS 清洗，读取阶段无需任何前端解析：

```rust title=snowlit.rs
pub fn greet(name: &str) -> String {
    format!("Hello, {name} — welcome to Snowlit.")
}
```

### 常用快捷键一览

| 快捷键 | 作用域 | 说明 |
| --- | --- | --- |
| `⌘K` / `Ctrl+K` | 全局 | 打开 SQLite FTS5 全文搜索面板 |
| `Alt+L` / `⌥+L` | 全局 | 呼出 / 关闭内置 Linux 风格终端（也可点击右下角按钮） |
| `⌘S` / `Ctrl+S` | 写作台 | 保存草稿或保存站点资料 |
| `⌘L` / `Ctrl+L` | 写作台编辑区 | 快速选中整行（连按向下扩展） |

## 3. 自定义你的站点

1. 按 `Alt+L` 或点击右下角的 `>_` 按钮打开终端，输入 `/login` 通过 GitHub OAuth 登录。
2. 进入 `/studio/site` 修改你的昵称、简介、轮播格言、开源项目、技术栈、关于页和友链。
3. 如需更换首页大图或站点图标，可参考仓库 README 中的首图脚本与 `static/img/site-icon.*` 说明。
"#.into(),
            is_pinned: true,
            status: "published".into(),
        },
        UpsertPostInput {
            slug: "first-snow-notes".into(),
            title: "初雪后的第一篇随笔".into(),
            summary: "随笔分类会自动切换为更舒缓的衬线标题、暖色调卡片与卷首摘句，适合记录日常观察、读书摘录与慢一点的想法。".into(),
            category: "essay".into(),
            tags: vec!["随笔".into(), "冬日".into()],
            weather: "初雪后晴 · -4°C".into(),
            pull_quote: "雪落无声，字句有痕。把值得留下的片刻写进清晨的光里。".into(),
            code_preview: String::new(),
            content_md: r#"## 清晨的一点光

这是一篇默认生成的「生活随笔」示例。与偏工程记录的「技术日常」不同，随笔页会使用更克制的暖白纸感与衬线标题，方便长文慢读。

> 雪落无声，字句有痕。

你可以随时登录写作台 `/studio`，把这篇样例改成你真正想写的第一篇随笔，或者直接将它删除。
"#.into(),
            is_pinned: false,
            status: "published".into(),
        },
    ];

    for post in starter_posts {
        create_post(db, post).await?;
    }
    tracing::info!("Seeded 2 starter sample posts on first boot");
    Ok(())
}

pub async fn list_published_posts(
    db: &SqlitePool,
    include_private: bool,
) -> AppResult<Vec<PostView>> {
    let sql = if include_private {
        "SELECT * FROM posts
         WHERE status = 'published'
         ORDER BY is_pinned DESC, published_at DESC, id DESC"
    } else {
        "SELECT * FROM posts
         WHERE status = 'published' AND category != 'private'
         ORDER BY is_pinned DESC, published_at DESC, id DESC"
    };
    let rows = sqlx::query_as::<_, PostRow>(sql).fetch_all(db).await?;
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

pub async fn get_published_post_by_slug(
    db: &SqlitePool,
    slug: &str,
    include_private: bool,
) -> AppResult<Option<PostView>> {
    let sql = if include_private {
        "SELECT * FROM posts WHERE slug = ? AND status = 'published'"
    } else {
        "SELECT * FROM posts WHERE slug = ? AND status = 'published' AND category != 'private'"
    };
    let row = sqlx::query_as::<_, PostRow>(sql)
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
    include_private: bool,
) -> AppResult<(Option<PostNeighbor>, Option<PostNeighbor>)> {
    let sql = if include_private {
        "SELECT slug, title, category FROM posts
         WHERE status = 'published'
         ORDER BY is_pinned DESC, published_at DESC, id DESC"
    } else {
        "SELECT slug, title, category FROM posts
         WHERE status = 'published' AND category != 'private'
         ORDER BY is_pinned DESC, published_at DESC, id DESC"
    };
    let rows = sqlx::query_as::<_, (String, String, String)>(sql)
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

pub async fn increment_resonance(
    db: &SqlitePool,
    slug: &str,
    include_private: bool,
) -> AppResult<i64> {
    let sql = if include_private {
        "UPDATE posts SET resonance_count = resonance_count + 1
         WHERE slug = ? AND status = 'published'
         RETURNING resonance_count"
    } else {
        "UPDATE posts SET resonance_count = resonance_count + 1
         WHERE slug = ? AND status = 'published' AND category != 'private'
         RETURNING resonance_count"
    };
    let row = sqlx::query_as::<_, (i64,)>(sql)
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
    include_private: bool,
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
            if !include_private && p.is_private {
                return false;
            }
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
