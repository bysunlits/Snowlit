// Liquid Glass Writing Studio (/studio): Live Rust preview, instant publish, draft save, image upload
(() => {
  const csrfMeta = document.querySelector('meta[name="csrf-token"]');
  const csrfToken = csrfMeta ? csrfMeta.getAttribute("content") || "" : "";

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
    markdown: document.getElementById("studioMarkdown"),
    previewPane: document.getElementById("studioPreviewPane"),
    previewBody: document.getElementById("studioPreviewBody"),
    readTimeBadge: document.getElementById("studioReadTimeBadge"),
    wordCountBadge: document.getElementById("studioWordCountBadge"),
    syncScrollBtn: document.getElementById("studioSyncScrollBtn"),
    dropZone: document.getElementById("studioEditorDropZone"),
    statusDot: document.getElementById("studioStatusDot"),
    statusText: document.getElementById("studioStatusText"),
    saveDraftBtn: document.getElementById("studioSaveDraftBtn"),
    publishBtn: document.getElementById("studioPublishBtn"),
    uploadInput: document.getElementById("studioImageUploadInput")
  };

  let previewTimer = null;
  let syncScrollEnabled = true;
  let syncingFrom = null;
  let syncReleaseTimer = null;
  let dragDepth = 0;

  function setStatus(text, state = "idle") {
    if (els.statusText) els.statusText.textContent = text;
    if (els.statusDot) els.statusDot.dataset.state = state;
  }

  function updateWordCount() {
    if (!els.markdown || !els.wordCountBadge) return;
    const raw = els.markdown.value || "";
    const chars = raw.replace(/\s+/g, "").length;
    const lines = raw ? raw.split(/\r?\n/).length : 0;
    els.wordCountBadge.textContent = `${chars.toLocaleString()} 字 · ${lines} 行`;
  }

  function syncCategoryExtras() {
    if (!els.category) return;
    const isNarrative = els.category.value === "essay" || els.category.value === "private";
    if (els.techExtras) els.techExtras.classList.toggle("hidden", isNarrative);
    if (els.essayExtras) els.essayExtras.classList.toggle("hidden", !isNarrative);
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
      if (els.markdown) els.markdown.value = post.content_md || "";
      syncCategoryExtras();
      updateWordCount();
      requestLivePreview();
    } catch (_) {}
  }

  async function requestLivePreview() {
    if (!els.markdown || !els.previewBody) return;
    const md = els.markdown.value;
    if (!md.trim()) {
      els.previewBody.textContent = "在左侧输入 Markdown 后，这里将展示实时预览。";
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
    updateWordCount();
    setStatus("有未保存修改", "dirty");
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(requestLivePreview, 260);
  }

  function bindSyncScroll() {
    if (!els.markdown || !els.previewPane) return;

    function mirrorScroll(source, target, tag) {
      if (!syncScrollEnabled || (syncingFrom && syncingFrom !== tag)) return;
      const maxSrc = Math.max(1, source.scrollHeight - source.clientHeight);
      const ratio = source.scrollTop / maxSrc;
      const maxDst = Math.max(0, target.scrollHeight - target.clientHeight);
      syncingFrom = tag;
      target.scrollTop = ratio * maxDst;
      if (syncReleaseTimer) clearTimeout(syncReleaseTimer);
      syncReleaseTimer = setTimeout(() => {
        syncingFrom = null;
      }, 60);
    }

    els.markdown.addEventListener("scroll", () => mirrorScroll(els.markdown, els.previewPane, "editor"), { passive: true });
    els.previewPane.addEventListener("scroll", () => mirrorScroll(els.previewPane, els.markdown, "preview"), { passive: true });

    if (els.syncScrollBtn) {
      els.syncScrollBtn.addEventListener("click", () => {
        syncScrollEnabled = !syncScrollEnabled;
        els.syncScrollBtn.classList.toggle("is-active", syncScrollEnabled);
        els.syncScrollBtn.setAttribute("aria-pressed", syncScrollEnabled ? "true" : "false");
        if (window.showToast) {
          window.showToast(syncScrollEnabled ? "已开启双栏同步滚动" : "已关闭双栏同步滚动");
        }
      });
    }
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
      content_md: els.markdown ? els.markdown.value : "",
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
    } catch (err) {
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
      schedulePreview();
      if (window.showToast) window.showToast("图片已压缩落盘并插入正文");
    } catch (_) {
      setStatus("上传异常", "error");
    }
  }

  function insertAtCursor(snippet) {
    const ta = els.markdown;
    if (!ta) return;
    const start = ta.selectionStart || 0;
    const end = ta.selectionEnd || 0;
    const val = ta.value;
    ta.value = val.slice(0, start) + snippet + val.slice(end);
    ta.selectionStart = ta.selectionEnd = start + snippet.length;
    ta.focus();
  }

  document.addEventListener("DOMContentLoaded", () => {
    hydrateEditingPost();
    syncCategoryExtras();
    updateWordCount();
    bindSyncScroll();

    if (els.category) els.category.addEventListener("change", syncCategoryExtras);
    if (els.markdown) {
      els.markdown.addEventListener("input", schedulePreview);

      // Paste image directly from clipboard
      els.markdown.addEventListener("paste", (e) => {
        const items = e.clipboardData && e.clipboardData.items;
        if (!items) return;
        for (const item of items) {
          if (item.type && item.type.startsWith("image/")) {
            const file = item.getAsFile();
            if (file) {
              e.preventDefault();
              uploadImageFile(file);
              return;
            }
          }
        }
      });

      // Drag and drop image file into editor with liquid-glass veil feedback
      const dropTarget = els.dropZone || els.markdown;
      dropTarget.addEventListener("dragenter", (e) => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) {
          dragDepth += 1;
          if (els.dropZone) els.dropZone.classList.add("is-dragging");
        }
      });
      dropTarget.addEventListener("dragleave", () => {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0 && els.dropZone) els.dropZone.classList.remove("is-dragging");
      });
      dropTarget.addEventListener("dragover", (e) => e.preventDefault());
      dropTarget.addEventListener("drop", (e) => {
        dragDepth = 0;
        if (els.dropZone) els.dropZone.classList.remove("is-dragging");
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

    // Cmd/Ctrl + S saves draft quickly
    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        savePost("draft");
      }
    });
  });
})();
