/** Reveal the native caret inside the editor without scrolling the page. */
export function revealCaret(editor: HTMLElement, selection: Selection | null) {
  if (!selection?.focusNode || !editor.contains(selection.focusNode)) return;
  const range = editor.ownerDocument.createRange();
  range.setStart(selection.focusNode, selection.focusOffset);
  range.collapse(true);
  let caret = range.getBoundingClientRect();
  if (!caret.height) {
    const node = selection.focusNode;
    const offset = selection.focusOffset;
    if (node.nodeType === 3 && offset > 0 && node.textContent?.[offset - 1] !== "\n") {
      range.setStart(node, offset - 1);
      const previous = range.getBoundingClientRect();
      if (previous.height) caret = new DOMRect(previous.right, previous.top, 0, previous.height);
    }
    if (!caret.height) {
      const prefix = editor.ownerDocument.createRange();
      prefix.selectNodeContents(editor);
      prefix.setEnd(node, offset);
      const lines = prefix.toString().split("\n");
      const css = editor.ownerDocument.defaultView!.getComputedStyle(editor);
      if (css.whiteSpace !== "pre") return;
      const height = parseFloat(css.lineHeight) || parseFloat(css.fontSize) * 1.5;
      const bounds = editor.getBoundingClientRect();
      const canvas = editor.ownerDocument.createElement("canvas");
      const context = canvas.getContext("2d");
      if (!context) return;
      context.font = css.font;
      const width = context.measureText(lines.at(-1) ?? "").width;
      caret = new DOMRect(bounds.left + editor.clientLeft + (parseFloat(css.paddingLeft) || 0) + width - editor.scrollLeft, bounds.top + editor.clientTop + (parseFloat(css.paddingTop) || 0) + (lines.length - 1) * height - editor.scrollTop, 0, height);
    }
  }
  const bounds = editor.getBoundingClientRect();
  const left = bounds.left + editor.clientLeft;
  const top = bounds.top + editor.clientTop;
  const xMargin = Math.min(30, editor.clientWidth / 4);
  const yMargin = Math.min(12, editor.clientHeight / 4);
  if (caret.left < left + xMargin) editor.scrollLeft += caret.left - left - xMargin;
  else if (caret.right > left + editor.clientWidth - xMargin) editor.scrollLeft += caret.right - left - editor.clientWidth + xMargin;
  if (caret.top < top + yMargin) editor.scrollTop += caret.top - top - yMargin;
  else if (caret.bottom > top + editor.clientHeight - yMargin) editor.scrollTop += caret.bottom - top - editor.clientHeight + yMargin;
}
