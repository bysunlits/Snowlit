//! Owner-editable site content: homepage profile card, open-source repo list,
//! tech stack layers and the About page. Stored as a single JSON document in SQLite.

use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use crate::{
    error::{AppError, AppResult},
    markdown::render_markdown,
    models::TocItem,
};

const SITE_KEY: &str = "site_v1";

const MAX_PROJECTS: usize = 32;
const MAX_LAYERS: usize = 8;
const MAX_CHIPS_PER_LAYER: usize = 24;
const MAX_METRICS: usize = 8;
const MAX_ABOUT_MD: usize = 200_000;
const MAX_MOTTOS: usize = 16;
const MAX_FRIENDS: usize = 64;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Profile {
    pub name: String,
    #[serde(default)]
    pub handle: String,
    /// Short site tagline used for page titles, the splash loader and the RSS channel.
    #[serde(default)]
    pub tagline: String,
    #[serde(default)]
    pub badge: String,
    #[serde(default)]
    pub bio: String,
    /// Rotating mottos shown under the bio (typewriter animation, 5s rotation).
    #[serde(default)]
    pub mottos: Vec<String>,
    /// Legacy single highlight sentence (pre-mottos data); migrated into `mottos` on load.
    #[serde(default, skip_serializing)]
    pub bio_highlight: String,
    /// Optional custom outro line shown at the bottom of every post.
    #[serde(default)]
    pub post_footer: String,
}

/// Site branding rendered by `base.html` on every page (nav brand, footer, terminal host).
#[derive(Debug, Clone, Default)]
pub struct Brand {
    pub name: String,
    pub handle: String,
    pub tagline: String,
    pub year: i32,
    pub post_footer: String,
    /// Optional custom site icon URL (auto-detected from `static/img/site-icon.{svg,png,webp}`).
    /// Empty uses the built-in snowflake icon & `/static/img/favicon.svg`.
    pub icon_url: String,
}

fn detect_site_icon() -> String {
    let base = std::path::Path::new("static/img");
    for ext in ["svg", "png", "webp"] {
        let name = format!("site-icon.{ext}");
        if base.join(&name).exists() {
            return format!("/static/img/{name}");
        }
    }
    String::new()
}

impl Brand {
    pub fn from_profile(p: &Profile) -> Self {
        use chrono::Datelike;
        let name = if p.name.trim().is_empty() { "Snowlit".to_string() } else { p.name.trim().to_string() };
        Self {
            name,
            handle: p.handle.trim().to_string(),
            tagline: p.tagline.trim().to_string(),
            year: Utc::now().year(),
            post_footer: if p.post_footer.trim().is_empty() {
                "雪落无声，感谢读到这里。".to_string()
            } else {
                p.post_footer.trim().to_string()
            },
            icon_url: detect_site_icon(),
        }
    }

    /// "Name handle" (handle omitted when empty).
    pub fn full(&self) -> String {
        if self.handle.is_empty() {
            self.name.clone()
        } else {
            format!("{} {}", self.name, self.handle)
        }
    }

    /// Homepage / RSS title: "Name handle — tagline".
    pub fn home_title(&self) -> String {
        if self.tagline.is_empty() {
            self.full()
        } else {
            format!("{} — {}", self.full(), self.tagline)
        }
    }

    /// Sub-page title: "{page} — Name handle".
    pub fn page_title(&self, page: &str) -> String {
        format!("{} — {}", page, self.full())
    }

    /// Footer copyright owner: "Name (handle)".
    pub fn copyright(&self) -> String {
        if self.handle.is_empty() {
            self.name.clone()
        } else {
            format!("{} ({})", self.name, self.handle)
        }
    }

    /// Splash loader text: first segment of the tagline + handle (or name).
    pub fn splash(&self) -> String {
        let who = if self.handle.is_empty() { &self.name } else { &self.handle };
        match self.tagline.split('·').next().map(str::trim).filter(|s| !s.is_empty()) {
            Some(lead) => format!("{} · {}", lead, who),
            None => who.clone(),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct FriendLink {
    pub name: String,
    pub url: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub avatar: String,
}

impl FriendLink {
    /// First character used for the fallback avatar bubble.
    pub fn initial(&self) -> String {
        self.name.trim().chars().next().map(|c| c.to_uppercase().collect()).unwrap_or_default()
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ProjectItem {
    pub name: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub lang: String,
    #[serde(default)]
    pub license: String,
    #[serde(default)]
    pub metrics: Vec<String>,
    #[serde(default)]
    pub related_tag: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StackChip {
    pub label: String,
    #[serde(default)]
    pub tag: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StackLayer {
    pub title: String,
    #[serde(default)]
    pub badge: String,
    #[serde(default)]
    pub chips: Vec<StackChip>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SiteSettings {
    pub profile: Profile,
    pub projects: Vec<ProjectItem>,
    pub stack: Vec<StackLayer>,
    #[serde(default)]
    pub friends: Vec<FriendLink>,
    pub about_md: String,
    #[serde(default)]
    pub about_html: String,
    #[serde(default)]
    pub about_toc: Vec<TocItem>,
}

/// Payload accepted from the studio editor (rendered fields are computed server-side).
#[derive(Debug, Deserialize)]
pub struct SiteSettingsInput {
    pub profile: Profile,
    #[serde(default)]
    pub projects: Vec<ProjectItem>,
    #[serde(default)]
    pub stack: Vec<StackLayer>,
    #[serde(default)]
    pub friends: Vec<FriendLink>,
    #[serde(default)]
    pub about_md: String,
}

/// Stack layer view with the prototype's per-layer styling preserved (cycled by index).
#[derive(Debug, Clone)]
pub struct StackLayerView {
    pub title: String,
    pub badge: String,
    pub badge_class: &'static str,
    pub chip_class: &'static str,
    pub chips: Vec<StackChip>,
}

pub fn stack_views(stack: &[StackLayer]) -> Vec<StackLayerView> {
    const BADGE: [&str; 3] = ["text-[#2b7f95]", "text-[#b86728]", "text-slate-500"];
    const CHIP: [&str; 3] = [
        "bg-white/90 hover:bg-cyan-50 text-slate-800 border border-slate-200/70 shadow-sm",
        "bg-white/90 hover:bg-amber-50/70 text-slate-800 border border-slate-200/70 shadow-sm",
        "bg-white/85 hover:bg-white text-slate-700 border border-slate-200/70",
    ];
    stack
        .iter()
        .enumerate()
        .map(|(i, l)| StackLayerView {
            title: l.title.clone(),
            badge: l.badge.clone(),
            badge_class: BADGE[i % 3],
            chip_class: CHIP[i % 3],
            chips: l.chips.clone(),
        })
        .collect()
}

pub async fn load(db: &SqlitePool) -> AppResult<SiteSettings> {
    let row = sqlx::query_as::<_, (String,)>("SELECT value_json FROM site_settings WHERE key = ?")
        .bind(SITE_KEY)
        .fetch_optional(db)
        .await?;

    match row.and_then(|(json,)| serde_json::from_str::<SiteSettings>(&json).ok()) {
        Some(mut s) => {
            if s.profile.mottos.is_empty() && !s.profile.bio_highlight.trim().is_empty() {
                s.profile.mottos = vec![s.profile.bio_highlight.trim().to_string()];
            }
            s.profile.bio_highlight.clear();
            Ok(s)
        }
        None => Ok(finalize(default_site())),
    }
}

/// Load only the branding needed by `base.html`.
pub async fn brand(db: &SqlitePool) -> AppResult<Brand> {
    Ok(Brand::from_profile(&load(db).await?.profile))
}

/// Seed default site settings on a brand-new database.
/// Returns `Ok(true)` if this was the first initialization (so starter posts can also be seeded once).
pub async fn seed_if_missing(db: &SqlitePool) -> anyhow::Result<bool> {
    let exists = sqlx::query_as::<_, (i64,)>("SELECT COUNT(*) FROM site_settings WHERE key = ?")
        .bind(SITE_KEY)
        .fetch_one(db)
        .await?;
    if exists.0 == 0 {
        persist(db, &finalize(default_site())).await?;
        tracing::info!("Seeded default site settings");
        return Ok(true);
    }
    Ok(false)
}

pub async fn save(db: &SqlitePool, input: SiteSettingsInput) -> AppResult<SiteSettings> {
    let settings = finalize(sanitize(input)?);
    persist(db, &settings).await?;
    Ok(settings)
}

async fn persist(db: &SqlitePool, s: &SiteSettings) -> AppResult<()> {
    let json = serde_json::to_string(s).map_err(|e| AppError::Internal(e.into()))?;
    sqlx::query(
        "INSERT INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
    )
    .bind(SITE_KEY)
    .bind(json)
    .bind(Utc::now().timestamp())
    .execute(db)
    .await?;
    Ok(())
}

fn finalize(input: SiteSettingsInput) -> SiteSettings {
    let rendered = render_markdown(&input.about_md);
    SiteSettings {
        profile: input.profile,
        projects: input.projects,
        stack: input.stack,
        friends: input.friends,
        about_md: input.about_md,
        about_html: rendered.html,
        about_toc: rendered.toc,
    }
}

fn clip(s: &str, max_chars: usize) -> String {
    s.trim().chars().take(max_chars).collect()
}

/// Only allow http(s) links so a stored URL can never become a `javascript:` href.
fn safe_url(raw: &str) -> String {
    let t = raw.trim();
    match url::Url::parse(t) {
        Ok(u) if u.scheme() == "https" || u.scheme() == "http" => clip(t, 500),
        _ => String::new(),
    }
}

fn sanitize(input: SiteSettingsInput) -> AppResult<SiteSettingsInput> {
    if input.profile.name.trim().is_empty() {
        return Err(AppError::BadRequest("个人简介的名字不能为空".into()));
    }
    if input.projects.len() > MAX_PROJECTS {
        return Err(AppError::BadRequest(format!("开源项目最多 {} 个", MAX_PROJECTS)));
    }
    if input.stack.len() > MAX_LAYERS {
        return Err(AppError::BadRequest(format!("技术栈最多 {} 层", MAX_LAYERS)));
    }
    if input.friends.len() > MAX_FRIENDS {
        return Err(AppError::BadRequest(format!("友链最多 {} 个", MAX_FRIENDS)));
    }
    if input.profile.mottos.len() > MAX_MOTTOS {
        return Err(AppError::BadRequest(format!("格言最多 {} 条", MAX_MOTTOS)));
    }
    if input.about_md.len() > MAX_ABOUT_MD {
        return Err(AppError::BadRequest("关于页面内容过长".into()));
    }

    let profile = Profile {
        name: clip(&input.profile.name, 40),
        handle: clip(&input.profile.handle, 40),
        tagline: clip(&input.profile.tagline, 80),
        badge: clip(&input.profile.badge, 40),
        bio: clip(&input.profile.bio, 600),
        mottos: input
            .profile
            .mottos
            .iter()
            .map(|m| clip(m, 120))
            .filter(|m| !m.is_empty())
            .collect(),
        bio_highlight: String::new(),
        post_footer: clip(&input.profile.post_footer, 120),
    };

    let friends = input
        .friends
        .into_iter()
        .map(|f| FriendLink {
            name: clip(&f.name, 40),
            url: safe_url(&f.url),
            description: clip(&f.description, 120),
            avatar: safe_url(&f.avatar),
        })
        .filter(|f| !f.name.is_empty() && !f.url.is_empty())
        .collect();

    let projects = input
        .projects
        .into_iter()
        .filter(|p| !p.name.trim().is_empty())
        .map(|p| ProjectItem {
            name: clip(&p.name, 60),
            url: safe_url(&p.url),
            version: clip(&p.version, 24),
            description: clip(&p.description, 400),
            lang: clip(&p.lang, 60),
            license: clip(&p.license, 40),
            metrics: p
                .metrics
                .iter()
                .map(|m| clip(m, 40))
                .filter(|m| !m.is_empty())
                .take(MAX_METRICS)
                .collect(),
            related_tag: clip(p.related_tag.trim_start_matches('#'), 40),
        })
        .collect();

    let stack = input
        .stack
        .into_iter()
        .filter(|l| !l.title.trim().is_empty())
        .map(|l| StackLayer {
            title: clip(&l.title, 80),
            badge: clip(&l.badge, 40),
            chips: l
                .chips
                .into_iter()
                .filter(|c| !c.label.trim().is_empty())
                .take(MAX_CHIPS_PER_LAYER)
                .map(|c| StackChip {
                    label: clip(&c.label, 60),
                    tag: clip(c.tag.trim_start_matches('#'), 40),
                    note: clip(&c.note, 300),
                })
                .collect(),
        })
        .collect();

    Ok(SiteSettingsInput {
        profile,
        projects,
        stack,
        friends,
        about_md: input.about_md,
    })
}

fn chip(label: &str, tag: &str, note: &str) -> StackChip {
    StackChip {
        label: label.into(),
        tag: tag.into(),
        note: note.into(),
    }
}

/// Neutral placeholder content seeded on first boot. Everything here is meant to be
/// replaced by the site owner in the studio (`/studio/site`).
fn default_site() -> SiteSettingsInput {
    SiteSettingsInput {
        profile: Profile {
            name: "Snowlit".into(),
            handle: String::new(),
            tagline: "雪后初晴 · 个人博客".into(),
            badge: "初雪 · -4°C".into(),
            bio: "这里是个人简介。登录后在写作台的「站点资料」中修改名字、简介、格言、项目与技术栈。".into(),
            mottos: vec![
                "雪落无声，代码有痕。".into(),
                "在初雪的清晨，写下一点值得留下的东西。".into(),
                "慢慢来，比较快。".into(),
            ],
            bio_highlight: String::new(),
            post_footer: "雪落无声，感谢读到这里。".into(),
        },
        projects: vec![ProjectItem {
            name: "your-project".into(),
            url: String::new(),
            version: "v0.1.0".into(),
            description: "示例项目：在「站点资料 → 开源项目」中替换为你自己的仓库，或删除此条。".into(),
            lang: "Rust".into(),
            license: "MIT".into(),
            metrics: vec!["示例指标".into()],
            related_tag: String::new(),
        }],
        stack: vec![
            StackLayer {
                title: "LAYER 01 · 语言与框架".into(),
                badge: "Example".into(),
                chips: vec![
                    chip("Rust", "Rust", "示例条目：点击芯片会按标签筛选文章，说明文字可在站点资料中修改。"),
                    chip("TypeScript", "TypeScript", "示例条目：替换为你常用的语言或框架。"),
                ],
            },
            StackLayer {
                title: "LAYER 02 · 数据与运维".into(),
                badge: "Example".into(),
                chips: vec![
                    chip("SQLite", "SQLite", "示例条目：替换为你常用的存储或数据库。"),
                    chip("Docker", "Docker", "示例条目：替换为你常用的部署与运维工具。"),
                ],
            },
        ],
        friends: vec![],
        about_md: r#"## 你好

这是「关于」页面的示例内容。登录后在写作台的「站点资料」里用 Markdown 修改它。

> 雪落无声，代码有痕。

## 可以写些什么

- 你是谁、在做什么
- 你关心的技术方向或生活爱好
- 联系方式与社交链接

## 找到我

- GitHub：[@your-github-login](https://github.com/)

*这一页可以在写作台的「站点资料」里随时修改。*
"#
        .into(),
    }
}

/// Serialize JSON for safe embedding inside a `<script type="application/json">` tag.
pub fn json_for_script<T: Serialize>(value: &T) -> String {
    serde_json::to_string(value)
        .unwrap_or_else(|_| "null".into())
        .replace('<', "\\u003c")
        .replace('>', "\\u003e")
        .replace('&', "\\u0026")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sanitize_rejects_javascript_urls_and_script_breakout() {
        let input = SiteSettingsInput {
            profile: Profile {
                name: "Snowlit".into(),
                ..Default::default()
            },
            projects: vec![ProjectItem {
                name: "evil".into(),
                url: "javascript:alert(1)".into(),
                ..Default::default()
            }],
            stack: vec![],
            friends: vec![
                FriendLink {
                    name: "ok".into(),
                    url: "https://example.com".into(),
                    avatar: "javascript:alert(1)".into(),
                    ..Default::default()
                },
                FriendLink {
                    name: "bad".into(),
                    url: "javascript:alert(1)".into(),
                    ..Default::default()
                },
            ],
            about_md: String::new(),
        };
        let s = sanitize(input).unwrap();
        assert_eq!(s.projects[0].url, "");
        assert_eq!(s.friends.len(), 1);
        assert_eq!(s.friends[0].avatar, "");
        assert!(!json_for_script(&"</script><b>").contains("</script>"));
    }
}
