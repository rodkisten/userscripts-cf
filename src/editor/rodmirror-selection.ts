import type { Position } from "./rodmirror-types";

export function createDOMSelectionManager(
  getEditor: () => HTMLElement | null,
  getDoc: () => Document,
  toString: () => string,
) {
  function getSelection(): Selection {
    const editor = getEditor();

    if (!editor) throw new Error("Editor is not mounted");
    const root = editor.getRootNode() as Document & { getSelection?: () => Selection | null };
    return (root.getSelection?.() ?? getDoc().getSelection()) as Selection;
  }

  function visit(root: HTMLElement, visitor: (el: Node) => "stop" | undefined) {
    const queue: Node[] = [];

    if (root.firstChild) queue.push(root.firstChild);

    let el = queue.pop();

    while (el) {
      if (visitor(el) === "stop") break;

      if (el.nextSibling) queue.push(el.nextSibling);

      if (el.firstChild) queue.push(el.firstChild);

      el = queue.pop();
    }
  }

  function textOffset(node: Node, offset: number): number {
    const editor = getEditor();

    if (!editor) return 0;

    if (!editor.contains(node)) {
      const after =
        editor.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING;

      return after ? toString().length : 0;
    }

    const range = getDoc().createRange();

    range.selectNodeContents(editor);
    range.setEnd(node, offset);

    return range.toString().length;
  }

  function save(): Position {
    const s = getSelection();
    const { anchorNode, anchorOffset, focusNode, focusOffset } = s;

    if (!anchorNode || !focusNode) return { start: 0, end: 0, dir: "->" };

    const start = textOffset(anchorNode, anchorOffset);
    const end = textOffset(focusNode, focusOffset);

    return { start, end, dir: start <= end ? "->" : "<-" };
  }

  function uneditable(node: Node): Element | undefined {
    const editor = getEditor();

    while (node && node !== editor) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as Element;

        if (el.getAttribute("contenteditable") === "false") {
          return el;
        }
      }

      node = node.parentNode!;
    }
  }

  function restore(position: Position) {
    const editor = getEditor();

    if (!editor) return;

    const pos = { ...position };
    const s = getSelection();

    let startNode: Node | undefined,
      startOffset = 0;
    let endNode: Node | undefined,
      endOffset = 0;

    if (!pos.dir) pos.dir = "->";

    if (pos.start < 0) pos.start = 0;

    if (pos.end < 0) pos.end = 0;

    if (pos.dir === "<-") {
      const { start, end } = pos;

      pos.start = end;
      pos.end = start;
    }

    let current = 0;

    visit(editor, (el) => {
      if (el.nodeType === Node.TEXT_NODE) {
        const len = (el.nodeValue || "").length;

        if (current + len >= pos.start) {
          if (!startNode) {
            startNode = el;
            startOffset = pos.start - current;
          }

          if (current + len >= pos.end) {
            endNode = el;
            endOffset = pos.end - current;

            return "stop";
          }
        }

        current += len;
      } else if (el.nodeName === "BR") {
        current += 1;
      }
    });

    if (!startNode) {
      startNode = editor;
      startOffset = editor.childNodes.length;
    }

    if (!endNode) {
      endNode = editor;
      endOffset = editor.childNodes.length;
    }

    if (pos.dir === "<-") {
      [startNode, startOffset, endNode, endOffset] = [
        endNode,
        endOffset,
        startNode,
        startOffset,
      ];
    }

    const startEl = uneditable(startNode);

    if (startEl) {
      const node = getDoc().createTextNode("");

      startEl.parentNode?.insertBefore(node, startEl);
      startNode = node;
      startOffset = 0;
    }

    const endEl = uneditable(endNode);

    if (endEl) {
      const node = getDoc().createTextNode("");

      endEl.parentNode?.insertBefore(node, endEl);
      endNode = node;
      endOffset = 0;
    }

    s.setBaseAndExtent(startNode, startOffset, endNode, endOffset);
  }

  function beforeCursor() {
    const editor = getEditor();

    if (!editor) return "";

    const s = getSelection();

    if (s.rangeCount === 0) return "";

    const r0 = s.getRangeAt(0);
    const r = getDoc().createRange();

    r.selectNodeContents(editor);
    r.setEnd(r0.startContainer, r0.startOffset);

    return r.toString();
  }

  function afterCursor() {
    const editor = getEditor();

    if (!editor) return "";

    const s = getSelection();

    if (s.rangeCount === 0) return "";

    const r0 = s.getRangeAt(0);
    const r = getDoc().createRange();

    r.selectNodeContents(editor);
    r.setStart(r0.endContainer, r0.endOffset);

    return r.toString();
  }

  return {
    getSelection,
    visit,
    textOffset,
    save,
    restore,
    beforeCursor,
    afterCursor,
  };
}
