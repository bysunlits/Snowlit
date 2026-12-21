use axum::{
    extract::{Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Redirect, Response},
    Json,
};
use chrono::Utc;
use serde::Deserialize;
use serde_json::json;

use crate::{
    auth::{
        self, build_oauth_state_cookie, build_session_cookie, clear_oauth_state_cookie,
        clear_session_cookie, create_persistent_session, delete_session, extract_cookie,
        generate_token_hex, resolve_owner_session, sha256_hex, verify_write_csrf, OwnerSession,
        OAUTH_STATE_COOKIE_NAME,
    },
    error::{AppError, AppResult},
    state::AppState,
};

#[derive(Debug, Deserialize)]
pub struct LoginStartQuery {
    #[serde(default)]
    pub next: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct OAuthCallbackQuery {
    #[serde(default)]
    pub code: Option<String>,
    #[serde(default)]
    pub state: Option<String>,
    #[serde(default)]
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GitHubTokenResponse {
    #[serde(default)]
    access_token: String,
    #[serde(default)]
    error: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GitHubUser {
    id: i64,
    login: String,
}

fn sanitize_next_path(raw: Option<&str>) -> String {
    match raw {
        Some(p) if p.starts_with('/') && !p.starts_with("//") && !p.contains('\\') => p.to_string(),
        _ => "/".to_string(),
    }
}

fn append_auth_query(path: &str, flag: &str) -> String {
    if path.contains('?') {
        format!("{}&auth={}", path, flag)
    } else {
        format!("{}?auth={}", path, flag)
    }
}

/// Start GitHub OAuth flow (invoked from the Alt+L terminal `/login` command).
pub async fn github_login_start(
    State(state): State<AppState>,
    Query(query): Query<LoginStartQuery>,
) -> AppResult<Response> {
    if !state.config.oauth_configured() {
        return Ok(Redirect::to("/?auth=unconfigured").into_response());
    }

    let next_path = sanitize_next_path(query.next.as_deref());
    let oauth_state = generate_token_hex(24);
    let state_hash = sha256_hex(&oauth_state);
    let expires_at = Utc::now().timestamp() + 300;

    sqlx::query("INSERT INTO oauth_states (state_hash, next_path, expires_at) VALUES (?, ?, ?)")
        .bind(&state_hash)
        .bind(&next_path)
        .bind(expires_at)
        .execute(&state.db)
        .await?;

    let redirect_uri = format!("{}/auth/github/callback", state.config.base_url);
    let mut authorize_url = url::Url::parse("https://github.com/login/oauth/authorize")
        .map_err(|e| AppError::Internal(e.into()))?;
    authorize_url
        .query_pairs_mut()
        .append_pair("client_id", &state.config.github_client_id)
        .append_pair("redirect_uri", &redirect_uri)
        .append_pair("scope", "read:user")
        .append_pair("state", &oauth_state);

    let mut resp = Redirect::temporary(authorize_url.as_str()).into_response();
    let cookie = build_oauth_state_cookie(&oauth_state, state.config.cookie_secure);
    resp.headers_mut().append(
        header::SET_COOKIE,
        HeaderValue::from_str(&cookie).map_err(|e| AppError::Internal(e.into()))?,
    );
    Ok(resp)
}

/// GitHub OAuth callback: verifies state, verifies GitHub user ID == OWNER_GITHUB_ID,
/// persists session hash to SQLite on disk, or rejects unauthorized accounts.
pub async fn github_callback(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<OAuthCallbackQuery>,
) -> AppResult<Response> {
    let clear_state = clear_oauth_state_cookie(state.config.cookie_secure);

    if query.error.is_some() {
        return Ok(redirect_with_cookie("/?auth=cancelled", &clear_state));
    }

    let (Some(code), Some(returned_state)) = (query.code.as_deref(), query.state.as_deref()) else {
        return Ok(redirect_with_cookie("/?auth=invalid", &clear_state));
    };

    // Double-submit check: cookie state MUST match query state AND exist unexpired in SQLite
    let cookie_state = extract_cookie(&headers, OAUTH_STATE_COOKIE_NAME).unwrap_or_default();
    if cookie_state.is_empty() || !auth::constant_time_eq(&cookie_state, returned_state) {
        return Ok(redirect_with_cookie("/?auth=state_mismatch", &clear_state));
    }

    let state_hash = sha256_hex(returned_state);
    let now = Utc::now().timestamp();
    let stored = sqlx::query_as::<_, (String,)>(
        "DELETE FROM oauth_states WHERE state_hash = ? AND expires_at > ? RETURNING next_path",
    )
    .bind(&state_hash)
    .bind(now)
    .fetch_optional(&state.db)
    .await?;

    let Some((next_path,)) = stored else {
        return Ok(redirect_with_cookie("/?auth=state_expired", &clear_state));
    };

    // Exchange authorization code for access token
    let token_res = state
        .http
        .post("https://github.com/login/oauth/access_token")
        .header(header::ACCEPT, "application/json")
        .header(header::USER_AGENT, "snowlit/0.1")
        .form(&[
            ("client_id", state.config.github_client_id.as_str()),
            ("client_secret", state.config.github_client_secret.as_str()),
            ("code", code),
        ])
        .send()
        .await
        .map_err(|e| AppError::Internal(e.into()))?;

    let token_body: GitHubTokenResponse = token_res
        .json()
        .await
        .map_err(|e| AppError::Internal(e.into()))?;

    if token_body.error.is_some() || token_body.access_token.is_empty() {
        return Ok(redirect_with_cookie("/?auth=token_failed", &clear_state));
    }

    // Fetch authenticated GitHub user identity
    let user_res = state
        .http
        .get("https://api.github.com/user")
        .header(header::USER_AGENT, "snowlit/0.1")
        .bearer_auth(&token_body.access_token)
        .send()
        .await
        .map_err(|e| AppError::Internal(e.into()))?;

    if !user_res.status().is_success() {
        return Ok(redirect_with_cookie("/?auth=github_error", &clear_state));
    }

    let gh_user: GitHubUser = user_res
        .json()
        .await
        .map_err(|e| AppError::Internal(e.into()))?;

    // Strict owner-only check: reject any other GitHub account without writing any session
    if gh_user.id != state.config.owner_github_id {
        tracing::warn!(
            attempted_github_id = gh_user.id,
            attempted_login = %gh_user.login,
            "Rejected unauthorized GitHub OAuth login attempt"
        );
        return Ok(redirect_with_cookie(
            &append_auth_query(&next_path, "denied"),
            &clear_state,
        ));
    }

    // Authorized owner -> persist session to SQLite on disk
    let ua = headers
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let (raw_token, _csrf, ttl_secs) = create_persistent_session(
        &state.db,
        &state.config,
        gh_user.id,
        &gh_user.login,
        ua,
    )
    .await?;

    tracing::info!(github_login = %gh_user.login, "Owner authenticated and persistent session saved to SQLite");

    let session_cookie = build_session_cookie(&raw_token, ttl_secs, state.config.cookie_secure);
    let mut resp = Redirect::to(&append_auth_query(&next_path, "ok")).into_response();
    let h = resp.headers_mut();
    if let Ok(v) = HeaderValue::from_str(&clear_state) {
        h.append(header::SET_COOKIE, v);
    }
    if let Ok(v) = HeaderValue::from_str(&session_cookie) {
        h.append(header::SET_COOKIE, v);
    }
    Ok(resp)
}

/// Session status endpoint for lazy-loaded Conditional UI and terminal `/whoami`.
pub async fn auth_me(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let mut resp = match resolve_owner_session(&headers, &state).await {
        Some(sess) => Json(json!({
            "authenticated": true,
            "is_owner": true,
            "login": sess.github_login,
            "csrf_token": sess.csrf_token
        }))
        .into_response(),
        None => Json(json!({
            "authenticated": false,
            "is_owner": false
        }))
        .into_response(),
    };
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    resp
}

/// Logout endpoint: verifies OwnerSession + CSRF, deletes disk session row, clears cookie.
pub async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
    session: OwnerSession,
) -> AppResult<Response> {
    verify_write_csrf(&headers, &session, &state.config)?;
    delete_session(&state.db, &session.token_hash).await?;

    let clear = clear_session_cookie(state.config.cookie_secure);
    let mut resp = (StatusCode::OK, Json(json!({ "ok": true }))).into_response();
    if let Ok(v) = HeaderValue::from_str(&clear) {
        resp.headers_mut().append(header::SET_COOKIE, v);
    }
    Ok(resp)
}

fn redirect_with_cookie(target: &str, cookie: &str) -> Response {
    let mut resp = Redirect::to(target).into_response();
    if let Ok(v) = HeaderValue::from_str(cookie) {
        resp.headers_mut().append(header::SET_COOKIE, v);
    }
    resp
}
