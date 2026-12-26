// Alt+L (Mac Option+L compatible) Classic Linux Terminal + Lazy-Loaded Conditional UI Bootstrap
// SECURITY: ZERO innerHTML anywhere in this module — every terminal line uses textContent only (XSS-safe).
(() => {
  const authState = {
    authenticated: false,
    isOwner: false,
    login: "guest",
    csrfToken: ""
  };

  let ownerUiLoaded = false;
  let ownerUiModule = null;

  // Terminal DOM refs (created lazily on first open or auth feedback)
  let backdropEl = null;
  let bodyEl = null;
  let inputEl = null;
  let promptUserEl = null;
  let isOpen = false;
  const history = [];
  let historyIdx = -1;

  // Extensible Command Registry
  const commands = new Map();

  function registerCommand(name, description, handler, options = {}) {
    commands.set(name, {
      name,
      description,
      handler,
      hidden: Boolean(options.hidden || options.ownerOnly),
      ownerOnly: Boolean(options.ownerOnly)
    });
  }

  // Current page as a shell-style path: "/" -> "~", "/posts/x" -> "~/posts/x"
  function currentPath() {
    const p = window.location.pathname.replace(/\/+$/, "");
    return p === "" ? "~" : `~${p}`;
  }

  function appendLine(text, className = "") {
    if (!bodyEl) return;
    const line = document.createElement("div");
    line.className = className ? `${className} term-line-enter` : "term-line-enter";
    line.textContent = String(text);
    bodyEl.appendChild(line);
    bodyEl.scrollTop = bodyEl.scrollHeight;
  }

  function siteHost() {
    const h = (document.body && document.body.dataset && document.body.dataset.siteHandle || "").trim();
    return h || "snowlit";
  }

  function promptUserText() {
    return authState.isOwner ? `${authState.login}@snow` : `guest@${siteHost()}`;
  }

  function appendCommandEcho(cmdText) {
    if (!bodyEl) return;
    const row = document.createElement("div");
    row.className = "term-line-enter";
    const u = document.createElement("span");
    u.className = "term-prompt-user";
    u.textContent = promptUserText();
    const sep = document.createElement("span");
    sep.className = "term-prompt-sep";
    sep.textContent = ":";
    const path = document.createElement("span");
    path.className = "term-prompt-path";
    path.textContent = currentPath();
    const dollar = document.createElement("span");
    dollar.className = "term-prompt-sep";
    dollar.textContent = "$ ";
    const cmd = document.createElement("span");
    cmd.textContent = String(cmdText);
    row.append(u, sep, path, dollar, cmd);
    bodyEl.appendChild(row);
    bodyEl.scrollTop = bodyEl.scrollHeight;
  }

  function updatePrompt() {
    if (!promptUserEl) return;
    promptUserEl.textContent = promptUserText();
  }

  function syncFabState(open) {
    const fabBtn = document.getElementById("openTerminalFabBtn");
    if (!fabBtn) return;
    fabBtn.classList.toggle("is-term-open", open);
    fabBtn.setAttribute("aria-expanded", open ? "true" : "false");
  }

  function ensureTerminalDom() {
    if (backdropEl) return;

    const host = siteHost();
    backdropEl = document.createElement("div");
    backdropEl.id = "snowlitLinuxTerminal";
    backdropEl.className = "linux-term-backdrop";
    backdropEl.setAttribute("role", "dialog");
    backdropEl.setAttribute("aria-modal", "true");
    backdropEl.setAttribute("aria-hidden", "true");
    backdropEl.setAttribute("aria-label", `${host} terminal`);

    const win = document.createElement("div");
    win.className = "linux-term-window";

    const bar = document.createElement("div");
    bar.className = "linux-term-bar";
    const barLeft = document.createElement("div");
    barLeft.className = "flex items-center gap-2";
    const dotColors = ["#dc666c", "#e59352", "#489eb2"];
    dotColors.forEach((c) => {
      const d = document.createElement("span");
      d.className = "inline-block w-2.5 h-2.5 rounded-full opacity-80";
      d.style.backgroundColor = c;
      barLeft.appendChild(d);
    });
    const title = document.createElement("span");
    title.className = "ml-1";
    title.textContent = `tty1 — ${host}@snow (Alt+L / Option+L)`;
    barLeft.appendChild(title);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "px-2 py-0.5 rounded bg-[#21262d] hover:bg-[#30363d] text-[#c9d1d9] text-[11px] transition-colors";
    closeBtn.textContent = "ESC";
    closeBtn.addEventListener("click", closeTerminal);
    bar.append(barLeft, closeBtn);

    bodyEl = document.createElement("div");
    bodyEl.className = "linux-term-body";

    const inputRow = document.createElement("form");
    inputRow.className = "linux-term-input-row";

    const promptWrap = document.createElement("span");
    promptWrap.className = "shrink-0 text-[13px] select-none";
    promptUserEl = document.createElement("span");
    promptUserEl.className = "term-prompt-user";
    promptUserEl.textContent = `guest@${host}`;
    const sep1 = document.createElement("span");
    sep1.className = "term-prompt-sep";
    sep1.textContent = ":";
    const pth = document.createElement("span");
    pth.className = "term-prompt-path";
    pth.textContent = currentPath();
    const sep2 = document.createElement("span");
    sep2.className = "term-prompt-sep";
    sep2.textContent = "$";
    promptWrap.append(promptUserEl, sep1, pth, sep2);

    inputEl = document.createElement("input");
    inputEl.type = "text";
    inputEl.className = "linux-term-input";
    inputEl.autocomplete = "off";
    inputEl.autocapitalize = "off";
    inputEl.spellcheck = false;
    inputEl.placeholder = "type 'help' or click a command below ...";

    inputRow.append(promptWrap, inputEl);

    // Quick clickable command chips bar (XSS-safe textContent)
    const chipsBar = document.createElement("div");
    chipsBar.className = "linux-term-chips";
    const quickCmds = ["help", "neofetch", "ls -l", "tree", "tags", "clear"];
    quickCmds.forEach((cmdText) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "linux-term-chip";
      chip.textContent = cmdText;
      chip.addEventListener("click", async (e) => {
        e.stopPropagation();
        history.push(cmdText);
        historyIdx = history.length;
        await executeCommand(cmdText);
        if (inputEl) inputEl.focus();
      });
      chipsBar.appendChild(chip);
    });

    win.append(bar, bodyEl, inputRow, chipsBar);
    backdropEl.appendChild(win);
    document.body.appendChild(backdropEl);

    backdropEl.addEventListener("click", (e) => {
      if (e.target === backdropEl) closeTerminal();
    });

    win.addEventListener("click", () => {
      if (inputEl) inputEl.focus();
    });

    inputRow.addEventListener("submit", async (e) => {
      e.preventDefault();
      const raw = inputEl.value.trim();
      inputEl.value = "";
      if (!raw) return;
      history.push(raw);
      historyIdx = history.length;
      await executeCommand(raw);
    });

    inputEl.addEventListener("keydown", (e) => {
      if (e.key === "ArrowUp") {
        e.preventDefault();
        if (history.length > 0) {
          historyIdx = Math.max(0, historyIdx - 1);
          inputEl.value = history[historyIdx] || "";
        }
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (history.length > 0) {
          historyIdx = Math.min(history.length, historyIdx + 1);
          inputEl.value = history[historyIdx] || "";
        }
      } else if (e.key === "Tab") {
        e.preventDefault();
        handleTabCompletion();
      } else if (e.ctrlKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        if (bodyEl) bodyEl.textContent = "";
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeTerminal();
      }
    });

    updatePrompt();
    appendLine("Snowlit Linux 6.18.0-snow (tty1) — Axum + Askama + SQLite", "term-line-sys");
    appendLine("Type 'help' to list available commands. Output is strictly plain-text (XSS-safe).", "term-line-sys");
  }

  function openTerminal() {
    ensureTerminalDom();
    isOpen = true;
    backdropEl.setAttribute("aria-hidden", "false");
    requestAnimationFrame(() => {
      if (backdropEl && isOpen) backdropEl.classList.add("is-open");
    });
    updatePrompt();
    syncFabState(true);
    setTimeout(() => {
      if (inputEl) inputEl.focus();
    }, 30);
  }

  function closeTerminal() {
    if (!backdropEl) return;
    isOpen = false;
    backdropEl.classList.remove("is-open");
    backdropEl.setAttribute("aria-hidden", "true");
    syncFabState(false);
  }

  function toggleTerminal() {
    if (isOpen) closeTerminal();
    else openTerminal();
  }

  async function executeCommand(raw) {
    appendCommandEcho(raw);
    const parts = raw.split(/\s+/);
    const cmdName = parts[0].toLowerCase();
    const args = parts.slice(1);

    const entry = commands.get(cmdName);
    if (!entry || (entry.ownerOnly && !authState.isOwner)) {
      appendLine(`bash: ${cmdName}: command not found (try 'help')`, "term-line-err");
      return;
    }

    try {
      await entry.handler(args, { appendLine, authState, refreshSession, closeTerminal });
    } catch (err) {
      appendLine(`error: ${err && err.message ? err.message : String(err)}`, "term-line-err");
    }
  }

  // Lazy-load owner Conditional UI ONLY when backend verifies OwnerSession
  async function syncConditionalOwnerUi() {
    if (authState.isOwner) {
      if (!ownerUiLoaded) {
        ownerUiLoaded = true;
        try {
          ownerUiModule = await import("/static/js/owner-ui.js");
          if (ownerUiModule && typeof ownerUiModule.mountOwnerControls === "function") {
            ownerUiModule.mountOwnerControls(authState);
          }
        } catch (_) {
          ownerUiLoaded = false;
        }
      }
    } else if (ownerUiModule && typeof ownerUiModule.unmountOwnerControls === "function") {
      ownerUiModule.unmountOwnerControls();
      ownerUiLoaded = false;
    }
  }

  async function refreshSession() {
    try {
      const resp = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" });
      if (!resp.ok) return authState;
      const data = await resp.json();
      authState.authenticated = Boolean(data.authenticated);
      authState.isOwner = Boolean(data.is_owner);
      authState.login = data.login || "guest";
      authState.csrfToken = data.csrf_token || "";
      updatePrompt();
      await syncConditionalOwnerUi();
    } catch (_) {}
    return authState;
  }

  // Register built-in terminal commands
  registerCommand("help", "List available commands", () => {
    appendLine("Available commands:", "term-line-info");
    commands.forEach((cmd) => {
      if (cmd.hidden) return;
      appendLine(`  ${cmd.name.padEnd(10, " ")} ${cmd.description}`, "term-line-sys");
    });
  });

  registerCommand("/login", "Sign in as blog owner via GitHub OAuth", () => {
    if (authState.isOwner) {
      appendLine(`Already authenticated as @${authState.login}.`, "term-line-ok");
      return;
    }
    const next = `${window.location.pathname}${window.location.hash}`;
    appendLine("Initiating GitHub OAuth handshake...", "term-line-info");
    window.location.assign(`/auth/github?next=${encodeURIComponent(next)}`);
  }, { hidden: true });

  registerCommand("/logout", "Revoke the persisted session and sign out", async () => {
    if (!authState.isOwner) {
      appendLine("Not logged in.", "term-line-warn");
      return;
    }
    const resp = await fetch("/auth/logout", {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-CSRF-Token": authState.csrfToken }
    });
    if (resp.ok) {
      authState.authenticated = false;
      authState.isOwner = false;
      authState.login = "guest";
      authState.csrfToken = "";
      updatePrompt();
      await syncConditionalOwnerUi();
      appendLine("Session revoked from SQLite disk storage. Logged out.", "term-line-ok");
      if (window.location.pathname.startsWith("/studio")) {
        window.location.assign("/");
      }
    } else {
      appendLine(`Logout failed (HTTP ${resp.status}).`, "term-line-err");
    }
  }, { hidden: true });

  registerCommand("/whoami", "Show current session status", async () => {
    await refreshSession();
    if (authState.isOwner) {
      appendLine(`uid=0(${authState.login}) role=owner session=persisted(sqlite)`, "term-line-ok");
    } else {
      appendLine("uid=1000(guest) role=visitor (run /login to authenticate)", "term-line-sys");
    }
  }, { hidden: true });

  registerCommand("/studio", "Open the writing studio (owner only)", () => {
    if (!authState.isOwner) {
      appendLine("Permission denied: owner session required. Run /login first.", "term-line-err");
      return;
    }
    appendLine("Opening /studio...", "term-line-info");
    window.location.assign("/studio");
  });

  registerCommand("clear", "Clear terminal output", () => {
    if (bodyEl) bodyEl.textContent = "";
  });

  registerCommand("exit", "Close the terminal", () => {
    closeTerminal();
  });

  // ---------------------------------------------------------------------------
  // Site-aware commands (ls / cat / cd / grep / tags / tree ...)
  // ---------------------------------------------------------------------------
  let postsCache = null;

  async function loadPosts(force = false) {
    if (postsCache && !force) return postsCache;
    const resp = await fetch("/api/posts", { cache: "no-store" });
    if (!resp.ok) throw new Error(`failed to load posts (HTTP ${resp.status})`);
    const data = await resp.json();
    postsCache = Array.isArray(data.items) ? data.items : [];
    return postsCache;
  }

  function normalizePath(arg) {
    return String(arg || "")
      .trim()
      .replace(/^~\/?/, "")
      .replace(/^\/+/, "")
      .replace(/^posts\//, "")
      .replace(/\/+$/, "");
  }

  async function findPost(arg) {
    const slug = normalizePath(arg);
    const posts = await loadPosts();
    return posts.find((p) => p.slug === slug) || null;
  }

  function tagsText(p) {
    return (p.tags || []).map((t) => `#${t}`).join(" ");
  }

  function go(path) {
    appendLine(`→ ${path}`, "term-line-info");
    window.location.assign(path);
  }

  async function changeLocation(cmd, arg) {
    const raw = (arg || "~").trim();
    const target = normalizePath(raw);
    if (raw === ".." || target === "") return go("/");
    if (target === "about") return go("/about");
    if (target === "posts") {
      appendLine(`${cmd}: posts: is a directory listing — try 'ls'`, "term-line-warn");
      return;
    }
    if (cmd === "open" && (target === "rss" || target === "feed.xml")) return go("/feed.xml");
    if (target === "studio" && authState.isOwner) return go("/studio");
    const post = await findPost(target);
    if (!post) {
      appendLine(`${cmd}: ${raw}: No such file or directory`, "term-line-err");
      return;
    }
    go(`/posts/${encodeURIComponent(post.slug)}`);
  }

  registerCommand("ls", "List published posts  (ls [-l] [tech|essay])", async (args) => {
    const long = args.some((a) => /^-[a-z]*l/.test(a));
    const filterArg = args.find((a) => !a.startsWith("-"));
    let posts = await loadPosts();

    if (filterArg) {
      const f = normalizePath(filterArg);
      if (f === "tech" || f === "essay" || (f === "private" && authState.isOwner)) {
        posts = posts.filter((p) => p.category === f);
      } else if (f !== "" && f !== "posts") {
        appendLine(`ls: cannot access '${filterArg}': No such file or directory`, "term-line-err");
        return;
      }
    }

    if (posts.length === 0) {
      appendLine("(empty)", "term-line-sys");
      return;
    }

    if (long) {
      appendLine(`total ${posts.length}`, "term-line-sys");
      posts.forEach((p) => {
        const mins = `${p.reading_minutes}m`.padStart(4, " ");
        appendLine(`${p.display_date}  ${mins}  ${p.category.padEnd(7, " ")}  ${p.slug}  ${p.title}  ${tagsText(p)}`);
      });
    } else {
      posts.forEach((p) => appendLine(
        p.slug,
        p.category === "private" ? "term-line-sys" : (p.category === "essay" ? "term-line-warn" : "term-line-info")
      ));
    }
  });

  registerCommand("cat", "Print a post's summary and outline  (cat <slug>)", async (args) => {
    if (!args[0]) {
      appendLine("usage: cat <slug>", "term-line-warn");
      return;
    }
    const p = await findPost(args[0]);
    if (!p) {
      appendLine(`cat: ${args[0]}: No such file or directory`, "term-line-err");
      return;
    }
    appendLine(p.title, "term-line-ok");
    appendLine(`${p.display_date} · ${p.reading_minutes} min · ${p.category} · ${tagsText(p)}`, "term-line-sys");
    if (p.summary) {
      appendLine("");
      appendLine(p.summary);
    }
    if (Array.isArray(p.toc) && p.toc.length > 0) {
      appendLine("");
      appendLine("Contents:", "term-line-info");
      p.toc.forEach((t) => appendLine(`  - ${t}`));
    }
    appendLine("");
    appendLine(`(cd ${p.slug} to read)`, "term-line-sys");
  });

  registerCommand("cd", "Go to a page  (cd <slug> | cd about | cd ~)", (args) => changeLocation("cd", args[0]));
  registerCommand("open", "Open a page  (open <slug> | about | rss)", (args) => changeLocation("open", args[0]));

  registerCommand("grep", "Full-text search posts  (grep <keyword>)", async (args) => {
    const q = args.filter((a) => !a.startsWith("-")).join(" ").trim();
    if (!q) {
      appendLine("usage: grep <keyword>", "term-line-warn");
      return;
    }
    const resp = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
    if (!resp.ok) throw new Error(`search failed (HTTP ${resp.status})`);
    const data = await resp.json();
    const items = Array.isArray(data.items) ? data.items : [];
    if (items.length === 0) {
      appendLine(`(no matches for '${q}')`, "term-line-sys");
      return;
    }
    items.forEach((it) => appendLine(`${it.slug}: ${it.title}`));
  });

  registerCommand("tags", "List all tags with post counts", async () => {
    const posts = await loadPosts();
    const counts = new Map();
    posts.forEach((p) => (p.tags || []).forEach((t) => counts.set(t, (counts.get(t) || 0) + 1)));
    if (counts.size === 0) {
      appendLine("(no tags)", "term-line-sys");
      return;
    }
    [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .forEach(([t, n]) => appendLine(`${String(n).padStart(3, " ")}  #${t}`));
  });

  registerCommand("tree", "Show site structure", async () => {
    const posts = await loadPosts();
    appendLine("~", "term-line-info");
    appendLine("├── about");
    appendLine("├── feed.xml");
    appendLine(`${authState.isOwner ? "├" : "└"}── posts/`);
    const indent = authState.isOwner ? "│   " : "    ";
    posts.forEach((p, i) => appendLine(`${indent}${i === posts.length - 1 ? "└" : "├"}── ${p.slug}`));
    if (authState.isOwner) appendLine("└── studio/");
    appendLine("");
    appendLine(`${posts.length + 2} entries`, "term-line-sys");
  });

  registerCommand("pwd", "Print current page path", () => {
    appendLine(currentPath());
  });

  registerCommand("whoami", "Show current session status", async () => {
    await refreshSession();
    appendLine(authState.isOwner ? authState.login : "guest", authState.isOwner ? "term-line-ok" : "");
  });

  registerCommand("history", "Show command history", () => {
    history.forEach((h, i) => appendLine(`${String(i + 1).padStart(4, " ")}  ${h}`));
  });

  registerCommand("date", "Print current date and time", () => {
    appendLine(new Date().toString());
  });

  registerCommand("uname", "Print system information  (uname [-a])", (args) => {
    if (args.includes("-a")) {
      appendLine("Snowlit 6.18.0-snow #1 SMP axum/0.8 askama/0.12 sqlite3 x86_64 GNU/Linux");
    } else {
      appendLine("Snowlit");
    }
  });

  registerCommand("echo", "Print text", (args) => {
    appendLine(args.join(" "));
  });

  registerCommand("neofetch", "Show site info", async () => {
    let site = null;
    let posts = [];
    try {
      const resp = await fetch("/api/site", { cache: "no-store" });
      if (resp.ok) site = await resp.json();
      posts = await loadPosts();
    } catch (_) {}

    const profile = (site && site.profile) || {};
    const tech = posts.filter((p) => p.category === "tech").length;
    const essay = posts.filter((p) => p.category === "essay").length;
    const priv = posts.filter((p) => p.category === "private").length;
    const postsSummary = authState.isOwner
      ? `${posts.length} (tech ${tech} / essay ${essay} / private ${priv})`
      : `${posts.length} (tech ${tech} / essay ${essay})`;
    const user = authState.isOwner ? authState.login : "guest";
    const art = [
      "     *   .   *     ",
      "  .   \\  |  /   .  ",
      " -- *  -*-*-  * -- ",
      "  '   /  |  \\   '  ",
      "     *   '   *     ",
      "                   ",
      "                   ",
      "                   "
    ];
    const info = [
      `${user}@snow`,
      "-".repeat(`${user}@snow`.length),
      `Host: ${[profile.name, profile.handle].filter(Boolean).join(" ") || "Snowlit"}`,
      "OS: Snowlit Linux 6.18.0-snow",
      "Shell: snowlit-term 0.2",
      `Posts: ${postsSummary}`,
      `Repos: ${site && site.projects ? site.projects.length : 0}`,
      `Stack: ${site && site.stack ? site.stack.slice(0, 6).join(", ") : "-"}`
    ];
    art.forEach((line, i) => appendLine(`${line}  ${info[i] || ""}`, i === 0 ? "term-line-info" : ""));
  });

  registerCommand("sudo", "Run a command as root", () => {
    const user = authState.isOwner ? authState.login : "guest";
    appendLine(`${user} is not in the sudoers file. This incident will be reported.`, "term-line-err");
  }, { hidden: true });

  registerCommand("rm", "Remove files", (args) => {
    const recursive = args.some((a) => /^-[a-z]*r/i.test(a));
    const targets = args.filter((a) => !a.startsWith("-"));
    if (recursive && targets.some((t) => t === "/" || t === "/*" || t === "~")) {
      appendLine("rm: it is dangerous to operate recursively on '/'. The snow stays where it is.", "term-line-warn");
      return;
    }
    if (targets.length === 0) {
      appendLine("rm: missing operand", "term-line-err");
      return;
    }
    targets.forEach((t) => appendLine(`rm: cannot remove '${t}': Read-only file system`, "term-line-err"));
  }, { hidden: true });

  // Owner-only shortcuts (hidden from help; look like unknown commands to guests)
  async function openEditor(args) {
    if (!args[0]) return go("/studio/new");
    const p = await findPost(args[0]);
    if (!p) {
      appendLine(`${args[0]}: No such file`, "term-line-err");
      return;
    }
    go(`/studio/edit/${encodeURIComponent(p.id)}`);
  }
  registerCommand("vim", "Edit a post in the studio", openEditor, { ownerOnly: true });
  registerCommand("edit", "Edit a post in the studio", openEditor, { ownerOnly: true });
  registerCommand("touch", "Create a new post", () => go("/studio/new"), { ownerOnly: true });
  registerCommand("new", "Create a new post", () => go("/studio/new"), { ownerOnly: true });

  // Tab completion for command names and post slugs
  function longestCommonPrefix(items) {
    if (items.length === 0) return "";
    let prefix = items[0];
    for (const item of items) {
      while (!item.startsWith(prefix)) prefix = prefix.slice(0, -1);
    }
    return prefix;
  }

  function applyCompletion(prefix, candidates, build) {
    const matches = [...new Set(candidates)].filter((c) => c.startsWith(prefix)).sort();
    if (matches.length === 0) return;
    if (matches.length === 1) {
      inputEl.value = build(matches[0], true);
      return;
    }
    const common = longestCommonPrefix(matches);
    if (common.length > prefix.length) {
      inputEl.value = build(common, false);
      return;
    }
    appendCommandEcho(inputEl.value);
    appendLine(matches.join("  "), "term-line-sys");
  }

  async function handleTabCompletion() {
    if (!inputEl) return;
    const value = inputEl.value;
    const endsWithSpace = /\s$/.test(value);
    const parts = value.trimStart().split(/\s+/).filter(Boolean);

    if (parts.length === 0 || (parts.length === 1 && !endsWithSpace)) {
      const names = [...commands.values()]
        .filter((c) => !c.hidden || (c.ownerOnly && authState.isOwner))
        .map((c) => c.name);
      applyCompletion(parts[0] || "", names, (m, full) => (full ? `${m} ` : m));
      return;
    }

    const cmd = parts[0].toLowerCase();
    const argPrefix = endsWithSpace ? "" : parts[parts.length - 1];
    const base = value.slice(0, value.length - argPrefix.length);
    let candidates = [];

    if (["cat", "cd", "open", "vim", "edit"].includes(cmd)) {
      const posts = await loadPosts().catch(() => []);
      candidates = posts.map((p) => p.slug);
      if (cmd === "cd" || cmd === "open") candidates.push("about");
      if (cmd === "open") candidates.push("rss");
    } else if (cmd === "ls") {
      candidates = authState.isOwner ? ["tech", "essay", "private", "-l"] : ["tech", "essay", "-l"];
    } else {
      return;
    }
    applyCompletion(argPrefix, candidates, (m) => base + m);
  }

  // Expose safe public API so future commands can be registered cleanly
  window.SnowlitTerminal = {
    registerCommand,
    open: openTerminal,
    close: closeTerminal,
    getAuthState: () => ({ ...authState })
  };

  function handleOAuthCallbackFeedback() {
    const params = new URLSearchParams(window.location.search);
    const status = params.get("auth");
    if (!status) return;

    // Clean query param from URL without reloading
    params.delete("auth");
    const qs = params.toString();
    const cleanUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    window.history.replaceState({}, "", cleanUrl);

    if (status === "ok") {
      if (window.showToast) window.showToast("GitHub OAuth 认证成功 · 写作入口已解锁");
      openTerminal();
      appendLine("Authentication succeeded. Persistent session written to SQLite.", "term-line-ok");
    } else if (status === "denied") {
      openTerminal();
      appendLine("Permission denied: this GitHub account is not authorized as blog owner.", "term-line-err");
    } else if (status === "required") {
      openTerminal();
      appendLine("401 Unauthorized: /studio requires owner session. Run /login to authenticate.", "term-line-warn");
    } else if (status === "unconfigured") {
      openTerminal();
      appendLine("Server OAuth is not configured yet (set GITHUB_CLIENT_ID / SECRET / OWNER_GITHUB_ID in .env).", "term-line-warn");
    } else {
      openTerminal();
      appendLine(`Authentication did not complete (code: ${status}).`, "term-line-warn");
    }
  }

  // Global Alt+L (Windows/Linux) & Option+L (macOS) shortcut listener
  // Uses e.code === 'KeyL' because macOS Option+L produces e.key === '¬'
  document.addEventListener("keydown", (e) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyL") {
      const target = e.target;
      const tag = target && target.tagName ? target.tagName.toLowerCase() : "";
      const isEditable = tag === "input" || tag === "textarea" || (target && target.isContentEditable);
      if (!isEditable || isOpen) {
        e.preventDefault();
        toggleTerminal();
      }
    }
  });

  document.addEventListener("DOMContentLoaded", async () => {
    const fabBtn = document.getElementById("openTerminalFabBtn");
    if (fabBtn) {
      fabBtn.addEventListener("click", () => toggleTerminal());
    }
    await refreshSession();
    handleOAuthCallbackFeedback();
  });
})();
