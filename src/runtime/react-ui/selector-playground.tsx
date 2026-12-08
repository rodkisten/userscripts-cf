/** @jsxImportSource react */
import { DomTreeInspector } from "./dom-tree-inspector.js";
import { useElementHighlight } from "./use-element-highlight.js";
import { useState } from "react";
import { Button } from "./uai/button.js";

type Result = { count: number; nodes: Element[]; duration: number; error?: string };

export function SelectorPlayground({ selector }: { selector: string }) {
  const { highlight, clear } = useElementHighlight();
  const [value, setValue] = useState(selector);
  const [selected, setSelected] = useState<Element | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  function run() {
    clear();
    setSelected(null);
    const start = performance.now();
    try {
      const matches = document.querySelectorAll(value);
      setResult({ count: matches.length, nodes: Array.from(matches).slice(0, 20), duration: performance.now() - start });
    } catch (error) {
      setResult({ count: 0, nodes: [], duration: performance.now() - start, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return <section className="devtools-detail" aria-label="Selector Playground">
    <div className="devtools-detail-header"><strong>Selector Playground</strong><small>Document · CSS</small></div>
    <input className="devtools-query" aria-label="Seletor CSS" value={value} onChange={event => { clear(); setSelected(null); setValue(event.target.value); setResult(null); }} onKeyDown={event => { if (event.key === "Enter") run(); }} spellCheck={false} autoCapitalize="off" autoCorrect="off" />
    <div className="devtools-filters">
      <Button size="sm" onClick={run}>Executar</Button>
      <Button size="sm" variant="outline" onClick={clear}>Limpar destaque</Button>
      <Button size="sm" variant="outline" onClick={() => { clear(); setSelected(null); setValue(selector); setResult(null); }}>Restaurar</Button>
    </div>
    {result && <div role="status">
      <strong>{result.error ? "Seletor inválido" : result.count + " elementos encontrados"}</strong>
      <small className="devtools-muted"> · {result.duration.toFixed(2)} ms</small>
      {result.error && <pre className="diagnostic-stack">{result.error}</pre>}
      {result.nodes.map((node, index) => <div className="devtools-event" key={index}>
        <code style={{overflowWrap:"anywhere"}}>{node.localName}{node.id ? "#" + node.id : ""}{Array.from(node.classList).slice(0, 4).map(name => "." + name).join("")}</code>
        <Button size="sm" variant="outline" onClick={() => { setSelected(node); highlight(node); }}>Inspecionar</Button>
      </div>)}
      {result.count > 20 && <small>Mostrando os primeiros 20 elementos.</small>}
    </div>}
    {selected && <DomTreeInspector key={result?.nodes.indexOf(selected)} root={selected} highlight={highlight} />}
    <small className="devtools-muted">Consulta manual no documento atual; não reproduz o contexto original de closest, iframe ou Shadow DOM.</small>
  </section>;
}
