import { GraphQLInspector } from "./graphql-inspector.js";
import { Input } from "./uai/input";
import * as ScrollArea from "@radix-ui/react-scroll-area";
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
  return <section className="grid min-w-0 gap-3" aria-label="Network Inspector">
    <div className="flex items-center justify-between gap-2 text-xs"><strong>Network</strong><small>{rows.length} diagnósticos</small></div>
    <Input className="w-full" aria-label="Buscar requisições" placeholder="URL, método ou status" value={search} onChange={event => setSearch(event.target.value)} />
    <label><input type="checkbox" checked={failed} onChange={event => setFailed(event.target.checked)} /> Somente HTTP 4xx/5xx</label>
    <ScrollArea.Root className="relative overflow-hidden rounded-lg border border-solid border-border"><ScrollArea.Viewport className="max-h-64 w-full">
      {visible.map(item => <button type="button" key={item.id} aria-pressed={active?.id === item.id} className="flex w-full gap-2 border-0 border-b border-solid border-border bg-background p-3 text-left hover:bg-muted aria-pressed:bg-muted" onClick={() => setSelected(item.id)}>
        <span className="grid min-w-0 flex-1 gap-1 text-xs break-words">
          <strong>{item.method} {item.path}</strong>
          <small>{item.simulated ? "Simulado · " : ""}{item.status ?? "Status indisponível"} · {item.duration === null ? "Tempo indisponível" : item.duration + " ms"}</small>
          {item.duration !== null && <span className="block h-1.5 overflow-hidden rounded-full bg-muted"><span className={`block h-full rounded-full ${item.status !== null && item.status >= 400 ? "bg-destructive" : "bg-primary"}`} style={{width:item.duration/max*100+"%"}} /></span>}
        </span>
      </button>)}
      {!visible.length && <p className="text-xs text-muted-foreground">Nenhum diagnóstico de rede encontrado.</p>}
    </ScrollArea.Viewport><ScrollArea.Scrollbar orientation="vertical" className="flex w-2 touch-none select-none p-0.5"><ScrollArea.Thumb className="relative flex-1 rounded-full bg-border" /></ScrollArea.Scrollbar></ScrollArea.Root>
    {active && <div className="grid min-w-0 gap-2 rounded-lg border border-solid border-border p-3"><small>{active.time} · {active.simulated ? "Fixture local" : "Diagnóstico registrado"}</small><pre className="m-0 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-2 font-mono text-xs">{active.detail}</pre></div>}
    <GraphQLInspector />
    <small className="text-xs text-muted-foreground">Barras de duração relativa; não representam uma captura completa de tráfego.</small>
  </section>;
}
