// Global atmosphere: frostSplash, snowfall canvas, Liquid Glass specular tracking, nav morphing, toast
(() => {
  const pageMode = document.body.dataset.page || "hero";
  let snowMotesActive = true;
  let toastTimer = null;

  window.showToast = function showToast(msg) {
    const wrap = document.getElementById("glassToast");
    const text = document.getElementById("glassToastMsg");
    if (!wrap || !text) return;
    text.textContent = String(msg);
    wrap.classList.remove("opacity-0", "translate-y-3");
    wrap.classList.add("opacity-100", "translate-y-0");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      wrap.classList.add("opacity-0", "translate-y-3");
      wrap.classList.remove("opacity-100", "translate-y-0");
    }, 2600);
  };

  function initFrostSplash() {
    const splash = document.getElementById("frostSplash");
    const bar = document.getElementById("splashProgressBar");
    const heroImg = document.getElementById("heroImage");
    if (!splash) return;

    // Only play frost-melt splash once per browser session for snappy MPA navigation
    if (sessionStorage.getItem("snowlit_splash_seen") === "1") {
      splash.classList.add("dismissed");
      return;
    }

    let dismissed = false;
    function dismiss() {
      if (dismissed) return;
      dismissed = true;
      sessionStorage.setItem("snowlit_splash_seen", "1");
      if (bar) bar.style.width = "100%";
      setTimeout(() => splash.classList.add("dismissed"), 180);
    }

    if (bar) {
      requestAnimationFrame(() => {
        bar.style.width = "62%";
      });
    }

    if (heroImg && typeof heroImg.decode === "function") {
      heroImg.decode().then(dismiss).catch(dismiss);
    } else if (heroImg && heroImg.complete) {
      dismiss();
    } else if (heroImg) {
      heroImg.addEventListener("load", dismiss, { once: true });
      heroImg.addEventListener("error", dismiss, { once: true });
    }

    // Hard timeout safety net so splash never blocks rendering
    setTimeout(dismiss, 1400);
  }

  function initSnowCanvas() {
    const canvas = document.getElementById("iceMotesCanvas");
    const heroImg = document.getElementById("heroImage");
    const heroSection = document.getElementById("heroSection");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 0;
    let height = 0;
    const motes = [];
    const MOTE_COUNT = 42;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    for (let i = 0; i < MOTE_COUNT; i++) {
      motes.push({
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        r: 1.2 + Math.random() * 2.2,
        vx: 0.10 + Math.random() * 0.22,
        vy: 0.22 + Math.random() * 0.36,
        phase: Math.random() * Math.PI * 2,
        warm: Math.random() > 0.55
      });
    }

    resize();
    window.addEventListener("resize", resize);

    let targetPx = 0, targetPy = 0, curPx = 0, curPy = 0;
    if (heroSection && heroImg) {
      heroSection.addEventListener("pointermove", (e) => {
        const rect = heroSection.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
        const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
        targetPx = -nx * 14;
        targetPy = -ny * 10;
      });
      heroSection.addEventListener("pointerleave", () => {
        targetPx = 0;
        targetPy = 0;
      });
    }

    function tick() {
      if (heroImg && pageMode === "hero") {
        curPx += (targetPx - curPx) * 0.06;
        curPy += (targetPy - curPy) * 0.06;
        heroImg.style.transform = `translate3d(${curPx.toFixed(2)}px, ${curPy.toFixed(2)}px, 0) scale(1.035)`;
      }

      ctx.clearRect(0, 0, width, height);
      if (snowMotesActive) {
        const isDetail = pageMode === "detail" || pageMode === "about" || pageMode === "studio";
        const onHero = pageMode === "hero" && window.scrollY < window.innerHeight * 0.72;
        const activeCount = isDetail ? Math.floor(motes.length * 0.62) : motes.length;
        const speedScale = isDetail ? 0.72 : 1.0;

        for (let i = 0; i < activeCount; i++) {
          const m = motes[i];
          m.phase += 0.015 * speedScale;
          m.x += (m.vx + Math.sin(m.phase) * 0.22) * speedScale;
          m.y += m.vy * speedScale;
          if (m.y > height + 10) {
            m.y = -10;
            m.x = Math.random() * width;
          }
          if (m.x > width + 10) m.x = -10;

          const pulse = 0.5 + 0.5 * Math.sin(m.phase * 1.3);
          ctx.beginPath();
          ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);

          if (onHero) {
            const alpha = 0.30 + 0.45 * pulse;
            ctx.fillStyle = m.warm
              ? `rgba(255, 238, 212, ${alpha.toFixed(3)})`
              : `rgba(232, 250, 255, ${alpha.toFixed(3)})`;
          } else {
            const baseAlpha = isDetail ? 0.16 : 0.26;
            const alpha = baseAlpha + (isDetail ? 0.14 : 0.24) * pulse;
            ctx.fillStyle = m.warm
              ? `rgba(229, 155, 96, ${(alpha * 0.72).toFixed(3)})`
              : `rgba(104, 174, 196, ${alpha.toFixed(3)})`;
          }
          ctx.fill();
        }
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function attachGlassSpecularTracking() {
    document.addEventListener("pointermove", (e) => {
      const cards = document.querySelectorAll(".liquid-glass-interactive");
      cards.forEach((card) => {
        const rect = card.getBoundingClientRect();
        if (
          e.clientX >= rect.left - 80 &&
          e.clientX <= rect.right + 80 &&
          e.clientY >= rect.top - 80 &&
          e.clientY <= rect.bottom + 80
        ) {
          card.style.setProperty("--mx", `${(e.clientX - rect.left).toFixed(0)}px`);
          card.style.setProperty("--my", `${(e.clientY - rect.top).toFixed(0)}px`);
        }
      });
    });
  }

  function initNavAndScroll() {
    const navCapsule = document.getElementById("topNavCapsule");
    const toggleBtn = document.getElementById("toggleSnowMotesBtn");
    const dot = document.getElementById("snowMoteDot");
    const label = document.getElementById("snowMoteLabel");
    const scrollCue = document.getElementById("heroScrollCueBtn");
    const backTop = document.getElementById("footerBackTopBtn");

    if (toggleBtn) {
      toggleBtn.addEventListener("click", () => {
        snowMotesActive = !snowMotesActive;
        if (dot) {
          dot.className = snowMotesActive
            ? "h-1.5 w-1.5 rounded-full bg-[#3b97ad] shadow-[0_0_6px_rgba(59,151,173,0.75)]"
            : "h-1.5 w-1.5 rounded-full bg-slate-300";
        }
        if (label) label.textContent = snowMotesActive ? "落雪" : "静谧";
      });
    }

    if (scrollCue) {
      scrollCue.addEventListener("click", () => {
        const bento = document.getElementById("bentoSection");
        if (bento) bento.scrollIntoView({ behavior: "smooth" });
      });
    }

    if (backTop) {
      backTop.addEventListener("click", () => {
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }

    if (pageMode === "hero" && navCapsule) {
      const onScroll = () => {
        const y = window.scrollY;
        navCapsule.classList.toggle("scrolled", y > window.innerHeight * 0.42);
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      onScroll();
    }
  }

  function initNavSlidingPill() {
    const nav = document.getElementById("topNavPills");
    const activePill = document.getElementById("navSlidingPill");
    const hoverPill = document.getElementById("navHoverPill");
    if (!nav || !activePill) return;

    const links = Array.from(nav.querySelectorAll(".nav-pill-btn"));
    if (links.length === 0) return;

    let activeKey = pageMode === "about" ? "about" : (pageMode === "hero" ? "hero" : "");
    let initialized = false;

    function findLink(key) {
      return links.find((a) => a.dataset.nav === key) || null;
    }

    function placePill(pillEl, targetEl, instant = false) {
      if (!pillEl || !targetEl) {
        if (pillEl) pillEl.style.opacity = "0";
        return;
      }
      if (instant) {
        const prev = pillEl.style.transition;
        pillEl.style.transition = "none";
        pillEl.style.width = `${targetEl.offsetWidth}px`;
        pillEl.style.transform = `translate3d(${targetEl.offsetLeft}px, 0, 0)`;
        pillEl.style.opacity = "1";
        void pillEl.offsetWidth;
        pillEl.style.transition = prev;
      } else {
        pillEl.style.width = `${targetEl.offsetWidth}px`;
        pillEl.style.transform = `translate3d(${targetEl.offsetLeft}px, 0, 0)`;
        pillEl.style.opacity = "1";
      }
    }

    function setActive(key, instant = false) {
      activeKey = key;
      const target = findLink(key);
      links.forEach((a) => {
        const isCurrent = a === target;
        a.classList.toggle("is-active", isCurrent);
        a.classList.toggle("text-slate-900", isCurrent);
        a.classList.toggle("text-slate-600", !isCurrent);
        if (isCurrent) a.setAttribute("aria-current", "page");
        else a.removeAttribute("aria-current");
      });
      placePill(activePill, target, instant);
    }

    // Hover preview ghost pill
    if (hoverPill) {
      links.forEach((a) => {
        a.addEventListener("pointerenter", () => {
          if (a.dataset.nav === activeKey) {
            hoverPill.style.opacity = "0";
            return;
          }
          placePill(hoverPill, a, hoverPill.style.opacity !== "1");
        });
      });
      nav.addEventListener("pointerleave", () => {
        hoverPill.style.opacity = "0";
      });
    }

    // Smooth homepage section scroll-spy and anchor clicks
    if (pageMode === "hero") {
      const bentoEl = document.getElementById("bentoSection");
      const writingEl = document.getElementById("writingSection");

      links.forEach((a) => {
        a.addEventListener("click", (e) => {
          const targetKey = a.dataset.nav;
          if (targetKey === "hero") {
            e.preventDefault();
            window.scrollTo({ top: 0, behavior: "smooth" });
            setActive("hero");
          } else if (targetKey === "bento" && bentoEl) {
            e.preventDefault();
            bentoEl.scrollIntoView({ behavior: "smooth" });
            setActive("bento");
          } else if (targetKey === "writing" && writingEl) {
            e.preventDefault();
            writingEl.scrollIntoView({ behavior: "smooth" });
            setActive("writing");
          }
        });
      });

      const updateScrollSpy = () => {
        const threshold = window.innerHeight * 0.36;
        let nextKey = "hero";
        if (writingEl && writingEl.getBoundingClientRect().top <= threshold) {
          nextKey = "writing";
        } else if (bentoEl && bentoEl.getBoundingClientRect().top <= threshold + 80) {
          nextKey = "bento";
        }
        if (nextKey !== activeKey || !initialized) {
          setActive(nextKey, !initialized);
          initialized = true;
        }
      };

      window.addEventListener("scroll", updateScrollSpy, { passive: true });
      updateScrollSpy();
    } else {
      setActive(activeKey, true);
      initialized = true;
    }

    nav.classList.add("nav-pill-ready");

    const realign = () => placePill(activePill, findLink(activeKey), true);
    window.addEventListener("resize", realign);
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(realign);
      ro.observe(nav);
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(realign).catch(() => {});
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    initFrostSplash();
    initSnowCanvas();
    attachGlassSpecularTracking();
    initNavAndScroll();
    initNavSlidingPill();
  });
})();
