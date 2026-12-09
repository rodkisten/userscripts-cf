import { useRef, useState } from "react";
import { createHeadlessCodeEditor } from "./rodmirror-engine";

export function RodMirrorRenderLab() {
  const host = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState(200);
  const [results, setResults] = useState<{ mode: string; ms: number; nodes: number }[]>([]);
  function run() {
    if (!host.current) return;
    const code = Array.from({length:lines}, (_,i)=>`const value${i} = { name: "RodMirror", count: ${i} };`).join("\n");
    const next = [];
    for (const native of [true,false]) {
      const el = document.createElement("div");
      host.current.append(el);
      const engine = createHeadlessCodeEditor({language:"typescript",useCustomHighlights:native});
      try {
        const start = performance.now();
        engine.mount(el,code);
        next.push({mode:native ? engine.isUsingCustomHighlights() ? "CSS Highlights" : "Native unavailable (fallback)" : "Span Fallback",ms:performance.now()-start,nodes:el.querySelectorAll("*").length});
      } finally { engine.destroy(); el.remove(); }
    }
    setResults(next);
  }
  return <section className="rm-lab-panel">
    <h2>Render comparison</h2>
    <p>Measures synchronous mount and token painting, not browser layout, frame rate or typing latency.</p>
    <div className="rm-lab-toolbar">{[50,200,1000].map(n=><button key={n} aria-pressed={lines===n} onClick={()=>{setLines(n);setResults([])}}>{n} lines</button>)}<button onClick={run}>Run comparison</button></div>
    {results.map(r=><p key={r.mode}><strong>{r.mode}</strong> · {r.ms.toFixed(2)} ms · {r.nodes} descendant elements</p>)}
    <div ref={host} aria-hidden="true" style={{position:"absolute",left:-10000,width:600,pointerEvents:"none"}}/>
  </section>;
}
