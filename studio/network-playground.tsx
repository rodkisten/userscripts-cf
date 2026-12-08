import { useEffect, useRef, useState } from "react";
import { emitRuntimeDiagnostic } from "../src/runtime/diagnostic-events";

type Entry = { id: number; path: string; status: number; start: number; duration: number; pending: boolean };
const fixtures = [
  { path: "/lab/profile", status: 200, duration: 180 },
  { path: "/lab/items", status: 200, duration: 420 },
  { path: "/lab/session", status: 401, duration: 260 },
  { path: "/lab/service", status: 503, duration: 780 },
];

export function NetworkPlayground() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const timers = useRef<number[]>([]);
  const sequence = useRef(0);
  function clear() {
    timers.current.forEach(id => window.clearTimeout(id));
    timers.current = [];
    setEntries([]);
    setSelected(null);
  }
  useEffect(() => () => timers.current.forEach(id => window.clearTimeout(id)), []);
  function run() {
    clear();
    const batch = fixtures.map((fixture, index) => ({ ...fixture, id: ++sequence.current, start: index * 80, pending: true }));
    setEntries(batch);
    for (const entry of batch) {
      timers.current.push(window.setTimeout(() => {
        setEntries(previous => previous.map(item => item.id === entry.id ? { ...item, pending: false } : item));
        emitRuntimeDiagnostic(document, {
          kind: entry.status >= 400 ? "warning" : "lifecycle",
          script: "studio-playground",
          source: "studio.network.fixture",
          message: JSON.stringify({ simulated: true, method: "GET", path: entry.path, status: entry.status, durationMs: entry.duration }),
        });
      }, entry.start + entry.duration));
    }
  }
  const active = entries.find(entry => entry.id === selected);
  const span = Math.max(1, ...entries.map(entry => entry.start + entry.duration));
  return <section className="studio-panel" aria-label="Network Playground">
    <h2>Network Playground</h2>
    <p className="studio-hint">Fixtures locais, sem tráfego HTTP real.</p>
    <div className="studio-segments">
      <button type="button" onClick={run}>Executar waterfall</button>
      <button type="button" onClick={clear}>Limpar</button>
    </div>
    {entries.map(entry => <button type="button" key={entry.id} aria-pressed={selected === entry.id} onClick={() => setSelected(entry.id)} style={{display:"grid",width:"100%",gap:6,textAlign:"left",marginBlock:6}}>
      <span>GET {entry.path} · {entry.pending ? "Pending" : entry.status} · {entry.duration} ms</span>
      <span style={{display:"block",position:"relative",height:8,background:"#27272a",borderRadius:4}}>
        <span style={{position:"absolute",left:entry.start/span*100+"%",width:entry.duration/span*100+"%",height:"100%",borderRadius:4,background:entry.pending?"#71717a":entry.status>=400?"#f87171":"#4ade80"}} />
      </span>
    </button>)}
    {active && <pre className="studio-json">{JSON.stringify({ simulated:true, request:{method:"GET",path:active.path,headers:{accept:"application/json"}}, response:active.pending?null:{status:active.status,headers:{"content-type":"application/json"},body:{ok:active.status<400,fixture:true}},timing:{startMs:active.start,durationMs:active.duration}},null,2)}</pre>}
  </section>;
}
