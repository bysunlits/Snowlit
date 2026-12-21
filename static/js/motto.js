// Rotating mottos: typewriter in, hold 5s, erase, next. Reads mottos from the ghost spans
// rendered by templates/_motto.html (text only, no innerHTML).
(() => {
  const TYPE_MS = 72;
  const PUNCT_PAUSE_MS = 180;
  const ERASE_MS = 26;
  const HOLD_MS = 5000;
  const GAP_MS = 260;
  const PUNCT = /[，。、！？；：,.!?;:]/;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function init(root) {
    const textEl = root.querySelector(".motto-text");
    const mottos = Array.from(root.querySelectorAll(".motto-ghost"))
      .map((el) => el.textContent.trim())
      .filter(Boolean);
    if (!textEl || mottos.length === 0) return;

    const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let idx = 0;

    if (reduceMotion) {
      textEl.textContent = mottos[0];
      if (mottos.length > 1) {
        setInterval(() => {
          idx = (idx + 1) % mottos.length;
          textEl.textContent = mottos[idx];
        }, HOLD_MS);
      }
      return;
    }

    async function typeIn(str) {
      const chars = Array.from(str);
      textEl.textContent = "";
      for (const ch of chars) {
        textEl.textContent += ch;
        await sleep(TYPE_MS + (PUNCT.test(ch) ? PUNCT_PAUSE_MS : 0));
      }
    }

    async function eraseOut() {
      const chars = Array.from(textEl.textContent);
      while (chars.length > 0) {
        chars.pop();
        textEl.textContent = chars.join("");
        await sleep(ERASE_MS);
      }
    }

    (async () => {
      for (;;) {
        root.classList.add("is-typing");
        await typeIn(mottos[idx]);
        root.classList.remove("is-typing");
        if (mottos.length === 1) return;
        await sleep(HOLD_MS);
        root.classList.add("is-typing");
        await eraseOut();
        idx = (idx + 1) % mottos.length;
        await sleep(GAP_MS);
      }
    })();
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-motto-rotator]").forEach(init);
  });
})();
