export type DomStructure = { tag: string; id?: string; children: DomStructure[] };
const nodeIds = new WeakMap<Element, string>();
let nextNodeId = 0;
export function captureStructure(root: Element, maxNodes = 3000, maxDepth = 40): DomStructure {
  let remaining = maxNodes;
  function visit(element: Element, depth: number): DomStructure {
    remaining--;
    let id = nodeIds.get(element);
    if (!id) { id = String(++nextNodeId); nodeIds.set(element, id); }
    const result: DomStructure = { tag: element.localName, id, children: [] };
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
    if (typeof node.id === "string" && /^\d{1,16}$/.test(node.id)) el.setAttribute("data-rod-node-id", node.id);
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

export function reconcileStructure(doc: Document, structure: DomStructure): Document {
  const next = structureDocument(structure);
  const oldNodes = new Map(Array.from(doc.querySelectorAll("[data-rod-node-id]")).map(el => [el.getAttribute("data-rod-node-id"), el]));
  function reconcile(fresh: Element): Element {
    const id = fresh.getAttribute("data-rod-node-id");
    const existing = id ? oldNodes.get(id) : undefined;
    const el = existing?.localName === fresh.localName ? existing : doc.importNode(fresh, false);
    const children = Array.from(fresh.children).map(reconcile);
    for (let i = 0; i < children.length; i++) {
      if (el.children[i] !== children[i]) el.insertBefore(children[i], el.children[i] || null);
    }
    while (el.children.length > children.length) el.lastElementChild?.remove();
    return el;
  }
  const root = reconcile(next.documentElement);
  if (root !== doc.documentElement) doc.replaceChild(root, doc.documentElement);
  return doc;
}
