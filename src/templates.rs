use askama::Template;
use axum::{
    http::{header, StatusCode},
    response::{IntoResponse, Response},
};

use crate::{
    config::GiscusConfig,
    models::{HeroAssets, PostNeighbor, PostView},
    site::{Brand, FriendLink, Profile, ProjectItem, StackChip, StackLayerView},
};

pub struct HtmlTemplate<T>(pub T);

impl<T: Template> IntoResponse for HtmlTemplate<T> {
    fn into_response(self) -> Response {
        match self.0.render() {
            Ok(html) => (
                StatusCode::OK,
                [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
                html,
            )
                .into_response(),
            Err(err) => {
                tracing::error!(error = ?err, "Failed to render Askama template");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Template rendering error",
                )
                    .into_response()
            }
        }
    }
}

#[derive(Template)]
#[template(path = "home.html")]
pub struct HomeTemplate {
    pub page_title: String,
    pub brand: Brand,
    pub active_nav: String,
    pub is_detail: bool,
    pub hero: HeroAssets,
    pub posts: Vec<PostView>,
    pub total_count: usize,
    pub tech_count: usize,
    pub essay_count: usize,
    pub private_count: usize,
    pub is_owner: bool,
    pub featured_slug: String,
    pub latest_essay_slug: String,
    pub owner_login: String,
    pub heatmap_json: String,
    pub profile: Profile,
    pub projects: Vec<ProjectItem>,
    pub stack: Vec<StackLayerView>,
    pub stack_focus: Option<StackChip>,
}

#[derive(Template)]
#[template(path = "post_detail.html")]
pub struct PostDetailTemplate {
    pub page_title: String,
    pub brand: Brand,
    pub active_nav: String,
    pub is_detail: bool,
    pub post: PostView,
    pub prev_post: Option<PostNeighbor>,
    pub next_post: Option<PostNeighbor>,
    pub giscus_enabled: bool,
    pub giscus: GiscusConfig,
    pub giscus_theme_url: String,
    pub featured_slug: String,
    pub latest_essay_slug: String,
}

#[derive(Template)]
#[template(path = "about.html")]
pub struct AboutTemplate {
    pub page_title: String,
    pub brand: Brand,
    pub active_nav: String,
    pub is_detail: bool,
    pub profile: Profile,
    pub about_html: String,
    pub about_toc: Vec<crate::models::TocItem>,
    pub friends: Vec<FriendLink>,
    pub featured_slug: String,
    pub latest_essay_slug: String,
}

#[derive(Template)]
#[template(path = "studio.html")]
pub struct StudioTemplate {
    pub page_title: String,
    pub brand: Brand,
    pub active_nav: String,
    pub is_detail: bool,
    pub owner_login: String,
    pub csrf_token: String,
    pub posts: Vec<PostView>,
    pub editing_post_json: String,
    pub editing_id: i64,
    pub featured_slug: String,
    pub latest_essay_slug: String,
}

#[derive(Template)]
#[template(path = "studio_site.html")]
pub struct StudioSiteTemplate {
    pub page_title: String,
    pub brand: Brand,
    pub active_nav: String,
    pub is_detail: bool,
    pub owner_login: String,
    pub csrf_token: String,
    pub site_json: String,
    pub featured_slug: String,
    pub latest_essay_slug: String,
}
