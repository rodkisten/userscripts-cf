import type { EditorDiagnostic, EditorLinkDecoration } from "./rodmirror-types";

export function createHitTestDecorationResolver(
  getEditor: () => HTMLElement | null,
  getDoc: () => Document,
  textOffset: (node: Node, offset: number) => number,
  getLinks: () => EditorLinkDecoration[],
  getDiagnostics: () => EditorDiagnostic[],
) {
  function getOffsetFromPoint(clientX: number, clientY: number): number | null {
    const editor = getEditor();

    if (!editor) return null;

    const doc = getDoc() as any;

    if (typeof doc.caretPositionFromPoint === "function") {
      const pos = doc.caretPositionFromPoint(clientX, clientY);

      if (pos?.offsetNode && editor.contains(pos.offsetNode)) {
        return textOffset(pos.offsetNode, pos.offset);
      }
    } else if (typeof doc.caretRangeFromPoint === "function") {
      const range = doc.caretRangeFromPoint(clientX, clientY);

      if (range?.startContainer && editor.contains(range.startContainer)) {
        return textOffset(range.startContainer, range.startOffset);
      }
    }

    return null;
  }

  function findLinkAtOffset(offset: number): EditorLinkDecoration | undefined {
    return getLinks().find((l) => offset >= l.start && offset < l.end);
  }

  function findDiagnosticAtOffset(
    offset: number,
  ): EditorDiagnostic | undefined {
    return getDiagnostics().find((d) => offset >= d.start && offset < d.end);
  }

  return { getOffsetFromPoint, findLinkAtOffset, findDiagnosticAtOffset };
}
