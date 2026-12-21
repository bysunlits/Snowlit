use axum::{
    extract::{Path, State},
    http::{header, HeaderMap, HeaderValue},
    response::{IntoResponse, Redirect, Response},
};

use crate::{
    auth::resolve_owner_session,
    db,
    error::AppResult,
    state::AppState,
    site,
    templates::{HtmlTemplate, StudioSiteTemplate, StudioTemplate},
};

pub async fn studio_index(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> AppResult<Response> {
    render_studio_page(state, headers, None).await
}

pub async fn studio_edit(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> AppResult<Response> {
    render_studio_page(state, headers, Some(id)).await
}

async fn render_studio_page(
    state: AppState,
    headers: HeaderMap,
    edit_id: Option<i64>,
) -> AppResult<Response> {
    let Some(session) = resolve_owner_session(&headers, &state).await else {
        return Ok(Redirect::to("/?auth=required").into_response());
    };

    let posts = db::list_all_posts_admin(&state.db).await?;
    let editing_post = match edit_id {
        Some(id) => db::get_post_by_id(&state.db, id).await?,
        None => None,
    };

    let editing_id = editing_post.as_ref().map(|p| p.id).unwrap_or(0);
    let editing_post_json = match editing_post {
        Some(ref p) => site::json_for_script(p),
        None => "null".into(),
    };

    let featured_slug = posts
        .iter()
        .find(|p| p.status == "published" && !p.is_private && p.is_pinned)
        .or_else(|| posts.iter().find(|p| p.status == "published" && !p.is_private))
        .map(|p| p.slug.clone())
        .unwrap_or_default();

    let latest_essay_slug = posts
        .iter()
        .find(|p| p.status == "published" && p.category == "essay")
        .map(|p| p.slug.clone())
        .unwrap_or_else(|| featured_slug.clone());

    let brand = site::brand(&state.db).await?;

    let mut resp = HtmlTemplate(StudioTemplate {
        page_title: brand.page_title("写作台 Studio"),
        brand,
        active_nav: "studio".into(),
        is_detail: false,
        owner_login: session.github_login,
        csrf_token: session.csrf_token,
        posts,
        editing_post_json,
        editing_id,
        featured_slug,
        latest_essay_slug,
    })
    .into_response();

    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    Ok(resp)
}

pub async fn studio_site(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> AppResult<Response> {
    let Some(session) = resolve_owner_session(&headers, &state).await else {
        return Ok(Redirect::to("/?auth=required").into_response());
    };

    let posts = db::list_published_posts(&state.db, false).await?;
    let featured_slug = posts
        .iter()
        .find(|p| p.is_pinned)
        .or_else(|| posts.first())
        .map(|p| p.slug.clone())
        .unwrap_or_default();
    let latest_essay_slug = posts
        .iter()
        .find(|p| p.category == "essay")
        .map(|p| p.slug.clone())
        .unwrap_or_else(|| featured_slug.clone());

    let settings = site::load(&state.db).await?;
    let brand = site::Brand::from_profile(&settings.profile);
    let site_json = site::json_for_script(&serde_json::json!({
        "profile": settings.profile,
        "projects": settings.projects,
        "stack": settings.stack,
        "friends": settings.friends,
        "about_md": settings.about_md,
    }));

    let mut resp = HtmlTemplate(StudioSiteTemplate {
        page_title: brand.page_title("站点资料"),
        brand,
        active_nav: "studio".into(),
        is_detail: false,
        owner_login: session.github_login,
        csrf_token: session.csrf_token,
        site_json,
        featured_slug,
        latest_essay_slug,
    })
    .into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    Ok(resp)
}
