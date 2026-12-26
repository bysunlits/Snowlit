// Post Detail View: Reading progress, TOC scroll-spy, font switcher, code copy
(() => {
  function initReadingProgressAndToc() {
    const progressBar = document.getElementById("readingProgressBar");
    const badge = document.getElementById("tocPercentBadge");
    const tocBtns = Array.from(document.querySelectorAll(".toc-link-btn"));
    const headings = tocBtns
      .map((b) => document.getElementById(b.dataset.tocTarget))
      .filter(Boolean);

    function onScroll() {
      const scrollTop = window.scrollY;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const pct = Math.min(100, Math.max(0, Math.round((scrollTop / maxScroll) * 100)));
      if (progressBar) progressBar.style.width = `${pct}%`;
      if (badge) badge.textContent = `${pct}%`;

      if (headings.length > 0) {
        let activeId = headings[0].id;
        for (const h of headings) {
          if (h.getBoundingClientRect().top <= 140) {
            activeId = h.id;
          }
        }
        tocBtns.forEach((btn) => {
          const active = btn.dataset.tocTarget === activeId;
          btn.classList.toggle("bg-cyan-600/10", active);
          btn.classList.toggle("text-[#1b6e84]", active);
          btn.classList.toggle("font-medium", active);
          btn.classList.toggle("text-slate-600", !active);
          const dot = btn.querySelector(".toc-dot");
          if (dot) {
            dot.classList.toggle("bg-[#2b7f95]", active);
            dot.classList.toggle("bg-slate-300", !active);
          }
        });
      }
    }

    tocBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = document.getElementById(btn.dataset.tocTarget);
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
        const drawer = document.getElementById("mobileTocDrawer");
        if (drawer) drawer.classList.add("hidden");
      });
    });

    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  function initControls() {
    const mobileBtn = document.getElementById("mobileTocBtn");
    const mobileDrawer = document.getElementById("mobileTocDrawer");
    if (mobileBtn && mobileDrawer) {
      mobileBtn.addEventListener("click", () => mobileDrawer.classList.toggle("hidden"));
    }

    const scrollTopBtn = document.getElementById("scrollTopDetailBtn");
    if (scrollTopBtn) {
      scrollTopBtn.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
    }

    const copyLinkBtn = document.getElementById("copyLinkDetailBtn");
    if (copyLinkBtn) {
      copyLinkBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(window.location.href);
          if (window.showToast) window.showToast("已复制本文链接");
        } catch (_) {}
      });
    }

    // Font size toggle
    const bodyEl = document.getElementById("detailBody");
    document.querySelectorAll(".font-size-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.font;
        if (bodyEl) {
          bodyEl.classList.toggle("text-[15.5px]", mode === "normal");
          bodyEl.classList.toggle("sm:text-[16.2px]", mode === "normal");
          bodyEl.classList.toggle("text-[17px]", mode === "relaxed");
          bodyEl.classList.toggle("sm:text-[18px]", mode === "relaxed");
        }
        document.querySelectorAll(".font-size-btn").forEach((b) => {
          const active = b.dataset.font === mode;
          b.classList.toggle("bg-white", active);
          b.classList.toggle("text-slate-900", active);
          b.classList.toggle("font-medium", active);
          b.classList.toggle("shadow-sm", active);
          b.classList.toggle("text-slate-600", !active);
        });
      });
    });

    // Copy buttons inside frosted code blocks
    document.querySelectorAll(".copy-code-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const pre = document.getElementById(btn.dataset.codeId);
        if (!pre) return;
        const lines = Array.from(pre.querySelectorAll(".code-line span:last-child")).map((s) => s.textContent);
        const text = lines.length > 0 ? lines.join("\n") : pre.textContent;
        try {
          await navigator.clipboard.writeText(text);
          if (window.showToast) window.showToast("已复制代码至剪贴板");
        } catch (_) {}
      });
    });
  }

  function initImageLightbox() {
    const bodyEl = document.getElementById("detailBody");
    if (!bodyEl) return;
    const imgs = Array.from(bodyEl.querySelectorAll("img"));
    if (imgs.length === 0) return;

    let overlay = null;
    let previewImg = null;
    let captionEl = null;

    function closeLightbox() {
      if (!overlay) return;
      overlay.classList.remove("is-open");
      overlay.setAttribute("aria-hidden", "true");
      document.body.style.overflow = "";
    }

    function ensureOverlay() {
      if (overlay) return;
      overlay = document.createElement("div");
      overlay.className = "snow-lightbox";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.setAttribute("aria-label", "图片放大预览");
      overlay.setAttribute("aria-hidden", "true");

      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "snow-lightbox-close";
      closeBtn.textContent = "ESC 关闭";
      closeBtn.addEventListener("click", closeLightbox);

      const frame = document.createElement("div");
      frame.className = "snow-lightbox-frame";
      previewImg = document.createElement("img");
      previewImg.className = "snow-lightbox-img";
      previewImg.alt = "";
      frame.appendChild(previewImg);

      captionEl = document.createElement("div");
      captionEl.className = "snow-lightbox-caption hidden";

      overlay.append(closeBtn, frame, captionEl);
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay || e.target === previewImg || e.target === frame) {
          closeLightbox();
        }
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && overlay && overlay.classList.contains("is-open")) {
          closeLightbox();
        }
      });
      document.body.appendChild(overlay);
    }

    imgs.forEach((img) => {
      img.addEventListener("click", () => {
        ensureOverlay();
        const src = img.currentSrc || img.src;
        if (!src) return;
        previewImg.src = src;
        previewImg.alt = img.alt || "";
        if (img.alt && img.alt.trim()) {
          captionEl.textContent = img.alt.trim();
          captionEl.classList.remove("hidden");
        } else {
          captionEl.textContent = "";
          captionEl.classList.add("hidden");
        }
        overlay.classList.add("is-open");
        overlay.setAttribute("aria-hidden", "false");
        document.body.style.overflow = "hidden";
      });
    });
  }

  function initHeadingAnchors() {
    const bodyEl = document.getElementById("detailBody");
    if (!bodyEl) return;
    const headings = Array.from(bodyEl.querySelectorAll("h2[id], h3[id]"));
    headings.forEach((h) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "heading-anchor-btn";
      btn.textContent = "#";
      btn.title = "复制章节直达链接";
      btn.setAttribute("aria-label", `复制「${h.textContent.trim()}」章节链接`);
      btn.addEventListener("click", async () => {
        const url = `${window.location.origin}${window.location.pathname}#${encodeURIComponent(h.id)}`;
        try {
          window.history.replaceState(null, "", `#${encodeURIComponent(h.id)}`);
        } catch (_) {}
        h.scrollIntoView({ behavior: "smooth", block: "start" });
        try {
          await navigator.clipboard.writeText(url);
          if (window.showToast) window.showToast("已复制章节直达链接");
        } catch (_) {}
      });
      h.appendChild(btn);
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    initReadingProgressAndToc();
    initControls();
    initImageLightbox();
    initHeadingAnchors();
  });
})();
