# Snowlit

简体中文 | [English](README.en.md)

一个编译为**单一 Rust 二进制文件**的「雪后初晴」液态玻璃风格个人博客引擎（**Axum 0.8 + Askama 0.12 + SQLite WAL/FTS5**）。

所有个性化内容——站点名称、副名/ID、副标题、个人简介、打字机轮播格言、开源项目、分层技术栈、关于页面以及友链——均存储在 SQLite 中，可在 `/studio/site` 在线编辑并即时生效，无需重新编译或重新部署。

## 效果预览

### 首页首屏（Hero）

![Snowlit 首页首屏](docs/preview-hero.webp)

### 下滑内容区（Bento 卡片 & 文章流）

![Snowlit 下滑内容区](docs/preview-content.webp)

## 核心特性

- **写入时预渲染 Markdown**：服务端使用 `pulldown-cmark` + `syntect` 语法高亮、自动提取文章目录（TOC）与阅读时长，并经 `ammonia` 进行 XSS 清洗，实现亚毫秒级 SSR 读取。
- **仅限站长的 GitHub OAuth + 持久化 SQLite 会话**：校验不可变的数字型 `OWNER_GITHUB_ID`，磁盘仅存储会话令牌的 SHA-256 哈希（重启不掉登录），所有写入接口均强制校验 `OwnerSession` + `X-CSRF-Token` + `Origin`。
- **按需懒加载站长 UI**：访客不会下载任何后台脚本，也看不到任何编辑按钮；仅在 `GET /api/auth/me` 验证站长会话有效后，才动态导入 `/static/js/owner-ui.js`。
- **分屏写作台（`/studio`）**：双栏 Markdown 编辑器，支持服务端 Rust 实时预览、草稿 / 秒发工作流，以及拖拽或粘贴上传图片（自动缩放、重编码去除 EXIF 元数据并按 SHA-256 去重）。
- **可视化站点资料管理（`/studio/site`）**：在浏览器中直接维护个人名片、副标题、轮播格言、开源项目列表、分层技术栈、Markdown「关于」页面与友链。
- **内置 Linux 风格终端（`Alt+L` / `⌥+L` 或右下角终端按钮）**：严格基于 `textContent` 渲染（防 XSS），支持 `ls [-l] [tech|essay]`、`cat <slug>`、`cd`/`open <slug|about|rss>`、`grep <keyword>`、`tags`、`tree`、`pwd`、`whoami`、`history`、`date`、`uname [-a]`、`neofetch`、`echo`、`clear`、`exit`、`Tab` 自动补全以及隐藏的站长命令（`/login`、`/logout`、`vim`、`edit`、`touch`、`new`）。支持通过 `window.SnowlitTerminal.registerCommand(...)` 扩展自定义命令。
- **全文检索与 RSS**：基于 SQLite FTS5 的 `⌘K` / `Ctrl+K` 全局搜索面板（`/api/search`），并自动在 `/feed.xml` 生成 RSS 2.0 订阅源。
- **GitHub 贡献热力图**：自动拉取真实 GitHub 贡献记录（支持配置 Token 使用 GraphQL API，或无 Token 回退至公开贡献页）并缓存至 SQLite，每 6 小时自动刷新。
- **Giscus 评论集成**：可选接入 GitHub Discussions 评论系统，内置液态玻璃定制主题 `/styles/giscus-snow.css`（已自动携带 `https://giscus.app` CORS 响应头）。
- **响应式首图管线**：提供 `scripts/build_hero_images.sh`，可将无损大图一键转为多分辨率 AVIF / WebP 以及约 1 KB 的模糊 LQIP 占位图。

## 快速开始（本地运行）

### 环境要求

- **Rust 1.85+**（`cargo`）
- **Node.js 18+**（仅在修改模板或 CSS、需要重新构建 Tailwind 样式时使用）

### 启动步骤

```bash
git clone https://github.com/bysunlits/Snowlit.git
cd Snowlit

# 1. 复制并编辑环境变量配置
cp .env.example .env
# 按下文说明填写 GitHub OAuth 凭据与 OWNER_GITHUB_ID

# 2. （可选）替换默认首图（static/img/hero.jpg）并生成 AVIF/WebP 响应式变体
chmod +x scripts/build_hero_images.sh
./scripts/build_hero_images.sh /path/to/your-lossless-hero.png
# （可选）将自定义站点图标放到 static/img/site-icon.png（或 .svg / .webp）即可覆写默认雪花图标

# 3. （可选）如果修改了 templates/ 或 assets/css/input.css，重新编译 Tailwind CSS
npx --yes tailwindcss@3.4.17 -i ./assets/css/input.css -o ./static/css/app.css --minify

# 4. 编译并启动服务
cargo run --release
```

打开浏览器访问 `http://localhost:3000`：

1. 按 `Alt+L`（macOS 按 `⌥+L`）呼出内置终端，输入 `/login` 通过 GitHub OAuth 登录为站长。
2. 登录后访问 `/studio/site` 修改你的昵称、简介、格言、开源项目、技术栈、关于页和友链。
3. 访问 `/studio`（或在终端输入 `new`）撰写并发布你的第一篇文章。

> **提示**：首次启动时会自动在 `DATABASE_URL` 指向的位置创建 SQLite 数据库、执行迁移并写入默认示例站点资料，无需手动建表。

## 第三方服务配置指南

### 1. GitHub OAuth（站长登录，必配）

Snowlit 仅允许指定的单一 GitHub 账号登录写作台：

1. 打开 **GitHub → Settings → Developer settings → OAuth Apps → New OAuth App**（或直接访问 [Developer Settings](https://github.com/settings/developers)）。
2. 填写应用信息：
   - **Application name**：任意名称，如 `Snowlit Blog`
   - **Homepage URL**：填写你的 `BASE_URL`（本地为 `http://localhost:3000`，线上为 `https://blog.example.com`，**不要带末尾斜杠**）
   - **Authorization callback URL**：
     ```text
     ${BASE_URL}/auth/github/callback
     ```
     例如：`https://blog.example.com/auth/github/callback` 或 `http://localhost:3000/auth/github/callback`
3. 点击 **Register application**，再点击 **Generate a new client secret**，将 **Client ID** 和 **Client Secret** 填入 `.env` 的 `GITHUB_CLIENT_ID` 与 `GITHUB_CLIENT_SECRET`。
4. 查询你账号**不可变的数字型 GitHub User ID**（即使将来修改用户名也不会变化）：
   ```bash
   curl -s https://api.github.com/users/<你的GitHub用户名> | grep '"id":'
   ```
   也可以直接在浏览器打开 `https://api.github.com/users/<你的GitHub用户名>` 查看 `"id"` 字段的整数值，将其填入 `OWNER_GITHUB_ID`。

### 2. Giscus 评论系统（可选）

Snowlit 文章详情页原生集成了基于 GitHub Discussions 的 [Giscus](https://giscus.app/zh-CN) 评论，并自带液态玻璃样式主题 `/styles/giscus-snow.css`。

#### 第一步：准备 GitHub 仓库

1. 选择或新建一个**公开（Public）**仓库用于存放评论（可以是你的博客仓库本身，也可以单独建一个如 `yourname/blog-comments` 的空仓库）。
2. 进入该仓库的 **Settings → General → Features**，勾选开启 **Discussions**。
3. 访问 [giscus GitHub App](https://github.com/apps/giscus)，点击 **Install**，将该 App 授权安装到上述仓库。

#### 第二步：获取 Giscus 参数

1. 打开 [https://giscus.app/zh-CN](https://giscus.app/zh-CN)。
2. 在「仓库」输入框中填入 `owner/repo`（如 `yourname/blog-comments`），确认下方显示绿色通过提示（仓库公开、已安装 giscus App、已开启 Discussions）。
3. **页面 ↔️ discussion 映射关系**：Snowlit 模板固定采用 `pathname` 映射（按文章路径 `/posts/<slug>` 自动匹配），在 giscus 页面保持默认即可。
4. **Discussion 分类**：推荐选择 **`Announcements`**（勾选「仅搜索此分类」）。`Announcements` 分类只允许仓库维护者和 giscus 创建新主题，可防止他人在仓库 Discussions 中随意发帖。
5. 滚动到页面底部的「启用 giscus」`<script>` 代码块，提取以下 4 个值填入 `.env`：

```env
GISCUS_REPO=yourname/blog-comments
GISCUS_REPO_ID=R_kgDOxxxxxxxx
GISCUS_CATEGORY=Announcements
GISCUS_CATEGORY_ID=DIC_kwDOxxxxxxxx
```

#### 第三步：关于自定义液态玻璃主题与 HTTPS

- 当 `GISCUS_REPO`、`GISCUS_REPO_ID`、`GISCUS_CATEGORY_ID` 均非空时，评论区会自动启用。
- Snowlit 会自动将 Giscus 的 `data-theme` 指向 `${BASE_URL}/styles/giscus-snow.css`，并在后端为该路由返回 `Access-Control-Allow-Origin: https://giscus.app`。
- **注意**：由于 Giscus 运行在 `https://giscus.app` 的 iframe 中，浏览器要求自定义主题 CSS 必须通过**公网可访问的 HTTPS 地址**加载。在 `http://localhost:3000` 本地测试时，自定义样式可能因混合内容限制而回退为默认主题；部署到正式 HTTPS 域名并正确设置 `BASE_URL=https://blog.example.com` 后会自动生效。
- 如使用 Nginx / Caddy / Cloudflare 等反向代理或 CDN，请确保不要移除或覆盖 `/styles/giscus-snow.css` 的 `Access-Control-Allow-Origin` 响应头。
- **关闭评论**：留空 `GISCUS_REPO_ID` 或 `GISCUS_CATEGORY_ID` 即可。

### 3. GitHub 贡献热力图（可选）

- 在 `.env` 中设置 `OWNER_GITHUB_LOGIN=<你的GitHub用户名>`，首页即可展示近一年的提交热力矩阵（每 6 小时自动刷新并缓存于 SQLite）；留空则自动隐藏该卡片。
- **推荐补充 Token**：未配置 Token 时，程序会回退抓取 GitHub 公开贡献页；在 `.env` 中配置一个仅需 `read:user` 权限的 Personal Access Token（`GITHUB_HEATMAP_TOKEN`）后，将通过官方 GitHub GraphQL API 获取，更稳定，且可包含你开启展示的私有仓库贡献。

### 4. 自定义首页首图（可选）

- 仓库内置默认首图 `static/img/hero.jpg`。
- 如需替换为自己的无损大图，运行 `./scripts/build_hero_images.sh /path/to/your-hero.png`（需安装 Node `sharp` 或带 `libaom-av1`/`libwebp` 的 `ffmpeg`），会自动在 `static/img/` 生成 `1280` / `1920` / `2560` 宽度的 AVIF、WebP、`hero.jpg` 以及 `hero-lqip.txt` 模糊占位图。
- 服务启动时会自动检测 `static/img/hero-1920.avif` / `.webp` / `hero-lqip.txt` 并启用最优格式预加载。

## 环境变量说明

| 变量名 | 默认值 | 必填 | 说明 |
| --- | --- | --- | --- |
| `BIND_ADDR` | `0.0.0.0:3000` | 否 | 服务监听地址与端口。 |
| `BASE_URL` | `http://localhost:3000` | 生产必填 | 对外访问根地址（**不要带末尾斜杠**），用于 OAuth 回调、CSRF `Origin` 校验、RSS 链接和 Giscus 主题 CSS URL。 |
| `COOKIE_SECURE` | `BASE_URL` 为 `https://` 时自动为 `true` | 否 | 是否为会话与 OAuth Cookie 添加 `Secure` 属性。建议在 `.env` 中保持注释，让程序根据 `BASE_URL` 自动判断。 |
| `DATABASE_URL` | `sqlite://./data/blog.db?mode=rwc` | 否 | SQLite 数据库连接串（自动开启 WAL 模式与 FTS5）。 |
| `UPLOAD_DIR` | `./data/uploads` | 否 | 写作台上传图片的落盘目录（单张最大 12 MB）。 |
| `GITHUB_CLIENT_ID` | *(空)* | 站长登录必填 | GitHub OAuth App 的 Client ID。 |
| `GITHUB_CLIENT_SECRET` | *(空)* | 站长登录必填 | GitHub OAuth App 的 Client Secret。 |
| `OWNER_GITHUB_ID` | `0` | 站长登录必填 | 允许登录为站长的数字型 GitHub 用户 ID。 |
| `OWNER_GITHUB_LOGIN` | *(空)* | 否 | 首页贡献热力图对应的 GitHub 用户名（留空则隐藏热力图卡片）。 |
| `SESSION_TTL_DAYS` | `30` | 否 | 持久化登录会话有效期（天，范围 `1`–`365`）。 |
| `GITHUB_HEATMAP_TOKEN` | *(空)* | 否 | 可选 GitHub PAT（仅需 `read:user`），用于 GraphQL 拉取热力图。 |
| `GISCUS_REPO` | *(空)* | 启用评论必填 | 存放 Giscus 评论的公开仓库（`owner/repo`）。 |
| `GISCUS_REPO_ID` | *(空)* | 启用评论必填 | 从 [giscus.app](https://giscus.app/zh-CN) 获取的 `data-repo-id`。 |
| `GISCUS_CATEGORY` | `Announcements` | 否 | GitHub Discussions 分类名。 |
| `GISCUS_CATEGORY_ID` | *(空)* | 启用评论必填 | 从 [giscus.app](https://giscus.app/zh-CN) 获取的 `data-category-id`。 |
| `RUST_LOG` | `snowlit=info,tower_http=info` | 否 | 日志过滤级别。 |

## 生产环境部署

### 方式一：Docker / Docker Compose（推荐）

#### 直接使用 `docker run`

```bash
# 1. 构建镜像（多阶段构建：自动编译 Tailwind CSS 与 Rust Release 二进制）
docker build -t snowlit .

# 2. 准备数据目录与生产 .env（注意不要将 .env 提交到 Git）
mkdir -p data

# 3. 启动容器（仅监听本机 127.0.0.1:3000，交给反向代理处理 HTTPS）
docker run -d --name snowlit \
  --restart unless-stopped \
  -p 127.0.0.1:3000:3000 \
  -v "$(pwd)/data:/app/data" \
  --env-file .env \
  snowlit
```

#### 使用 `docker-compose.yml`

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
      # 如需在不重新构建镜像的情况下覆盖首图，可取消下一行注释：
      # - ./static/img:/app/static/img:ro
```

> **重要**：Dockerfile 默认已设置 `DATABASE_URL=sqlite:///app/data/blog.db?mode=rwc` 和 `UPLOAD_DIR=/app/data/uploads`。如果你通过 `--env-file .env` 挂载本地 `.env`，请确认容器内 `DATABASE_URL` 与 `UPLOAD_DIR` 指向 `/app/data/...`（或直接在 `.env` 中使用相对路径 `./data/...`，因为容器工作目录即为 `/app`），确保所有文章、会话和图片都持久化在宿主机 `./data` 目录中。

### 方式二：单二进制 + systemd 裸机部署

```bash
# 在构建机或服务器上编译
cargo build --release

# 将二进制、静态资源与 .env 部署到 /opt/snowlit
sudo mkdir -p /opt/snowlit/data
sudo cp target/release/snowlit /opt/snowlit/
sudo cp -r static /opt/snowlit/
sudo cp .env /opt/snowlit/.env
```

创建 `/etc/systemd/system/snowlit.service`：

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

启用并启动服务：

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now snowlit
sudo journalctl -u snowlit -f
```

### 反向代理与 HTTPS

#### Caddy（推荐，自动签发与续期 HTTPS 证书）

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

    # 匹配后端 14MB 请求体上限（单张图片最大 12MB）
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

> 上线后请再次核对：
> 1. `.env` 中 `BASE_URL=https://blog.example.com`（无末尾斜杠），且未错误设置 `COOKIE_SECURE=false`。
> 2. GitHub OAuth App 的 **Authorization callback URL** 已更新为 `https://blog.example.com/auth/github/callback`。
> 3. 定期备份 `./data/blog.db` 与 `./data/uploads/`（SQLite 在线热备份建议使用 `sqlite3 data/blog.db ".backup 'blog-backup.db'"`）。

## 常见问题排查

- **点击登录或保存文章时提示 `CSRF Origin 校验失败` / `state_mismatch`**：
  - 检查浏览器访问的协议、域名、端口是否与 `.env` 中的 `BASE_URL` 完全一致（例如不可一个带 `www.` 一个不带，也不可一个是 `http` 一个是 `https`）。
  - 检查反向代理是否将 HTTPS 正常转发，且 `.env` 未在 HTTPS 环境下写死 `COOKIE_SECURE=false`（或在本地 HTTP 下写死 `COOKIE_SECURE=true`）。
- **Giscus 评论区提示未找到仓库或无法发评论**：
  - 确认目标仓库为 **Public**，已在仓库设置中开启 **Discussions**，并安装了 [giscus GitHub App](https://github.com/apps/giscus)。
- **Giscus 液态玻璃主题样式未生效**：
  - 确认站点已通过公网 **HTTPS** 访问且 `BASE_URL` 为 `https://...`；可直接在浏览器打开 `https://你的域名/styles/giscus-snow.css` 并检查响应头中是否包含 `Access-Control-Allow-Origin: https://giscus.app`。
- **写作台上传大图报 413 Request Entity Too Large**：
  - 后端支持单张最大 12 MB 图片（Multipart 限制 14 MB），请确认 Nginx 等反向代理已调大 `client_max_body_size`。

## 快捷键一览

| 快捷键 | 生效范围 | 功能 |
| --- | --- | --- |
| `⌘K` / `Ctrl+K` | 全局 | 打开 / 关闭 FTS5 全文搜索面板 |
| `Alt+L` / `⌥+L` | 全局 | 打开 / 关闭内置 Linux 风格终端 |
| `Tab` | 终端内 | 自动补全命令、文章 Slug 与页面路径 |
| `Ctrl+L` | 终端内 | 清屏 |
| `⌘S` / `Ctrl+S` | 写作台 / 站点资料 | 保存草稿或保存站点资料 |
| `⌘L` / `Ctrl+L` | 写作台文本框 | 选中当前行（连续按可向下扩展） |

## 开源协议

[MIT](LICENSE)
