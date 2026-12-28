// Studio "站点资料" editor: profile card, About page (Markdown), open-source repos, tech stack.
// All user-provided values are written via .value / .textContent (never innerHTML),
// except the About preview which is server-rendered + ammonia-sanitized HTML.
(() => {
  const csrfMeta = document.querySelector('meta[name="csrf-token"]');
  const csrfToken = csrfMeta ? csrfMeta.getAttribute("content") || "" : "";

  let model = { profile: {}, projects: [], stack: [], about_md: "" };
  try {
    const raw = document.getElementById("siteSettingsData");
    const parsed = JSON.parse((raw && raw.textContent) || "null");
    if (parsed) model = parsed;
  } catch (_) {}
  model.projects = Array.isArray(model.projects) ? model.projects : [];
  model.stack = Array.isArray(model.stack) ? model.stack : [];
  model.friends = Array.isArray(model.friends) ? model.friends : [];
  model.profile = model.profile || {};
  model.profile.mottos = Array.isArray(model.profile.mottos) ? model.profile.mottos : [];

  const $ = (id) => document.getElementById(id);
  let dirty = false;
  let previewTimer = null;

  function setStatus(text) {
    const el = $("siteStatusText");
    if (el) el.textContent = text;
  }

  function markDirty() {
    dirty = true;
    setStatus("未保存的修改");
  }

  function el(tag, className, text) {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function field(labelText, value, onInput, opts = {}) {
    const wrap = el("div", opts.wrapClass || "");
    wrap.appendChild(el("label", "block text-[11px] font-mono-code text-slate-500 mb-1", labelText));
    const input = el(opts.multiline ? "textarea" : "input", `site-input${opts.mono ? " font-mono-code" : ""}`);
    if (!opts.multiline) input.type = "text";
    if (opts.multiline) input.rows = opts.rows || 2;
    if (opts.placeholder) input.placeholder = opts.placeholder;
    input.value = value || "";
    input.addEventListener("input", () => {
      onInput(input.value);
      markDirty();
    });
    wrap.appendChild(input);
    return wrap;
  }

  function smallBtn(text, onClick, danger = false) {
    const b = el(
      "button",
      `px-2.5 py-0.5 rounded-md text-[11px] font-mono-code border transition-colors ${
        danger
          ? "text-rose-600 border-rose-200 bg-white/80 hover:bg-rose-50"
          : "text-slate-600 border-slate-200/80 bg-white/80 hover:bg-white"
      }`,
      text
    );
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }

  function move(arr, i, delta) {
    const j = i + delta;
    if (j < 0 || j >= arr.length) return false;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    return true;
  }

  const splitList = (v) => v.split(/[,，]/).map((s) => s.trim()).filter(Boolean);

  // ---------- Profile ----------
  function bindProfile() {
    const p = (model.profile = model.profile || {});
    const map = [
      ["pfName", "name"],
      ["pfHandle", "handle"],
      ["pfTagline", "tagline"],
      ["pfBadge", "badge"],
      ["pfBio", "bio"],
      ["pfPostFooter", "post_footer"]
    ];
    map.forEach(([id, key]) => {
      const input = $(id);
      if (!input) return;
      input.value = p[key] || "";
      input.addEventListener("input", () => {
        p[key] = input.value;
        markDirty();
      });
    });
  }

  // ---------- Mottos ----------
  function renderMottos() {
    const list = $("mottoList");
    if (!list) return;
    list.textContent = "";
    const mottos = model.profile.mottos;
    if (mottos.length === 0) {
      list.appendChild(el("p", "text-xs text-slate-400 px-1", "还没有格言，留空则首页不显示这一行。"));
      return;
    }
    mottos.forEach((text, i) => {
      const row = el("div", "flex items-center gap-2");
      const input = el("input", "site-input font-serif-editorial");
      input.type = "text";
      input.value = text || "";
      input.placeholder = "例如：雪落无声，代码有痕。";
      input.addEventListener("input", () => {
        mottos[i] = input.value;
        markDirty();
      });
      const actions = el("div", "flex items-center gap-1 shrink-0");
      actions.append(
        smallBtn("↑", () => { if (move(mottos, i, -1)) { markDirty(); renderMottos(); } }),
        smallBtn("↓", () => { if (move(mottos, i, 1)) { markDirty(); renderMottos(); } }),
        smallBtn("×", () => { mottos.splice(i, 1); markDirty(); renderMottos(); }, true)
      );
      row.append(input, actions);
      list.appendChild(row);
    });
  }

  // ---------- Friend links ----------
  function renderFriends() {
    const list = $("friendsList");
    if (!list) return;
    list.textContent = "";
    if (model.friends.length === 0) {
      list.appendChild(el("p", "text-xs text-slate-400 px-1", "还没有友链，点击右上角「+ 添加友链」。"));
      return;
    }
    model.friends.forEach((f, i) => {
      const card = el("div", "rounded-2xl bg-white/60 border border-white/90 p-4");
      const head = el("div", "flex items-center justify-between mb-3");
      head.appendChild(el("span", "text-xs font-mono-code font-semibold text-slate-700", `#${i + 1} ${f.name || "未命名"}`));
      const actions = el("div", "flex items-center gap-1.5");
      actions.append(
        smallBtn("↑", () => { if (move(model.friends, i, -1)) { markDirty(); renderFriends(); } }),
        smallBtn("↓", () => { if (move(model.friends, i, 1)) { markDirty(); renderFriends(); } }),
        smallBtn("删除", () => { model.friends.splice(i, 1); markDirty(); renderFriends(); }, true)
      );
      head.appendChild(actions);
      const grid = el("div", "grid grid-cols-1 md:grid-cols-12 gap-3");
      grid.append(
        field("名称 *", f.name, (v) => { f.name = v; head.firstChild.textContent = `#${i + 1} ${v || "未命名"}`; }, { wrapClass: "md:col-span-4" }),
        field("链接 *（https://）", f.url, (v) => (f.url = v), { wrapClass: "md:col-span-8", mono: true, placeholder: "https://example.com" }),
        field("一句话介绍", f.description, (v) => (f.description = v), { wrapClass: "md:col-span-6" }),
        field("头像链接（可选）", f.avatar, (v) => (f.avatar = v), { wrapClass: "md:col-span-6", mono: true, placeholder: "https://.../avatar.png" })
      );
      card.append(head, grid);
      list.appendChild(card);
    });
  }

  // ---------- About ----------
  async function renderAboutPreview() {
    const box = $("aboutPreview");
    if (!box) return;
    try {
      const resp = await fetch("/api/admin/preview", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ content_md: model.about_md || " " })
      });
      if (!resp.ok) return;
      const data = await resp.json();
      box.innerHTML = data.html || ""; // sanitized by ammonia on the server
    } catch (_) {}
  }

  function bindAbout() {
    const ta = $("aboutMarkdown");
    const host = $("aboutEditorHost");
    if (!ta) return;
    ta.value = model.about_md || "";

    const scheduleAboutPreview = () => {
      if (previewTimer) clearTimeout(previewTimer);
      previewTimer = setTimeout(renderAboutPreview, 260);
    };

    if (window.SnowlitEditor && typeof window.SnowlitEditor.create === "function" && host) {
      const aboutEditor = window.SnowlitEditor.create({
        container: host,
        initialValue: model.about_md || "",
        placeholder: "书写关于页面的 Markdown 正文，输入 / 唤出快捷指令...",
        mode: "live",
        category: "tech",
        onChange(md) {
          model.about_md = md;
          ta.value = md;
          markDirty();
          scheduleAboutPreview();
        },
        onSaveDraft() {
          save();
        }
      });

      document.querySelectorAll("#aboutModeTabs .snow-mode-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const m = btn.dataset.aboutMode === "source" ? "source" : "live";
          aboutEditor.setShapingMode(m);
          document.querySelectorAll("#aboutModeTabs .snow-mode-btn").forEach((b) => {
            const on = b === btn;
            b.classList.toggle("is-active", on);
            b.setAttribute("aria-selected", on ? "true" : "false");
          });
        });
      });

      const cjkBtn = $("aboutCjkFormatBtn");
      if (cjkBtn) {
        cjkBtn.addEventListener("click", () => {
          const changed = aboutEditor.formatCjk();
          if (window.showToast) {
            window.showToast(changed ? "已整理中英文排版间距（⌘Z 可撤销）" : "当前排版间距已很整洁");
          }
        });
      }
    } else {
      if (host) host.classList.add("hidden");
      ta.classList.remove("hidden");
      ta.addEventListener("input", () => {
        model.about_md = ta.value;
        markDirty();
        scheduleAboutPreview();
      });
    }

    renderAboutPreview();
  }

  // ---------- Projects ----------
  function renderProjects() {
    const list = $("projectsList");
    if (!list) return;
    list.textContent = "";

    if (model.projects.length === 0) {
      list.appendChild(el("p", "text-xs text-slate-400 px-1", "还没有项目，点击右上角「+ 添加项目」。"));
      return;
    }

    model.projects.forEach((proj, i) => {
      const card = el("div", "rounded-2xl bg-white/60 border border-white/90 p-4");
      const head = el("div", "flex items-center justify-between mb-3");
      head.appendChild(el("span", "text-xs font-mono-code font-semibold text-slate-700", `#${i + 1} ${proj.name || "未命名项目"}`));
      const actions = el("div", "flex items-center gap-1.5");
      actions.append(
        smallBtn("↑", () => { if (move(model.projects, i, -1)) { markDirty(); renderProjects(); } }),
        smallBtn("↓", () => { if (move(model.projects, i, 1)) { markDirty(); renderProjects(); } }),
        smallBtn("删除", () => { model.projects.splice(i, 1); markDirty(); renderProjects(); }, true)
      );
      head.appendChild(actions);

      const grid = el("div", "grid grid-cols-1 md:grid-cols-12 gap-3");
      grid.append(
        field("仓库名 *", proj.name, (v) => { proj.name = v; head.firstChild.textContent = `#${i + 1} ${v || "未命名项目"}`; }, { wrapClass: "md:col-span-4", mono: true }),
        field("仓库链接（https://）", proj.url, (v) => (proj.url = v), { wrapClass: "md:col-span-5", mono: true, placeholder: "https://github.com/owner/repo" }),
        field("版本", proj.version, (v) => (proj.version = v), { wrapClass: "md:col-span-3", mono: true, placeholder: "v0.1.0" }),
        field("简介", proj.description, (v) => (proj.description = v), { wrapClass: "md:col-span-12", multiline: true }),
        field("语言 / 技术", proj.lang, (v) => (proj.lang = v), { wrapClass: "md:col-span-4" }),
        field("协议", proj.license, (v) => (proj.license = v), { wrapClass: "md:col-span-3", mono: true, placeholder: "MIT" }),
        field("关联文章标签", proj.related_tag, (v) => (proj.related_tag = v), { wrapClass: "md:col-span-5", placeholder: "例如 Raft（留空则不显示「阅读对应架构笔记」）" }),
        field("指标标签（逗号分隔）", (proj.metrics || []).join(", "), (v) => (proj.metrics = splitList(v)), { wrapClass: "md:col-span-12" })
      );

      card.append(head, grid);
      list.appendChild(card);
    });
  }

  // ---------- Stack ----------
  function renderStack() {
    const list = $("stackList");
    if (!list) return;
    list.textContent = "";

    if (model.stack.length === 0) {
      list.appendChild(el("p", "text-xs text-slate-400 px-1", "还没有分层，点击右上角「+ 添加分层」。"));
      return;
    }

    model.stack.forEach((layer, li) => {
      layer.chips = Array.isArray(layer.chips) ? layer.chips : [];
      const card = el("div", "rounded-2xl bg-white/60 border border-white/90 p-4");

      const head = el("div", "flex items-center justify-between mb-3");
      head.appendChild(el("span", "text-xs font-mono-code font-semibold text-slate-700", `分层 ${li + 1}`));
      const actions = el("div", "flex items-center gap-1.5");
      actions.append(
        smallBtn("↑", () => { if (move(model.stack, li, -1)) { markDirty(); renderStack(); } }),
        smallBtn("↓", () => { if (move(model.stack, li, 1)) { markDirty(); renderStack(); } }),
        smallBtn("删除分层", () => { model.stack.splice(li, 1); markDirty(); renderStack(); }, true)
      );
      head.appendChild(actions);

      const grid = el("div", "grid grid-cols-1 md:grid-cols-12 gap-3 mb-3");
      grid.append(
        field("分层标题 *", layer.title, (v) => (layer.title = v), { wrapClass: "md:col-span-8", mono: true }),
        field("右上角标签", layer.badge, (v) => (layer.badge = v), { wrapClass: "md:col-span-4", mono: true })
      );

      const chipsBox = el("div", "space-y-2");
      layer.chips.forEach((chip, ci) => {
        const row = el("div", "grid grid-cols-1 md:grid-cols-12 gap-2 items-end rounded-xl bg-white/50 border border-white/80 p-2.5");
        row.append(
          field("技术名 *", chip.label, (v) => (chip.label = v), { wrapClass: "md:col-span-3", mono: true }),
          field("筛选标签", chip.tag, (v) => (chip.tag = v), { wrapClass: "md:col-span-2", mono: true }),
          field("点击后的说明", chip.note, (v) => (chip.note = v), { wrapClass: "md:col-span-5" })
        );
        const chipActions = el("div", "md:col-span-2 flex items-center gap-1 pb-1");
        chipActions.append(
          smallBtn("↑", () => { if (move(layer.chips, ci, -1)) { markDirty(); renderStack(); } }),
          smallBtn("↓", () => { if (move(layer.chips, ci, 1)) { markDirty(); renderStack(); } }),
          smallBtn("×", () => { layer.chips.splice(ci, 1); markDirty(); renderStack(); }, true)
        );
        row.appendChild(chipActions);
        chipsBox.appendChild(row);
      });

      const addChip = smallBtn("+ 添加技术", () => {
        layer.chips.push({ label: "", tag: "", note: "" });
        markDirty();
        renderStack();
      });
      addChip.classList.add("mt-2");

      card.append(head, grid, chipsBox, addChip);
      list.appendChild(card);
    });
  }

  // ---------- Save ----------
  async function save() {
    if (!model.profile || !(model.profile.name || "").trim()) {
      if (window.showToast) window.showToast("个人简介的名字不能为空");
      return;
    }
    setStatus("正在保存...");
    try {
      const resp = await fetch("/api/admin/site", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({
          profile: model.profile,
          projects: model.projects,
          stack: model.stack,
          friends: model.friends,
          about_md: model.about_md || ""
        })
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setStatus("保存失败");
        if (window.showToast) window.showToast(data.error || `保存失败 (HTTP ${resp.status})`);
        return;
      }
      dirty = false;
      setStatus("已保存");
      if (window.showToast) window.showToast("站点资料已保存，首页与关于页即时生效");
    } catch (_) {
      setStatus("网络错误");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    bindProfile();
    bindAbout();
    renderMottos();
    renderProjects();
    renderFriends();
    renderStack();

    const addMotto = $("addMottoBtn");
    if (addMotto) {
      addMotto.addEventListener("click", () => {
        model.profile.mottos.push("");
        markDirty();
        renderMottos();
      });
    }

    const addFriend = $("addFriendBtn");
    if (addFriend) {
      addFriend.addEventListener("click", () => {
        model.friends.push({ name: "", url: "", description: "", avatar: "" });
        markDirty();
        renderFriends();
      });
    }

    const addProject = $("addProjectBtn");
    if (addProject) {
      addProject.addEventListener("click", () => {
        model.projects.push({ name: "", url: "", version: "", description: "", lang: "", license: "", metrics: [], related_tag: "" });
        markDirty();
        renderProjects();
      });
    }

    const addLayer = $("addLayerBtn");
    if (addLayer) {
      addLayer.addEventListener("click", () => {
        model.stack.push({ title: "", badge: "", chips: [] });
        markDirty();
        renderStack();
      });
    }

    const saveBtn = $("siteSaveBtn");
    if (saveBtn) saveBtn.addEventListener("click", save);

    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        save();
      }
    });

    window.addEventListener("beforeunload", (e) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    });
  });
})();
