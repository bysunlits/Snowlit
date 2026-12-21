use std::collections::HashMap;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::SqlitePool;

use crate::config::AppConfig;

const HEATMAP_CACHE_KEY: &str = "github_heatmap_v2";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HeatmapDay {
    pub date: String,
    pub count: i64,
    pub level: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HeatmapPayload {
    pub login: String,
    pub source: String,
    pub total_contributions: i64,
    pub days: Vec<HeatmapDay>,
}

pub async fn get_cached_heatmap(db: &SqlitePool) -> Option<HeatmapPayload> {
    let row = sqlx::query_as::<_, (String,)>("SELECT value_json FROM kv_cache WHERE key = ?")
        .bind(HEATMAP_CACHE_KEY)
        .fetch_optional(db)
        .await
        .ok()??;

    serde_json::from_str::<HeatmapPayload>(&row.0).ok()
}

pub async fn refresh_github_heatmap(
    db: &SqlitePool,
    http: &reqwest::Client,
    config: &AppConfig,
) -> anyhow::Result<HeatmapPayload> {
    if config.owner_github_login.trim().is_empty() {
        anyhow::bail!("OWNER_GITHUB_LOGIN is not configured");
    }
    let payload = if let Some(token) = config.github_heatmap_token.as_deref() {
        match fetch_via_graphql(http, &config.owner_github_login, token).await {
            Ok(p) => p,
            Err(e) => {
                tracing::warn!(error = ?e, "GitHub GraphQL failed, falling back to public contributions page");
                fetch_via_public_contributions(http, &config.owner_github_login).await?
            }
        }
    } else {
        fetch_via_public_contributions(http, &config.owner_github_login).await?
    };

    let json_str = serde_json::to_string(&payload)?;
    let now = Utc::now().timestamp();
    sqlx::query(
        "INSERT INTO kv_cache (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
    )
    .bind(HEATMAP_CACHE_KEY)
    .bind(&json_str)
    .bind(now)
    .execute(db)
    .await?;

    tracing::info!(
        login = %payload.login,
        source = %payload.source,
        total_contributions = payload.total_contributions,
        days = payload.days.len(),
        "Refreshed real GitHub contribution heatmap cache"
    );
    Ok(payload)
}

async fn fetch_via_graphql(
    http: &reqwest::Client,
    login: &str,
    token: &str,
) -> anyhow::Result<HeatmapPayload> {
    let query = r#"
      query($login: String!) {
        user(login: $login) {
          contributionsCollection {
            contributionCalendar {
              totalContributions
              weeks {
                contributionDays {
                  date
                  contributionCount
                }
              }
            }
          }
        }
      }
    "#;

    let resp = http
        .post("https://api.github.com/graphql")
        .header("User-Agent", "snowlit/0.1")
        .bearer_auth(token)
        .json(&json!({
            "query": query,
            "variables": { "login": login }
        }))
        .send()
        .await?;

    if !resp.status().is_success() {
        anyhow::bail!("GitHub GraphQL returned status {}", resp.status());
    }

    let body: serde_json::Value = resp.json().await?;
    let cal = &body["data"]["user"]["contributionsCollection"]["contributionCalendar"];
    let total = cal["totalContributions"].as_i64().unwrap_or(0);
    let mut days = Vec::with_capacity(371);

    if let Some(weeks) = cal["weeks"].as_array() {
        for w in weeks {
            if let Some(cdays) = w["contributionDays"].as_array() {
                for d in cdays {
                    let date = d["date"].as_str().unwrap_or("").to_string();
                    let count = d["contributionCount"].as_i64().unwrap_or(0);
                    let level = match count {
                        0 => 0,
                        1..=3 => 1,
                        4..=7 => 2,
                        8..=12 => 3,
                        _ => 4,
                    };
                    if !date.is_empty() {
                        days.push(HeatmapDay { date, count, level });
                    }
                }
            }
        }
    }

    if days.is_empty() {
        anyhow::bail!("Empty GraphQL contribution calendar");
    }

    days.sort_by(|a, b| a.date.cmp(&b.date));
    Ok(HeatmapPayload {
        login: login.to_string(),
        source: "github_graphql".into(),
        total_contributions: total,
        days,
    })
}

async fn fetch_via_public_contributions(
    http: &reqwest::Client,
    login: &str,
) -> anyhow::Result<HeatmapPayload> {
    let url = format!("https://github.com/users/{}/contributions", login);
    let resp = http
        .get(&url)
        .header("User-Agent", "snowlit/0.1")
        .header("Accept", "text/html")
        .send()
        .await?;

    if !resp.status().is_success() {
        anyhow::bail!("GitHub public contributions returned status {}", resp.status());
    }

    let html = resp.text().await?;
    parse_public_contributions_html(login, &html)
}

fn parse_public_contributions_html(login: &str, html: &str) -> anyhow::Result<HeatmapPayload> {
    // 1. Parse <tool-tip ... for="contribution-day-component-...">N contributions on ...</tool-tip>
    let mut counts_by_id: HashMap<String, i64> = HashMap::new();
    let mut cursor = 0;
    while let Some(rel_start) = html[cursor..].find("<tool-tip") {
        let tag_start = cursor + rel_start;
        let Some(rel_tag_end) = html[tag_start..].find('>') else {
            break;
        };
        let open_tag = &html[tag_start..tag_start + rel_tag_end];
        let content_start = tag_start + rel_tag_end + 1;
        let Some(rel_close) = html[content_start..].find("</tool-tip>") else {
            break;
        };
        let inner = html[content_start..content_start + rel_close].trim();

        if let Some(target_id) = extract_attr(open_tag, "for") {
            let count = parse_tooltip_count(inner);
            counts_by_id.insert(target_id.to_string(), count);
        }
        cursor = content_start + rel_close + "</tool-tip>".len();
    }

    // 2. Parse <td ... data-date="YYYY-MM-DD" id="contribution-day-component-..." data-level="0..4" ...>
    let mut days: Vec<HeatmapDay> = Vec::with_capacity(371);
    cursor = 0;
    while let Some(rel_start) = html[cursor..].find("<td ") {
        let tag_start = cursor + rel_start;
        let Some(rel_end) = html[tag_start..].find('>') else {
            break;
        };
        let tag = &html[tag_start..tag_start + rel_end];
        if let (Some(date), Some(level_str)) = (
            extract_attr(tag, "data-date"),
            extract_attr(tag, "data-level"),
        ) {
            let level = level_str.parse::<u8>().unwrap_or(0).min(4);
            let count = extract_attr(tag, "id")
                .and_then(|id| counts_by_id.get(id).copied())
                .unwrap_or_else(|| if level == 0 { 0 } else { level as i64 });
            days.push(HeatmapDay {
                date: date.to_string(),
                count,
                level,
            });
        }
        cursor = tag_start + rel_end + 1;
    }

    if days.is_empty() {
        anyhow::bail!("No contribution cells parsed from GitHub HTML");
    }

    // GitHub HTML table is row-major (Sun..Sat rows); sort chronologically for column-major CSS grid!
    days.sort_by(|a, b| a.date.cmp(&b.date));

    let total_contributions: i64 = days.iter().map(|d| d.count).sum();
    Ok(HeatmapPayload {
        login: login.to_string(),
        source: "github_public".into(),
        total_contributions,
        days,
    })
}

fn extract_attr<'a>(tag: &'a str, attr_name: &str) -> Option<&'a str> {
    let needle = format!("{}=\"", attr_name);
    let idx = tag.find(&needle)?;
    let val_start = idx + needle.len();
    let val_end = tag[val_start..].find('"')?;
    Some(&tag[val_start..val_start + val_end])
}

fn parse_tooltip_count(text: &str) -> i64 {
    let first = text.split_whitespace().next().unwrap_or("");
    if first.eq_ignore_ascii_case("no") {
        return 0;
    }
    first.replace(',', "").parse::<i64>().unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_public_contributions_html() {
        let sample = r#"
          <td tabindex="0" data-date="2026-12-12" id="contribution-day-component-6-50" data-level="2" class="ContributionCalendar-day"></td>
          <td tabindex="0" data-date="2026-12-11" id="contribution-day-component-5-50" data-level="0" class="ContributionCalendar-day"></td>
          <tool-tip for="contribution-day-component-6-50">5 contributions on December 12th.</tool-tip>
          <tool-tip for="contribution-day-component-5-50">No contributions on December 11th.</tool-tip>
        "#;
        let parsed = parse_public_contributions_html("octocat", sample).unwrap();
        assert_eq!(parsed.days.len(), 2);
        assert_eq!(parsed.days[0].date, "2026-12-11");
        assert_eq!(parsed.days[0].count, 0);
        assert_eq!(parsed.days[1].date, "2026-12-12");
        assert_eq!(parsed.days[1].count, 5);
        assert_eq!(parsed.total_contributions, 5);
    }
}
