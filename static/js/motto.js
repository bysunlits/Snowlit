// Rotating mottos: randomized shuffle, organic typewriter in, hover-to-pause, click-to-skip.
// Reads mottos from hidden spans rendered by templates/_motto.html (text only, no innerHTML).
(() => {
  const TYPE_MS = 68;
  const PUNCT_PAUSE_MS = 180;
  const ERASE_MS = 24;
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

  function createNextButton(onClick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "motto-next-btn";
    btn.title = "换一句格言";
    btn.setAttribute("aria-label", "换一句格言");

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "w-3 h-3");

    const p1 = document.createElementNS(svgNS, "path");
    p1.setAttribute("d", "M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8");
    const p2 = document.createElementNS(svgNS, "path");
    p2.setAttribute("d", "M3 3v5h5");
    const p3 = document.createElementNS(svgNS, "path");
    p3.setAttribute("d", "M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16");
    const p4 = document.createElementNS(svgNS, "path");
    p4.setAttribute("d", "M16 16h5v5");

    svg.append(p1, p2, p3, p4);
    btn.appendChild(svg);
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  function init(root) {
    const textEl = root.querySelector(".motto-text");
    const liveEl = root.querySelector(".motto-live") || root;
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
        liveEl.appendChild(createNextButton(() => {
          textEl.textContent = nextMotto();
        }));
        setInterval(() => {
          if (!root.matches(":hover")) {
            textEl.textContent = nextMotto();
          }
        }, HOLD_MS);
      }
      return;
    }

    let isHovered = false;
    let skipToken = 0;
    let wakeResolver = null;

    function wake() {
      if (wakeResolver) {
        const resolve = wakeResolver;
        wakeResolver = null;
        resolve();
      }
    }

    function requestNext() {
      skipToken += 1;
      wake();
    }

    if (mottos.length > 1) {
      root.addEventListener("pointerenter", () => {
        isHovered = true;
        root.classList.add("is-paused");
      });
      root.addEventListener("pointerleave", () => {
        isHovered = false;
        root.classList.remove("is-paused");
        wake();
      });
      liveEl.appendChild(createNextButton(requestNext));
    }

    async function waitHold(token) {
      let remaining = HOLD_MS;
      const stepMs = 150;
      while (remaining > 0 && token === skipToken) {
        if (isHovered || document.hidden) {
          await new Promise((r) => {
            wakeResolver = r;
            setTimeout(() => {
              if (wakeResolver === r) {
                wakeResolver = null;
                r();
              }
            }, 300);
          });
          continue;
        }
        const chunk = Math.min(stepMs, remaining);
        await new Promise((r) => {
          wakeResolver = r;
          setTimeout(() => {
            if (wakeResolver === r) {
              wakeResolver = null;
              r();
            }
          }, chunk);
        });
        remaining -= chunk;
      }
    }

    async function typeIn(str, token) {
      const chars = Array.from(str);
      textEl.textContent = "";
      for (const ch of chars) {
        if (token !== skipToken) return false;
        textEl.textContent += ch;
        const organicJitter = Math.floor(Math.random() * 22) - 8;
        await sleep(Math.max(32, TYPE_MS + organicJitter + (PUNCT.test(ch) ? PUNCT_PAUSE_MS : 0)));
      }
      return true;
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
        const token = skipToken;
        const motto = nextMotto();
        root.classList.add("is-typing");
        const completed = await typeIn(motto, token);
        root.classList.remove("is-typing");
        if (mottos.length === 1) return;
        if (completed) {
          await waitHold(token);
        }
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
