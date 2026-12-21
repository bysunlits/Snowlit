// Lazy-loaded Owner Conditional UI Module
// Dynamically imported ONLY when GET /api/auth/me confirms { is_owner: true }.
// Guests never download or render any DOM from this module.

export function mountOwnerControls(authState) {
  if (!authState || !authState.isOwner) return;

  // 1. Top nav capsule "+ 写文章" button
  const navSlot = document.querySelector('[data-owner-slot="nav"]');
  if (navSlot && !navSlot.hasChildNodes()) {
    const link = document.createElement("a");
    link.href = "/studio/new";
    link.title = "进入写作台发布新文章";
    link.className = "inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-xs font-medium text-white shadow-sm transition-all hover:opacity-95";
    link.style.background = "linear-gradient(135deg, #2b7f95 0%, #3d98ae 100%)";
    link.textContent = "+ 写文章";
    navSlot.appendChild(link);
  }

  // 2. Homepage Hero/Profile card action button
  const heroSlot = document.querySelector('[data-owner-slot="hero-actions"]');
  if (heroSlot && !heroSlot.hasChildNodes()) {
    const link = document.createElement("a");
    link.href = "/studio";
    link.className = "glass-lift inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-medium text-[#1b6e84] bg-cyan-600/10 hover:bg-cyan-600/15 border border-cyan-600/25 shadow-sm transition-all";
    link.textContent = "✦ 写作台";
    heroSlot.appendChild(link);
  }

  // 3. Homepage Writing stream header "+ 新增" button
  const streamSlot = document.querySelector('[data-owner-slot="stream-header"]');
  if (streamSlot && !streamSlot.hasChildNodes()) {
    const link = document.createElement("a");
    link.href = "/studio/new";
    link.className = "inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-cyan-600/10 text-[#1b6e84] border border-cyan-600/25 hover:bg-cyan-600/20 transition-colors";
    link.textContent = "+ 添加 Blog";
    streamSlot.appendChild(link);
  }

  // 4. Article detail page "编辑本文" button
  const postEditSlot = document.querySelector('[data-owner-slot="post-edit"]');
  if (postEditSlot && !postEditSlot.hasChildNodes()) {
    const postId = postEditSlot.getAttribute("data-post-id");
    if (postId) {
      const link = document.createElement("a");
      link.href = `/studio/edit/${encodeURIComponent(postId)}`;
      link.className = "glass-lift inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium text-white shadow-sm transition-all";
      link.style.background = "linear-gradient(135deg, #2b7f95 0%, #3d98ae 100%)";
      link.textContent = "编辑本文";
      postEditSlot.appendChild(link);
    }
  }
  // 5. About page "编辑关于页" button
  const aboutSlot = document.querySelector('[data-owner-slot="about-edit"]');
  if (aboutSlot && !aboutSlot.hasChildNodes()) {
    const link = document.createElement("a");
    link.href = "/studio/site";
    link.className = "glass-lift inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium text-white shadow-sm transition-all";
    link.style.background = "linear-gradient(135deg, #2b7f95 0%, #3d98ae 100%)";
    link.textContent = "编辑站点资料";
    aboutSlot.appendChild(link);
  }
}

export function unmountOwnerControls() {
  document.querySelectorAll("[data-owner-slot]").forEach((slot) => {
    slot.textContent = "";
  });
}
