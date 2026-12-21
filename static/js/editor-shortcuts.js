// Studio editor shortcuts: Ctrl+L / Cmd+L selects the current line in any <textarea> (VS Code style).
// First press selects the whole current line (including its trailing newline);
// pressing again while whole lines are selected extends the selection by the next line.
(() => {
  function lineStartAt(text, pos) {
    return text.lastIndexOf("\n", pos - 1) + 1;
  }

  function lineEndInclNewline(text, pos) {
    const nl = text.indexOf("\n", pos);
    return nl === -1 ? text.length : nl + 1;
  }

  function isWholeLineSelection(text, start, end) {
    if (end <= start) return false;
    const startsAtLine = start === 0 || text[start - 1] === "\n";
    const endsAtLine = end === text.length || text[end - 1] === "\n";
    return startsAtLine && endsAtLine;
  }

  function selectLine(ta) {
    const text = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;

    let newStart;
    let newEnd;
    if (isWholeLineSelection(text, start, end)) {
      // Extend by the next line
      newStart = start;
      newEnd = end >= text.length ? text.length : lineEndInclNewline(text, end);
    } else {
      // Select every line touched by the current selection (or the caret line)
      newStart = lineStartAt(text, start);
      newEnd = lineEndInclNewline(text, end > start && text[end - 1] === "\n" ? end - 1 : end);
    }

    ta.setSelectionRange(newStart, newEnd, "forward");
  }

  document.addEventListener("keydown", (e) => {
    const ta = e.target;
    if (!ta || ta.tagName !== "TEXTAREA") return;
    if (e.altKey || e.shiftKey) return;
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key !== "l" && e.key !== "L" && e.code !== "KeyL") return;

    e.preventDefault();
    selectLine(ta);
  });
})();
