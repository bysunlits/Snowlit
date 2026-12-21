use std::sync::Arc;

use sqlx::SqlitePool;

use crate::{config::AppConfig, models::HeroAssets};

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<AppConfig>,
    pub db: SqlitePool,
    pub http: reqwest::Client,
    pub hero: Arc<HeroAssets>,
}
