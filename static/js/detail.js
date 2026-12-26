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

    // Tactile copy buttons inside frosted code blocks
    document.querySelectorAll(".copy-code-btn").forEach((btn) => {
      const defaultLabel = btn.textContent || "复制代码";
      let resetTimer = null;
      btn.addEventListener("click", async () => {
        const pre = document.getElementById(btn.dataset.codeId);
        if (!pre) return;
        const lines = Array.from(pre.querySelectorAll(".code-line span:last-child")).map((s) => s.textContent);
        const text = lines.length > 0 ? lines.join("\n") : pre.textContent;
        try {
          await navigator.clipboard.writeText(text);
          btn.textContent = "✓ 已复制";
          btn.classList.add("is-copied");
          if (resetTimer) clearTimeout(resetTimer);
          resetTimer = setTimeout(() => {
            btn.textContent = defaultLabel;
            btn.classList.remove("is-copied");
          }, 1800);
          if (window.showToast) window.showToast("已复制代码至剪贴板");
        } catch (_) {}
      });
    });

    // Clickable line numbers (with Shift+Click range highlight) & horizontal scroll edge fades
    document.querySelectorAll(".frosted-code-block").forEach((block) => {
      const pre = block.querySelector("pre");
      const lines = Array.from(block.querySelectorAll(".code-line"));
      let lastClickedIdx = -1;

      lines.forEach((line, idx) => {
        const gutter = line.querySelector("span:first-child");
        if (!gutter) return;
        gutter.title = "点击标注此行（Shift+点击可连选区间）";
        gutter.addEventListener("click", (e) => {
          if (e.shiftKey && lastClickedIdx >= 0) {
            const start = Math.min(lastClickedIdx, idx);
            const end = Math.max(lastClickedIdx, idx);
            for (let i = start; i <= end; i++) {
              lines[i].classList.add("code-line-highlight");
            }
          } else {
            line.classList.toggle("code-line-highlight");
          }
          lastClickedIdx = idx;
        });
      });

      if (pre) {
        const syncScrollEdges = () => {
          const overflow = pre.scrollWidth - pre.clientWidth;
          block.classList.toggle("has-scroll-left", overflow > 4 && pre.scrollLeft > 4);
          block.classList.toggle("has-scroll-right", overflow > 4 && pre.scrollLeft < overflow - 4);
        };
        pre.addEventListener("scroll", syncScrollEdges, { passive: true });
        window.addEventListener("resize", syncScrollEdges, { passive: true });
        syncScrollEdges();
      }
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    initReadingProgressAndToc();
    initControls();
  });
})();
