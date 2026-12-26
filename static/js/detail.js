// Post Detail View: Reading progress, fluid TOC rail scroll-spy, Back-to-Top progress orb, font switcher, code copy
(() => {
  const FONT_STORAGE_KEY = "snowlit_reading_font";

  function createProgressTopOrb() {
    const btn = document.createElement("button");
    btn.id = "readingBackTopOrb";
    btn.type = "button";
    btn.className = "reading-top-orb liquid-glass liquid-glass-interactive focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3b97ad]/50";
    btn.title = "回到顶部";
    btn.setAttribute("aria-label", "回到顶部");

    const svgNS = "http://www.w3.org/2000/svg";
    const ringSvg = document.createElementNS(svgNS, "svg");
    ringSvg.setAttribute("viewBox", "0 0 44 44");
    ringSvg.setAttribute("aria-hidden", "true");
    ringSvg.setAttribute("class", "orb-ring");

    const track = document.createElementNS(svgNS, "circle");
    track.setAttribute("cx", "22");
    track.setAttribute("cy", "22");
    track.setAttribute("r", "19.5");
    track.setAttribute("fill", "none");
    track.setAttribute("stroke", "rgba(146, 179, 202, 0.24)");
    track.setAttribute("stroke-width", "2");

    const radius = 19.5;
    const circumference = 2 * Math.PI * radius;
    const progress = document.createElementNS(svgNS, "circle");
    progress.setAttribute("cx", "22");
    progress.setAttribute("cy", "22");
    progress.setAttribute("r", String(radius));
    progress.setAttribute("fill", "none");
    progress.setAttribute("stroke", "#2b7f95");
    progress.setAttribute("stroke-width", "2");
    progress.setAttribute("stroke-linecap", "round");
    progress.setAttribute("stroke-dasharray", circumference.toFixed(2));
    progress.setAttribute("stroke-dashoffset", circumference.toFixed(2));
    progress.setAttribute("class", "orb-ring-progress");

    ringSvg.append(track, progress);

    const arrowSvg = document.createElementNS(svgNS, "svg");
    arrowSvg.setAttribute("viewBox", "0 0 24 24");
    arrowSvg.setAttribute("fill", "none");
    arrowSvg.setAttribute("stroke", "currentColor");
    arrowSvg.setAttribute("stroke-width", "2.1");
    arrowSvg.setAttribute("stroke-linecap", "round");
    arrowSvg.setAttribute("stroke-linejoin", "round");
    arrowSvg.setAttribute("aria-hidden", "true");
    arrowSvg.setAttribute("class", "relative z-10 w-4 h-4");
    const arrowPath = document.createElementNS(svgNS, "path");
    arrowPath.setAttribute("d", "M12 19V5M6 11l6-6 6 6");
    arrowSvg.appendChild(arrowPath);

    btn.append(ringSvg, arrowSvg);
    btn.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    document.body.appendChild(btn);
    return {
      el: btn,
      update(pct, scrollTop) {
        const offset = circumference * (1 - pct / 100);
        progress.setAttribute("stroke-dashoffset", offset.toFixed(2));
        btn.classList.toggle("is-visible", scrollTop > 320);
        btn.setAttribute("aria-label", `回到顶部（已阅读 ${pct}%）`);
      }
    };
  }

  function initReadingProgressAndToc() {
    const progressBar = document.getElementById("readingProgressBar");
    const badge = document.getElementById("tocPercentBadge");
    const desktopToc = document.getElementById("desktopTocList");
    const tocBtns = Array.from(document.querySelectorAll(".toc-link-btn"));
    const desktopTocBtns = desktopToc ? Array.from(desktopToc.querySelectorAll(".toc-link-btn")) : [];
    const headings = tocBtns
      .map((b) => document.getElementById(b.dataset.tocTarget))
      .filter(Boolean);

    // Mount vertical sliding liquid-glass rail inside desktop TOC
    let tocRail = null;
    if (desktopToc && desktopTocBtns.length > 0) {
      tocRail = document.createElement("span");
      tocRail.className = "toc-active-rail";
      tocRail.setAttribute("aria-hidden", "true");
      desktopToc.prepend(tocRail);
      desktopToc.classList.add("toc-rail-ready");
    }

    const orb = createProgressTopOrb();
    let currentActiveId = "";

    function moveTocRail(targetBtn, instant = false) {
      if (!tocRail || !targetBtn) return;
      if (instant) {
        const prev = tocRail.style.transition;
        tocRail.style.transition = "none";
        tocRail.style.height = `${targetBtn.offsetHeight}px`;
        tocRail.style.transform = `translate3d(0, ${targetBtn.offsetTop}px, 0)`;
        tocRail.style.opacity = "1";
        void tocRail.offsetWidth;
        tocRail.style.transition = prev;
      } else {
        tocRail.style.height = `${targetBtn.offsetHeight}px`;
        tocRail.style.transform = `translate3d(0, ${targetBtn.offsetTop}px, 0)`;
        tocRail.style.opacity = "1";
      }
    }

    function onScroll(instantRail = false) {
      const scrollTop = window.scrollY;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const pct = Math.min(100, Math.max(0, Math.round((scrollTop / maxScroll) * 100)));
      if (progressBar) progressBar.style.width = `${pct}%`;
      if (badge) badge.textContent = `${pct}%`;
      orb.update(pct, scrollTop);

      if (headings.length > 0) {
        let activeId = headings[0].id;
        for (const h of headings) {
          if (h.getBoundingClientRect().top <= 140) {
            activeId = h.id;
          }
        }
        const changed = activeId !== currentActiveId;
        currentActiveId = activeId;

        tocBtns.forEach((btn) => {
          const active = btn.dataset.tocTarget === activeId;
          btn.classList.toggle("is-toc-active", active);
          btn.classList.toggle("bg-cyan-600/10", active);
          btn.classList.toggle("text-[#1b6e84]", active);
          btn.classList.toggle("font-medium", active);
          btn.classList.toggle("text-slate-600", !active);
          if (active) btn.setAttribute("aria-current", "location");
          else btn.removeAttribute("aria-current");
          const dot = btn.querySelector(".toc-dot");
          if (dot) {
            dot.classList.toggle("bg-[#2b7f95]", active);
            dot.classList.toggle("bg-slate-300", !active);
          }
        });

        if (tocRail && (changed || instantRail)) {
          const activeDesktopBtn = desktopTocBtns.find((b) => b.dataset.tocTarget === activeId);
          moveTocRail(activeDesktopBtn, instantRail);
        }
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

    window.addEventListener("scroll", () => onScroll(false), { passive: true });
    window.addEventListener("resize", () => onScroll(true), { passive: true });
    onScroll(true);
  }

  function initControls() {
    const mobileBtn = document.getElementById("mobileTocBtn");
    const mobileDrawer = document.getElementById("mobileTocDrawer");
    if (mobileBtn && mobileDrawer) {
      mobileBtn.addEventListener("click", () => {
        const isOpen = !mobileDrawer.classList.toggle("hidden");
        mobileBtn.setAttribute("aria-expanded", isOpen ? "true" : "false");
      });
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

    // Font size toggle with localStorage persistence
    const bodyEl = document.getElementById("detailBody");
    const fontBtns = Array.from(document.querySelectorAll(".font-size-btn"));

    function applyFontMode(mode, persist = true) {
      const normalized = mode === "relaxed" ? "relaxed" : "normal";
      if (bodyEl) {
        bodyEl.classList.toggle("text-[15.5px]", normalized === "normal");
        bodyEl.classList.toggle("sm:text-[16.2px]", normalized === "normal");
        bodyEl.classList.toggle("text-[17px]", normalized === "relaxed");
        bodyEl.classList.toggle("sm:text-[18px]", normalized === "relaxed");
      }
      fontBtns.forEach((b) => {
        const active = b.dataset.font === normalized;
        b.classList.toggle("bg-white", active);
        b.classList.toggle("text-slate-900", active);
        b.classList.toggle("font-medium", active);
        b.classList.toggle("shadow-sm", active);
        b.classList.toggle("text-slate-600", !active);
        b.setAttribute("aria-pressed", active ? "true" : "false");
      });
      if (persist) {
        try {
          localStorage.setItem(FONT_STORAGE_KEY, normalized);
        } catch (_) {}
      }
    }

    if (fontBtns.length > 0) {
      try {
        const savedFont = localStorage.getItem(FONT_STORAGE_KEY);
        if (savedFont === "relaxed" || savedFont === "normal") {
          applyFontMode(savedFont, false);
        }
      } catch (_) {}

      fontBtns.forEach((btn) => {
        btn.addEventListener("click", () => applyFontMode(btn.dataset.font, true));
      });
    }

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

  document.addEventListener("DOMContentLoaded", () => {
    initReadingProgressAndToc();
    initControls();
  });
})();
