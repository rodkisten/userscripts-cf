import { useState } from "react";
import { Button } from "./uai/button.js";

const groups = {
  Layout: ["display", "position", "box-sizing", "width", "height", "overflow", "z-index"],
  Flex: ["flex-direction", "flex-wrap", "flex-grow", "flex-shrink", "justify-content", "align-items", "gap"],
  Grid: ["grid-template-columns", "grid-template-rows", "grid-column", "grid-row", "gap"],
  Typography: ["font-family", "font-size", "font-weight", "line-height", "letter-spacing", "color"],
  Appearance: ["background-color", "opacity", "border-radius", "box-shadow", "visibility"],
};

export function ComputedStyles({ node }: { node: Element }) {
  const [query,setQuery] = useState("");
  const [all,setAll] = useState(false);
  const [revision,refresh] = useState(0);
  const view = node.ownerDocument.defaultView;
  if (!view || !node.isConnected) return <small>Estilos indisponíveis para elemento desconectado.</small>;
  const css = view.getComputedStyle(node);
  const rect = node.getBoundingClientRect();
  const edges = (prefix: string, suffix = "") => ["top","right","bottom","left"].map(side => css.getPropertyValue(prefix+"-"+side+suffix));
  const layers = [
    {name:"Margin", values:edges("margin"), color:"#49382b"},
    {name:"Border", values:edges("border","-width"), color:"#504522"},
    {name:"Padding", values:edges("padding"), color:"#254638"},
  ];
  const names = all || query ? Array.from(css).filter(name => name.toLowerCase().includes(query.toLowerCase())).slice(0,500) : [];
  function layer(index: number): React.ReactNode {
    const item = layers[index];
    if (!item) return <div style={{background:"#263e57",padding:8,textAlign:"center",overflowWrap:"anywhere"}}>Content<br/>{css.width} × {css.height}</div>;
    return <div style={{background:item.color,padding:5,borderRadius:3,textAlign:"center"}}>
      <small>{item.name} · {item.values[0]}</small>
      <div style={{display:"grid",gridTemplateColumns:"auto minmax(0,1fr) auto",gap:4,alignItems:"center"}}><small>{item.values[3]}</small>{layer(index+1)}<small>{item.values[1]}</small></div>
      <small>{item.values[2]}</small>
    </div>;
  }
  function properties(items: readonly string[]) {
    return items.map(name => <div key={name} style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) minmax(0,1fr)",gap:6,overflowWrap:"anywhere"}}><code>{name}</code><code>{css.getPropertyValue(name).slice(0,500)}</code></div>);
  }
  return <section className="devtools-detail" aria-label="Computed Styles" data-revision={revision}>
    <div className="devtools-title"><strong>Computed Styles</strong><Button size="sm" variant="outline" onClick={() => refresh(n=>n+1)}>Atualizar</Button></div>
    {layer(0)}
    <small>Bounding rect · {rect.width.toFixed(1)} × {rect.height.toFixed(1)} px</small>
    <input className="devtools-query" aria-label="Buscar propriedade CSS" placeholder="Buscar propriedade CSS..." value={query} onChange={event=>setQuery(event.target.value)} />
    <label><input type="checkbox" checked={all} onChange={event=>setAll(event.target.checked)} /> Todas as propriedades</label>
    {all || query ? <div className="devtools-list">{properties(names)}{!names.length && <small>Nenhuma propriedade encontrada.</small>}</div> : Object.entries(groups).map(([name,items])=><details key={name}><summary>{name}</summary>{properties(items)}</details>)}
  </section>;
}
