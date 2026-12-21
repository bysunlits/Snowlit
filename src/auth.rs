use axum::{
    extract::FromRequestParts,
    http::{header, request::Parts, HeaderMap},
};
use chrono::Utc;
use rand::{rngs::OsRng, RngCore};
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;
use subtle::ConstantTimeEq;

use crate::{
    config::AppConfig,
    error::{AppError, AppResult},
    models::SessionRow,
    state::AppState,
};

pub const SESSION_COOKIE_NAME: &str = "snowlit_sid";
pub const OAUTH_STATE_COOKIE_NAME: &str = "snowlit_oauth_state";

#[derive(Debug, Clone)]
#[allow(dead_code)]
pub struct OwnerSession {
    pub token_hash: String,
    pub github_id: i64,
    pub github_login: String,
    pub csrf_token: String,
}

pub fn generate_token_hex(num_bytes: usize) -> String {
    let mut buf = vec![0u8; num_bytes];
    OsRng.fill_bytes(&mut buf);
    hex::encode(buf)
}

pub fn sha256_hex(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    hex::encode(hasher.finalize())
}

pub fn constant_time_eq(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.as_bytes().ct_eq(b.as_bytes()).into()
}

pub fn extract_cookie(headers: &HeaderMap, name: &str) -> Option<String> {
    for val in headers.get_all(header::COOKIE) {
        if let Ok(s) = val.to_str() {
            for part in s.split(';') {
                let trimmed = part.trim();
                if let Some((k, v)) = trimmed.split_once('=') {
                    if k.trim() == name {
                        let v = v.trim();
                        if !v.is_empty() {
                            return Some(v.to_string());
                        }
                    }
                }
            }
        }
    }
    None
}

pub fn build_session_cookie(token: &str, max_age_secs: i64, secure: bool) -> String {
    let mut c = format!(
        "{name}={val}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}",
        name = SESSION_COOKIE_NAME,
        val = token,
        max_age = max_age_secs.max(0)
    );
    if secure {
        c.push_str("; Secure");
    }
    c
}

pub fn clear_session_cookie(secure: bool) -> String {
    build_session_cookie("", 0, secure)
}

pub fn build_oauth_state_cookie(state: &str, secure: bool) -> String {
    let mut c = format!(
        "{name}={val}; Path=/auth/github; HttpOnly; SameSite=Lax; Max-Age=300",
        name = OAUTH_STATE_COOKIE_NAME,
        val = state
    );
    if secure {
        c.push_str("; Secure");
    }
    c
}

pub fn clear_oauth_state_cookie(secure: bool) -> String {
    let mut c = format!(
        "{name}=; Path=/auth/github; HttpOnly; SameSite=Lax; Max-Age=0",
        name = OAUTH_STATE_COOKIE_NAME
    );
    if secure {
        c.push_str("; Secure");
    }
    c
}

/// Persist a new owner session to SQLite on disk.
/// Returns (raw_session_token, csrf_token, ttl_secs).
pub async fn create_persistent_session(
    db: &SqlitePool,
    config: &AppConfig,
    github_id: i64,
    github_login: &str,
    user_agent: &str,
) -> AppResult<(String, String, i64)> {
    let raw_token = generate_token_hex(32);
    let token_hash = sha256_hex(&raw_token);
    let csrf_token = generate_token_hex(24);
    let now = Utc::now().timestamp();
    let ttl_secs = config.session_ttl_days * 86_400;
    let expires_at = now + ttl_secs;

    sqlx::query(
        "INSERT INTO sessions (token_hash, github_id, github_login, csrf_token, user_agent, created_at, last_seen_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&token_hash)
    .bind(github_id)
    .bind(github_login)
    .bind(&csrf_token)
    .bind(user_agent.chars().take(240).collect::<String>())
    .bind(now)
    .bind(now)
    .bind(expires_at)
    .execute(db)
    .await?;

    Ok((raw_token, csrf_token, ttl_secs))
}

pub async fn delete_session(db: &SqlitePool, token_hash: &str) -> AppResult<()> {
    sqlx::query("DELETE FROM sessions WHERE token_hash = ?")
        .bind(token_hash)
        .execute(db)
        .await?;
    Ok(())
}

pub async fn cleanup_expired_auth_rows(db: &SqlitePool) -> AppResult<u64> {
    let now = Utc::now().timestamp();
    let r1 = sqlx::query("DELETE FROM sessions WHERE expires_at <= ?")
        .bind(now)
        .execute(db)
        .await?;
    let r2 = sqlx::query("DELETE FROM oauth_states WHERE expires_at <= ?")
        .bind(now)
        .execute(db)
        .await?;
    Ok(r1.rows_affected() + r2.rows_affected())
}

pub async fn resolve_owner_session(
    headers: &HeaderMap,
    state: &AppState,
) -> Option<OwnerSession> {
    if state.config.owner_github_id <= 0 {
        return None;
    }
    let raw_token = extract_cookie(headers, SESSION_COOKIE_NAME)?;
    let token_hash = sha256_hex(&raw_token);
    let now = Utc::now().timestamp();

    let row = sqlx::query_as::<_, SessionRow>(
        "SELECT token_hash, github_id, github_login, csrf_token, user_agent, created_at, last_seen_at, expires_at
         FROM sessions
         WHERE token_hash = ? AND expires_at > ?",
    )
    .bind(&token_hash)
    .bind(now)
    .fetch_optional(&state.db)
    .await
    .ok()??;

    if row.github_id != state.config.owner_github_id {
        return None;
    }

    // Touch last_seen_at if older than 5 minutes (reduces write amplification on SQLite)
    if now - row.last_seen_at > 300 {
        let db = state.db.clone();
        let th = row.token_hash.clone();
        tokio::spawn(async move {
            let _ = sqlx::query("UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?")
                .bind(now)
                .bind(&th)
                .execute(&db)
                .await;
        });
    }

    Some(OwnerSession {
        token_hash: row.token_hash,
        github_id: row.github_id,
        github_login: row.github_login,
        csrf_token: row.csrf_token,
    })
}

/// Verify CSRF token and same-origin header on every state-changing owner write endpoint.
pub fn verify_write_csrf(
    headers: &HeaderMap,
    session: &OwnerSession,
    config: &AppConfig,
) -> AppResult<()> {
    // 1. Check Origin if sent by browser
    if let Some(origin) = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()) {
        let origin_trimmed = origin.trim_end_matches('/');
        if !origin_trimmed.eq_ignore_ascii_case(&config.base_url) {
            return Err(AppError::Forbidden("CSRF Origin 校验失败".into()));
        }
    }

    // 2. Require matching X-CSRF-Token header bound to persisted session
    let provided = headers
        .get("x-csrf-token")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");

    if provided.is_empty() || !constant_time_eq(provided, &session.csrf_token) {
        return Err(AppError::Forbidden("缺少或无效的 CSRF Token".into()));
    }

    Ok(())
}

impl FromRequestParts<AppState> for OwnerSession {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        resolve_owner_session(&parts.headers, state)
            .await
            .ok_or_else(|| AppError::Unauthorized("未登录或会话已失效，请通过终端 /login 认证".into()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_cookie_extraction_and_hash() {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::COOKIE,
            "foo=bar; snowlit_sid=abc123def; theme=snow".parse().unwrap(),
        );
        assert_eq!(
            extract_cookie(&headers, SESSION_COOKIE_NAME).as_deref(),
            Some("abc123def")
        );
        assert_eq!(sha256_hex("test").len(), 64);
        assert!(constant_time_eq("secret-token", "secret-token"));
        assert!(!constant_time_eq("secret-token", "secret-tokeN"));
    }
}
