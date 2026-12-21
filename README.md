# Snowlit

A snow-lit, liquid-glass personal blog engine compiled into a **single Rust binary** (**Axum 0.8 + Askama 0.12 + SQLite WAL/FTS5**).

Everything personal — site name, handle, tagline, bio, rotating mottos, open-source projects, tech stack layers, About page, and friend links — is stored in SQLite and editable live from `/studio/site` with zero redeploys.

## Features

- **Pre-rendered Markdown at write time**: Server-side `pulldown-cmark` + `syntect` syntax highlighting, automatic TOC extraction, reading-time estimation, and `ammonia` XSS sanitization for sub-millisecond reads.
- **Owner-only GitHub OAuth + persistent SQLite sessions**: Verifies an immutable numeric `OWNER_GITHUB_ID`, stores only SHA-256 session token hashes on disk (survives restarts), and protects every write endpoint with `OwnerSession` + `X-CSRF-Token` + `Origin` checks.
- **Lazy conditional owner UI**: Visitors never download admin scripts or see edit buttons; `/static/js/owner-ui.js` is dynamically imported only after `GET /api/auth/me` verifies an active owner session.
- **Writing Studio (`/studio`)**: Split-pane Markdown editor with live server-side Rust preview, draft/instant-publish workflow, and drag-and-drop / clipboard image uploads (auto-resized, re-encoded to strip EXIF, and deduplicated by SHA-256).
- **Editable Site Settings (`/studio/site`)**: Manage your profile card, tagline, typewriter mottos, open-source repository list, layered tech stack inspector, Markdown About page, and friend links directly in the browser.
- **Built-in Linux-style Terminal (`Alt+L` / `⌥+L`)**: Strictly `textContent`-based (XSS-safe) command palette with `ls [-l] [tech|essay]`, `cat <slug>`, `cd`/`open <slug|about|rss>`, `grep <keyword>`, `tags`, `tree`, `pwd`, `whoami`, `history`, `date`, `uname [-a]`, `neofetch`, `echo`, `clear`, `exit`, plus `Tab` completion and hidden owner commands (`/login`, `/logout`, `vim`, `edit`, `touch`, `new`). Extensible via `window.SnowlitTerminal.registerCommand(...)`.
- **Full-Text Search & RSS**: Instant `⌘K` / `Ctrl+K` command palette powered by SQLite FTS5 (`/api/search`), and an auto-generated RSS 2.0 feed at `/feed.xml`.
- **GitHub Contribution Heatmap**: Fetches real GitHub contributions (via GraphQL with an optional token, or public profile fallback) and caches them in SQLite.
- **Giscus Comments**: Optional GitHub Discussions integration with a self-hosted liquid-glass theme served at `/styles/giscus-snow.css` (with CORS headers for `https://giscus.app`).
- **Responsive Hero Image Pipeline**: `scripts/build_hero_images.sh` turns a lossless artwork file into multi-width AVIF/WebP variants plus a ~1 KB blurred LQIP placeholder.

## Quick Start

### Prerequisites

- Rust 1.85+ (`cargo`)
- Node.js 18+ (only needed to rebuild Tailwind CSS when editing templates or CSS)

### Local Run

```bash
git clone https://github.com/<your-org>/Snowlit.git
cd Snowlit

# 1. Configure environment variables
cp .env.example .env
# Edit .env with your GitHub OAuth credentials and OWNER_GITHUB_ID

# 2. (Optional) Replace the default hero image (static/img/hero.jpg)
chmod +x scripts/build_hero_images.sh
./scripts/build_hero_images.sh /path/to/your-lossless-hero.png

# 3. Build Tailwind CSS (if you modified templates or assets/css/input.css)
npx --yes tailwindcss@3.4.17 -i ./assets/css/input.css -o ./static/css/app.css --minify

# 4. Compile and start Snowlit
cargo run --release
```

Visit `http://localhost:3000`. Press `Alt+L` (or `⌥+L` on macOS) and run `/login` to authenticate with GitHub, then customize your site in `/studio/site` and publish your first post in `/studio`.

## GitHub OAuth Setup

1. Go to **GitHub Settings → Developer settings → OAuth Apps → New OAuth App**.
2. Set **Homepage URL** to your `BASE_URL` (e.g., `https://blog.example.com` or `http://localhost:3000`).
3. Set **Authorization callback URL** to:
   ```text
   ${BASE_URL}/auth/github/callback
   ```
4. Copy the **Client ID** and **Client Secret** into `.env`.
5. Look up your immutable numeric GitHub user ID:
   ```bash
   curl -s https://api.github.com/users/<your-github-login> | grep '"id":'
   ```
   Set `OWNER_GITHUB_ID` to that integer. Only this GitHub account can sign in as owner.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `BIND_ADDR` | `0.0.0.0:3000` | Socket address to listen on. |
| `BASE_URL` | `http://localhost:3000` | Public origin without trailing slash (used for OAuth callback, CSRF `Origin` check, RSS links, and Giscus CSS URL). |
| `COOKIE_SECURE` | `true` if `BASE_URL` is `https://` | Set the `Secure` attribute on session and OAuth cookies. |
| `DATABASE_URL` | `sqlite://./data/blog.db?mode=rwc` | SQLite connection URL (WAL mode + FTS5 enabled automatically). |
| `UPLOAD_DIR` | `./data/uploads` | Directory for images uploaded through the studio. |
| `GITHUB_CLIENT_ID` | *(empty)* | GitHub OAuth App Client ID. |
| `GITHUB_CLIENT_SECRET` | *(empty)* | GitHub OAuth App Client Secret. |
| `OWNER_GITHUB_ID` | `0` | Numeric GitHub user ID allowed to authenticate as owner. |
| `OWNER_GITHUB_LOGIN` | *(empty)* | GitHub username for the homepage contribution heatmap (leave empty to hide the heatmap card). |
| `SESSION_TTL_DAYS` | `30` | Persistent session lifetime in days (`1`–`365`). |
| `GITHUB_HEATMAP_TOKEN` | *(empty)* | Optional GitHub PAT (`read:user`) for GraphQL heatmap fetching. |
| `GISCUS_REPO` | *(empty)* | GitHub repository (`owner/repo`) for Giscus comments. |
| `GISCUS_REPO_ID` | *(empty)* | Giscus repository ID from [giscus.app](https://giscus.app). |
| `GISCUS_CATEGORY` | `Announcements` | GitHub Discussions category name. |
| `GISCUS_CATEGORY_ID` | *(empty)* | Giscus category ID. |
| `RUST_LOG` | `snowlit=info,tower_http=info` | Tracing filter specification. |

## Docker Deployment

```bash
docker build -t snowlit .

docker run -d --name snowlit \
  --restart unless-stopped \
  -p 127.0.0.1:3000:3000 \
  -v "$(pwd)/data:/app/data" \
  --env-file .env \
  snowlit
```

### Reverse Proxy (Caddy)

Place Caddy in front of Snowlit for automatic HTTPS:

```caddyfile
blog.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

Make sure `BASE_URL=https://blog.example.com` and `COOKIE_SECURE=true` are set in `.env`, and update your GitHub OAuth App callback URL to `https://blog.example.com/auth/github/callback`.

## Keyboard Shortcuts

| Shortcut | Scope | Action |
| --- | --- | --- |
| `⌘K` / `Ctrl+K` | Global | Open / close FTS5 search modal |
| `Alt+L` / `⌥+L` | Global | Toggle built-in Linux terminal |
| `Tab` | Terminal | Autocomplete commands, post slugs, and pages |
| `Ctrl+L` | Terminal | Clear terminal screen |
| `⌘S` / `Ctrl+S` | Studio / Site Settings | Save draft or save site settings |
| `⌘L` / `Ctrl+L` | Studio textareas | Select current line (repeat to extend) |

## License

[MIT](LICENSE)
