// Global atmosphere: frostSplash, snowfall canvas, Liquid Glass specular tracking, nav morphing, toast
(() => {
  const pageMode = document.body.dataset.page || "hero";
  let snowMotesActive = true;
  let toastTimer = null;
  let toastRemaining = 0;
  let toastStartedAt = 0;
  let toastBound = false;

  function hideToast() {
    const wrap = document.getElementById("glassToast");
    if (!wrap) return;
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    wrap.classList.remove("is-visible");
  }

  function startToastCountdown(ms) {
    const bar = document.getElementById("glassToastBar");
    toastRemaining = Math.max(200, ms);
    toastStartedAt = Date.now();
    if (bar) {
      bar.style.transition = "none";
      bar.style.transform = `scaleX(${(toastRemaining / 2800).toFixed(3)})`;
      void bar.offsetWidth;
      bar.style.transition = `transform ${toastRemaining}ms linear`;
      bar.style.transform = "scaleX(0)";
    }
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, toastRemaining);
  }

  function ensureToastInteractions() {
    if (toastBound) return;
    const card = document.getElementById("glassToastCard");
    if (!card) return;
    toastBound = true;

    card.addEventListener("click", hideToast);
    card.addEventListener("pointerenter", () => {
      if (!toastTimer) return;
      const elapsed = Date.now() - toastStartedAt;
      toastRemaining = Math.max(300, toastRemaining - elapsed);
      clearTimeout(toastTimer);
      toastTimer = null;
      const bar = document.getElementById("glassToastBar");
      if (bar) {
        const computed = window.getComputedStyle(bar).transform;
        bar.style.transition = "none";
        bar.style.transform = computed && computed !== "none" ? computed : "scaleX(0.5)";
      }
    });
    card.addEventListener("pointerleave", () => {
      const wrap = document.getElementById("glassToast");
      if (wrap && wrap.classList.contains("is-visible") && !toastTimer) {
        startToastCountdown(toastRemaining);
      }
    });
  }

  window.showToast = function showToast(msg, options = {}) {
    const wrap = document.getElementById("glassToast");
    const card = document.getElementById("glassToastCard");
    const text = document.getElementById("glassToastMsg");
    if (!wrap || !text) return;
    ensureToastInteractions();

    const tone = typeof options === "string" ? options : (options && options.tone) || "info";
    const duration = (options && Number(options.duration)) || 2800;
    const alreadyVisible = wrap.classList.contains("is-visible");

    wrap.dataset.tone = tone;
    text.textContent = String(msg);
    wrap.classList.add("is-visible");

    if (card && alreadyVisible) {
      card.classList.remove("is-pulsing");
      void card.offsetWidth;
      card.classList.add("is-pulsing");
    }

    const bar = document.getElementById("glassToastBar");
    if (bar) {
      bar.style.transition = "none";
      bar.style.transform = "scaleX(1)";
      void bar.offsetWidth;
      bar.style.transition = `transform ${duration}ms linear`;
      bar.style.transform = "scaleX(0)";
    }
    toastRemaining = duration;
    toastStartedAt = Date.now();
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, duration);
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

  document.addEventListener("DOMContentLoaded", () => {
    initFrostSplash();
    initSnowCanvas();
    attachGlassSpecularTracking();
    initNavAndScroll();
  });
})();
