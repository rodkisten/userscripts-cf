/** Reveal the native caret inside the editor without scrolling the page. */
export function revealCaret(editor: HTMLElement, selection: Selection | null) {
  if (!selection?.focusNode || !editor.contains(selection.focusNode)) return;
  const range = editor.ownerDocument.createRange();
  range.setStart(selection.focusNode, selection.focusOffset);
  range.collapse(true);
  const caret = range.getBoundingClientRect();
  if (!caret.height) return;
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
