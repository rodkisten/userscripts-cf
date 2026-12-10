import { useEffect, useState } from "react";
import { Input } from "./uai/input";

type Operation = { name: string; queryId: string; method: string; endpoint: string; status?: number; durationMs: number; variableNames: string[]; featureNames: string[] };
const history: Operation[] = [];
const listeners = new Set<() => void>();
function receive(event: Event) {
  try {
    const raw = (event as CustomEvent).detail;
    if (typeof raw !== "string" || raw.length > 32768) return;
    const item = JSON.parse(raw);
    const endpoint = new URL(item.endpoint);
    if (!["https://x.com","https://twitter.com","https://api.x.com","https://api.twitter.com"].includes(endpoint.origin)) return;
    if (!/^[A-Za-z][A-Za-z0-9_]{0,100}$/.test(item.name) || !/^[\w-]{8,64}$/.test(item.queryId)) return;
    if (!["GET","POST"].includes(item.method) || !Number.isFinite(item.durationMs)) return;
    if (!endpoint.pathname.endsWith("/" + item.queryId + "/" + item.name) || endpoint.search || endpoint.hash) return;
    const keys = (value: unknown) => Array.isArray(value) ? value.filter(x => typeof x === "string" && /^[A-Za-z_][A-Za-z0-9_]{0,100}$/.test(x)).slice(0,200) : [];
    history.unshift({ name:item.name, queryId:item.queryId, method:item.method, endpoint:endpoint.origin + endpoint.pathname, status:typeof item.status === "number" ? item.status : undefined, durationMs:item.durationMs, variableNames:keys(item.variableNames), featureNames:keys(item.featureNames) });
    if (history.length > 100) history.pop();
    listeners.forEach(fn => fn());
  } catch {}
}
if (typeof document !== "undefined") document.addEventListener("rod:graphql-operation", receive);

export function GraphQLInspector() {
  const [rows,setRows] = useState(() => [...history]);
  const [search,setSearch] = useState("");
  const [selected,setSelected] = useState<Operation>();
  const [copyStatus,setCopyStatus] = useState("");
  useEffect(() => { const update = () => setRows([...history]); listeners.add(update); update(); return () => { listeners.delete(update); }; }, []);
  const visible = rows.filter(item => (item.name + " " + item.method + " " + item.status).toLowerCase().includes(search.toLowerCase()));
  const active = selected ?? visible[0];
  return <section className="grid min-w-0 gap-3" aria-label="GraphQL operations">
    <header className="flex items-center justify-between gap-2"><strong className="text-sm">GraphQL · Live</strong><small className="text-muted-foreground">{rows.length} operações</small></header>
    <Input aria-label="Buscar operação GraphQL" placeholder="Operação, método ou status" value={search} onChange={event => setSearch(event.target.value)} />
    <div className="max-h-64 overflow-auto rounded-lg border border-border">
      {visible.map((item,index) => <button key={item.queryId + index} type="button" aria-pressed={active === item} onClick={() => { setSelected(item); setCopyStatus(""); }} className="flex w-full items-center gap-2 border-b border-border bg-background p-2 text-left text-xs hover:bg-muted aria-pressed:bg-muted">
        <span className="rounded bg-muted px-1.5 py-1 font-mono">{item.method}</span>
        <span className="min-w-0 flex-1 truncate font-medium">{item.name}</span>
        <span className={item.status && item.status >= 400 ? "text-destructive" : "text-muted-foreground"}>{item.status ?? "?"}</span>
        <span className="tabular-nums text-muted-foreground">{Math.round(item.durationMs)} ms</span>
      </button>)}
      {!visible.length && <p className="p-3 text-xs text-muted-foreground">Nenhuma operação observada. Navegue pelas listas nativas do X.</p>}
    </div>
    {active && <div className="grid min-w-0 gap-2 rounded-lg border border-border p-3">
      <div className="flex items-center justify-between gap-2"><strong className="break-all text-xs">{active.name}</strong><button type="button" className="rounded-md border border-border px-2 py-1 text-xs hover:bg-muted" onClick={() => { void navigator.clipboard.writeText(JSON.stringify(active,null,2)).then(() => setCopyStatus("Copiado")).catch(() => setCopyStatus("Falha ao copiar")); }}>Copiar JSON</button></div>
      <small role="status">{copyStatus}</small>
      <pre className="m-0 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-2 font-mono text-xs">{JSON.stringify(active,null,2)}</pre>
    </div>}
    <small className="text-xs text-muted-foreground">Metadados locais, sem cookies, tokens ou valores de parâmetros.</small>
  </section>;
}
