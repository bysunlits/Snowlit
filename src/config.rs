use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub bind_addr: String,
    pub base_url: String,
    pub cookie_secure: bool,
    pub database_url: String,
    pub upload_dir: PathBuf,
    pub github_client_id: String,
    pub github_client_secret: String,
    pub owner_github_id: i64,
    pub owner_github_login: String,
    pub session_ttl_days: i64,
    pub github_heatmap_token: Option<String>,
    pub giscus: GiscusConfig,
}

#[derive(Debug, Clone)]
pub struct GiscusConfig {
    pub repo: String,
    pub repo_id: String,
    pub category: String,
    pub category_id: String,
}

impl GiscusConfig {
    pub fn is_enabled(&self) -> bool {
        !self.repo.is_empty() && !self.repo_id.is_empty() && !self.category_id.is_empty()
    }
}

impl AppConfig {
    pub fn from_env() -> Self {
        let _ = dotenvy::dotenv();

        let bind_addr = env_or("BIND_ADDR", "0.0.0.0:3000");
        let base_url = env_or("BASE_URL", "http://localhost:3000")
            .trim_end_matches('/')
            .to_string();

        let cookie_secure = std::env::var("COOKIE_SECURE")
            .ok()
            .and_then(|v| v.parse::<bool>().ok())
            .unwrap_or_else(|| base_url.starts_with("https://"));

        let database_url = env_or("DATABASE_URL", "sqlite://./data/blog.db?mode=rwc");
        let upload_dir = PathBuf::from(env_or("UPLOAD_DIR", "./data/uploads"));

        let github_client_id = env_or("GITHUB_CLIENT_ID", "");
        let github_client_secret = env_or("GITHUB_CLIENT_SECRET", "");
        let owner_github_id = std::env::var("OWNER_GITHUB_ID")
            .ok()
            .and_then(|v| v.trim().parse::<i64>().ok())
            .unwrap_or(0);
        let owner_github_login = env_or("OWNER_GITHUB_LOGIN", "");
        let session_ttl_days = std::env::var("SESSION_TTL_DAYS")
            .ok()
            .and_then(|v| v.trim().parse::<i64>().ok())
            .filter(|&d| d > 0 && d <= 365)
            .unwrap_or(30);

        let github_heatmap_token = std::env::var("GITHUB_HEATMAP_TOKEN")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let giscus = GiscusConfig {
            repo: env_or("GISCUS_REPO", ""),
            repo_id: env_or("GISCUS_REPO_ID", ""),
            category: env_or("GISCUS_CATEGORY", "Announcements"),
            category_id: env_or("GISCUS_CATEGORY_ID", ""),
        };

        Self {
            bind_addr,
            base_url,
            cookie_secure,
            database_url,
            upload_dir,
            github_client_id,
            github_client_secret,
            owner_github_id,
            owner_github_login,
            session_ttl_days,
            github_heatmap_token,
            giscus,
        }
    }

    pub fn oauth_configured(&self) -> bool {
        !self.github_client_id.is_empty()
            && !self.github_client_secret.is_empty()
            && self.owner_github_id > 0
    }
}

fn env_or(key: &str, default: &str) -> String {
    std::env::var(key)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| default.to_string())
}
