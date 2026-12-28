// Global atmosphere: frostSplash, snowfall canvas, Liquid Glass specular tracking, nav morphing, toast
(() => {
  const pageMode = document.body.dataset.page || "hero";
  const SNOW_STORAGE_KEY = "snowlit_snow_active";
  const prefersReducedMotion = Boolean(
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  function readInitialSnowState() {
    if (prefersReducedMotion) return false;
    try {
      const saved = localStorage.getItem(SNOW_STORAGE_KEY);
      if (saved === "0") return false;
      if (saved === "1") return true;
    } catch (_) {}
    return true;
  }

  let snowMotesActive = readInitialSnowState();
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
    const ripples = [];
    const bursts = [];
    const MOTE_COUNT = 54;
    let snowFade = snowMotesActive ? 1 : 0;
    let paused = document.hidden;
    let rafId = 0;

    // Gentle pointer breeze state
    const pointer = { x: -9999, y: -9999, vx: 0, vy: 0, active: false };
    let lastClientX = null;
    let lastClientY = null;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // 3 optical depth planes: 0 = far bokeh, 1 = mid drifting mote, 2 = near crystal glint
    for (let i = 0; i < MOTE_COUNT; i++) {
      const roll = Math.random();
      const depth = roll < 0.28 ? 0 : (roll < 0.78 ? 1 : 2);
      const radius = depth === 0
        ? 2.8 + Math.random() * 2.4
        : (depth === 1 ? 1.3 + Math.random() * 1.5 : 1.0 + Math.random() * 1.1);
      const depthSpeed = depth === 0 ? 0.55 : (depth === 1 ? 1.0 : 1.38);

      motes.push({
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        r: radius,
        depth,
        vx: (0.08 + Math.random() * 0.20) * depthSpeed,
        vy: (0.20 + Math.random() * 0.34) * depthSpeed,
        breezeX: 0,
        breezeY: 0,
        phase: Math.random() * Math.PI * 2,
        warm: Math.random() > 0.56
      });
    }

    resize();
    window.addEventListener("resize", resize);

    const heroVeil = document.getElementById("heroScrollVeil");
    const heroCueWrap = document.getElementById("heroScrollCueWrap");
    const reduceMotion = Boolean(
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );

    let targetPx = 0, targetPy = 0, curPx = 0, curPy = 0;
    let targetMelt = 0, curMelt = 0;
    let breathPhase = 0;

    function updateHeroMeltTarget() {
      if (!heroSection) return;
      const h = Math.max(1, heroSection.offsetHeight || window.innerHeight);
      targetMelt = Math.min(1, Math.max(0, window.scrollY / h));
    }

    if (heroSection && heroImg) {
      heroSection.addEventListener("pointermove", (e) => {
        if (reduceMotion) return;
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
      window.addEventListener("scroll", updateHeroMeltTarget, { passive: true });
      window.addEventListener("resize", updateHeroMeltTarget, { passive: true });
      updateHeroMeltTarget();
    }

    document.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      if (lastClientX !== null && lastClientY !== null) {
        const dx = Math.max(-28, Math.min(28, e.clientX - lastClientX));
        const dy = Math.max(-28, Math.min(28, e.clientY - lastClientY));
        pointer.vx = pointer.vx * 0.65 + dx * 0.35;
        pointer.vy = pointer.vy * 0.65 + dy * 0.35;
      }
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
      lastClientX = e.clientX;
      lastClientY = e.clientY;
    }, { passive: true });

    document.addEventListener("pointerleave", () => {
      pointer.active = false;
      lastClientX = null;
      lastClientY = null;
    });

    // Click on ambient whitespace or hero releases a delicate ice-crystal ripple
    document.addEventListener("click", (e) => {
      if (!snowMotesActive || prefersReducedMotion) return;
      const interactive = e.target && e.target.closest
        ? e.target.closest("a, button, input, textarea, select, label, pre, code, .linux-term-window")
        : null;
      if (interactive) return;

      const onHero = pageMode === "hero" && window.scrollY < window.innerHeight * 0.72;
      ripples.push({
        x: e.clientX,
        y: e.clientY,
        r: 4,
        maxR: onHero ? 44 : 34,
        alpha: onHero ? 0.55 : 0.36,
        onHero
      });

      const sparkCount = onHero ? 9 : 6;
      for (let i = 0; i < sparkCount; i++) {
        const angle = (Math.PI * 2 * i) / sparkCount + (Math.random() - 0.5) * 0.35;
        const speed = 0.9 + Math.random() * 1.4;
        bursts.push({
          x: e.clientX,
          y: e.clientY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.25,
          r: 1.1 + Math.random() * 1.3,
          life: 1,
          warm: Math.random() > 0.55,
          onHero
        });
      }
    });

    function drawCrystalGlint(x, y, r, alpha, warm, onHero) {
      const arm = r * 2.7;
      ctx.save();
      ctx.strokeStyle = onHero
        ? (warm ? `rgba(255, 244, 224, ${(alpha * 0.85).toFixed(3)})` : `rgba(240, 252, 255, ${(alpha * 0.9).toFixed(3)})`)
        : (warm ? `rgba(229, 155, 96, ${(alpha * 0.65).toFixed(3)})` : `rgba(72, 158, 178, ${(alpha * 0.72).toFixed(3)})`);
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(x - arm, y);
      ctx.lineTo(x + arm, y);
      ctx.moveTo(x, y - arm);
      ctx.lineTo(x, y + arm);
      ctx.stroke();
      ctx.restore();
    }

    function tick() {
      if (paused) {
        rafId = 0;
        return;
      }

      if (heroImg && pageMode === "hero") {
        curPx += (targetPx - curPx) * 0.06;
        curPy += (targetPy - curPy) * 0.06;
        curMelt += (targetMelt - curMelt) * 0.14;

        if (!reduceMotion) {
          breathPhase += 0.0065;
          const breathScale = 0.0055 * (0.5 + 0.5 * Math.sin(breathPhase));
          const parallaxY = curMelt * 82;
          const scale = 1.035 + breathScale + curMelt * 0.05;
          const blurPx = curMelt > 0.05 ? Math.min(4.5, curMelt * 5.2) : 0;
          heroImg.style.transform = `translate3d(${curPx.toFixed(2)}px, ${(curPy + parallaxY).toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
          heroImg.style.filter = blurPx > 0.05
            ? `contrast(1.015) saturate(1.03) blur(${blurPx.toFixed(2)}px)`
            : "contrast(1.015) saturate(1.03)";
        }

        if (heroVeil) {
          const veilOpacity = Math.min(0.88, Math.pow(curMelt, 1.25) * 0.92);
          heroVeil.style.opacity = veilOpacity.toFixed(3);
        }

        if (heroCueWrap) {
          const cueAlpha = Math.max(0, 1 - curMelt * 3.6);
          const cueLift = curMelt * -18;
          heroCueWrap.style.opacity = cueAlpha.toFixed(3);
          heroCueWrap.style.transform = `translate3d(0, ${cueLift.toFixed(1)}px, 0)`;
          heroCueWrap.style.pointerEvents = cueAlpha < 0.05 ? "none" : "";
        }
      }

      const targetFade = snowMotesActive ? 1 : 0;
      snowFade += (targetFade - snowFade) * 0.08;
      if (Math.abs(targetFade - snowFade) < 0.004) snowFade = targetFade;

      pointer.vx *= 0.9;
      pointer.vy *= 0.9;

      ctx.clearRect(0, 0, width, height);

      if (snowFade > 0.005) {
        const isDetail = pageMode === "detail" || pageMode === "about" || pageMode === "studio";
        const onHero = pageMode === "hero" && window.scrollY < window.innerHeight * 0.72;
        const activeCount = isDetail ? Math.floor(motes.length * 0.62) : motes.length;
        const speedScale = isDetail ? 0.72 : 1.0;
        const breezeRadius = 148;
        const breezeRadiusSq = breezeRadius * breezeRadius;
        const breezeSpeed = Math.hypot(pointer.vx, pointer.vy);

        for (let i = 0; i < activeCount; i++) {
          const m = motes[i];
          m.phase += (0.013 + m.depth * 0.004) * speedScale;

          if (pointer.active && breezeSpeed > 0.25) {
            const dx = m.x - pointer.x;
            const dy = m.y - pointer.y;
            const distSq = dx * dx + dy * dy;
            if (distSq < breezeRadiusSq) {
              const dist = Math.sqrt(distSq) || 1;
              const falloff = 1 - dist / breezeRadius;
              const depthGain = m.depth === 0 ? 0.25 : (m.depth === 1 ? 0.62 : 1.05);
              // Combine directional wake with subtle radial parting
              m.breezeX += (pointer.vx * 0.055 + (dx / dist) * 0.14) * falloff * depthGain;
              m.breezeY += (pointer.vy * 0.055 + (dy / dist) * 0.14) * falloff * depthGain;
            }
          }

          m.breezeX *= 0.94;
          m.breezeY *= 0.94;

          m.x += (m.vx + Math.sin(m.phase) * (0.18 + m.depth * 0.06)) * speedScale + m.breezeX;
          m.y += m.vy * speedScale + m.breezeY;

          if (m.y > height + 14) {
            m.y = -12;
            m.x = Math.random() * width;
            m.breezeX = 0;
            m.breezeY = 0;
          } else if (m.y < -18) {
            m.y = height + 10;
          }
          if (m.x > width + 14) m.x = -12;
          else if (m.x < -14) m.x = width + 12;

          const pulse = 0.5 + 0.5 * Math.sin(m.phase * 1.35);
          let alpha;
          if (onHero) {
            const depthOpacity = m.depth === 0 ? 0.52 : (m.depth === 1 ? 0.85 : 1.0);
            alpha = (0.28 + 0.46 * pulse) * depthOpacity * snowFade;
          } else {
            const baseAlpha = isDetail ? 0.14 : 0.22;
            const depthOpacity = m.depth === 0 ? 0.45 : (m.depth === 1 ? 0.85 : 1.0);
            alpha = (baseAlpha + (isDetail ? 0.13 : 0.22) * pulse) * depthOpacity * snowFade;
          }

          if (m.depth === 0) {
            // Far plane soft bokeh halo
            const grad = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.r * 1.75);
            if (onHero) {
              const rgb = m.warm ? "255, 240, 218" : "230, 248, 255";
              grad.addColorStop(0, `rgba(${rgb}, ${alpha.toFixed(3)})`);
              grad.addColorStop(1, `rgba(${rgb}, 0)`);
            } else {
              const rgb = m.warm ? "229, 155, 96" : "104, 174, 196";
              grad.addColorStop(0, `rgba(${rgb}, ${(alpha * 0.78).toFixed(3)})`);
              grad.addColorStop(1, `rgba(${rgb}, 0)`);
            }
            ctx.beginPath();
            ctx.arc(m.x, m.y, m.r * 1.75, 0, Math.PI * 2);
            ctx.fillStyle = grad;
            ctx.fill();
          } else {
            ctx.beginPath();
            ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
            if (onHero) {
              ctx.fillStyle = m.warm
                ? `rgba(255, 238, 212, ${alpha.toFixed(3)})`
                : `rgba(232, 250, 255, ${alpha.toFixed(3)})`;
            } else {
              ctx.fillStyle = m.warm
                ? `rgba(229, 155, 96, ${(alpha * 0.72).toFixed(3)})`
                : `rgba(104, 174, 196, ${alpha.toFixed(3)})`;
            }
            ctx.fill();

            if (m.depth === 2 && pulse > 0.74) {
              drawCrystalGlint(m.x, m.y, m.r, alpha * (pulse - 0.55) * 1.8, m.warm, onHero);
            }
          }
        }
      }

      // Render click snow-crystal ripple rings
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.r += (rp.maxR - rp.r) * 0.11;
        rp.alpha *= 0.91;
        if (rp.alpha < 0.015) {
          ripples.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.strokeStyle = rp.onHero
          ? `rgba(255, 255, 255, ${rp.alpha.toFixed(3)})`
          : `rgba(72, 158, 178, ${(rp.alpha * 0.7).toFixed(3)})`;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }

      // Render burst ice sparks
      for (let i = bursts.length - 1; i >= 0; i--) {
        const sp = bursts[i];
        sp.x += sp.vx;
        sp.y += sp.vy;
        sp.vx *= 0.95;
        sp.vy = sp.vy * 0.95 + 0.025;
        sp.life -= 0.026;
        if (sp.life <= 0) {
          bursts.splice(i, 1);
          continue;
        }
        const a = sp.life * (sp.onHero ? 0.75 : 0.48);
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.r * sp.life, 0, Math.PI * 2);
        ctx.fillStyle = sp.onHero
          ? (sp.warm ? `rgba(255, 240, 214, ${a.toFixed(3)})` : `rgba(235, 251, 255, ${a.toFixed(3)})`)
          : (sp.warm ? `rgba(229, 155, 96, ${a.toFixed(3)})` : `rgba(59, 151, 173, ${a.toFixed(3)})`);
        ctx.fill();
      }

      rafId = requestAnimationFrame(tick);
    }

    document.addEventListener("visibilitychange", () => {
      paused = document.hidden;
      if (!paused && !rafId) {
        rafId = requestAnimationFrame(tick);
      }
    });

    if (!paused) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function attachGlassSpecularTracking() {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let pointerX = 0;
    let pointerY = 0;
    let rafPending = false;
    const PROX_MARGIN = 120;

    function updateCards() {
      rafPending = false;
      const cards = document.querySelectorAll(".liquid-glass-interactive");
      cards.forEach((card) => {
        const rect = card.getBoundingClientRect();
        const dxEdge = Math.max(rect.left - pointerX, 0, pointerX - rect.right);
        const dyEdge = Math.max(rect.top - pointerY, 0, pointerY - rect.bottom);
        const dist = Math.hypot(dxEdge, dyEdge);

        if (dist <= PROX_MARGIN) {
          const localX = pointerX - rect.left;
          const localY = pointerY - rect.top;
          const cx = rect.width * 0.5;
          const cy = rect.height * 0.5;
          const angleDeg = (Math.atan2(localY - cy, localX - cx) * 180) / Math.PI + 90;
          const prox = Math.max(0, Math.min(1, 1 - dist / PROX_MARGIN));

          card.style.setProperty("--mx", `${localX.toFixed(1)}px`);
          card.style.setProperty("--my", `${localY.toFixed(1)}px`);
          card.style.setProperty("--glass-angle", `${angleDeg.toFixed(1)}deg`);
          card.style.setProperty("--glass-prox", prox.toFixed(3));
        } else if (card.style.getPropertyValue("--glass-prox") !== "0") {
          card.style.setProperty("--glass-prox", "0");
        }
      });
    }

    document.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      pointerX = e.clientX;
      pointerY = e.clientY;
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(updateCards);
      }
    }, { passive: true });

    document.addEventListener("pointerleave", () => {
      document.querySelectorAll(".liquid-glass-interactive").forEach((card) => {
        card.style.setProperty("--glass-prox", "0");
      });
    });
  }

  function syncSnowToggleUi(dot, label, btn) {
    if (dot) {
      dot.className = snowMotesActive
        ? "h-1.5 w-1.5 rounded-full bg-[#3b97ad] shadow-[0_0_6px_rgba(59,151,173,0.75)] transition-all duration-300"
        : "h-1.5 w-1.5 rounded-full bg-slate-300 transition-all duration-300";
    }
    if (label) label.textContent = snowMotesActive ? "落雪" : "静谧";
    if (btn) btn.setAttribute("aria-pressed", snowMotesActive ? "true" : "false");
  }

  function initNavAndScroll() {
    const navCapsule = document.getElementById("topNavCapsule");
    const toggleBtn = document.getElementById("toggleSnowMotesBtn");
    const dot = document.getElementById("snowMoteDot");
    const label = document.getElementById("snowMoteLabel");
    const scrollCue = document.getElementById("heroScrollCueBtn");
    const backTop = document.getElementById("footerBackTopBtn");

    syncSnowToggleUi(dot, label, toggleBtn);

    if (toggleBtn) {
      toggleBtn.addEventListener("click", () => {
        snowMotesActive = !snowMotesActive;
        try {
          localStorage.setItem(SNOW_STORAGE_KEY, snowMotesActive ? "1" : "0");
        } catch (_) {}
        syncSnowToggleUi(dot, label, toggleBtn);
        if (window.showToast) {
          window.showToast(snowMotesActive ? "已开启微风落雪" : "已切换至静谧模式");
        }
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

  function initScrollReveal() {
    const targets = Array.from(document.querySelectorAll("[data-snow-reveal]"));
    if (targets.length === 0) return;

    const reduceMotion = Boolean(
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
    if (reduceMotion || typeof IntersectionObserver === "undefined") {
      targets.forEach((el) => el.classList.add("is-revealed", "is-reveal-settled"));
      return;
    }

    document.documentElement.classList.add("js-reveal-ready");

    function revealEl(el, delayMs) {
      if (el.classList.contains("is-revealed")) return;
      el.style.setProperty("--reveal-delay", `${delayMs}ms`);
      el.classList.add("is-revealed");
      setTimeout(() => {
        el.classList.add("is-reveal-settled");
        el.style.removeProperty("--reveal-delay");
      }, delayMs + 760);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        let waveIdx = 0;
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const el = entry.target;
          observer.unobserve(el);
          const customDelay = Number(el.dataset.revealDelay || 0);
          const delayMs = customDelay > 0 ? customDelay : Math.min(260, waveIdx * 65);
          waveIdx += 1;
          revealEl(el, delayMs);
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -48px 0px" }
    );

    const viewportH = window.innerHeight || 800;
    let initialWave = 0;
    targets.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < viewportH * 0.92) {
        revealEl(el, Math.min(240, initialWave * 55));
        initialWave += 1;
      } else {
        observer.observe(el);
      }
    });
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

  function initAmbientCausticsDrift() {
    const ambient = document.querySelector(".ambient-snow-canvas");
    if (!ambient) return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let targetX = 0, targetY = 0, curX = 0, curY = 0;
    let targetScrollY = 0, curScrollY = 0;
    let rafId = 0;

    function schedule() {
      if (rafId) return;
      rafId = requestAnimationFrame(step);
    }

    function step() {
      rafId = 0;
      curX += (targetX - curX) * 0.05;
      curY += (targetY - curY) * 0.05;
      curScrollY += (targetScrollY - curScrollY) * 0.08;

      ambient.style.setProperty("--ambient-shift-x", `${curX.toFixed(2)}px`);
      ambient.style.setProperty("--ambient-shift-y", `${curY.toFixed(2)}px`);
      ambient.style.setProperty("--ambient-scroll-y", `${curScrollY.toFixed(2)}px`);

      if (
        Math.abs(targetX - curX) > 0.08 ||
        Math.abs(targetY - curY) > 0.08 ||
        Math.abs(targetScrollY - curScrollY) > 0.08
      ) {
        schedule();
      }
    }

    const onScroll = () => {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, window.scrollY / maxScroll));
      targetScrollY = (progress - 0.5) * -46;
      schedule();
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      const nx = e.clientX / Math.max(1, window.innerWidth) - 0.5;
      const ny = e.clientY / Math.max(1, window.innerHeight) - 0.5;
      targetX = nx * 24;
      targetY = ny * 18;
      schedule();
    }, { passive: true });
    document.addEventListener("pointerleave", () => {
      targetX = 0;
      targetY = 0;
      schedule();
    });

    onScroll();
  }

  document.addEventListener("DOMContentLoaded", () => {
    initFrostSplash();
    initScrollReveal();
    initAmbientCausticsDrift();
    initSnowCanvas();
    attachGlassSpecularTracking();
    initNavAndScroll();
    initNavSlidingPill();
  });
})();
