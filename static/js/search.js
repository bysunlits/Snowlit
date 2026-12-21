// Global ⌘K / Ctrl+K Command Palette backed by SQLite FTS5 (/api/search)
(() => {
  let debounceTimer = null;

  function openModal() {
    const modal = document.getElementById("searchModal");
    const input = document.getElementById("modalSearchInput");
    if (!modal) return;
    modal.classList.remove("hidden");
    modal.classList.add("flex");
    if (input) {
      input.value = "";
      input.focus();
    }
    runSearch("");
  }

  function closeModal() {
    const modal = document.getElementById("searchModal");
    if (!modal) return;
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }

  function renderResults(items) {
    const list = document.getElementById("modalResultsList");
    if (!list) return;
    list.textContent = "";

    if (!items || items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "px-4 py-8 text-center text-xs text-slate-500";
      empty.textContent = "没有找到匹配的文章";
      list.appendChild(empty);
      return;
    }

    items.forEach((item) => {
      const a = document.createElement("a");
      a.href = `/posts/${encodeURIComponent(item.slug)}`;
      a.className = "flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl hover:bg-cyan-600/10 transition-colors";

      const left = document.createElement("div");
      left.className = "min-w-0 flex-1";
      const title = document.createElement("div");
      title.className = "text-xs sm:text-[13px] font-semibold text-slate-800 truncate";
      title.textContent = item.title;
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
  }

  async function runSearch(query) {
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
      if (!res.ok) return;
      const data = await res.json();
      renderResults(data.items || []);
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
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => runSearch(e.target.value), 160);
      });
    }

    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (modal && !modal.classList.contains("hidden")) closeModal();
        else openModal();
      } else if (e.key === "Escape" && modal && !modal.classList.contains("hidden")) {
        closeModal();
      }
    });
  });
})();
