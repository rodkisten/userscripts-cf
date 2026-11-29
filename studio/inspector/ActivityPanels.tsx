import { useMemo, useState } from "react";
import { Network, Terminal, Search, Activity } from "lucide-react";
import { VirtualActivityList } from "./VirtualActivityList";
import { EventsPanel } from "./EventsPanel";
import { ObjectInspector } from "../../src/runtime/react-ui/uai/object-inspector";

import { RequestDetails } from "./RequestDetails";

type RecordEntry = { method?: string; status?: number; url?: string; level?: string; time?: string; args?: unknown[]; ms?: number };
function Records({ entries, kind }: { entries: RecordEntry[]; kind: "network" | "console" }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const filtered = useMemo(() => entries.filter(entry => {
    const value = kind === "network" ? String(entry.method || "GET") : String(entry.level || "log");
    return (filter === "all" || value === filter) && JSON.stringify(entry).toLowerCase().includes(query.toLowerCase());
  }), [entries, kind, filter, query]);
  const Icon = kind === "network" ? Network : Terminal;
  return <section className="activity-panel">
    <div className="activity-heading"><Icon size={16}/><strong>{kind === "network" ? "Network" : "Console"}</strong><span>{filtered.length} / {entries.length}</span></div>
    <div className="activity-filters"><label className="activity-search"><Search size={14}/><input aria-label="Filtrar registros" placeholder="Filtrar registros…" value={query} onChange={e => setQuery(e.target.value)}/></label><select aria-label="Tipo" value={filter} onChange={e => setFilter(e.target.value)}><option value="all">Todos</option>{(kind === "network" ? ["GET","POST","PUT","PATCH","DELETE"] : ["log","info","warn","error","debug"]).map(value => <option key={value}>{value}</option>)}</select></div>
    {filtered.length ? <VirtualActivityList entries={filtered} renderSummary={entry => <div className="activity-record"><span className="activity-kind" data-tone={kind === "network" ? (Number(entry.status) >= 400 ? "error" : "success") : entry.level}>{kind === "network" ? entry.method || "GET" : entry.level || "log"}</span><span className="activity-message">{kind === "network" ? entry.url : (entry.args || []).map(arg => typeof arg === "string" ? arg : JSON.stringify(arg)).join(" ") || entry.time}</span><small>{kind === "network" ? entry.status ?? "…" : entry.time?.slice(11,19)}</small></div>} renderDetails={entry => kind === "network" ? <RequestDetails entry={entry}/> : <ObjectInspector data={entry} options={{ expandDepth: 1 }}/> } /> : <div className="activity-empty"><Icon size={28}/><strong>{entries.length ? "Nenhum resultado" : "Nenhum registro ainda"}</strong><span>{entries.length ? "Experimente outro filtro." : "Os registros da página inspecionada aparecerão aqui."}</span></div>}
  </section>;
}
export function ActivityPanels({ inspectorTab, networkEvents, consoleEvents, diagnosticsData, transportMetrics, connection, runtimeEvents = [], eventsPaused, onToggleEvents, onClearEvents }) {
  if (inspectorTab === "network") return <Records key="network" kind="network" entries={networkEvents}/>;
  if (inspectorTab === "console") return <Records key="console" kind="console" entries={consoleEvents}/>;
  if (inspectorTab === "events") return <EventsPanel entries={runtimeEvents} paused={eventsPaused} onToggle={onToggleEvents} onClear={onClearEvents}/>;
  if (inspectorTab === "diagnostics") return <section className="activity-panel diagnostics-panel"><div className="activity-heading"><Activity size={16}/><strong>Diagnóstico</strong><span>{connection || "waiting"}</span></div><div className="activity-metrics">{transportMetrics && Object.entries(transportMetrics).filter(([key]) => key !== "sentAt").map(([key,value]) => <div key={key}><small>{key}</small><strong>{String(value)}</strong></div>)}</div>{diagnosticsData ? <ObjectInspector data={diagnosticsData} options={{ expandDepth: 1 }}/> : <div className="activity-empty"><Activity size={28}/><strong>Aguardando snapshot</strong><span>Abra o Inspektor a partir do userscript.</span></div>}</section>;
  return null;
}
