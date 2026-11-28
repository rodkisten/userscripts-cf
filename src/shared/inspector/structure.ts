export type DomStructure = { tag: string; children: DomStructure[] };
export function captureStructure(root: Element, maxNodes = 3000, maxDepth = 40): DomStructure {
  let remaining = maxNodes;
  function visit(element: Element, depth: number): DomStructure {
    remaining--;
    const result: DomStructure = { tag: element.localName, children: [] };
    if (depth >= maxDepth) return result;
    for (const child of Array.from(element.children)) {
      if (remaining <= 0) break;
      result.children.push(visit(child, depth + 1));
    }
    return result;
  }
  return visit(root, 0);
}
export function elementPath(element: Element, root: Element): number[] | null {
  const path: number[] = [];
  let node = element;
  while (node !== root) {
    const parent = node.parentElement;
    if (!parent || path.length >= 40) return null;
    path.unshift(Array.from(parent.children).indexOf(node));
    node = parent;
  }
  return path;
}
export function structureDocument(structure: DomStructure): Document {
  const doc = document.implementation.createHTMLDocument("");
  let remaining = 3000;
  function visit(node: DomStructure, depth: number): Element {
    remaining--;
    const tag = typeof node.tag === "string" && /^[a-z][a-z0-9-]{0,63}$/.test(node.tag) ? node.tag : "unknown";
    const el = doc.createElement(tag);
    if (depth < 40 && Array.isArray(node.children)) {
      for (const child of node.children) {
        if (remaining <= 0 || !child || typeof child !== "object") break;
        el.append(visit(child, depth + 1));
      }
    }
    return el;
  }
  doc.replaceChild(visit(structure, 0), doc.documentElement);
  return doc;
}
