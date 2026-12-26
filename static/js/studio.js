// Liquid Glass Writing Studio (/studio): Incipit-inspired Live-Shaping Editor, Rust preview, instant publish, image upload
(() => {
  const csrfMeta = document.querySelector('meta[name="csrf-token"]');
  const csrfToken = csrfMeta ? csrfMeta.getAttribute("content") || "" : "";

  const PREF_LAYOUT = "snowlit_studio_layout";
  const PREF_TYPEWRITER = "snowlit_studio_typewriter";
  const PREF_FOCUS = "snowlit_studio_focus";

  const els = {
    postId: document.getElementById("studioPostId"),
    title: document.getElementById("studioTitle"),
    slug: document.getElementById("studioSlug"),
    category: document.getElementById("studioCategory"),
    tags: document.getElementById("studioTags"),
    pinned: document.getElementById("studioPinned"),
    summary: document.getElementById("studioSummary"),
    codePreview: document.getElementById("studioCodePreview"),
    weather: document.getElementById("studioWeather"),
    pullQuote: document.getElementById("studioPullQuote"),
    techExtras: document.getElementById("studioTechExtras"),
    essayExtras: document.getElementById("studioEssayExtras"),
    workspaceGrid: document.getElementById("studioWorkspaceGrid"),
    editorHost: document.getElementById("studioEditorHost"),
    dropZone: document.getElementById("studioEditorDropZone"),
    markdown: document.getElementById("studioMarkdown"),
    previewPane: document.getElementById("studioPreviewPane"),
    previewBody: document.getElementById("studioPreviewBody"),
    readTimeBadge: document.getElementById("studioReadTimeBadge"),
    wordCountBadge: document.getElementById("studioWordCountBadge"),
    statusDot: document.getElementById("studioStatusDot"),
    statusText: document.getElementById("studioStatusText"),
    typewriterBtn: document.getElementById("studioTypewriterBtn"),
    focusModeBtn: document.getElementById("studioFocusModeBtn"),
    cjkFormatBtn: document.getElementById("studioCjkFormatBtn"),
    saveDraftBtn: document.getElementById("studioSaveDraftBtn"),
    publishBtn: document.getElementById("studioPublishBtn"),
    uploadInput: document.getElementById("studioImageUploadInput")
  };

  let editor = null;
  let previewTimer = null;
  let currentLayout = "live"; // "live" | "split" | "source"
  let typewriterOn = false;
  let focusModeOn = false;
  let dragDepth = 0;
  let syncingFrom = null;
  let syncReleaseTimer = null;

  function setStatus(text, state = "idle") {
    if (els.statusText) els.statusText.textContent = text;
    if (els.statusDot) els.statusDot.dataset.state = state;
  }

  function getMarkdown() {
    if (editor) return editor.getValue();
    return els.markdown ? els.markdown.value : "";
  }

  function setMarkdown(text, silent = false) {
    if (els.markdown) els.markdown.value = text || "";
    if (editor) editor.setValue(text || "", silent);
    updateStats();
  }

  function insertAtCursor(snippet) {
    if (editor) {
      editor.insertText(snippet);
      if (els.markdown) els.markdown.value = editor.getValue();
      updateStats();
      return;
    }
    const ta = els.markdown;
    if (!ta) return;
    const start = ta.selectionStart || 0;
    const end = ta.selectionEnd || 0;
    const val = ta.value;
    ta.value = val.slice(0, start) + snippet + val.slice(end);
    ta.selectionStart = ta.selectionEnd = start + snippet.length;
    ta.focus();
    updateStats();
  }

  function updateStats() {
    if (!els.wordCountBadge) return;
    if (editor) {
      const s = editor.getStats();
      els.wordCountBadge.textContent = `${s.chars.toLocaleString()} 字 · ~${s.minutes} min`;
      if (els.readTimeBadge) els.readTimeBadge.textContent = `~${s.minutes} min read`;
      return;
    }
    const raw = getMarkdown();
    const chars = raw.replace(/\s+/g, "").length;
    els.wordCountBadge.textContent = `${chars.toLocaleString()} 字`;
  }

  function syncCategoryExtras() {
    if (!els.category) return;
    const cat = els.category.value || "tech";
    const isNarrative = cat === "essay" || cat === "private";
    if (els.techExtras) els.techExtras.classList.toggle("hidden", isNarrative);
    if (els.essayExtras) els.essayExtras.classList.toggle("hidden", !isNarrative);
    if (editor) editor.setCategory(cat);
  }

  function applyLayout(layout, persist = true) {
    currentLayout = layout === "split" || layout === "source" ? layout : "live";
    const showPreview = currentLayout !== "live";

    if (els.workspaceGrid) {
      els.workspaceGrid.dataset.layout = currentLayout;
      els.workspaceGrid.classList.toggle("xl:grid-cols-2", showPreview);
    }
    if (els.previewPane) {
      els.previewPane.classList.toggle("hidden", !showPreview);
    }
    if (editor) {
      editor.setShapingMode(currentLayout === "source" ? "source" : "live");
    }

    document.querySelectorAll("#studioModeTabs .snow-mode-btn").forEach((btn) => {
      const active = btn.dataset.layout === currentLayout;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });

    if (showPreview) requestLivePreview();

    if (persist) {
      try {
        localStorage.setItem(PREF_LAYOUT, currentLayout);
      } catch (_) {}
    }
  }

  function applyTypewriter(active, persist = true) {
    typewriterOn = Boolean(active);
    if (editor) editor.setTypewriter(typewriterOn);
    if (els.typewriterBtn) {
      els.typewriterBtn.classList.toggle("is-active", typewriterOn);
      els.typewriterBtn.setAttribute("aria-pressed", typewriterOn ? "true" : "false");
    }
    if (persist) {
      try {
        localStorage.setItem(PREF_TYPEWRITER, typewriterOn ? "1" : "0");
      } catch (_) {}
    }
  }

  function applyFocusMode(active, persist = true) {
    focusModeOn = Boolean(active);
    if (editor) editor.setFocusMode(focusModeOn);
    if (els.focusModeBtn) {
      els.focusModeBtn.classList.toggle("is-active", focusModeOn);
      els.focusModeBtn.setAttribute("aria-pressed", focusModeOn ? "true" : "false");
    }
    if (persist) {
      try {
        localStorage.setItem(PREF_FOCUS, focusModeOn ? "1" : "0");
      } catch (_) {}
    }
  }

  function initEditor() {
    if (window.SnowlitEditor && typeof window.SnowlitEditor.create === "function" && els.editorHost) {
      editor = window.SnowlitEditor.create({
        container: els.editorHost,
        initialValue: els.markdown ? els.markdown.value : "",
        mode: currentLayout === "source" ? "source" : "live",
        category: els.category ? els.category.value : "tech",
        typewriter: typewriterOn,
        focusMode: focusModeOn,
        onChange(md) {
          if (els.markdown) els.markdown.value = md;
          updateStats();
          setStatus("有未保存修改", "dirty");
          if (currentLayout !== "live") schedulePreview();
        },
        onUploadFile(file) {
          uploadImageFile(file);
        },
        onRequestImagePicker() {
          if (els.uploadInput) els.uploadInput.click();
        },
        onSaveDraft() {
          savePost("draft");
        },
        onScroll(ratio) {
          if (currentLayout === "live" || !els.previewPane || syncingFrom === "preview") return;
          syncingFrom = "editor";
          const max = Math.max(0, els.previewPane.scrollHeight - els.previewPane.clientHeight);
          els.previewPane.scrollTop = ratio * max;
          if (syncReleaseTimer) clearTimeout(syncReleaseTimer);
          syncReleaseTimer = setTimeout(() => {
            syncingFrom = null;
          }, 60);
        }
      });

      if (els.previewPane) {
        els.previewPane.addEventListener("scroll", () => {
          if (!editor || currentLayout === "live" || syncingFrom === "editor") return;
          syncingFrom = "preview";
          const max = Math.max(1, els.previewPane.scrollHeight - els.previewPane.clientHeight);
          editor.setScrollRatio(els.previewPane.scrollTop / max);
          if (syncReleaseTimer) clearTimeout(syncReleaseTimer);
          syncReleaseTimer = setTimeout(() => {
            syncingFrom = null;
          }, 60);
        }, { passive: true });
      }
    } else if (els.markdown) {
      // Progressive fallback to native textarea if bundle failed to load
      if (els.editorHost) els.editorHost.classList.add("hidden");
      els.markdown.classList.remove("hidden");
      els.markdown.addEventListener("input", () => {
        updateStats();
        setStatus("有未保存修改", "dirty");
        schedulePreview();
      });
    }
  }

  function hydrateEditingPost() {
    const seedEl = document.getElementById("studioEditingData");
    if (!seedEl) return;
    try {
      const post = JSON.parse(seedEl.textContent || "null");
      if (!post) return;
      if (els.postId) els.postId.value = String(post.id || 0);
      if (els.title) els.title.value = post.title || "";
      if (els.slug) els.slug.value = post.slug || "";
      if (els.category) els.category.value = post.category || "tech";
      if (els.tags) els.tags.value = Array.isArray(post.tags) ? post.tags.join(", ") : "";
      if (els.pinned) els.pinned.checked = Boolean(post.is_pinned);
      if (els.summary) els.summary.value = post.summary || "";
      if (els.codePreview) els.codePreview.value = post.code_preview || "";
      if (els.weather) els.weather.value = post.weather || "";
      if (els.pullQuote) els.pullQuote.value = post.pull_quote || "";
      syncCategoryExtras();
      setMarkdown(post.content_md || "", true);
      if (currentLayout !== "live") requestLivePreview();
    } catch (_) {}
  }

  async function requestLivePreview() {
    if (!els.previewBody) return;
    const md = getMarkdown();
    if (!md.trim()) {
      els.previewBody.textContent = "在左侧输入 Markdown 后，这里将使用与线上完全一致的 Rust 渲染器展示预览。";
      return;
    }
    try {
      const resp = await fetch("/api/admin/preview", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken
        },
        body: JSON.stringify({ content_md: md })
      });
      if (!resp.ok) return;
      const data = await resp.json();
      // Server-rendered HTML is already sanitized by ammonia in Rust
      els.previewBody.innerHTML = data.html || "";
      if (els.readTimeBadge) els.readTimeBadge.textContent = `~${data.reading_minutes || 1} min read`;
    } catch (_) {}
  }

  function schedulePreview() {
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(requestLivePreview, 260);
  }

  function collectPayload(status) {
    const tagsRaw = els.tags ? els.tags.value : "";
    const tags = tagsRaw
      .split(/[,，]/)
      .map((t) => t.trim().replace(/^#/, ""))
      .filter(Boolean);

    return {
      slug: els.slug ? els.slug.value.trim() : "",
      title: els.title ? els.title.value.trim() : "",
      summary: els.summary ? els.summary.value.trim() : "",
      category: els.category ? els.category.value : "tech",
      tags,
      weather: els.weather ? els.weather.value.trim() : "",
      pull_quote: els.pullQuote ? els.pullQuote.value.trim() : "",
      code_preview: els.codePreview ? els.codePreview.value.trim() : "",
      content_md: getMarkdown(),
      is_pinned: Boolean(els.pinned && els.pinned.checked),
      status
    };
  }

  async function savePost(status) {
    const payload = collectPayload(status);
    if (!payload.title || !payload.content_md.trim()) {
      if (window.showToast) window.showToast("请填写标题与正文后再保存");
      return;
    }

    const id = parseInt(els.postId ? els.postId.value : "0", 10) || 0;
    const isUpdate = id > 0;
    const url = isUpdate ? `/api/admin/posts/${id}` : "/api/admin/posts";
    const method = isUpdate ? "PUT" : "POST";

    setStatus(status === "published" ? "正在发布..." : "正在保存草稿...", "busy");
    try {
      const resp = await fetch(url, {
        method,
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken
        },
        body: JSON.stringify(payload)
      });

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setStatus("保存失败", "error");
        if (window.showToast) window.showToast(data.error || `保存失败 (HTTP ${resp.status})`);
        return;
      }

      setStatus(status === "published" ? "已秒发上线" : "草稿已落盘", "idle");
      if (window.showToast) {
        window.showToast(status === "published" ? `发布成功：/posts/${data.slug}` : "草稿已保存到 SQLite");
      }

      if (!isUpdate && data.id) {
        window.location.assign(`/studio/edit/${data.id}`);
      } else if (data.slug && els.slug) {
        els.slug.value = data.slug;
      }
    } catch (_) {
      setStatus("网络错误", "error");
      if (window.showToast) window.showToast("网络请求异常，请重试");
    }
  }

  async function uploadImageFile(file) {
    if (!file) return;
    setStatus("正在上传图片...", "busy");
    const form = new FormData();
    form.append("file", file);
    try {
      const resp = await fetch("/api/admin/uploads", {
        method: "POST",
        credentials: "same-origin",
        headers: { "X-CSRF-Token": csrfToken },
        body: form
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setStatus("上传失败", "error");
        if (window.showToast) window.showToast(data.error || "图片上传失败");
        return;
      }
      insertAtCursor(`\n![${file.name}](${data.url})\n`);
      setStatus("图片已上传并插入", "idle");
      if (currentLayout !== "live") schedulePreview();
      if (window.showToast) window.showToast("图片已压缩落盘并插入正文");
    } catch (_) {
      setStatus("上传异常", "error");
    }
  }

  function loadSavedPrefs() {
    try {
      const savedLayout = localStorage.getItem(PREF_LAYOUT);
      if (savedLayout === "live" || savedLayout === "split" || savedLayout === "source") {
        currentLayout = savedLayout;
      }
      typewriterOn = localStorage.getItem(PREF_TYPEWRITER) === "1";
      focusModeOn = localStorage.getItem(PREF_FOCUS) === "1";
    } catch (_) {}
  }

  document.addEventListener("DOMContentLoaded", () => {
    loadSavedPrefs();
    initEditor();
    applyLayout(currentLayout, false);
    applyTypewriter(typewriterOn, false);
    applyFocusMode(focusModeOn, false);
    hydrateEditingPost();
    syncCategoryExtras();
    updateStats();

    if (els.category) els.category.addEventListener("change", syncCategoryExtras);

    document.querySelectorAll("#studioModeTabs .snow-mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => applyLayout(btn.dataset.layout, true));
    });

    if (els.typewriterBtn) {
      els.typewriterBtn.addEventListener("click", () => {
        applyTypewriter(!typewriterOn, true);
        if (window.showToast) window.showToast(typewriterOn ? "已开启打字机居中模式" : "已关闭打字机居中模式");
      });
    }

    if (els.focusModeBtn) {
      els.focusModeBtn.addEventListener("click", () => {
        applyFocusMode(!focusModeOn, true);
        if (window.showToast) window.showToast(focusModeOn ? "已开启专注段落模式" : "已关闭专注段落模式");
      });
    }

    if (els.cjkFormatBtn) {
      els.cjkFormatBtn.addEventListener("click", () => {
        if (!editor) return;
        const changed = editor.formatCjk();
        if (window.showToast) {
          window.showToast(changed ? "已自动整理中英文排版间距（⌘Z 可撤销）" : "当前排版间距已很整洁");
        }
      });
    }

    // Drag and drop image file into editor zone with liquid-glass veil
    if (els.dropZone) {
      els.dropZone.addEventListener("dragenter", (e) => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) {
          dragDepth += 1;
          els.dropZone.classList.add("is-dragging");
        }
      });
      els.dropZone.addEventListener("dragleave", () => {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) els.dropZone.classList.remove("is-dragging");
      });
      els.dropZone.addEventListener("dragover", (e) => e.preventDefault());
      els.dropZone.addEventListener("drop", (e) => {
        dragDepth = 0;
        els.dropZone.classList.remove("is-dragging");
        const files = e.dataTransfer && e.dataTransfer.files;
        if (files && files.length > 0 && files[0].type.startsWith("image/")) {
          e.preventDefault();
          uploadImageFile(files[0]);
        }
      });
    }

    if (els.uploadInput) {
      els.uploadInput.addEventListener("change", (e) => {
        const f = e.target.files && e.target.files[0];
        if (f) uploadImageFile(f);
        e.target.value = "";
      });
    }

    if (els.saveDraftBtn) els.saveDraftBtn.addEventListener("click", () => savePost("draft"));
    if (els.publishBtn) els.publishBtn.addEventListener("click", () => savePost("published"));

    document.querySelectorAll(".studio-delete-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.deleteId;
        const title = btn.dataset.deleteTitle || id;
        if (!window.confirm(`确认删除文章「${title}」吗？此操作不可撤销。`)) return;
        const resp = await fetch(`/api/admin/posts/${encodeURIComponent(id)}`, {
          method: "DELETE",
          credentials: "same-origin",
          headers: { "X-CSRF-Token": csrfToken }
        });
        if (resp.ok) {
          if (window.showToast) window.showToast("已删除文章");
          window.location.assign("/studio");
        } else {
          if (window.showToast) window.showToast(`删除失败 (HTTP ${resp.status})`);
        }
      });
    });

    // Global Cmd/Ctrl + S saves draft quickly
    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        savePost("draft");
      }
    });
  });
})();
