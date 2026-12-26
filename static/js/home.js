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

  function setHeatmapLevelReadout(readout, level, dayCount) {
    if (!readout) return;
    readout.textContent = "";
    const dot = document.createElement("span");
    dot.className = `inline-block w-2 h-2 rounded-full ${level === 4 ? "bg-[#e59352]" : "bg-[#3894aa]"}`;
    const text = document.createElement("span");
    const strong = document.createElement("strong");
    strong.textContent = String(dayCount);
    text.append(`活跃度 Lv.${level} · 共 `, strong, " 天（点击图例固定/取消）");
    readout.append(dot, text);
  }

  function renderHeatmap() {
    const card = document.getElementById("heatmapCard");
    const grid = document.getElementById("heatmapGrid");
    const readout = document.getElementById("heatmapReadout");
    const badge = document.getElementById("heatmapTotalBadge");
    const monthsRow = document.getElementById("heatmapMonths");
    const tooltip = document.getElementById("heatmapTooltip");
    const legendBtns = Array.from(document.querySelectorAll(".heat-legend-btn"));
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

    const levelCounts = [0, 0, 0, 0, 0];
    const frag = document.createDocumentFragment();
    let latestActive = null;

    function showTooltip(cell, dateStr, count, level) {
      if (!tooltip || !card) return;
      tooltip.textContent = "";
      const dot = document.createElement("span");
      dot.className = `inline-block w-1.5 h-1.5 rounded-full ${level === 4 ? "bg-[#e59352]" : (level === 0 ? "bg-slate-300" : "bg-[#2b7f95]")}`;
      const label = document.createElement("span");
      label.textContent = `${dateStr} · ${count} 次提交`;
      tooltip.append(dot, label);

      const cardRect = card.getBoundingClientRect();
      const cellRect = cell.getBoundingClientRect();
      const tipW = tooltip.offsetWidth || 140;
      const rawX = cellRect.left - cardRect.left + cellRect.width / 2 - tipW / 2;
      const clampedX = Math.max(12, Math.min(cardRect.width - tipW - 12, rawX));
      const y = Math.max(8, cellRect.top - cardRect.top - 34);

      tooltip.style.transform = `translate3d(${clampedX.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(1)`;
      tooltip.classList.add("is-visible");
      tooltip.setAttribute("aria-hidden", "false");
    }

    function hideTooltip() {
      if (!tooltip) return;
      tooltip.classList.remove("is-visible");
      tooltip.setAttribute("aria-hidden", "true");
    }

    days.forEach((d, idx) => {
      const level = Math.min(4, Math.max(0, d.level || 0));
      levelCounts[level] += 1;
      if (d.count > 0) latestActive = { ...d, level };
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "heat-cell w-[11px] h-[11px] rounded-[3px] focus:outline-none";
      cell.dataset.level = String(level);
      const col = Math.floor(idx / 7);
      cell.style.setProperty("--heat-delay", `${Math.min(540, col * 10)}ms`);
      cell.setAttribute("aria-label", `${d.date}: ${d.count} contributions`);
      cell.style.background = colors[level];

      const activate = () => {
        setHeatmapReadout(readout, d.date, d.count, level);
        showTooltip(cell, d.date, d.count, level);
      };
      cell.addEventListener("pointerenter", activate);
      cell.addEventListener("focus", activate);
      cell.addEventListener("click", activate);
      frag.appendChild(cell);
    });

    grid.addEventListener("pointerleave", hideTooltip);
    grid.addEventListener("focusout", (e) => {
      if (!grid.contains(e.relatedTarget)) hideTooltip();
    });

    // Interactive legend spotlight (hover previews, click pins/unpins)
    let pinnedLevel = null;
    function applySpotlight(lvl) {
      if (lvl === null || lvl === undefined) {
        delete grid.dataset.spotlightLevel;
        legendBtns.forEach((b) => {
          b.classList.remove("is-active");
          b.setAttribute("aria-pressed", "false");
        });
        if (latestActive) setHeatmapReadout(readout, latestActive.date, latestActive.count, latestActive.level);
      } else {
        grid.dataset.spotlightLevel = String(lvl);
        legendBtns.forEach((b) => {
          const isMatch = Number(b.dataset.heatLevel) === lvl;
          b.classList.toggle("is-active", isMatch);
          b.setAttribute("aria-pressed", isMatch ? "true" : "false");
        });
        setHeatmapLevelReadout(readout, lvl, levelCounts[lvl] || 0);
      }
    }

    legendBtns.forEach((btn) => {
      const lvl = Number(btn.dataset.heatLevel);
      btn.addEventListener("pointerenter", () => {
        if (pinnedLevel === null) applySpotlight(lvl);
      });
      btn.addEventListener("pointerleave", () => {
        if (pinnedLevel === null) applySpotlight(null);
      });
      btn.addEventListener("click", () => {
        pinnedLevel = pinnedLevel === lvl ? null : lvl;
        applySpotlight(pinnedLevel);
      });
    });

    if (latestActive) setHeatmapReadout(readout, latestActive.date, latestActive.count, latestActive.level);

    grid.textContent = "";
    grid.appendChild(frag);

    // Column-by-column frost crystallization wave when scrolled into view
    const reduceMotion = Boolean(
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
    if (!reduceMotion && typeof IntersectionObserver !== "undefined") {
      grid.classList.add("heatmap-wave-pending");
      const io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            io.disconnect();
            grid.classList.remove("heatmap-wave-pending");
            grid.classList.add("heatmap-wave-active");
            setTimeout(() => grid.classList.remove("heatmap-wave-active"), 1100);
          }
        },
        { threshold: 0.15 }
      );
      io.observe(grid);
    }
  }

  function applyStreamFilters() {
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
    });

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

    const q = state.streamQuery.trim().toLowerCase();
    let visibleCount = 0;

    cards.forEach((card) => {
      const cat = card.dataset.cat || "";
      const tags = (card.dataset.tags || "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
      const hay = (card.dataset.search || "").toLowerCase();

      let visible = true;
      if (state.streamCategory !== "all" && cat !== state.streamCategory) visible = false;
      if (state.streamTag && !tags.includes(state.streamTag.toLowerCase())) visible = false;
      if (q && !hay.includes(q)) visible = false;

      card.classList.toggle("hidden", !visible);
      if (visible) visibleCount++;
    });

    if (emptyEl) {
      emptyEl.classList.toggle("hidden", visibleCount > 0);
    }
  }

  function focusStreamOnTag(tag) {
    if (!tag) return;
    state.streamCategory = "tech";
    state.streamTag = tag;
    applyStreamFilters();
    const ws = document.getElementById("writingSection");
    if (ws) ws.scrollIntoView({ behavior: "smooth" });
  }

  function bindHomeEvents() {
    document.querySelectorAll(".project-related-btn").forEach((btn) => {
      btn.addEventListener("click", () => focusStreamOnTag(btn.dataset.relatedTag));
    });

    const stackJump = document.getElementById("stackJumpArticlesBtn");
    if (stackJump) state.activeStackKey = stackJump.dataset.stack || "";

    document.querySelectorAll(".stack-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        state.activeStackKey = chip.dataset.stack || "";
        const t = document.getElementById("stackFocusTitle");
        const d = document.getElementById("stackFocusDesc");
        if (t) t.textContent = chip.textContent;
        if (d) d.textContent = chip.dataset.note || "";
      });
    });

    if (stackJump) {
      stackJump.addEventListener("click", () => focusStreamOnTag(state.activeStackKey));
    }

    document.querySelectorAll(".cat-tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.streamCategory = btn.dataset.cat;
        applyStreamFilters();
      });
    });

    document.querySelectorAll(".tag-pill-trigger").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        state.streamTag = btn.dataset.filterTag;
        applyStreamFilters();
      });
    });

    const clearTagBtn = document.getElementById("clearTagFilterBtn");
    if (clearTagBtn) {
      clearTagBtn.addEventListener("click", () => {
        state.streamTag = null;
        applyStreamFilters();
      });
    }

    const searchInput = document.getElementById("streamSearchInput");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        state.streamQuery = e.target.value;
        applyStreamFilters();
      });
    }

    const resetEmptyBtn = document.getElementById("resetEmptyFilterBtn");
    if (resetEmptyBtn) {
      resetEmptyBtn.addEventListener("click", () => {
        state.streamCategory = "all";
        state.streamTag = null;
        state.streamQuery = "";
        if (searchInput) searchInput.value = "";
        applyStreamFilters();
      });
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    renderHeatmap();
    bindHomeEvents();
  });
})();
