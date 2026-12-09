export function createCustomHighlightPainter(
  getWin: () => typeof window,
  getDoc: () => Document,
  visit: (
    root: HTMLElement,
    visitor: (node: Node) => "stop" | undefined,
  ) => void,
) {
  const ownedRanges: { name: string; range: AbstractRange }[] = [];
  const clearOwnedCustomHighlights = () => {
    const win = getWin() as any;
    if (!win?.CSS?.highlights || ownedRanges.length === 0) return;
    for (const { name, range } of ownedRanges) {
      const highlightObj = win.CSS.highlights.get(name);
      if (highlightObj) {
        highlightObj.delete(range);
        if (highlightObj.size === 0) {
          win.CSS.highlights.delete(name);
        }
      }
    }
    ownedRanges.length = 0;
  };

  /**
   * Mapeia offsets globais `[start, end]` através de múltiplos `Text` nodes e `<br>`
   * que o Safari/WebKit cria em `contenteditable="plaintext-only"` após quebras de linha.
   */
  const createRangeFromOffsets = (
    root: HTMLElement,
    start: number,
    end: number,
  ): Range | null => {
    const doc = getDoc();
    let current = 0;
    let startNode: Node | null = null;
    let startOffset = 0;
    let endNode: Node | null = null;
    let endOffset = 0;

    visit(root, (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const len = (node.nodeValue || "").length;
        if (!startNode && current + len >= start) {
          startNode = node;
          startOffset = Math.max(0, start - current);
        }
        if (!endNode && current + len >= end) {
          endNode = node;
          endOffset = Math.max(0, end - current);
          return "stop";
        }
        current += len;
      } else if (node.nodeName === "BR") {
        if (!startNode && current + 1 >= start) {
          startNode = node.parentNode;
          startOffset = Array.prototype.indexOf.call(
            node.parentNode!.childNodes,
            node,
          );
        }
        if (!endNode && current + 1 >= end) {
          endNode = node.parentNode;
          endOffset =
            Array.prototype.indexOf.call(node.parentNode!.childNodes, node) + 1;
          return "stop";
        }
        current += 1;
      }
    });

    if (!startNode || !endNode) return null;
    const range = doc.createRange();
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);
    return range;
  };

  const pushCustomRange = (
    name: string,
    root: HTMLElement,
    start: number,
    end: number,
  ) => {
    if (start >= end) return;
    const range = createRangeFromOffsets(root, start, end);
    if (!range) return;

    const win = getWin() as any;
    let highlightObj = win.CSS.highlights.get(name);
    if (!highlightObj) {
      highlightObj = new win.Highlight();
      win.CSS.highlights.set(name, highlightObj);
    }
    highlightObj.add(range);
    ownedRanges.push({ name, range });
  };

  return {
    clearOwnedCustomHighlights,
    pushCustomRange,
    createRangeFromOffsets,
  };
}
