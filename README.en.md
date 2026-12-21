# Snowlit

[简体中文](README.md) | English

A snow-lit, liquid-glass personal blog engine compiled into a **single Rust binary** (**Axum 0.8 + Askama 0.12 + SQLite WAL/FTS5**).

Everything personal — site name, handle, tagline, bio, rotating mottos, open-source projects, tech stack layers, About page, and friend links — is stored in SQLite and editable live from `/studio/site` with zero redeploys.

## Preview

### Hero

![Snowlit homepage hero](docs/preview-hero.webp)

### Bento & Writing Stream

![Snowlit scrolled content view](docs/preview-content.webp)

## Features

- **Pre-rendered Markdown at write time**: Server-side `pulldown-cmark` + `syntect` syntax highlighting, automatic TOC extraction, reading-time estimation, and `ammonia` XSS sanitization for sub-millisecond reads.
- **Owner-only GitHub OAuth + persistent SQLite sessions**: Verifies an immutable numeric `OWNER_GITHUB_ID`, stores only SHA-256 session token hashes on disk (survives restarts), and protects every write endpoint with `OwnerSession` + `X-CSRF-Token` + `Origin` checks.
- **Lazy conditional owner UI**: Visitors never download admin scripts or see edit buttons; `/static/js/owner-ui.js` is dynamically imported only after `GET /api/auth/me` verifies an active owner session.
- **Writing Studio (`/studio`)**: Split-pane Markdown editor with live server-side Rust preview, draft/instant-publish workflow, and drag-and-drop / clipboard image uploads (auto-resized, re-encoded to strip EXIF, and deduplicated by SHA-256).
- **Editable Site Settings (`/studio/site`)**: Manage your profile card, tagline, typewriter mottos, open-source repository list, layered tech stack inspector, Markdown About page, and friend links directly in the browser.
- **Built-in Linux-style Terminal (`Alt+L` / `⌥+L` or bottom-right button)**: Strictly `textContent`-based (XSS-safe) command palette with `ls [-l] [tech|essay]`, `cat <slug>`, `cd`/`open <slug|about|rss>`, `grep <keyword>`, `tags`, `tree`, `pwd`, `whoami`, `history`, `date`, `uname [-a]`, `neofetch`, `echo`, `clear`, `exit`, plus `Tab` completion and hidden owner commands (`/login`, `/logout`, `vim`, `edit`, `touch`, `new`). Extensible via `window.SnowlitTerminal.registerCommand(...)`.
- **Full-Text Search & RSS**: Instant `⌘K` / `Ctrl+K` command palette powered by SQLite FTS5 (`/api/search`), and an auto-generated RSS 2.0 feed at `/feed.xml`.
- **GitHub Contribution Heatmap**: Fetches real GitHub contributions (via GraphQL with an optional token, or public profile fallback) and caches them in SQLite every 6 hours.
- **Giscus Comments**: Optional GitHub Discussions integration with a self-hosted liquid-glass theme served at `/styles/giscus-snow.css` (with CORS headers for `https://giscus.app`).
- **Responsive Hero Image Pipeline**: `scripts/build_hero_images.sh` turns a lossless artwork file into multi-width AVIF/WebP variants plus a ~1 KB blurred LQIP placeholder.

## Quick Start (Local Run)

### Prerequisites

- **Rust 1.85+** (`cargo`)
- **Node.js 18+** (only needed to rebuild Tailwind CSS when editing templates or CSS)

### Local Run

```bash
git clone https://github.com/bysunlits/Snowlit.git
cd Snowlit

# 1. Configure environment variables
cp .env.example .env
# Edit .env with your GitHub OAuth credentials and OWNER_GITHUB_ID

# 2. (Optional) Replace the default hero image (static/img/hero.jpg)
chmod +x scripts/build_hero_images.sh
./scripts/build_hero_images.sh /path/to/your-lossless-hero.png
# (Optional) Drop a custom site icon at static/img/site-icon.png (or .svg / .webp) to override the default snowflake icon

# 3. (Optional) Rebuild Tailwind CSS if you modified templates/ or assets/css/input.css
npx --yes tailwindcss@3.4.17 -i ./assets/css/input.css -o ./static/css/app.css --minify

# 4. Compile and start Snowlit
cargo run --release
```

Visit `http://localhost:3000`:

1. Press `Alt+L` (or `⌥+L` on macOS) and run `/login` to authenticate as owner via GitHub OAuth.
2. Open `/studio/site` to customize your profile, mottos, open-source projects, tech stack, About page, and friend links.
3. Open `/studio` (or run `new` in the terminal) to publish your first post.

> **Note**: On first boot, Snowlit automatically creates the SQLite database at `DATABASE_URL`, runs all migrations, and seeds placeholder site settings.

## Integrations & Setup Guides

### 1. GitHub OAuth (Owner Login, Required)

Only the GitHub account matching `OWNER_GITHUB_ID` can sign in:

1. Go to **GitHub → Settings → Developer settings → OAuth Apps → New OAuth App** ([Developer Settings](https://github.com/settings/developers)).
2. Fill in:
   - **Homepage URL**: your `BASE_URL` (e.g., `https://blog.example.com` or `http://localhost:3000`, **no trailing slash**)
   - **Authorization callback URL**:
     ```text
     ${BASE_URL}/auth/github/callback
     ```
3. Copy the **Client ID** and generated **Client Secret** into `.env` (`GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`).
4. Look up your immutable numeric GitHub user ID:
   ```bash
   curl -s https://api.github.com/users/<your-github-login> | grep '"id":'
   ```
   (Or visit `https://api.github.com/users/<your-github-login>` in your browser.) Set `OWNER_GITHUB_ID` to that integer.

### 2. Giscus Comments (Optional)

Snowlit natively integrates [Giscus](https://giscus.app) (backed by GitHub Discussions) with a matching liquid-glass theme served at `/styles/giscus-snow.css`.

#### Step 1: Prepare a GitHub Repository

1. Choose or create a **public** GitHub repository to host comment threads (either your blog repo or a dedicated repo such as `yourname/blog-comments`).
2. In that repo's **Settings → General → Features**, enable **Discussions**.
3. Install the [giscus GitHub App](https://github.com/apps/giscus) on that repository.

#### Step 2: Obtain Giscus IDs

1. Open [https://giscus.app](https://giscus.app) and enter `owner/repo` under **Repository** until all checks turn green.
2. **Page ↔️ Discussions Mapping**: Snowlit uses `pathname` mapping (`/posts/<slug>`), matching Giscus's default.
3. **Discussion Category**: **`Announcements`** is recommended so only maintainers and giscus can create new threads.
4. Copy the four values from the generated `<script>` snippet into `.env`:

```env
GISCUS_REPO=yourname/blog-comments
GISCUS_REPO_ID=R_kgDOxxxxxxxx
GISCUS_CATEGORY=Announcements
GISCUS_CATEGORY_ID=DIC_kwDOxxxxxxxx
```

#### Step 3: Custom Liquid-Glass Theme & HTTPS Notes

- Comments activate automatically once `GISCUS_REPO`, `GISCUS_REPO_ID`, and `GISCUS_CATEGORY_ID` are all set.
- Snowlit sets `data-theme="${BASE_URL}/styles/giscus-snow.css"` and serves `/styles/giscus-snow.css` with `Access-Control-Allow-Origin: https://giscus.app`.
- **Important**: Because Giscus runs inside an `https://giscus.app` iframe, browsers require custom theme CSS URLs to be served over **public HTTPS**. On local `http://localhost:3000`, the custom theme may fall back to the default Giscus theme until deployed behind HTTPS with `BASE_URL=https://blog.example.com`.
- If you run Nginx, Caddy, or a CDN in front of Snowlit, ensure the `Access-Control-Allow-Origin: https://giscus.app` header on `/styles/giscus-snow.css` is preserved.
- **Disabling comments**: Leave `GISCUS_REPO_ID` or `GISCUS_CATEGORY_ID` empty.

### 3. GitHub Contribution Heatmap (Optional)

- Set `OWNER_GITHUB_LOGIN=<your-github-login>` in `.env` to render the annual contribution heatmap on the homepage (refreshed every 6 hours and cached in SQLite; leave blank to hide the card).
- Optionally provide a GitHub Personal Access Token (`read:user` scope) in `GITHUB_HEATMAP_TOKEN` to fetch via GraphQL API (more reliable and includes private contributions if enabled on your GitHub profile).

### 4. Custom Hero Image (Optional)

- Replace `static/img/hero.jpg` directly, or run `./scripts/build_hero_images.sh /path/to/your-lossless-hero.png` (requires Node `sharp` or `ffmpeg` with `libaom-av1`/`libwebp`) to generate `1280`/`1920`/`2560` AVIF & WebP variants plus `hero-lqip.txt`.
- Snowlit auto-detects these files on startup and preloads the best supported format.

## Configuration Reference

| Variable | Default | Required | Description |
| --- | --- | --- | --- |
| `BIND_ADDR` | `0.0.0.0:3000` | No | Socket address to listen on. |
| `BASE_URL` | `http://localhost:3000` | Prod | Public origin without trailing slash (used for OAuth callback, CSRF `Origin` check, RSS links, and Giscus CSS URL). |
| `COOKIE_SECURE` | `true` if `BASE_URL` is `https://` | No | Set the `Secure` attribute on session and OAuth cookies. Leave commented out in `.env` to follow `BASE_URL` automatically. |
| `DATABASE_URL` | `sqlite://./data/blog.db?mode=rwc` | No | SQLite connection URL (WAL mode + FTS5 enabled automatically). |
| `UPLOAD_DIR` | `./data/uploads` | No | Directory for studio image uploads (max 12 MB per image). |
| `GITHUB_CLIENT_ID` | *(empty)* | For login | GitHub OAuth App Client ID. |
| `GITHUB_CLIENT_SECRET` | *(empty)* | For login | GitHub OAuth App Client Secret. |
| `OWNER_GITHUB_ID` | `0` | For login | Immutable numeric GitHub user ID allowed to sign in as owner. |
| `OWNER_GITHUB_LOGIN` | *(empty)* | No | GitHub username for the homepage contribution heatmap (leave blank to hide the card). |
| `SESSION_TTL_DAYS` | `30` | No | Persistent session lifetime in days (`1`–`365`). |
| `GITHUB_HEATMAP_TOKEN` | *(empty)* | No | Optional GitHub PAT (`read:user`) for GraphQL heatmap fetching. |
| `GISCUS_REPO` | *(empty)* | For comments | Public GitHub repository (`owner/repo`) for Giscus comments. |
| `GISCUS_REPO_ID` | *(empty)* | For comments | Giscus `data-repo-id` from [giscus.app](https://giscus.app). |
| `GISCUS_CATEGORY` | `Announcements` | No | GitHub Discussions category name. |
| `GISCUS_CATEGORY_ID` | *(empty)* | For comments | Giscus `data-category-id` from [giscus.app](https://giscus.app). |
| `RUST_LOG` | `snowlit=info,tower_http=info` | No | Tracing filter specification. |

## Production Deployment

### Option 1: Docker / Docker Compose (Recommended)

#### Using `docker run`

```bash
docker build -t snowlit .
mkdir -p data

docker run -d --name snowlit \
  --restart unless-stopped \
  -p 127.0.0.1:3000:3000 \
  -v "$(pwd)/data:/app/data" \
  --env-file .env \
  snowlit
```

#### Using `docker-compose.yml`

```yaml
services:
  snowlit:
    build: .
    container_name: snowlit
    restart: unless-stopped
    ports:
      - "127.0.0.1:3000:3000"
    env_file:
      - .env
    volumes:
      - ./data:/app/data
      # Uncomment to override hero images without rebuilding the image:
      # - ./static/img:/app/static/img:ro
```

> **Persistence tip**: Make sure `DATABASE_URL` and `UPLOAD_DIR` resolve inside `/app/data` (either `/app/data/...` or relative `./data/...`, since `WORKDIR` is `/app`) so posts, sessions, and uploads persist on the host volume.

### Option 2: Single Binary + `systemd`

```bash
cargo build --release
sudo mkdir -p /opt/snowlit/data
sudo cp target/release/snowlit /opt/snowlit/
sudo cp -r static /opt/snowlit/
sudo cp .env /opt/snowlit/.env
```

Create `/etc/systemd/system/snowlit.service`:

```ini
[Unit]
Description=Snowlit Personal Blog
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/snowlit
ExecStart=/opt/snowlit/snowlit
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
```

Enable and start:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now snowlit
sudo journalctl -u snowlit -f
```

### Reverse Proxy & HTTPS

#### Caddy (Automatic HTTPS)

```caddyfile
blog.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

#### Nginx

```nginx
server {
    listen 80;
    server_name blog.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name blog.example.com;

    ssl_certificate     /path/to/fullchain.pem;
    ssl_certificate_key /path/to/privkey.pem;

    # Match the backend's 14 MB multipart limit (12 MB max per image)
    client_max_body_size 20M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

> **Production checklist**:
> 1. Set `BASE_URL=https://blog.example.com` (no trailing slash) and ensure `COOKIE_SECURE` is not hardcoded to `false`.
> 2. Update the GitHub OAuth App callback URL to `https://blog.example.com/auth/github/callback`.
> 3. Back up `./data/blog.db` and `./data/uploads/` regularly (for live SQLite backups, use `sqlite3 data/blog.db ".backup 'blog-backup.db'"`).

## Troubleshooting

- **OAuth fails with `state_mismatch` or write API returns `CSRF Origin` error**:
  - Verify `BASE_URL` matches the exact scheme, hostname, and port in your browser address bar, with no trailing slash.
  - Ensure `COOKIE_SECURE` is not mismatched (`true` on HTTPS, `false` on local HTTP).
- **Giscus shows an error or cannot create discussions**:
  - Confirm the target repository is **Public**, has **Discussions** enabled, and has the [giscus GitHub App](https://github.com/apps/giscus) installed.
- **Giscus custom liquid-glass theme does not apply**:
  - Ensure the blog is served over public **HTTPS** with `BASE_URL=https://...`, and that `https://your-domain/styles/giscus-snow.css` returns `Access-Control-Allow-Origin: https://giscus.app`.
- **Image upload returns `413 Request Entity Too Large`**:
  - Increase `client_max_body_size` in Nginx (Snowlit accepts up to 12 MB per image / 14 MB request body).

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
