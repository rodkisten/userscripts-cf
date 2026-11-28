import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Virtualizer, observeElementRect, observeElementOffset, elementScroll } from "@tanstack/virtual-core";
import { DomTreeItem } from "./DomTreeItem";
import { flattenTree } from "./flattenTree";
const keys = new WeakMap<Node, number>();
let nextKey = 0;
function keyFor(node: Node) { let key = keys.get(node); if (key === undefined) { key = ++nextKey; keys.set(node, key); } return key; }
function childrenOf(node: Node): Node[] { return Array.from(node.childNodes).filter(n => n.nodeType === 1 || n.nodeType === 8 || (n.nodeType === 3 && Boolean(n.textContent?.trim()))); }
export function VirtualDomTree({roots, expanded, selected, revision, onSelect, onToggle}: {roots: Node[]; expanded: Set<Node>; selected: Node | null; revision: number; onSelect: (node: Node) => void; onToggle: (node: Node) => void}) {
  const scroll = useRef<HTMLDivElement>(null);
  const [, render] = useState(0);
  const rows = useMemo(() => flattenTree(roots, expanded, childrenOf), [roots, expanded, revision]);
  const virtualizer = useMemo(() => new Virtualizer<HTMLDivElement, HTMLDivElement>({count: 0, getScrollElement: () => scroll.current, estimateSize: () => 28, overscan: 10, observeElementRect, observeElementOffset, scrollToFn: elementScroll, onChange: () => render(n => n + 1)}), []);
  virtualizer.setOptions({...virtualizer.options, count: rows.length, getItemKey: index => keyFor(rows[index].node)});
  useLayoutEffect(() => virtualizer._didMount(), [virtualizer]);
  useLayoutEffect(() => { virtualizer._willUpdate(); });
  useLayoutEffect(() => { const index = rows.findIndex(row => row.node === selected); if (index >= 0) virtualizer.scrollToIndex(index, {align: "auto"}); }, [selected, virtualizer]);
  return <div id="dom-tree" ref={scroll} role="tree" aria-label="Árvore DOM">
    <div style={{height: virtualizer.getTotalSize(), position: "relative", minWidth: "100%"}}>
      {virtualizer.getVirtualItems().map(item => { const row = rows[item.index]; return <div key={item.key} style={{position: "absolute", top: 0, left: 0, height: item.size, transform: `translateY(${item.start}px)`, minWidth: "100%"}}><DomTreeItem node={row.node} depth={row.depth} hasChildren={row.hasChildren} selectedNode={selected} expandedSet={expanded} onSelect={onSelect} onToggle={onToggle}/></div>; })}
    </div>
  </div>;
}
