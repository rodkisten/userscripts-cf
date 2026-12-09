/** Replace only a selection contained by the editor, using literal text. */
export function replaceSelection(
  editor: HTMLElement,
  selection: Selection,
  text: string,
): boolean {
  if (!selection.rangeCount) return false;

  const range = selection.getRangeAt(0);

  if (
    !editor.contains(range.startContainer) ||
    !editor.contains(range.endContainer)
  )
    return false;

  range.deleteContents();

  if (text) {
    const node = editor.ownerDocument.createTextNode(text);

    range.insertNode(node);
    range.setStartAfter(node);
  }

  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);

  return true;
}
