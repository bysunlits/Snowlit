// Snowlit Live-Shaping Markdown Editor (Incipit-inspired frictionless writing on CodeMirror 6)
// License: MIT. Zero external runtime dependencies, zero innerHTML (XSS-safe DOM APIs only).

import { EditorState, StateEffect, StateField, Compartment, Prec } from "@codemirror/state";
import { EditorView, Decoration, WidgetType, ViewPlugin, keymap, placeholder as cmPlaceholder } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { syntaxTree, syntaxHighlighting, HighlightStyle, LanguageDescription } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { GFM } from "@lezer/markdown";
import { tags as t } from "@lezer/highlight";
import { rust } from "@codemirror/lang-rust";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { sql } from "@codemirror/lang-sql";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";

// ---------------------------------------------------------------------------
// Snowlit Light-Mode Optical Syntax Highlighting (matches input.css .tok-*)
// ---------------------------------------------------------------------------
const snowlitHighlightStyle = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.controlKeyword, t.operatorKeyword, t.definitionKeyword], color: "#196b82", fontWeight: "600" },
  { tag: [t.typeName, t.className, t.namespace, t.standard(t.typeName)], color: "#36578a", fontWeight: "500" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: "#0f7488" },
  { tag: [t.number, t.bool, t.atom, t.constant(t.name)], color: "#b85b24" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "#277558" },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: "#7e93a8", fontStyle: "italic" },
  { tag: [t.operator, t.punctuation, t.meta, t.attributeName], color: "#546a7e" },
  { tag: [t.heading], fontWeight: "700", color: "#13202d" },
  { tag: [t.strong], fontWeight: "700", color: "#13202d" },
  { tag: [t.emphasis], fontStyle: "italic" },
  { tag: [t.strikethrough], textDecoration: "line-through", color: "#7b8ea3" },
  { tag: [t.link, t.url], color: "#1f6e83" },
  { tag: [t.processingInstruction, t.contentSeparator], color: "#8ba1b5" },
]);

const codeLanguages = [
  LanguageDescription.of({ name: "rust", alias: ["rs"], load: async () => rust() }),
  LanguageDescription.of({ name: "javascript", alias: ["js", "jsx", "mjs"], load: async () => javascript({ jsx: true }) }),
  LanguageDescription.of({ name: "typescript", alias: ["ts", "tsx"], load: async () => javascript({ typescript: true, jsx: true }) }),
  LanguageDescription.of({ name: "python", alias: ["py"], load: async () => python() }),
  LanguageDescription.of({ name: "sql", alias: ["pgsql", "postgresql", "sqlite"], load: async () => sql() }),
  LanguageDescription.of({ name: "html", alias: ["xml", "svg"], load: async () => html() }),
  LanguageDescription.of({ name: "css", alias: ["scss"], load: async () => css() }),
  LanguageDescription.of({ name: "json", alias: ["jsonc"], load: async () => json() }),
];

// ---------------------------------------------------------------------------
// State Effects & Mode Configuration
// ---------------------------------------------------------------------------
const setShapingModeEffect = StateEffect.define();
const setFocusModeEffect = StateEffect.define();

const shapingModeField = StateField.define({
  create: () => "live", // "live" | "source"
  update(val, tr) {
    for (const e of tr.effects) {
      if (e.is(setShapingModeEffect)) return e.value;
    }
    return val;
  },
});

const focusModeField = StateField.define({
  create: () => false,
  update(val, tr) {
    for (const e of tr.effects) {
      if (e.is(setFocusModeEffect)) return e.value;
    }
    return val;
  },
});

// ---------------------------------------------------------------------------
// Safe Widgets (Zero innerHTML)
// ---------------------------------------------------------------------------
class BulletDotWidget extends WidgetType {
  eq() { return true; }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-snow-bullet-dot";
    span.setAttribute("aria-hidden", "true");
    return span;
  }
  ignoreEvent() { return false; }
}

class TaskCheckboxWidget extends WidgetType {
  constructor(checked, from, to) {
    super();
    this.checked = checked;
    this.from = from;
    this.to = to;
  }
  eq(other) {
    return other.checked === this.checked && other.from === this.from && other.to === this.to;
  }
  toDOM(view) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `cm-snow-task-box${this.checked ? " is-checked" : ""}`;
    btn.setAttribute("role", "checkbox");
    btn.setAttribute("aria-checked", this.checked ? "true" : "false");
    btn.setAttribute("aria-label", this.checked ? "标记为未完成" : "标记为已完成");
    btn.textContent = this.checked ? "✓" : "";
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const cur = view.state.doc.sliceString(this.from, this.to);
      if (!/^\[[ xX]\]$/.test(cur)) return;
      const next = /\[[xX]\]/.test(cur) ? "[ ]" : "[x]";
      view.dispatch({
        changes: { from: this.from, to: this.to, insert: next },
      });
    });
    return btn;
  }
  ignoreEvent() { return true; }
}

class HrWidget extends WidgetType {
  eq() { return true; }
  toDOM() {
    const hr = document.createElement("span");
    hr.className = "cm-snow-hr-bar";
    hr.setAttribute("aria-hidden", "true");
    return hr;
  }
  ignoreEvent() { return false; }
}

class FenceHeaderWidget extends WidgetType {
  constructor(infoText) {
    super();
    this.infoText = infoText;
  }
  eq(other) { return other.infoText === this.infoText; }
  toDOM() {
    const wrap = document.createElement("span");
    wrap.className = "cm-snow-fence-header";

    const dots = document.createElement("span");
    dots.className = "cm-snow-fence-dots";
    for (let i = 0; i < 3; i++) {
      const d = document.createElement("span");
      d.className = `cm-snow-fence-dot dot-${i}`;
      dots.appendChild(d);
    }

    const parts = this.infoText.trim().split(/\s+/).filter(Boolean);
    const lang = parts[0] || "code";
    let title = "";
    for (const p of parts.slice(1)) {
      if (p.startsWith("title=")) title = p.slice(6);
    }

    const meta = document.createElement("span");
    meta.className = "cm-snow-fence-label";
    meta.textContent = title || lang;

    const badge = document.createElement("span");
    badge.className = "cm-snow-fence-lang";
    badge.textContent = lang;

    wrap.append(dots, meta, badge);
    return wrap;
  }
  ignoreEvent() { return false; }
}

class FenceFooterWidget extends WidgetType {
  eq() { return true; }
  toDOM() {
    const cap = document.createElement("span");
    cap.className = "cm-snow-fence-footer";
    cap.setAttribute("aria-hidden", "true");
    return cap;
  }
  ignoreEvent() { return false; }
}

function isSafeImageUrl(url) {
  const s = (url || "").trim();
  if (!s) return false;
  if (s.startsWith("/uploads/") || s.startsWith("/static/")) return true;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch (_) {
    return false;
  }
}

class ImagePreviewWidget extends WidgetType {
  constructor(url, alt) {
    super();
    this.url = url;
    this.alt = alt;
  }
  eq(other) { return other.url === this.url && other.alt === this.alt; }
  toDOM() {
    const figure = document.createElement("div");
    figure.className = "cm-snow-img-preview";
    const img = document.createElement("img");
    img.src = this.url;
    img.alt = this.alt || "";
    img.loading = "lazy";
    img.decoding = "async";
    img.className = "cm-snow-img-thumb";
    figure.appendChild(img);
    if (this.alt) {
      const cap = document.createElement("div");
      cap.className = "cm-snow-img-caption";
      cap.textContent = this.alt;
      figure.appendChild(cap);
    }
    return figure;
  }
  ignoreEvent() { return true; }
}

// ---------------------------------------------------------------------------
// Live Markdown Shaping StateField (safe for both inline & block widgets)
// ---------------------------------------------------------------------------
function rangeTouchedBySelection(state, from, to) {
  for (const r of state.selection.ranges) {
    if (r.from <= to && r.to >= from) return true;
  }
  return false;
}

function lineTouchedBySelection(state, line) {
  for (const r of state.selection.ranges) {
    if (r.from <= line.to && r.to >= line.from) return true;
  }
  return false;
}

function buildLiveShapingDecorations(state) {
  const mode = state.field(shapingModeField, false) || "live";
  const focusOn = state.field(focusModeField, false) || false;
  const doc = state.doc;
  const decos = [];

  // Optional Focus Paragraph highlighting (works in both live and source mode)
  if (focusOn) {
    const headLine = doc.lineAt(state.selection.main.head);
    let startLineNo = headLine.number;
    let endLineNo = headLine.number;
    while (startLineNo > 1 && doc.line(startLineNo - 1).text.trim() !== "") {
      startLineNo -= 1;
    }
    while (endLineNo < doc.lines && doc.line(endLineNo + 1).text.trim() !== "") {
      endLineNo += 1;
    }
    for (let ln = startLineNo; ln <= endLineNo; ln++) {
      const l = doc.line(ln);
      decos.push(Decoration.line({ class: "cm-snow-focus-active" }).range(l.from));
    }
  }

  if (mode !== "live") {
    return Decoration.set(decos, true);
  }

  // Track replaced ranges to guarantee zero overlapping Decoration.replace entries
  const replaced = [];
  function pushReplace(from, to, spec) {
    if (from >= to) return;
    for (let i = 0; i < replaced.length; i++) {
      const r = replaced[i];
      if (from < r[1] && to > r[0]) return;
    }
    replaced.push([from, to]);
    decos.push(Decoration.replace(spec).range(from, to));
  }

  const tree = syntaxTree(state);
  const imageLinesAdded = new Set();

  tree.iterate({
    enter(node) {
      const name = node.name;
      const from = node.from;
      const to = node.to;

      // 1. ATX Headings (# ~ ######)
      if (/^ATXHeading[1-6]$/.test(name)) {
        const lvl = name.slice(-1);
        const line = doc.lineAt(from);
        decos.push(Decoration.line({ class: `cm-snow-h cm-snow-h${lvl}` }).range(line.from));
        const mark = node.node.getChild("HeaderMark");
        if (mark) {
          if (!lineTouchedBySelection(state, line)) {
            const after = doc.sliceString(mark.to, mark.to + 1) === " " ? mark.to + 1 : mark.to;
            pushReplace(mark.from, after, {});
          } else {
            decos.push(Decoration.mark({ class: "cm-snow-syntax-mark" }).range(mark.from, mark.to));
          }
        }
        return;
      }

      // 2. Blockquotes
      if (name === "Blockquote") {
        const startL = doc.lineAt(from).number;
        const endL = doc.lineAt(to).number;
        for (let ln = startL; ln <= endL; ln++) {
          const line = doc.line(ln);
          const extra =
            (ln === startL ? " cm-snow-quote-first" : "") +
            (ln === endL ? " cm-snow-quote-last" : "");
          decos.push(Decoration.line({ class: `cm-snow-quote-line${extra}` }).range(line.from));
        }
        return;
      }

      if (name === "QuoteMark") {
        const line = doc.lineAt(from);
        if (!lineTouchedBySelection(state, line)) {
          const after = doc.sliceString(to, to + 1) === " " ? to + 1 : to;
          pushReplace(from, after, {});
        } else {
          decos.push(Decoration.mark({ class: "cm-snow-syntax-mark" }).range(from, to));
        }
        return;
      }

      // 3. Fenced Code Blocks
      if (name === "FencedCode") {
        const startL = doc.lineAt(from).number;
        const endL = doc.lineAt(to).number;
        for (let ln = startL; ln <= endL; ln++) {
          const line = doc.line(ln);
          const cls =
            "cm-snow-code-line" +
            (ln === startL ? " cm-snow-code-first" : "") +
            (ln === endL ? " cm-snow-code-last" : "");
          decos.push(Decoration.line({ class: cls }).range(line.from));
        }
        const firstLine = doc.line(startL);
        if (!lineTouchedBySelection(state, firstLine)) {
          const raw = firstLine.text.trim();
          const info = raw.replace(/^(`{3,}|~{3,})/, "").trim();
          pushReplace(firstLine.from, firstLine.to, { widget: new FenceHeaderWidget(info) });
        } else {
          decos.push(Decoration.mark({ class: "cm-snow-syntax-mark" }).range(firstLine.from, firstLine.to));
        }
        if (endL > startL) {
          const lastLine = doc.line(endL);
          if (!lineTouchedBySelection(state, lastLine) && /^(\s*)(`{3,}|~{3,})\s*$/.test(lastLine.text)) {
            pushReplace(lastLine.from, lastLine.to, { widget: new FenceFooterWidget() });
          } else {
            decos.push(Decoration.mark({ class: "cm-snow-syntax-mark" }).range(lastLine.from, lastLine.to));
          }
        }
        return false; // let syntax highlighter color inner code without markdown shaping inside
      }

      // 4. Horizontal Rules
      if (name === "HorizontalRule") {
        const line = doc.lineAt(from);
        decos.push(Decoration.line({ class: "cm-snow-hr-line" }).range(line.from));
        if (!lineTouchedBySelection(state, line)) {
          pushReplace(from, to, { widget: new HrWidget() });
        } else {
          decos.push(Decoration.mark({ class: "cm-snow-syntax-mark" }).range(from, to));
        }
        return;
      }

      // 5. Bullet List Marks & Interactive Task Checkboxes
      if (name === "ListMark") {
        const txt = doc.sliceString(from, to);
        const line = doc.lineAt(from);
        const nextTask = node.node.nextSibling;
        const isTaskItem = nextTask && nextTask.name === "Task";
        if (isTaskItem) {
          if (!lineTouchedBySelection(state, line)) {
            const after = doc.sliceString(to, to + 1) === " " ? to + 1 : to;
            pushReplace(from, after, {});
          } else {
            decos.push(Decoration.mark({ class: "cm-snow-syntax-mark" }).range(from, to));
          }
        } else if ((txt === "-" || txt === "*" || txt === "+") && !lineTouchedBySelection(state, line)) {
          pushReplace(from, to, { widget: new BulletDotWidget() });
        } else {
          decos.push(Decoration.mark({ class: "cm-snow-list-mark" }).range(from, to));
        }
        return;
      }

      if (name === "TaskMarker") {
        const txt = doc.sliceString(from, to);
        const checked = /\[[xX]\]/.test(txt);
        const line = doc.lineAt(from);
        if (checked && to < line.to) {
          let textStart = to;
          while (textStart < line.to && /\s/.test(doc.sliceString(textStart, textStart + 1))) {
            textStart += 1;
          }
          if (textStart < line.to) {
            decos.push(Decoration.mark({ class: "cm-snow-task-done" }).range(textStart, line.to));
          }
        }
        if (!rangeTouchedBySelection(state, from, to)) {
          pushReplace(from, to, { widget: new TaskCheckboxWidget(checked, from, to) });
        } else {
          decos.push(Decoration.mark({ class: "cm-snow-syntax-mark" }).range(from, to));
        }
        return;
      }

      // 6. Inline Formatting: Strong, Emphasis, Strikethrough, InlineCode
      if (name === "StrongEmphasis" || name === "Emphasis" || name === "Strikethrough" || name === "InlineCode") {
        const clsMap = {
          StrongEmphasis: "cm-snow-strong",
          Emphasis: "cm-snow-em",
          Strikethrough: "cm-snow-strike",
          InlineCode: "cm-snow-inline-code",
        };
        const markName =
          name === "InlineCode"
            ? "CodeMark"
            : name === "Strikethrough"
              ? "StrikethroughMark"
              : "EmphasisMark";
        const marks = node.node.getChildren(markName);
        if (marks.length >= 2) {
          const openM = marks[0];
          const closeM = marks[marks.length - 1];
          const touched = rangeTouchedBySelection(state, from, to);
          if (openM.to < closeM.from) {
            decos.push(Decoration.mark({ class: clsMap[name] }).range(openM.to, closeM.from));
          }
          if (!touched) {
            pushReplace(openM.from, openM.to, {});
            pushReplace(closeM.from, closeM.to, {});
          } else {
            decos.push(Decoration.mark({ class: "cm-snow-syntax-mark" }).range(openM.from, openM.to));
            decos.push(Decoration.mark({ class: "cm-snow-syntax-mark" }).range(closeM.from, closeM.to));
          }
        }
        return;
      }

      // 7. Links: [label](url)
      if (name === "Link") {
        const marks = node.node.getChildren("LinkMark");
        const urlNode = node.node.getChild("URL");
        if (marks.length >= 2 && urlNode) {
          const openBracket = marks[0];
          const closeBracket = marks[1];
          const url = doc.sliceString(urlNode.from, urlNode.to).trim();
          const touched = rangeTouchedBySelection(state, from, to);
          if (openBracket.to < closeBracket.from) {
            decos.push(
              Decoration.mark({
                class: "cm-snow-link",
                attributes: { title: `${url}（⌘/Ctrl + 点击打开）`, "data-href": url },
              }).range(openBracket.to, closeBracket.from)
            );
          }
          if (!touched) {
            pushReplace(openBracket.from, openBracket.to, {});
            pushReplace(closeBracket.from, to, {});
          } else {
            decos.push(Decoration.mark({ class: "cm-snow-syntax-mark" }).range(openBracket.from, openBracket.to));
            decos.push(Decoration.mark({ class: "cm-snow-syntax-mark" }).range(closeBracket.from, to));
          }
        }
        return;
      }

      // 8. Images: ![alt](url) -> frosted preview card below line
      if (name === "Image") {
        const line = doc.lineAt(from);
        const raw = doc.sliceString(from, to);
        const m = raw.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/);
        if (m) {
          const alt = m[1] || "";
          const url = m[2] || "";
          if (!lineTouchedBySelection(state, line)) {
            decos.push(Decoration.mark({ class: "cm-snow-img-source-muted" }).range(from, to));
          }
          if (isSafeImageUrl(url) && !imageLinesAdded.has(line.number)) {
            imageLinesAdded.add(line.number);
            decos.push(
              Decoration.widget({
                widget: new ImagePreviewWidget(url, alt),
                side: 1,
                block: true,
              }).range(line.to)
            );
          }
        }
        return;
      }

      // 9. GFM Tables
      if (name === "Table") {
        const startL = doc.lineAt(from).number;
        const endL = doc.lineAt(to).number;
        for (let ln = startL; ln <= endL; ln++) {
          const line = doc.line(ln);
          const cls =
            ln === startL
              ? "cm-snow-table-header"
              : ln === startL + 1
                ? "cm-snow-table-row cm-snow-table-sep"
                : "cm-snow-table-row";
          decos.push(Decoration.line({ class: cls }).range(line.from));
        }
        return;
      }
    },
  });

  return Decoration.set(decos, true);
}

const liveShapingField = StateField.define({
  create(state) {
    return buildLiveShapingDecorations(state);
  },
  update(value, tr) {
    if (
      tr.docChanged ||
      tr.selection ||
      syntaxTree(tr.state) !== syntaxTree(tr.startState) ||
      tr.effects.some((e) => e.is(setShapingModeEffect) || e.is(setFocusModeEffect))
    ) {
      return buildLiveShapingDecorations(tr.state);
    }
    return value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// ---------------------------------------------------------------------------
// Incipit-style Smooth Gliding Caret Plugin (IME-safe & Reduced-Motion aware)
// ---------------------------------------------------------------------------
const smoothCaretPlugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.view = view;
      this.reduceMotion = Boolean(
        window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
      );
      this.caret = document.createElement("div");
      this.caret.className = "cm-snow-smooth-caret";
      this.caret.setAttribute("aria-hidden", "true");
      this.visible = false;
      this.idleTimer = null;
      this.view.scrollDOM.appendChild(this.caret);
      this.scheduleUpdate(true);
    }

    update(update) {
      if (
        update.selectionSet ||
        update.docChanged ||
        update.focusChanged ||
        update.geometryChanged ||
        update.viewportChanged
      ) {
        this.scheduleUpdate(false);
      }
    }

    scheduleUpdate(instant) {
      if (this.reduceMotion) {
        this.hide();
        return;
      }
      this.view.requestMeasure({
        read: (view) => {
          const sel = view.state.selection.main;
          if (!view.hasFocus || view.composing || !sel.empty) return null;
          const coords = view.coordsAtPos(sel.head);
          if (!coords) return null;
          const scroller = view.scrollDOM.getBoundingClientRect();
          return {
            x: coords.left - scroller.left + view.scrollDOM.scrollLeft,
            y: coords.top - scroller.top + view.scrollDOM.scrollTop,
            h: Math.max(16, coords.bottom - coords.top),
          };
        },
        write: (pos, view) => {
          if (!pos) {
            this.hide();
            return;
          }
          if (!this.visible || instant) {
            this.caret.style.transition = "none";
          } else {
            this.caret.style.transition = "";
          }
          this.caret.style.height = `${Math.round(pos.h)}px`;
          this.caret.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0)`;
          this.caret.classList.add("is-visible", "is-moving");
          this.caret.classList.remove("is-idle");
          view.dom.classList.add("cm-snow-caret-hidden");
          this.visible = true;
          if (instant) {
            void this.caret.offsetWidth;
            this.caret.style.transition = "";
          }
          if (this.idleTimer) clearTimeout(this.idleTimer);
          this.idleTimer = setTimeout(() => {
            this.caret.classList.remove("is-moving");
            this.caret.classList.add("is-idle");
          }, 360);
        },
      });
    }

    hide() {
      if (!this.visible) return;
      this.visible = false;
      this.caret.classList.remove("is-visible", "is-moving", "is-idle");
      this.view.dom.classList.remove("cm-snow-caret-hidden");
    }

    destroy() {
      if (this.idleTimer) clearTimeout(this.idleTimer);
      this.view.dom.classList.remove("cm-snow-caret-hidden");
      this.caret.remove();
    }
  }
);

// ---------------------------------------------------------------------------
// Formatting Commands, VS Code Line Select (Mod-L), Smart Pairs & Enter
// ---------------------------------------------------------------------------
function toggleInlineWrap(view, marker) {
  const { state } = view;
  const sel = state.selection.main;
  const mLen = marker.length;
  const selected = state.doc.sliceString(sel.from, sel.to);

  // Unwrap if already wrapped inside or around selection
  if (
    sel.from >= mLen &&
    sel.to + mLen <= state.doc.length &&
    state.doc.sliceString(sel.from - mLen, sel.from) === marker &&
    state.doc.sliceString(sel.to, sel.to + mLen) === marker
  ) {
    view.dispatch({
      changes: [
        { from: sel.from - mLen, to: sel.from, insert: "" },
        { from: sel.to, to: sel.to + mLen, insert: "" },
      ],
      selection: { anchor: sel.from - mLen, head: sel.to - mLen },
    });
    return true;
  }

  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert: `${marker}${selected}${marker}` },
    selection: sel.empty
      ? { anchor: sel.from + mLen }
      : { anchor: sel.from + mLen, head: sel.to + mLen },
  });
  return true;
}

function insertMarkdownLink(view) {
  const { state } = view;
  const sel = state.selection.main;
  const label = sel.empty ? "链接文字" : state.doc.sliceString(sel.from, sel.to);
  const insert = `[${label}](https://)`;
  const urlStart = sel.from + label.length + 3;
  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: { anchor: urlStart, head: urlStart + 8 },
  });
  return true;
}

function selectCurrentLineVSCode(view) {
  const { state } = view;
  const sel = state.selection.main;
  const doc = state.doc;
  const startLine = doc.lineAt(sel.from);
  const endLine = doc.lineAt(sel.to > sel.from && sel.to === doc.lineAt(sel.to).from ? sel.to - 1 : sel.to);
  const nextFrom = startLine.from;
  const isWhole =
    !sel.empty &&
    sel.from === startLine.from &&
    (sel.to === doc.length || (sel.to === endLine.to + 1 && doc.sliceString(endLine.to, endLine.to + 1) === "\n"));

  let targetEnd;
  if (isWhole && endLine.number < doc.lines) {
    const nextLine = doc.line(endLine.number + 1);
    targetEnd = nextLine.number < doc.lines ? nextLine.to + 1 : nextLine.to;
  } else {
    targetEnd = endLine.number < doc.lines ? endLine.to + 1 : endLine.to;
  }

  view.dispatch({
    selection: { anchor: nextFrom, head: Math.min(doc.length, targetEnd) },
    scrollIntoView: true,
  });
  return true;
}

function smartMarkdownEnter(view) {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty) return false;
  const line = state.doc.lineAt(sel.head);
  const before = line.text.slice(0, sel.head - line.from);

  // Task list item
  const taskMatch = before.match(/^(\s*)([-*+])\s+\[[ xX]\]\s+(.*)$/);
  if (taskMatch) {
    if (!taskMatch[3].trim() && sel.head === line.to) {
      view.dispatch({ changes: { from: line.from, to: line.to, insert: "" } });
      return true;
    }
    const prefix = `\n${taskMatch[1]}${taskMatch[2]} [ ] `;
    view.dispatch({
      changes: { from: sel.head, to: sel.head, insert: prefix },
      selection: { anchor: sel.head + prefix.length },
      scrollIntoView: true,
    });
    return true;
  }

  // Unordered list item
  const ulMatch = before.match(/^(\s*)([-*+])\s+(.*)$/);
  if (ulMatch) {
    if (!ulMatch[3].trim() && sel.head === line.to) {
      view.dispatch({ changes: { from: line.from, to: line.to, insert: "" } });
      return true;
    }
    const prefix = `\n${ulMatch[1]}${ulMatch[2]} `;
    view.dispatch({
      changes: { from: sel.head, to: sel.head, insert: prefix },
      selection: { anchor: sel.head + prefix.length },
      scrollIntoView: true,
    });
    return true;
  }

  // Ordered list item
  const olMatch = before.match(/^(\s*)(\d+)\.\s+(.*)$/);
  if (olMatch) {
    if (!olMatch[3].trim() && sel.head === line.to) {
      view.dispatch({ changes: { from: line.from, to: line.to, insert: "" } });
      return true;
    }
    const nextNum = parseInt(olMatch[2], 10) + 1;
    const prefix = `\n${olMatch[1]}${nextNum}. `;
    view.dispatch({
      changes: { from: sel.head, to: sel.head, insert: prefix },
      selection: { anchor: sel.head + prefix.length },
      scrollIntoView: true,
    });
    return true;
  }

  // Blockquote continuation
  const quoteMatch = before.match(/^(\s*>\s*)(.*)$/);
  if (quoteMatch) {
    if (!quoteMatch[2].trim() && sel.head === line.to) {
      view.dispatch({ changes: { from: line.from, to: line.to, insert: "" } });
      return true;
    }
    const prefix = `\n${quoteMatch[1]}`;
    view.dispatch({
      changes: { from: sel.head, to: sel.head, insert: prefix },
      selection: { anchor: sel.head + prefix.length },
      scrollIntoView: true,
    });
    return true;
  }

  return false;
}

const SMART_PAIRS = {
  "(": ")",
  "[": "]",
  "{": "}",
  '"': '"',
  "`": "`",
  "「": "」",
  "《": "》",
  "（": "）",
  "“": "”",
};

const smartPairsHandler = EditorView.inputHandler.of((view, from, to, text) => {
  if (text.length !== 1) return false;
  const close = SMART_PAIRS[text];
  // Wrap non-empty selection on * or pair opener
  if (from !== to && (close || text === "*")) {
    const right = close || text;
    const selected = view.state.doc.sliceString(from, to);
    view.dispatch({
      changes: { from, to, insert: `${text}${selected}${right}` },
      selection: { anchor: from + 1, head: to + 1 },
    });
    return true;
  }
  if (!close) return false;
  // Never emit a 4th backtick when the user is typing a ``` code fence
  if (text === "`" && from >= 2 && view.state.doc.sliceString(from - 2, from) === "``") {
    return false;
  }
  // Auto-pair when empty selection and next char is whitespace, closing punct, or end of line
  const nextChar = view.state.doc.sliceString(to, to + 1);
  if (text === close && nextChar === close) {
    view.dispatch({ selection: { anchor: to + 1 } });
    return true;
  }
  if (!nextChar || /[\s)\]}」》）”]/.test(nextChar)) {
    view.dispatch({
      changes: { from, to, insert: `${text}${close}` },
      selection: { anchor: from + 1 },
    });
    return true;
  }
  return false;
});

// ---------------------------------------------------------------------------
// CJK-Latin Spacing Polish (safe outside code fences, inline code & URLs)
// ---------------------------------------------------------------------------
function formatCjkMarkdownSpacing(md) {
  const lines = md.split("\n");
  let inFence = false;
  const out = lines.map((line) => {
    if (/^\s*(`{3,}|~{3,})/.test(line)) {
      inFence = !inFence;
      return line;
    }
    if (inFence) return line;
    // Split by inline code spans and markdown URLs so we never alter code or links
    const parts = line.split(/(`[^`]+`|\[[^\]]*\]\([^)]+\)|https?:\/\/\S+)/g);
    return parts
      .map((seg, i) => {
        if (i % 2 === 1) return seg;
        return seg
          .replace(/([\u4e00-\u9fff])([A-Za-z0-9@#%$])/g, "$1 $2")
          .replace(/([A-Za-z0-9%$])([\u4e00-\u9fff])/g, "$1 $2");
      })
      .join("");
  });
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// Liquid-Glass Slash Command Menu (/h2, /code, /quote, /task, /table, /image)
// ---------------------------------------------------------------------------
const SLASH_COMMANDS = [
  { id: "h2", key: "h2", label: "二级标题", desc: "## 章节标题", insert: "## ", cursorOffset: 3 },
  { id: "h3", key: "h3", label: "三级标题", desc: "### 小节标题", insert: "### ", cursorOffset: 4 },
  { id: "code", key: "code", label: "冰霜代码块", desc: "```rust title=main.rs", insert: "```rust title=main.rs\n\n```", cursorOffset: 22 },
  { id: "quote", key: "quote", label: "晨杏引文", desc: "> 摘录或思考", insert: "> ", cursorOffset: 2 },
  { id: "task", key: "task", label: "待办清单", desc: "- [ ] 可勾选任务项", insert: "- [ ] ", cursorOffset: 6 },
  { id: "table", key: "table", label: "GFM 表格", desc: "双列结构化表格", insert: "| 项目 | 说明 |\n| --- | --- |\n|  |  |", cursorOffset: 28 },
  { id: "hr", key: "hr", label: "冰霜分割线", desc: "--- 视觉留白分隔", insert: "---\n\n", cursorOffset: 5 },
  { id: "image", key: "image", label: "上传图片", desc: "选择本地图片压缩上传", action: "upload-image" },
];

function createSlashMenuController(containerEl, onRequestImagePicker) {
  const menu = document.createElement("div");
  menu.className = "snow-slash-menu";
  menu.setAttribute("role", "listbox");
  menu.setAttribute("aria-hidden", "true");
  containerEl.appendChild(menu);

  let isOpen = false;
  let activeIdx = 0;
  let slashFrom = -1;
  let filtered = [];
  let activeView = null;

  function close() {
    if (!isOpen) return;
    isOpen = false;
    slashFrom = -1;
    menu.classList.remove("is-open");
    menu.setAttribute("aria-hidden", "true");
  }

  function applyCommand(item) {
    if (!activeView || !item) return;
    const head = activeView.state.selection.main.head;
    const from = slashFrom >= 0 ? slashFrom : head;
    close();

    if (item.action === "upload-image") {
      activeView.dispatch({ changes: { from, to: head, insert: "" } });
      if (typeof onRequestImagePicker === "function") onRequestImagePicker();
      return;
    }

    const safeOffset = Math.min(item.insert.length, Math.max(0, item.cursorOffset ?? item.insert.length));
    activeView.dispatch({
      changes: { from, to: head, insert: item.insert },
      selection: { anchor: from + safeOffset },
      scrollIntoView: true,
    });
    activeView.focus();
  }

  function render() {
    menu.textContent = "";
    const header = document.createElement("div");
    header.className = "snow-slash-header";
    header.textContent = "斜杠指令 · ↑↓ 选择 · ↵ 插入";
    menu.appendChild(header);

    filtered.forEach((item, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", idx === activeIdx ? "true" : "false");
      btn.className = `snow-slash-item${idx === activeIdx ? " is-active" : ""}`;

      const left = document.createElement("span");
      left.className = "snow-slash-label";
      left.textContent = item.label;

      const right = document.createElement("span");
      right.className = "snow-slash-desc";
      right.textContent = item.desc;

      btn.append(left, right);
      btn.addEventListener("pointerenter", () => {
        activeIdx = idx;
        menu.querySelectorAll(".snow-slash-item").forEach((el, i) => {
          const isAct = i === activeIdx;
          el.classList.toggle("is-active", isAct);
          el.setAttribute("aria-selected", isAct ? "true" : "false");
        });
      });
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        applyCommand(item);
      });
      menu.appendChild(btn);
    });
  }

  function updateFromView(view) {
    activeView = view;
    const sel = view.state.selection.main;
    if (!view.hasFocus || !sel.empty) {
      close();
      return;
    }
    const line = view.state.doc.lineAt(sel.head);
    const before = line.text.slice(0, sel.head - line.from);
    // Avoid triggering inside fenced code blocks
    const node = syntaxTree(view.state).resolveInner(sel.head, -1);
    if (node && (node.name === "FencedCode" || node.name === "CodeText" || node.name === "InlineCode")) {
      close();
      return;
    }

    const match = before.match(/(?:^|\s)(\/([a-z0-9]*))$/i);
    if (!match) {
      close();
      return;
    }
    const q = (match[2] || "").toLowerCase();
    filtered = SLASH_COMMANDS.filter(
      (c) => !q || c.key.includes(q) || c.label.toLowerCase().includes(q)
    );
    if (filtered.length === 0) {
      close();
      return;
    }

    slashFrom = sel.head - match[1].length;
    activeIdx = Math.min(activeIdx, filtered.length - 1);
    render();

    const coords = view.coordsAtPos(sel.head);
    if (!coords) {
      close();
      return;
    }
    const hostRect = containerEl.getBoundingClientRect();
    const menuWidth = menu.offsetWidth || 244;
    const menuHeight = menu.offsetHeight || 260;
    const x = Math.max(8, Math.min(hostRect.width - menuWidth - 8, coords.left - hostRect.left));
    let y = coords.bottom - hostRect.top + 6;
    if (y + menuHeight > hostRect.height - 8) {
      y = Math.max(8, coords.top - hostRect.top - menuHeight - 6);
    }
    menu.style.transform = `translate3d(${x.toFixed(0)}px, ${y.toFixed(0)}px, 0)`;
    menu.classList.add("is-open");
    menu.setAttribute("aria-hidden", "false");
    isOpen = true;
  }

  function move(delta) {
    if (!isOpen || filtered.length === 0) return false;
    activeIdx = (activeIdx + delta + filtered.length) % filtered.length;
    render();
    return true;
  }

  function confirm() {
    if (!isOpen || filtered.length === 0) return false;
    applyCommand(filtered[activeIdx]);
    return true;
  }

  function closeIfOpen() {
    if (!isOpen) return false;
    close();
    return true;
  }

  return {
    updateFromView,
    move,
    confirm,
    closeIfOpen,
    close,
    destroy() {
      menu.remove();
    },
  };
}

// ---------------------------------------------------------------------------
// Public Factory: window.SnowlitEditor.create(options)
// ---------------------------------------------------------------------------
function createSnowlitEditor(options = {}) {
  const {
    container,
    initialValue = "",
    placeholder = "输入 / 唤出快捷指令，支持所见即所得实时整形、拖拽或粘贴图片...",
    mode = "live",
    category = "tech",
    typewriter = false,
    focusMode = false,
    onChange,
    onUploadFile,
    onRequestImagePicker,
    onSaveDraft,
    onScroll,
  } = options;

  if (!container) throw new Error("SnowlitEditor: container is required");

  let typewriterEnabled = Boolean(typewriter);
  let focusModeEnabled = Boolean(focusMode);
  let suppressChange = false;
  let scrollListeners = [];
  if (typeof onScroll === "function") scrollListeners.push(onScroll);

  const slashMenu = createSlashMenuController(container, onRequestImagePicker);
  const placeholderCompartment = new Compartment();

  function centerActiveLine(view) {
    if (!typewriterEnabled || !view.hasFocus) return;
    view.requestMeasure({
      read: (v) => {
        const coords = v.coordsAtPos(v.state.selection.main.head);
        if (!coords) return null;
        const scroller = v.scrollDOM;
        const rect = scroller.getBoundingClientRect();
        const targetOffset = rect.height * 0.42;
        const currentOffset = coords.top - rect.top;
        return scroller.scrollTop + (currentOffset - targetOffset);
      },
      write: (nextTop, v) => {
        if (nextTop === null) return;
        const diff = Math.abs(v.scrollDOM.scrollTop - nextTop);
        if (diff > 18) {
          v.scrollDOM.scrollTo({ top: Math.max(0, nextTop), behavior: "smooth" });
        }
      },
    });
  }

  const customKeys = Prec.highest(
    keymap.of([
      { key: "ArrowDown", run: () => slashMenu.move(1) },
      { key: "ArrowUp", run: () => slashMenu.move(-1) },
      { key: "Tab", run: () => slashMenu.confirm() },
      { key: "Escape", run: () => slashMenu.closeIfOpen() },
      { key: "Enter", run: (v) => (slashMenu.confirm() ? true : smartMarkdownEnter(v)) },
      { key: "Mod-b", run: (v) => toggleInlineWrap(v, "**") },
      { key: "Mod-i", run: (v) => toggleInlineWrap(v, "*") },
      { key: "Mod-e", run: (v) => toggleInlineWrap(v, "`") },
      { key: "Mod-Shift-x", run: (v) => toggleInlineWrap(v, "~~") },
      { key: "Mod-k", run: insertMarkdownLink },
      { key: "Mod-l", run: selectCurrentLineVSCode },
      {
        key: "Mod-s",
        run: () => {
          if (typeof onSaveDraft === "function") onSaveDraft();
          return true;
        },
      },
    ])
  );

  const domHandlers = EditorView.domEventHandlers({
    blur() {
      setTimeout(() => slashMenu.close(), 120);
      return false;
    },
    click(event) {
      // Cmd/Ctrl + Click on a formatted link opens it safely in a new tab
      if (event.metaKey || event.ctrlKey) {
        const linkEl = event.target && event.target.closest ? event.target.closest(".cm-snow-link") : null;
        const href = linkEl && linkEl.getAttribute("data-href");
        if (href && /^https?:\/\//i.test(href)) {
          event.preventDefault();
          window.open(href, "_blank", "noopener,noreferrer");
          return true;
        }
      }
      return false;
    },
    paste(event) {
      const items = event.clipboardData && event.clipboardData.items;
      if (!items || typeof onUploadFile !== "function") return false;
      for (const item of items) {
        if (item.type && item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            event.preventDefault();
            onUploadFile(file);
            return true;
          }
        }
      }
      return false;
    },
  });

  const updateListener = EditorView.updateListener.of((update) => {
    if (update.docChanged && !suppressChange && typeof onChange === "function") {
      onChange(update.state.doc.toString());
    }
    if (update.docChanged || update.selectionSet || update.focusChanged) {
      slashMenu.updateFromView(update.view);
    }
    if ((update.selectionSet || update.docChanged) && typewriterEnabled) {
      centerActiveLine(update.view);
    }
  });

  const state = EditorState.create({
    doc: initialValue,
    extensions: [
      shapingModeField.init(() => (mode === "source" ? "source" : "live")),
      focusModeField.init(() => focusModeEnabled),
      history(),
      EditorView.lineWrapping,
      markdown({ base: markdownLanguage, extensions: GFM, codeLanguages }),
      syntaxHighlighting(snowlitHighlightStyle),
      highlightSelectionMatches(),
      liveShapingField,
      smoothCaretPlugin,
      placeholderCompartment.of(cmPlaceholder(placeholder)),
      smartPairsHandler,
      customKeys,
      keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
      domHandlers,
      updateListener,
    ],
  });

  const view = new EditorView({ state, parent: container });
  container.classList.add("snow-editor-mounted");
  container.dataset.editorMode = mode === "source" ? "source" : "live";
  container.dataset.editorCategory = category || "tech";
  if (focusModeEnabled) container.classList.add("cm-snow-focus-mode");
  if (typewriterEnabled) container.classList.add("cm-snow-typewriter-mode");

  view.scrollDOM.addEventListener(
    "scroll",
    () => {
      const scroller = view.scrollDOM;
      const max = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
      const ratio = scroller.scrollTop / max;
      scrollListeners.forEach((fn) => fn(ratio));
    },
    { passive: true }
  );

  return {
    view,
    getValue() {
      return view.state.doc.toString();
    },
    setValue(text, silent = false) {
      const next = String(text ?? "");
      if (next === view.state.doc.toString()) return;
      suppressChange = Boolean(silent);
      try {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: next },
        });
      } finally {
        suppressChange = false;
      }
    },
    insertText(snippet) {
      const sel = view.state.selection.main;
      const str = String(snippet ?? "");
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: str },
        selection: { anchor: sel.from + str.length },
        scrollIntoView: true,
      });
      view.focus();
    },
    setShapingMode(nextMode) {
      const normalized = nextMode === "source" ? "source" : "live";
      container.dataset.editorMode = normalized;
      view.dispatch({ effects: setShapingModeEffect.of(normalized) });
    },
    setCategory(cat) {
      container.dataset.editorCategory = cat || "tech";
    },
    setTypewriter(enabled) {
      typewriterEnabled = Boolean(enabled);
      container.classList.toggle("cm-snow-typewriter-mode", typewriterEnabled);
      if (typewriterEnabled) centerActiveLine(view);
    },
    setFocusMode(enabled) {
      focusModeEnabled = Boolean(enabled);
      container.classList.toggle("cm-snow-focus-mode", focusModeEnabled);
      view.dispatch({ effects: setFocusModeEffect.of(focusModeEnabled) });
    },
    formatCjk() {
      const before = view.state.doc.toString();
      const after = formatCjkMarkdownSpacing(before);
      if (after === before) return false;
      view.dispatch({
        changes: { from: 0, to: before.length, insert: after },
      });
      return true;
    },
    getStats() {
      const raw = view.state.doc.toString();
      const cjk = (raw.match(/[\u4e00-\u9fff]/g) || []).length;
      const latin = (raw.replace(/[\u4e00-\u9fff]/g, " ").match(/[A-Za-z0-9_]+/g) || []).length;
      const chars = raw.replace(/\s+/g, "").length;
      const minutes = Math.max(1, Math.ceil(cjk / 360 + latin / 220));
      return { chars, lines: view.state.doc.lines, minutes };
    },
    setScrollRatio(ratio) {
      const scroller = view.scrollDOM;
      const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTop = Math.max(0, Math.min(1, ratio)) * max;
    },
    onScroll(fn) {
      if (typeof fn === "function") scrollListeners.push(fn);
    },
    focus() {
      view.focus();
    },
    destroy() {
      slashMenu.destroy();
      view.destroy();
    },
  };
}

window.SnowlitEditor = {
  create: createSnowlitEditor,
  formatCjkMarkdownSpacing,
};
