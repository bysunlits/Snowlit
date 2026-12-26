// Home page: tech stack inspector, open-source repo -> article filter, GitHub heatmap, writing stream filters
(() => {
  const state = {
    streamCategory: "all",
    streamTag: null,
    streamQuery: "",
    activeStackKey: ""
  };

  function loadLiveHeatmapData() {
    const el = document.getElementById("heatmapSeedData");
    if (!el) return null;
    try {
      const parsed = JSON.parse(el.textContent || "null");
      if (parsed && Array.isArray(parsed.days) && parsed.days.length > 0) {
        return parsed;
      }
    } catch (_) {}
    return null;
  }

  function setHeatmapReadout(readout, dateStr, count, level) {
    if (!readout) return;
    readout.textContent = "";
    const dot = document.createElement("span");
    dot.className = `inline-block w-2 h-2 rounded-full ${level === 4 ? "bg-[#e59352]" : "bg-[#3894aa]"}`;
    const text = document.createElement("span");
    const strong = document.createElement("strong");
    strong.textContent = String(count);
    text.append(`${dateStr} · `, strong, " contributions");
    readout.append(dot, text);
  }

  function renderHeatmap() {
    const grid = document.getElementById("heatmapGrid");
    const readout = document.getElementById("heatmapReadout");
    const badge = document.getElementById("heatmapTotalBadge");
    const monthsRow = document.getElementById("heatmapMonths");
    if (!grid) return;

    const liveData = loadLiveHeatmapData();
    if (!liveData) {
      grid.textContent = "";
      return;
    }

    // Keep the prototype's 52-column grid: last 51 full weeks + current partial week, starting on Sunday
    const all = liveData.days;
    const lastDay = new Date(`${all[all.length - 1].date}T00:00:00Z`);
    const lastWeekday = Number.isNaN(lastDay.getTime()) ? 6 : lastDay.getUTCDay();
    const days = all.slice(Math.max(0, all.length - (51 * 7 + lastWeekday + 1)));

    const total = days.reduce((acc, d) => acc + (d.count || 0), 0);
    if (badge) badge.textContent = `近一年 · ${total.toLocaleString()} Contributions`;

    // Only the label text follows the real data window; markup/layout stays identical
    if (monthsRow && days.length > 0) {
      const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const first = new Date(`${days[0].date}T00:00:00Z`);
      const startMonth = Number.isNaN(first.getTime()) ? 0 : (first.getUTCMonth() + 1) % 12;
      monthsRow.querySelectorAll("span").forEach((sp, i) => {
        sp.textContent = monthNames[(startMonth + i) % 12];
      });
    }

    const colors = [
      "rgba(214, 226, 236, 0.46)",
      "rgba(148, 199, 214, 0.56)",
      "rgba(78, 162, 184, 0.76)",
      "rgba(41, 126, 150, 0.92)",
      "linear-gradient(135deg, #2b7f95 0%, #e59352 100%)"
    ];

    const frag = document.createDocumentFragment();
    let latestActive = null;
    days.forEach((d) => {
      const level = Math.min(4, Math.max(0, d.level || 0));
      if (d.count > 0) latestActive = { ...d, level };
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "heat-cell w-[11px] h-[11px] rounded-[3px] focus:outline-none";
      cell.setAttribute("aria-label", `${d.date}: ${d.count} contributions`);
      cell.style.background = colors[level];
      const show = () => setHeatmapReadout(readout, d.date, d.count, level);
      cell.addEventListener("pointerenter", show);
      cell.addEventListener("click", show);
      frag.appendChild(cell);
    });

    if (latestActive) setHeatmapReadout(readout, latestActive.date, latestActive.count, latestActive.level);

    grid.textContent = "";
    grid.appendChild(frag);
  }

  const reduceMotion = Boolean(
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
  let hasFilteredOnce = false;

  function positionCatTabSlider(instant = false) {
    const tabsWrap = document.getElementById("streamCategoryTabs");
    const slider = document.getElementById("catTabSlider");
    if (!tabsWrap || !slider) return;
    const activeBtn = tabsWrap.querySelector(`.cat-tab-btn[data-cat="${state.streamCategory}"]`);
    if (!activeBtn) return;

    slider.dataset.tone = state.streamCategory;
    if (instant) {
      const prev = slider.style.transition;
      slider.style.transition = "none";
      slider.style.width = `${activeBtn.offsetWidth}px`;
      slider.style.transform = `translate3d(${activeBtn.offsetLeft}px, 0, 0)`;
      slider.style.opacity = "1";
      void slider.offsetWidth;
      slider.style.transition = prev;
    } else {
      slider.style.width = `${activeBtn.offsetWidth}px`;
      slider.style.transform = `translate3d(${activeBtn.offsetLeft}px, 0, 0)`;
      slider.style.opacity = "1";
    }
    tabsWrap.classList.add("cat-tabs-ready");
  }

  function applyStreamFilters(animate = true) {
    const cards = document.querySelectorAll(".article-stream-card");
    const emptyEl = document.getElementById("emptyStreamState");
    const tagBar = document.getElementById("activeTagBar");
    const tagName = document.getElementById("activeTagName");

    document.querySelectorAll(".cat-tab-btn").forEach((btn) => {
      const active = btn.dataset.cat === state.streamCategory;
      btn.classList.toggle("bg-white", active);
      btn.classList.toggle("text-slate-900", active);
      btn.classList.toggle("shadow-sm", active);
      btn.classList.toggle("text-slate-600", !active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
    positionCatTabSlider(!hasFilteredOnce);

    if (tagBar && tagName) {
      if (state.streamTag) {
        tagBar.classList.remove("hidden");
        tagBar.classList.add("flex");
        tagName.textContent = `#${state.streamTag}`;
      } else {
        tagBar.classList.add("hidden");
        tagBar.classList.remove("flex");
      }
    }

    const activeTagLower = state.streamTag ? state.streamTag.toLowerCase() : "";
    document.querySelectorAll(".tag-pill-trigger").forEach((btn) => {
      const isMatch = Boolean(activeTagLower && (btn.dataset.filterTag || "").toLowerCase() === activeTagLower);
      btn.classList.toggle("is-tag-active", isMatch);
    });

    const q = state.streamQuery.trim().toLowerCase();
    let visibleCount = 0;

    cards.forEach((card) => {
      const cat = card.dataset.cat || "";
      const tags = (card.dataset.tags || "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
      const hay = (card.dataset.search || "").toLowerCase();

      let visible = true;
      if (state.streamCategory !== "all" && cat !== state.streamCategory) visible = false;
      if (activeTagLower && !tags.includes(activeTagLower)) visible = false;
      if (q && !hay.includes(q)) visible = false;

      card.classList.toggle("hidden", !visible);
      if (visible) {
        if (animate && hasFilteredOnce && !reduceMotion) {
          card.classList.remove("stream-filter-enter");
          card.style.animationDelay = `${Math.min(180, visibleCount * 36)}ms`;
          void card.offsetWidth;
          card.classList.add("stream-filter-enter");
        }
        visibleCount++;
      } else {
        card.classList.remove("stream-filter-enter");
        card.style.animationDelay = "";
      }
    });

    if (emptyEl) {
      emptyEl.classList.toggle("hidden", visibleCount > 0);
      if (visibleCount === 0 && hasFilteredOnce && !reduceMotion) {
        emptyEl.classList.remove("stream-filter-enter");
        void emptyEl.offsetWidth;
        emptyEl.classList.add("stream-filter-enter");
      }
    }

    hasFilteredOnce = true;
  }

  function focusStreamOnTag(tag) {
    if (!tag) return;
    state.streamCategory = "tech";
    state.streamTag = tag;
    applyStreamFilters(true);
    const ws = document.getElementById("writingSection");
    if (ws) ws.scrollIntoView({ behavior: "smooth" });
  }

  function bindHomeEvents() {
    document.querySelectorAll(".project-related-btn").forEach((btn) => {
      btn.addEventListener("click", () => focusStreamOnTag(btn.dataset.relatedTag));
    });

    const stackJump = document.getElementById("stackJumpArticlesBtn");
    const stackBox = document.getElementById("stackInspectorBox");
    const stackChips = Array.from(document.querySelectorAll(".stack-chip"));
    if (stackJump) state.activeStackKey = stackJump.dataset.stack || "";

    function selectStackChip(activeChip, animateSwap = true) {
      stackChips.forEach((c) => {
        const isCurrent = c === activeChip;
        c.classList.toggle("is-selected", isCurrent);
        c.setAttribute("aria-pressed", isCurrent ? "true" : "false");
      });
      if (!activeChip) return;
      state.activeStackKey = activeChip.dataset.stack || "";
      if (stackJump) stackJump.dataset.stack = state.activeStackKey;

      const updateText = () => {
        const t = document.getElementById("stackFocusTitle");
        const d = document.getElementById("stackFocusDesc");
        if (t) t.textContent = activeChip.textContent;
        if (d) d.textContent = activeChip.dataset.note || "";
      };

      if (stackBox && animateSwap && !reduceMotion) {
        stackBox.classList.add("is-swapping");
        setTimeout(() => {
          updateText();
          stackBox.classList.remove("is-swapping");
        }, 120);
      } else {
        updateText();
      }
    }

    if (stackChips.length > 0) {
      const initialChip =
        stackChips.find((c) => (c.dataset.stack || "") === state.activeStackKey) || stackChips[0];
      selectStackChip(initialChip, false);

      stackChips.forEach((chip) => {
        chip.addEventListener("click", () => selectStackChip(chip, true));
      });
    }

    if (stackJump) {
      stackJump.addEventListener("click", () => focusStreamOnTag(state.activeStackKey));
    }

    document.querySelectorAll(".cat-tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (state.streamCategory === btn.dataset.cat) return;
        state.streamCategory = btn.dataset.cat;
        applyStreamFilters(true);
      });
    });

    document.querySelectorAll(".tag-pill-trigger").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const tag = btn.dataset.filterTag;
        state.streamTag = state.streamTag === tag ? null : tag;
        applyStreamFilters(true);
      });
    });

    const clearTagBtn = document.getElementById("clearTagFilterBtn");
    if (clearTagBtn) {
      clearTagBtn.addEventListener("click", () => {
        state.streamTag = null;
        applyStreamFilters(true);
      });
    }

    const searchInput = document.getElementById("streamSearchInput");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        state.streamQuery = e.target.value;
        applyStreamFilters(true);
      });
    }

    const resetEmptyBtn = document.getElementById("resetEmptyFilterBtn");
    if (resetEmptyBtn) {
      resetEmptyBtn.addEventListener("click", () => {
        state.streamCategory = "all";
        state.streamTag = null;
        state.streamQuery = "";
        if (searchInput) searchInput.value = "";
        applyStreamFilters(true);
      });
    }

    positionCatTabSlider(true);
    window.addEventListener("resize", () => positionCatTabSlider(true));
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => positionCatTabSlider(true)).catch(() => {});
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    renderHeatmap();
    bindHomeEvents();
  });
})();
