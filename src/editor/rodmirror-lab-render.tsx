import { useRef, useState } from "react";
import { createHeadlessCodeEditor } from "./rodmirror-engine";

export function RodMirrorRenderLab() {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const [lines, setLines] = useState(200);
  const [results, setResults] = useState<{ mode: string; ms: number; nodes: number }[]>([]);
  function run() {
    if (!host.current) return;
    const code = Array.from({length:lines}, (_,i)=>`const value${i} = { name: "RodMirror", count: ${i} };`).join("\n");
    setError("");
    const next: typeof results = [];
    const doc = host.current.ownerDocument;
    const win = doc.defaultView;
    if (!win) { setError("Browser window unavailable"); return; }
    for (const native of [true,false]) {
      const el = doc.createElement("div");
      host.current.append(el);
      const engine = createHeadlessCodeEditor({language:"typescript",useCustomHighlights:native,window:win});
      try {
        const start = performance.now();
        engine.mount(el,code);
        next.push({mode:native ? engine.isUsingCustomHighlights() ? "CSS Highlights" : "Native unavailable (fallback)" : "Span Fallback",ms:performance.now()-start,nodes:el.querySelectorAll("*").length});
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        try { engine.destroy(); } finally { el.remove(); }
      }
    }
    setResults(next);
  }
  return <section className="rm-lab-panel">
    <h2>Render comparison</h2>
    <p>Measures synchronous mount and token painting, not browser layout, frame rate or typing latency.</p>
    <div className="rm-lab-toolbar">{[50,200,1000].map(n=><button key={n} aria-pressed={lines===n} onClick={()=>{setLines(n);setResults([])}}>{n} lines</button>)}<button onClick={run}>Run comparison</button></div>
    {error && <p role="alert">{error}</p>}
    {results.map(r=><p key={r.mode}><strong>{r.mode}</strong> · {r.ms.toFixed(2)} ms · {r.nodes} descendant elements</p>)}
    <div ref={host} aria-hidden="true" style={{position:"absolute",left:-10000,width:600,pointerEvents:"none"}}/>
  </section>;
}
