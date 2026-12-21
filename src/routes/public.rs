use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::Deserialize;
use serde_json::json;

use crate::{
    auth::resolve_owner_session,
    db,
    error::{AppError, AppResult},
    github,
    models::PostView,
    site,
    state::AppState,
    templates::{AboutTemplate, HomeTemplate, HtmlTemplate, PostDetailTemplate},
};

/// Footer/nav helper slugs: (featured_slug, latest_essay_slug), always from public posts.
fn nav_slugs(posts: &[PostView]) -> (String, String) {
    let featured = posts
        .iter()
        .find(|p| !p.is_private && p.is_pinned)
        .or_else(|| posts.iter().find(|p| !p.is_private))
        .map(|p| p.slug.clone())
        .unwrap_or_default();
    let essay = posts
        .iter()
        .find(|p| p.category == "essay")
        .map(|p| p.slug.clone())
        .unwrap_or_else(|| featured.clone());
    (featured, essay)
}

fn mark_owner_no_store(resp: &mut Response, is_owner: bool) {
    resp.headers_mut()
        .insert(header::VARY, HeaderValue::from_static("Cookie"));
    if is_owner {
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, no-store"),
        );
    }
}

#[derive(Debug, Deserialize)]
pub struct SearchQuery {
    #[serde(default)]
    pub q: String,
    #[serde(default)]
    pub cat: Option<String>,
    #[serde(default)]
    pub tag: Option<String>,
}

pub async fn home_page(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> AppResult<Response> {
    let is_owner = resolve_owner_session(&headers, &state).await.is_some();
    let posts = db::list_published_posts(&state.db, is_owner).await?;
    let total_count = posts.len();
    let tech_count = posts.iter().filter(|p| p.category == "tech").count();
    let essay_count = posts.iter().filter(|p| p.category == "essay").count();
    let private_count = if is_owner {
        posts.iter().filter(|p| p.category == "private").count()
    } else {
        0
    };
    let (featured_slug, latest_essay_slug) = nav_slugs(&posts);

    let heatmap = if state.config.owner_github_login.trim().is_empty() {
        None
    } else {
        match github::get_cached_heatmap(&state.db).await {
            Some(h) => Some(h),
            None => github::refresh_github_heatmap(&state.db, &state.http, &state.config)
                .await
                .ok(),
        }
    };
    let heatmap_json = heatmap
        .map(|h| site::json_for_script(&h))
        .unwrap_or_else(|| "null".to_string());

    let settings = site::load(&state.db).await?;
    let brand = site::Brand::from_profile(&settings.profile);
    let stack_focus = settings
        .stack
        .iter()
        .flat_map(|l| l.chips.iter())
        .next()
        .cloned();

    let mut resp = HtmlTemplate(HomeTemplate {
        page_title: brand.home_title(),
        brand,
        active_nav: "hero".into(),
        is_detail: false,
        hero: (*state.hero).clone(),
        posts,
        total_count,
        tech_count,
        essay_count,
        private_count,
        is_owner,
        featured_slug,
        latest_essay_slug,
        owner_login: state.config.owner_github_login.clone(),
        heatmap_json,
        stack: site::stack_views(&settings.stack),
        stack_focus,
        profile: settings.profile,
        projects: settings.projects,
    })
    .into_response();
    mark_owner_no_store(&mut resp, is_owner);
    Ok(resp)
}

pub async fn about_page(State(state): State<AppState>) -> AppResult<impl IntoResponse> {
    let posts = db::list_published_posts(&state.db, false).await?;
    let (featured_slug, latest_essay_slug) = nav_slugs(&posts);
    let settings = site::load(&state.db).await?;
    let brand = site::Brand::from_profile(&settings.profile);

    Ok(HtmlTemplate(AboutTemplate {
        page_title: brand.page_title("关于"),
        brand,
        active_nav: "about".into(),
        is_detail: true,
        profile: settings.profile,
        about_html: settings.about_html,
        about_toc: settings.about_toc,
        friends: settings.friends,
        featured_slug,
        latest_essay_slug,
    }))
}

/// Lightweight published post index for the terminal (`ls`, `cat`, `cd`, `tags`, tab completion).
pub async fn posts_index_api(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> AppResult<Response> {
    let is_owner = resolve_owner_session(&headers, &state).await.is_some();
    let posts = db::list_published_posts(&state.db, is_owner).await?;
    let items: Vec<_> = posts
        .into_iter()
        .map(|p| {
            json!({
                "id": p.id,
                "slug": p.slug,
                "title": p.title,
                "summary": p.summary,
                "category": p.category,
                "tags": p.tags,
                "display_date": p.display_date,
                "reading_minutes": p.reading_minutes,
                "toc": p.toc.iter().map(|t| t.title.clone()).collect::<Vec<_>>(),
            })
        })
        .collect();
    let mut resp = Json(json!({ "items": items })).into_response();
    mark_owner_no_store(&mut resp, is_owner);
    Ok(resp)
}

/// Public site profile summary for the terminal `neofetch` command.
pub async fn site_summary_api(State(state): State<AppState>) -> AppResult<impl IntoResponse> {
    let s = site::load(&state.db).await?;
    Ok(Json(json!({
        "profile": s.profile,
        "projects": s.projects.iter().map(|p| p.name.clone()).collect::<Vec<_>>(),
        "stack": s.stack.iter().flat_map(|l| l.chips.iter().map(|c| c.label.clone())).collect::<Vec<_>>(),
    })))
}

pub async fn post_detail_page(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(slug): Path<String>,
) -> AppResult<Response> {
    let is_owner = resolve_owner_session(&headers, &state).await.is_some();
    let post = db::get_published_post_by_slug(&state.db, &slug, is_owner)
        .await?
        .ok_or(AppError::NotFound)?;

    let (prev_post, next_post) = db::get_post_neighbors(&state.db, &slug, is_owner).await?;
    let all_posts = db::list_published_posts(&state.db, false).await?;
    let (featured_slug, latest_essay_slug) = nav_slugs(&all_posts);
    let brand = site::brand(&state.db).await?;

    let giscus_theme_url = format!("{}/styles/giscus-snow.css", state.config.base_url);
    let giscus_enabled = !post.is_private && state.config.giscus.is_enabled();

    let mut resp = HtmlTemplate(PostDetailTemplate {
        page_title: brand.page_title(&post.title),
        brand,
        active_nav: "detail".into(),
        is_detail: true,
        post,
        prev_post,
        next_post,
        giscus_enabled,
        giscus: state.config.giscus.clone(),
        giscus_theme_url,
        featured_slug,
        latest_essay_slug,
    })
    .into_response();
    mark_owner_no_store(&mut resp, is_owner);
    Ok(resp)
}

pub async fn search_api(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<SearchQuery>,
) -> AppResult<Response> {
    let is_owner = resolve_owner_session(&headers, &state).await.is_some();
    let hits = db::search_published_posts(
        &state.db,
        &params.q,
        params.cat.as_deref(),
        params.tag.as_deref(),
        is_owner,
    )
    .await?;
    let mut resp = Json(json!({ "items": hits })).into_response();
    mark_owner_no_store(&mut resp, is_owner);
    Ok(resp)
}

pub async fn resonance_api(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(slug): Path<String>,
) -> AppResult<impl IntoResponse> {
    let is_owner = resolve_owner_session(&headers, &state).await.is_some();
    let count = db::increment_resonance(&state.db, &slug, is_owner).await?;
    Ok(Json(json!({ "slug": slug, "resonance_count": count })))
}

pub async fn giscus_theme_css() -> Response {
    let css = include_str!("../../static/css/giscus-snow.css");
    let mut resp = (StatusCode::OK, css).into_response();
    let headers = resp.headers_mut();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/css; charset=utf-8"),
    );
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_ORIGIN,
        HeaderValue::from_static("https://giscus.app"),
    );
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=3600"),
    );
    resp
}

pub async fn rss_feed(State(state): State<AppState>) -> AppResult<Response> {
    let posts = db::list_published_posts(&state.db, false).await?;
    let settings = site::load(&state.db).await?;
    let brand = site::Brand::from_profile(&settings.profile);
    let channel_title = brand.home_title();
    let channel_desc = if !settings.profile.bio.trim().is_empty() {
        settings.profile.bio.trim().to_string()
    } else if !brand.tagline.is_empty() {
        brand.tagline.clone()
    } else {
        brand.full()
    };

    let mut xml = String::from(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
"#,
    );
    xml.push_str(&format!(
        "  <title>{}</title>\n",
        escape_xml(&channel_title)
    ));
    xml.push_str(&format!(
        "  <description>{}</description>\n",
        escape_xml(&channel_desc)
    ));
    xml.push_str(&format!(
        "  <link>{}</link>\n",
        escape_xml(&state.config.base_url)
    ));

    for post in posts.iter().take(20) {
        let link = format!("{}/posts/{}", state.config.base_url, post.slug);
        xml.push_str("  <item>\n");
        xml.push_str(&format!("    <title>{}</title>\n", escape_xml(&post.title)));
        xml.push_str(&format!("    <link>{}</link>\n", escape_xml(&link)));
        xml.push_str(&format!("    <guid>{}</guid>\n", escape_xml(&link)));
        xml.push_str(&format!(
            "    <description>{}</description>\n",
            escape_xml(&post.summary)
        ));
        if !post.published_at.is_empty() {
            xml.push_str(&format!(
                "    <pubDate>{}</pubDate>\n",
                escape_xml(&post.published_at)
            ));
        }
        xml.push_str("  </item>\n");
    }
    xml.push_str("</channel>\n</rss>\n");

    let mut resp = (StatusCode::OK, xml).into_response();
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/rss+xml; charset=utf-8"),
    );
    Ok(resp)
}

fn escape_xml(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}
