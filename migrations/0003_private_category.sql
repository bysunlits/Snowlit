-- Allow 'private' (owner-only) category alongside 'tech' and 'essay'

DROP TRIGGER IF EXISTS posts_ai;
DROP TRIGGER IF EXISTS posts_ad;
DROP TRIGGER IF EXISTS posts_au;

CREATE TABLE posts_new (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    slug            TEXT NOT NULL UNIQUE,
    title           TEXT NOT NULL,
    summary         TEXT NOT NULL DEFAULT '',
    category        TEXT NOT NULL CHECK (category IN ('tech', 'essay', 'private')),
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

INSERT INTO posts_new SELECT * FROM posts;
DROP TABLE posts;
ALTER TABLE posts_new RENAME TO posts;

CREATE INDEX IF NOT EXISTS idx_posts_status_pub ON posts(status, is_pinned DESC, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_category ON posts(category);

CREATE TRIGGER posts_ai AFTER INSERT ON posts BEGIN
    INSERT INTO posts_fts(rowid, title, summary, tags_json, content_md)
    VALUES (new.id, new.title, new.summary, new.tags_json, new.content_md);
END;

CREATE TRIGGER posts_ad AFTER DELETE ON posts BEGIN
    INSERT INTO posts_fts(posts_fts, rowid, title, summary, tags_json, content_md)
    VALUES ('delete', old.id, old.title, old.summary, old.tags_json, old.content_md);
END;

CREATE TRIGGER posts_au AFTER UPDATE ON posts BEGIN
    INSERT INTO posts_fts(posts_fts, rowid, title, summary, tags_json, content_md)
    VALUES ('delete', old.id, old.title, old.summary, old.tags_json, old.content_md);
    INSERT INTO posts_fts(rowid, title, summary, tags_json, content_md)
    VALUES (new.id, new.title, new.summary, new.tags_json, new.content_md);
END;

INSERT INTO posts_fts(posts_fts) VALUES('rebuild');
