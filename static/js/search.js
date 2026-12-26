// Global ⌘K / Ctrl+K Command Palette backed by SQLite FTS5 (/api/search)
// SECURITY: Zero innerHTML — all matched highlights built with DOM TextNodes.
(() => {
  let debounceTimer = null;
  let activeIdx = 0;
  let currentQuery = "";
  let requestSeq = 0;

  function isModalOpen() {
    const modal = document.getElementById("searchModal");
    return Boolean(modal && modal.classList.contains("is-open"));
  }

  function openModal() {
    const modal = document.getElementById("searchModal");
    const input = document.getElementById("modalSearchInput");
    if (!modal) return;
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    if (input) {
      input.value = "";
      requestAnimationFrame(() => input.focus());
    }
    currentQuery = "";
    runSearch("");
  }

  function closeModal() {
    const modal = document.getElementById("searchModal");
    if (!modal) return;
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
  }

  function appendHighlightedText(container, text, query) {
    const str = String(text || "");
    const q = (query || "").trim();
    if (!q) {
      container.textContent = str;
      return;
    }
    const lowerStr = str.toLowerCase();
    const lowerQ = q.toLowerCase();
    let cursor = 0;
    let foundIdx = lowerStr.indexOf(lowerQ, cursor);
    if (foundIdx === -1) {
      container.textContent = str;
      return;
    }
    while (foundIdx !== -1) {
      if (foundIdx > cursor) {
        container.appendChild(document.createTextNode(str.slice(cursor, foundIdx)));
      }
      const mark = document.createElement("mark");
      mark.className = "search-match-mark";
      mark.textContent = str.slice(foundIdx, foundIdx + q.length);
      container.appendChild(mark);
      cursor = foundIdx + q.length;
      foundIdx = lowerStr.indexOf(lowerQ, cursor);
    }
    if (cursor < str.length) {
      container.appendChild(document.createTextNode(str.slice(cursor)));
    }
  }

  function getSelectableItems() {
    const list = document.getElementById("modalResultsList");
    if (!list) return [];
    return Array.from(list.querySelectorAll(".search-result-item"));
  }

  function setActiveIndex(nextIdx, scrollIntoView = true) {
    const items = getSelectableItems();
    if (items.length === 0) {
      activeIdx = 0;
      return;
    }
    activeIdx = ((nextIdx % items.length) + items.length) % items.length;
    items.forEach((el, idx) => {
      const isCurrent = idx === activeIdx;
      el.classList.toggle("is-active", isCurrent);
      el.setAttribute("aria-selected", isCurrent ? "true" : "false");
      if (isCurrent && scrollIntoView) {
        el.scrollIntoView({ block: "nearest" });
      }
    });
  }

  function appendSectionLabel(list, text) {
    const label = document.createElement("div");
    label.className = "px-3 pt-2 pb-1 text-[10.5px] font-mono-code uppercase tracking-wider text-slate-400";
    label.textContent = text;
    list.appendChild(label);
  }

  function renderQuickActions(list) {
    const actions = [
      { label: "返回首页", hint: "HOME", action: () => window.location.assign("/") },
      { label: "关于本站", hint: "ABOUT", action: () => window.location.assign("/about") },
      {
        label: "打开内建终端",
        hint: "Alt+L",
        action: () => {
          closeModal();
          if (window.SnowlitTerminal && typeof window.SnowlitTerminal.open === "function") {
            window.SnowlitTerminal.open();
          }
        }
      }
    ];

    appendSectionLabel(list, "快捷跳转");
    actions.forEach((act) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "option");
      btn.className = "search-result-item w-full text-left flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl";

      const title = document.createElement("span");
      title.className = "text-xs sm:text-[13px] font-medium text-slate-700";
      title.textContent = act.label;

      const hint = document.createElement("span");
      hint.className = "shrink-0 text-[10px] font-mono-code px-2 py-0.5 rounded-full bg-slate-200/60 text-slate-500";
      hint.textContent = act.hint;

      btn.append(title, hint);
      btn.addEventListener("click", act.action);
      list.appendChild(btn);
    });
  }

  function renderResults(items, query) {
    const list = document.getElementById("modalResultsList");
    const countEl = document.getElementById("searchModalCount");
    if (!list) return;
    list.textContent = "";

    const hasQuery = Boolean((query || "").trim());
    if (countEl) {
      countEl.textContent = hasQuery ? `${(items || []).length} 条结果` : "⌘K";
    }

    if (!hasQuery) {
      renderQuickActions(list);
    }

    if (!items || items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "px-4 py-8 text-center text-xs text-slate-500";
      empty.textContent = "雪地里没有找到匹配的文章";
      list.appendChild(empty);
      bindHoverSelection();
      setActiveIndex(0, false);
      return;
    }

    if (!hasQuery) {
      appendSectionLabel(list, "最近文章");
    }

    items.forEach((item) => {
      const a = document.createElement("a");
      a.href = `/posts/${encodeURIComponent(item.slug)}`;
      a.setAttribute("role", "option");
      a.className = "search-result-item flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl";

      const left = document.createElement("div");
      left.className = "min-w-0 flex-1";
      const title = document.createElement("div");
      title.className = "text-xs sm:text-[13px] font-semibold text-slate-800 truncate";
      appendHighlightedText(title, item.title, query);
      const meta = document.createElement("div");
      meta.className = "text-[11px] font-mono-code text-slate-400 truncate mt-0.5";
      meta.textContent = `${item.display_date} · ${item.reading_minutes} min · ${(item.tags || []).map((t) => `#${t}`).join(" ")}`;
      left.append(title, meta);

      const badge = document.createElement("span");
      if (item.category === "private") {
        badge.className = "shrink-0 text-[10px] font-mono-code px-2 py-0.5 rounded-full bg-violet-500/12 text-[#5f4db0]";
        badge.textContent = "树洞";
      } else if (item.category === "essay") {
        badge.className = "shrink-0 text-[10px] font-mono-code px-2 py-0.5 rounded-full bg-amber-500/12 text-[#b35f22]";
        badge.textContent = "随笔";
      } else {
        badge.className = "shrink-0 text-[10px] font-mono-code px-2 py-0.5 rounded-full bg-cyan-600/10 text-[#1b6e84]";
        badge.textContent = "技术";
      }

      a.append(left, badge);
      list.appendChild(a);
    });

    bindHoverSelection();
    setActiveIndex(0, false);
  }

  function bindHoverSelection() {
    getSelectableItems().forEach((el, idx) => {
      el.addEventListener("pointerenter", () => setActiveIndex(idx, false));
    });
  }

  async function runSearch(query) {
    const seq = ++requestSeq;
    currentQuery = query;
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
      if (!res.ok || seq !== requestSeq) return;
      const data = await res.json();
      if (seq !== requestSeq) return;
      renderResults(data.items || [], query);
    } catch (_) {}
  }

  document.addEventListener("DOMContentLoaded", () => {
    const openBtn = document.getElementById("openSearchModalBtn");
    const closeBtn = document.getElementById("closeSearchModalBtn");
    const modal = document.getElementById("searchModal");
    const input = document.getElementById("modalSearchInput");

    if (openBtn) openBtn.addEventListener("click", openModal);
    if (closeBtn) closeBtn.addEventListener("click", closeModal);
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModal();
      });
    }
    if (input) {
      input.addEventListener("input", (e) => {
        const val = e.target.value;
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => runSearch(val), 140);
      });

      input.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setActiveIndex(activeIdx + 1, true);
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          setActiveIndex(activeIdx - 1, true);
        } else if (e.key === "Enter") {
          const items = getSelectableItems();
          const current = items[activeIdx];
          if (current) {
            e.preventDefault();
            current.click();
          }
        }
      });
    }

    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (isModalOpen()) closeModal();
        else openModal();
      } else if (e.key === "Escape" && isModalOpen()) {
        closeModal();
      }
    });
  });
})();
