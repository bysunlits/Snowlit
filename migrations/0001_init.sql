-- Snowlit — Initial SQLite Schema (WAL + FTS5 + Persistent Sessions)

CREATE TABLE IF NOT EXISTS posts (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    slug            TEXT NOT NULL UNIQUE,
    title           TEXT NOT NULL,
    summary         TEXT NOT NULL DEFAULT '',
    category        TEXT NOT NULL CHECK (category IN ('tech', 'essay')),
    tags_json       TEXT NOT NULL DEFAULT '[]',
    weather         TEXT NOT NULL DEFAULT '',
    pull_quote      TEXT NOT NULL DEFAULT '',
    code_preview    TEXT NOT NULL DEFAULT '',
    content_md      TEXT NOT NULL,
    content_html    TEXT NOT NULL,
    toc_json        TEXT NOT NULL DEFAULT '[]',
    reading_minutes INTEGER NOT NULL DEFAULT 1,
    is_pinned       INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL CHECK (status IN ('draft', 'published')),
    resonance_count INTEGER NOT NULL DEFAULT 0,
    published_at    TEXT NOT NULL DEFAULT '',
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_posts_status_pub ON posts(status, is_pinned DESC, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_category ON posts(category);

-- FTS5 Full-Text Search virtual table synchronized with posts
CREATE VIRTUAL TABLE IF NOT EXISTS posts_fts USING fts5(
    title,
    summary,
    tags_json,
    content_md,
    content='posts',
    content_rowid='id'
);

CREATE TRIGGER IF NOT EXISTS posts_ai AFTER INSERT ON posts BEGIN
    INSERT INTO posts_fts(rowid, title, summary, tags_json, content_md)
    VALUES (new.id, new.title, new.summary, new.tags_json, new.content_md);
END;

CREATE TRIGGER IF NOT EXISTS posts_ad AFTER DELETE ON posts BEGIN
    INSERT INTO posts_fts(posts_fts, rowid, title, summary, tags_json, content_md)
    VALUES ('delete', old.id, old.title, old.summary, old.tags_json, old.content_md);
END;

CREATE TRIGGER IF NOT EXISTS posts_au AFTER UPDATE ON posts BEGIN
    INSERT INTO posts_fts(posts_fts, rowid, title, summary, tags_json, content_md)
    VALUES ('delete', old.id, old.title, old.summary, old.tags_json, old.content_md);
    INSERT INTO posts_fts(rowid, title, summary, tags_json, content_md)
    VALUES (new.id, new.title, new.summary, new.tags_json, new.content_md);
END;

-- Persistent Owner Sessions written to disk (only stores SHA-256 hash of session token)
CREATE TABLE IF NOT EXISTS sessions (
    token_hash   TEXT PRIMARY KEY,
    github_id    INTEGER NOT NULL,
    github_login TEXT NOT NULL,
    csrf_token   TEXT NOT NULL,
    user_agent   TEXT NOT NULL DEFAULT '',
    created_at   INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    expires_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

-- Short-lived OAuth state store (CSRF protection for GitHub OAuth flow)
CREATE TABLE IF NOT EXISTS oauth_states (
    state_hash TEXT PRIMARY KEY,
    next_path  TEXT NOT NULL DEFAULT '/',
    expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_oauth_states_expires ON oauth_states(expires_at);

-- Uploaded Media Library (deduplicated by SHA-256)
CREATE TABLE IF NOT EXISTS media (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    sha256       TEXT NOT NULL UNIQUE,
    orig_name    TEXT NOT NULL,
    mime_type    TEXT NOT NULL,
    size_bytes   INTEGER NOT NULL,
    storage_path TEXT NOT NULL,
    created_at   TEXT NOT NULL
);

-- Key-Value Cache (GitHub contribution heatmap, repo stats, etc.)
CREATE TABLE IF NOT EXISTS kv_cache (
    key        TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
