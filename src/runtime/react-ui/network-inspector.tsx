import { useMemo, useState } from "react";
import type { DiagnosticEntry } from "./diagnostic-workbench-model.js";

type NetworkRow = { id: string; path: string; method: string; status: number | null; duration: number | null; simulated: boolean; time: string; detail: string };

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function row(entry: DiagnosticEntry, sanitize: (value: unknown) => string): NetworkRow | null {
  const simulated = entry.source === "studio.network.fixture";
  if (!simulated && !entry.source.startsWith("network.")) return null;
  let fixture: Record<string, unknown> = {};
  if (simulated) {
    try { fixture = object(JSON.parse(entry.message)); } catch { return null; }
  }
  const request = object(entry.request);
  const response = object(entry.response);
  const status = fixture.status ?? response.status;
  const duration = fixture.durationMs ?? response.durationMs;
  return {
    id: entry.id,
    path: sanitize(fixture.path ?? request.url ?? entry.message),
    method: String(fixture.method ?? request.method ?? "GET"),
    status: typeof status === "number" && Number.isFinite(status) ? status : null,
    duration: typeof duration === "number" && Number.isFinite(duration) && duration >= 0 ? duration : null,
    simulated,
    time: entry.time,
    detail: sanitize(simulated ? fixture : { request: entry.request, response: entry.response }),
  };
}

export function NetworkInspector({ entries, sanitize }: { entries: readonly DiagnosticEntry[]; sanitize: (value: unknown) => string }) {
  const [search, setSearch] = useState("");
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState("");
  const rows = useMemo(() => entries.map(entry => row(entry, sanitize)).filter((item): item is NetworkRow => item !== null), [entries, sanitize]);
  const visible = rows.filter(item => (!failed || (item.status !== null && item.status >= 400)) && (item.path + " " + item.method + " " + item.status).toLowerCase().includes(search.toLowerCase()));
  const active = visible.find(item => item.id === selected) ?? visible[0];
  const max = Math.max(1, ...visible.map(item => item.duration ?? 0));
  return <section className="devtools" aria-label="Network Inspector">
    <div className="devtools-title"><strong>Network</strong><small>{rows.length} diagnósticos</small></div>
    <input className="devtools-query" aria-label="Buscar requisições" placeholder="URL, método ou status" value={search} onChange={event => setSearch(event.target.value)} />
    <label><input type="checkbox" checked={failed} onChange={event => setFailed(event.target.checked)} /> Somente HTTP 4xx/5xx</label>
    <div className="devtools-list">
      {visible.map(item => <button type="button" key={item.id} className={"devtools-event" + (active?.id === item.id ? " is-selected" : "")} onClick={() => setSelected(item.id)}>
        <span className="devtools-event-text">
          <strong>{item.method} {item.path}</strong>
          <small>{item.simulated ? "Simulado · " : ""}{item.status ?? "Status indisponível"} · {item.duration === null ? "Tempo indisponível" : item.duration + " ms"}</small>
          {item.duration !== null && <span style={{display:"block",height:5,background:"#27272a",borderRadius:3}}><span style={{display:"block",height:5,width:item.duration/max*100+"%",background:item.status !== null && item.status >= 400 ? "#f87171" : "#60a5fa",borderRadius:3}} /></span>}
        </span>
      </button>)}
      {!visible.length && <p className="devtools-muted">Nenhum diagnóstico de rede encontrado.</p>}
    </div>
    {active && <div className="devtools-detail"><small>{active.time} · {active.simulated ? "Fixture local" : "Diagnóstico registrado"}</small><pre className="diagnostic-stack">{active.detail}</pre></div>}
    <small className="devtools-muted">Barras de duração relativa; não representam uma captura completa de tráfego.</small>
  </section>;
}
