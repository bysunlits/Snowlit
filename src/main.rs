mod auth;
mod config;
mod db;
mod error;
mod github;
mod markdown;
mod media;
mod models;
mod routes;
mod site;
mod state;
mod templates;

use std::sync::Arc;
use std::time::Duration;

use axum::{
    extract::DefaultBodyLimit,
    http::{header, HeaderValue},
    routing::{get, post},
    Router,
};
use tower_http::{
    compression::CompressionLayer,
    services::ServeDir,
    set_header::SetResponseHeaderLayer,
    trace::TraceLayer,
};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use crate::{config::AppConfig, models::HeroAssets, state::AppState};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "snowlit=info,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let config = Arc::new(AppConfig::from_env());
    tokio::fs::create_dir_all(&config.upload_dir).await?;

    let pool = db::init_pool(&config.database_url).await?;
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .build()?;
    let hero = Arc::new(HeroAssets::detect());

    let state = AppState {
        config: Arc::clone(&config),
        db: pool.clone(),
        http: http.clone(),
        hero,
    };

    // Background task 1: clean up expired persisted sessions & OAuth states every hour
    {
        let db_bg = pool.clone();
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(3600));
            loop {
                interval.tick().await;
                match auth::cleanup_expired_auth_rows(&db_bg).await {
                    Ok(n) if n > 0 => tracing::info!(cleaned = n, "Cleaned expired auth rows"),
                    Err(e) => tracing::warn!(error = ?e, "Failed to clean expired auth rows"),
                    _ => {}
                }
            }
        });
    }

    // Background task 2: refresh real GitHub contribution heatmap on startup & every 6 hours
    if !config.owner_github_login.trim().is_empty() {
        let db_bg = pool.clone();
        let http_bg = http.clone();
        let cfg_bg = Arc::clone(&config);
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(6 * 3600));
            loop {
                interval.tick().await;
                if let Err(e) = github::refresh_github_heatmap(&db_bg, &http_bg, &cfg_bg).await {
                    tracing::warn!(error = ?e, "Failed to refresh GitHub heatmap");
                }
            }
        });
    }

    let app = build_router(state);

    let listener = tokio::net::TcpListener::bind(&config.bind_addr).await?;
    tracing::info!(
        bind_addr = %config.bind_addr,
        base_url = %config.base_url,
        oauth_configured = config.oauth_configured(),
        "Snowlit server listening"
    );

    axum::serve(listener, app).await?;
    Ok(())
}

pub fn build_router(state: AppState) -> Router {
    let static_service = tower::ServiceBuilder::new()
        .layer(SetResponseHeaderLayer::if_not_present(
            header::CACHE_CONTROL,
            HeaderValue::from_static("public, max-age=86400"),
        ))
        .service(ServeDir::new("static"));

    let uploads_service = tower::ServiceBuilder::new()
        .layer(SetResponseHeaderLayer::if_not_present(
            header::CACHE_CONTROL,
            HeaderValue::from_static("public, max-age=31536000, immutable"),
        ))
        .service(ServeDir::new(&state.config.upload_dir));

    let admin_api_router = Router::new()
        .route(
            "/posts",
            get(routes::admin_api::list_posts).post(routes::admin_api::create_post),
        )
        .route(
            "/posts/{id}",
            get(routes::admin_api::get_post)
                .put(routes::admin_api::update_post)
                .delete(routes::admin_api::delete_post),
        )
        .route("/preview", post(routes::admin_api::preview_markdown))
        .route("/site", axum::routing::put(routes::admin_api::update_site))
        .route(
            "/uploads",
            post(routes::admin_api::upload_image).layer(DefaultBodyLimit::max(14 * 1024 * 1024)),
        );

    Router::new()
        // Public SSR pages
        .route("/", get(routes::public::home_page))
        .route("/posts/{slug}", get(routes::public::post_detail_page))
        .route("/about", get(routes::public::about_page))
        .route("/feed.xml", get(routes::public::rss_feed))
        .route("/styles/giscus-snow.css", get(routes::public::giscus_theme_css))
        // Public APIs
        .route("/api/search", get(routes::public::search_api))
        .route("/api/posts", get(routes::public::posts_index_api))
        .route("/api/site", get(routes::public::site_summary_api))
        .route(
            "/api/posts/{slug}/resonance",
            post(routes::public::resonance_api),
        )
        // Auth & Persistent Session routes
        .route("/auth/github", get(routes::auth::github_login_start))
        .route("/auth/github/callback", get(routes::auth::github_callback))
        .route("/auth/logout", post(routes::auth::logout))
        .route("/api/auth/me", get(routes::auth::auth_me))
        // Owner Writing Studio (Askama SSR)
        .route("/studio", get(routes::studio::studio_index))
        .route("/studio/new", get(routes::studio::studio_index))
        .route("/studio/edit/{id}", get(routes::studio::studio_edit))
        .route("/studio/site", get(routes::studio::studio_site))
        // Owner Write APIs (every endpoint verifies OwnerSession + CSRF)
        .nest("/api/admin", admin_api_router)
        // Static assets & uploaded media
        .nest_service("/static", static_service)
        .nest_service("/uploads", uploads_service)
        .with_state(state)
        .layer(CompressionLayer::new())
        .layer(TraceLayer::new_for_http())
}

#[cfg(test)]
mod integration_tests {
    use super::*;
    use axum::{
        body::Body,
        http::{Request, StatusCode},
    };
    use tower::ServiceExt;

    fn test_config(db_path: &std::path::Path) -> AppConfig {
        AppConfig {
            bind_addr: "127.0.0.1:0".into(),
            base_url: "http://localhost:3000".into(),
            cookie_secure: false,
            database_url: format!("sqlite://{}?mode=rwc", db_path.display()),
            upload_dir: db_path.parent().unwrap().join("uploads"),
            github_client_id: "test-client".into(),
            github_client_secret: "test-secret".into(),
            owner_github_id: 123456,
            owner_github_login: "test-owner".into(),
            session_ttl_days: 30,
            github_heatmap_token: None,
            giscus: config::GiscusConfig {
                repo: "owner/repo".into(),
                repo_id: "R_1".into(),
                category: "Announcements".into(),
                category_id: "DIC_1".into(),
            },
        }
    }

    #[tokio::test]
    async fn test_end_to_end_auth_persistence_csrf_and_instant_publish() {
        let tmp_dir = std::env::temp_dir().join(format!(
            "snowlit_test_{}",
            auth::generate_token_hex(6)
        ));
        tokio::fs::create_dir_all(&tmp_dir).await.unwrap();
        let db_path = tmp_dir.join("test.db");

        let cfg = Arc::new(test_config(&db_path));
        let pool = db::init_pool(&cfg.database_url).await.unwrap();
        let state = AppState {
            config: Arc::clone(&cfg),
            db: pool.clone(),
            http: reqwest::Client::new(),
            hero: Arc::new(HeroAssets::default()),
        };
        let app = build_router(state);

        // 1. Public home page renders starter sample posts on first boot and does NOT expose studio buttons
        let res = app
            .clone()
            .oneshot(Request::builder().uri("/").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
        let html = String::from_utf8_lossy(&body);
        assert!(html.contains("data-owner-slot=\"nav\""));
        assert!(html.contains("welcome-to-snowlit"));
        assert!(html.contains("first-snow-notes"));
        assert!(!html.contains("立即发布 (秒发)"));

        // 2. Giscus custom CSS includes CORS header for https://giscus.app
        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/styles/giscus-snow.css")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(
            res.headers()
                .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                .unwrap(),
            "https://giscus.app"
        );

        // 3. Unauthenticated access to /studio redirects and /api/admin/posts returns 401
        let res = app
            .clone()
            .oneshot(Request::builder().uri("/studio").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::SEE_OTHER);

        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/admin/posts")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(r#"{"title":"Hack","content_md":"nope"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);

        // 4. Create persistent owner session written to SQLite on disk, then simulate server restart!
        let (raw_token, csrf_token, _) =
            auth::create_persistent_session(&pool, &cfg, 123456, "test-owner", "test-agent")
                .await
                .unwrap();
        pool.close().await;

        // Re-open SQLite pool from disk (simulates fresh binary boot after restart)
        let reopened_pool = db::init_pool(&cfg.database_url).await.unwrap();
        let restarted_app = build_router(AppState {
            config: Arc::clone(&cfg),
            db: reopened_pool.clone(),
            http: reqwest::Client::new(),
            hero: Arc::new(HeroAssets::default()),
        });

        let cookie_hdr = format!("{}={}", auth::SESSION_COOKIE_NAME, raw_token);

        // 5. /api/auth/me recognizes persisted disk session after restart
        let res = restarted_app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/auth/me")
                    .header(header::COOKIE, &cookie_hdr)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let me_bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
        let me_json: serde_json::Value = serde_json::from_slice(&me_bytes).unwrap();
        assert_eq!(me_json["authenticated"], true);
        assert_eq!(me_json["is_owner"], true);
        assert_eq!(me_json["csrf_token"], csrf_token);

        // 6. Write API with valid session BUT missing CSRF token -> 403 Forbidden
        let res = restarted_app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/admin/posts")
                    .header(header::COOKIE, &cookie_hdr)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        r#"{"title":"No CSRF","content_md":"hello","status":"published"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::FORBIDDEN);

        // 7. Write API with valid session + valid CSRF token -> 201 Created & instant publish
        let res = restarted_app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/admin/posts")
                    .header(header::COOKIE, &cookie_hdr)
                    .header("x-csrf-token", &csrf_token)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        r###"{"slug":"axum-instant-test","title":"Axum 秒发测试","summary":"测试摘要","category":"tech","tags":["Rust","Axum"],"content_md":"## 测试章节\n\n<script>alert(1)</script>Hello **Axum**!","status":"published"}"###,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::CREATED);

        // Verify instant availability on /posts/axum-instant-test and XSS stripped
        let res = restarted_app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/posts/axum-instant-test")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let post_html = String::from_utf8(
            axum::body::to_bytes(res.into_body(), usize::MAX)
                .await
                .unwrap()
                .to_vec(),
        )
        .unwrap();
        assert!(post_html.contains("Axum 秒发测试"));
        assert!(!post_html.contains("<script>alert(1)</script>"));

        // 7b. About page + terminal post index are public
        for uri in ["/about", "/api/posts", "/api/site"] {
            let res = restarted_app
                .clone()
                .oneshot(Request::builder().uri(uri).body(Body::empty()).unwrap())
                .await
                .unwrap();
            assert_eq!(res.status(), StatusCode::OK, "GET {uri}");
        }

        // 7c. Site settings write requires session + CSRF, then reflects on homepage, about & RSS
        let site_body = r###"{"profile":{"name":"测试名","handle":"tester","tagline":"雪后微光 · 测试站","badge":"晴","bio":"简介正文","mottos":["格言一号","格言二号"]},"friends":[{"name":"雪友","url":"https://friend.example","description":"d"},{"name":"坏链接","url":"javascript:alert(1)"}],"projects":[{"name":"my-repo","url":"javascript:alert(1)","description":"repo desc","metrics":["fast"],"related_tag":"Rust"}],"stack":[{"title":"LAYER X","badge":"B","chips":[{"label":"Zig","tag":"Zig","note":"note"}]}],"about_md":"## 关于我\n\n<script>alert(1)</script>你好"}"###;
        let res = restarted_app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PUT")
                    .uri("/api/admin/site")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(site_body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);

        let res = restarted_app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PUT")
                    .uri("/api/admin/site")
                    .header(header::COOKIE, &cookie_hdr)
                    .header("x-csrf-token", &csrf_token)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(site_body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);

        let home = String::from_utf8(
            axum::body::to_bytes(
                restarted_app
                    .clone()
                    .oneshot(Request::builder().uri("/").body(Body::empty()).unwrap())
                    .await
                    .unwrap()
                    .into_body(),
                usize::MAX,
            )
            .await
            .unwrap()
            .to_vec(),
        )
        .unwrap();
        assert!(home.contains("测试名") && home.contains("my-repo") && home.contains("Zig"));
        assert!(home.contains("测试名 tester — 雪后微光 · 测试站"));
        assert!(home.contains("data-site-handle=\"tester\""));
        assert!(home.contains("雪后微光 · tester"));
        assert!(home.contains("格言一号") && home.contains("格言二号") && home.contains("data-motto-rotator"));
        assert!(!home.contains("heat-filter-btn"));
        assert!(!home.contains("javascript:alert(1)"));
        assert!(!home.contains("labPrismUi"));

        let rss = String::from_utf8(
            axum::body::to_bytes(
                restarted_app
                    .clone()
                    .oneshot(Request::builder().uri("/feed.xml").body(Body::empty()).unwrap())
                    .await
                    .unwrap()
                    .into_body(),
                usize::MAX,
            )
            .await
            .unwrap()
            .to_vec(),
        )
        .unwrap();
        assert!(rss.contains("<title>测试名 tester — 雪后微光 · 测试站</title>"));
        assert!(rss.contains("<description>简介正文</description>"));

        let about = String::from_utf8(
            axum::body::to_bytes(
                restarted_app
                    .clone()
                    .oneshot(Request::builder().uri("/about").body(Body::empty()).unwrap())
                    .await
                    .unwrap()
                    .into_body(),
                usize::MAX,
            )
            .await
            .unwrap()
            .to_vec(),
        )
        .unwrap();
        assert!(about.contains("关于我") && !about.contains("<script>alert(1)</script>"));
        assert!(about.contains("雪友") && about.contains("https://friend.example"));
        assert!(!about.contains("坏链接"));

        // 7c. Owner-only "private" (私人树洞) post: visible ONLY to authenticated owner, hidden everywhere else
        let res = restarted_app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/admin/posts")
                    .header(header::COOKIE, &cookie_hdr)
                    .header("x-csrf-token", &csrf_token)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        r#"{"slug":"secret-hollow","title":"凌晨三点的树洞","summary":"仅自己可见的碎碎念","category":"private","tags":["树洞"],"content_md":"悄悄记下一句 secret-token-999","status":"published"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::CREATED);

        // Guest: cannot see private post on /, /posts/secret-hollow (404), /api/posts, /api/search, /feed.xml, or /resonance
        let guest_home = String::from_utf8(
            axum::body::to_bytes(
                restarted_app
                    .clone()
                    .oneshot(Request::builder().uri("/").body(Body::empty()).unwrap())
                    .await
                    .unwrap()
                    .into_body(),
                usize::MAX,
            )
            .await
            .unwrap()
            .to_vec(),
        )
        .unwrap();
        assert!(!guest_home.contains("secret-hollow"));
        assert!(!guest_home.contains("私人树洞"));

        let res = restarted_app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/posts/secret-hollow")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::NOT_FOUND);

        let guest_api = String::from_utf8(
            axum::body::to_bytes(
                restarted_app
                    .clone()
                    .oneshot(Request::builder().uri("/api/posts").body(Body::empty()).unwrap())
                    .await
                    .unwrap()
                    .into_body(),
                usize::MAX,
            )
            .await
            .unwrap()
            .to_vec(),
        )
        .unwrap();
        assert!(!guest_api.contains("secret-hollow"));

        let guest_search = String::from_utf8(
            axum::body::to_bytes(
                restarted_app
                    .clone()
                    .oneshot(
                        Request::builder()
                            .uri("/api/search?q=secret-token-999")
                            .body(Body::empty())
                            .unwrap(),
                    )
                    .await
                    .unwrap()
                    .into_body(),
                usize::MAX,
            )
            .await
            .unwrap()
            .to_vec(),
        )
        .unwrap();
        assert!(!guest_search.contains("secret-hollow"));

        let guest_rss = String::from_utf8(
            axum::body::to_bytes(
                restarted_app
                    .clone()
                    .oneshot(Request::builder().uri("/feed.xml").body(Body::empty()).unwrap())
                    .await
                    .unwrap()
                    .into_body(),
                usize::MAX,
            )
            .await
            .unwrap()
            .to_vec(),
        )
        .unwrap();
        assert!(!guest_rss.contains("secret-hollow"));

        // Owner: sees private tab + post on /, 200 on /posts/secret-hollow (with Giscus disabled), and in /api/posts & /api/search
        let owner_home = String::from_utf8(
            axum::body::to_bytes(
                restarted_app
                    .clone()
                    .oneshot(
                        Request::builder()
                            .uri("/")
                            .header(header::COOKIE, &cookie_hdr)
                            .body(Body::empty())
                            .unwrap(),
                    )
                    .await
                    .unwrap()
                    .into_body(),
                usize::MAX,
            )
            .await
            .unwrap()
            .to_vec(),
        )
        .unwrap();
        assert!(owner_home.contains("secret-hollow") && owner_home.contains("私人树洞"));

        let owner_detail_res = restarted_app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/posts/secret-hollow")
                    .header(header::COOKIE, &cookie_hdr)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(owner_detail_res.status(), StatusCode::OK);
        let owner_detail = String::from_utf8(
            axum::body::to_bytes(owner_detail_res.into_body(), usize::MAX)
                .await
                .unwrap()
                .to_vec(),
        )
        .unwrap();
        assert!(owner_detail.contains("凌晨三点的树洞"));
        assert!(!owner_detail.contains("giscus.app/client.js"));

        let owner_search = String::from_utf8(
            axum::body::to_bytes(
                restarted_app
                    .clone()
                    .oneshot(
                        Request::builder()
                            .uri("/api/search?q=secret-token-999")
                            .header(header::COOKIE, &cookie_hdr)
                            .body(Body::empty())
                            .unwrap(),
                    )
                    .await
                    .unwrap()
                    .into_body(),
                usize::MAX,
            )
            .await
            .unwrap()
            .to_vec(),
        )
        .unwrap();
        assert!(owner_search.contains("secret-hollow"));

        // 8. Logout revokes disk session -> subsequent write fails with 401
        let res = restarted_app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/auth/logout")
                    .header(header::COOKIE, &cookie_hdr)
                    .header("x-csrf-token", &csrf_token)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);

        let res = restarted_app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/admin/posts")
                    .header(header::COOKIE, &cookie_hdr)
                    .header("x-csrf-token", &csrf_token)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(r#"{"title":"After Logout","content_md":"x"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);

        reopened_pool.close().await;
        let _ = tokio::fs::remove_dir_all(&tmp_dir).await;
    }
}
