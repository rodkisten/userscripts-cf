import { ComputedStyles } from "./computed-styles.js";
import { useState } from "react";
import { Button } from "./uai/button.js";

function label(node: Element) {
  return "<" + node.localName + (node.id ? "#" + node.id : "") + ">";
}

function Branch({ node, depth, select }: { node: Element; depth: number; select: (node: Element) => void }) {
  const [expanded, setExpanded] = useState(false);
  const expandable = depth < 8 && node.childElementCount > 0;
  return <div style={{paddingLeft:depth ? 10 : 0}}>
    <div style={{display:"flex",gap:4,alignItems:"center"}}>
      {expandable && <Button size="sm" variant="outline" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "−" : "+"}</Button>}
      <button type="button" className="devtools-event" onClick={() => select(node)}><code style={{overflowWrap:"anywhere"}}>{label(node)}</code><small>{node.childElementCount}</small></button>
    </div>
    {expanded && expandable && <>
      {Array.from(node.children).slice(0, 30).map((child,index) => <Branch key={index} node={child} depth={depth+1} select={select} />)}
      {node.childElementCount > 30 && <small>Primeiros 30 filhos</small>}
    </>}
  </div>;
}

export function DomTreeInspector({ root, highlight }: { root: Element; highlight: (node: Element) => void }) {
  const [selected,setSelected] = useState(root);
  const [revision,setRevision] = useState(0);
  const ancestors: Element[] = [];
  for (let node = selected.parentElement; node && ancestors.length < 12; node = node.parentElement) ancestors.unshift(node);
  function select(node: Element) { setSelected(node); highlight(node); }
  const attributes = Array.from(selected.attributes).slice(0,50);
  return <section className="devtools-detail" aria-label="DOM Tree Inspector">
    <div className="devtools-title"><strong>Elements</strong><Button size="sm" variant="outline" onClick={() => setRevision(value => value+1)}>Atualizar</Button></div>
    <div className="devtools-filters">{ancestors.map((node,index) => <Button key={index} size="sm" variant="outline" onClick={() => select(node)}>{label(node)}</Button>)}</div>
    <div className="devtools-list" key={revision}><Branch node={root} depth={0} select={select} /></div>
    <div className="devtools-title"><strong>{label(selected)}</strong><Button size="sm" variant="outline" onClick={() => highlight(selected)}>Destacar</Button></div>
    {!selected.isConnected && <small>Elemento desconectado do documento</small>}
    <small>Attributes · {selected.attributes.length}</small>
    {attributes.map(attr => <div key={attr.name} style={{overflowWrap:"anywhere"}}><code>{attr.name}</code> = <code>{/password|token|secret|authorization|cookie|api.?key|^value$/i.test(attr.name) ? "[REDACTED]" : attr.value.slice(0,500)}</code></div>)}
    <small>Classes · {Array.from(selected.classList).slice(0,30).join(" ") || "—"}</small>
    <ComputedStyles node={selected} />
  </section>;
}
