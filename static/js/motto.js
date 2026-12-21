// Rotating mottos: randomized shuffle, typewriter in, hold 5s, erase, next.
// Reads mottos from hidden spans rendered by templates/_motto.html (text only, no innerHTML).
(() => {
  const TYPE_MS = 72;
  const PUNCT_PAUSE_MS = 180;
  const ERASE_MS = 26;
  const HOLD_MS = 5000;
  const GAP_MS = 260;
  const PUNCT = /[，。、！？；：,.!?;:]/;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function shuffled(items, avoidFirst) {
    const arr = items.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    if (arr.length > 1 && avoidFirst !== undefined && arr[0] === avoidFirst) {
      const swapIdx = 1 + Math.floor(Math.random() * (arr.length - 1));
      [arr[0], arr[swapIdx]] = [arr[swapIdx], arr[0]];
    }
    return arr;
  }

  function init(root) {
    const textEl = root.querySelector(".motto-text");
    const mottos = Array.from(root.querySelectorAll(".motto-item, .motto-ghost"))
      .map((el) => el.textContent.trim())
      .filter(Boolean);
    if (!textEl || mottos.length === 0) return;

    const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let queue = shuffled(mottos);
    let idx = 0;

    function nextMotto() {
      const current = queue[idx];
      idx += 1;
      if (idx >= queue.length) {
        queue = shuffled(mottos, current);
        idx = 0;
      }
      return current;
    }

    if (reduceMotion) {
      textEl.textContent = nextMotto();
      if (mottos.length > 1) {
        setInterval(() => {
          textEl.textContent = nextMotto();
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
        const motto = nextMotto();
        root.classList.add("is-typing");
        await typeIn(motto);
        root.classList.remove("is-typing");
        if (mottos.length === 1) return;
        await sleep(HOLD_MS);
        root.classList.add("is-typing");
        await eraseOut();
        await sleep(GAP_MS);
      }
    })();
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-motto-rotator]").forEach(init);
  });
})();
