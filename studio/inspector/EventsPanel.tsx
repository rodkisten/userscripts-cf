import { VirtualActivityList } from "./VirtualActivityList";
import { useMemo, useState } from "react";
import { Input } from "../../src/runtime/react-ui/uai/input";
import { Button } from "../../src/runtime/react-ui/uai/button";
import { ObjectInspector } from "../../src/runtime/react-ui/uai/object-inspector";
import { filterEvents, type RuntimeEvent } from "./eventFilters";
export function EventsPanel({ entries, paused, onToggle, onClear }: { entries: RuntimeEvent[]; paused: boolean; onToggle: () => void; onClear: () => void }) {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState("all");
  const [namespace, setNamespace] = useState("all");
  const namespaces = useMemo(() => [...new Set(entries.map(e => e?.namespace).filter(Boolean))].sort(), [entries]);
  const filtered = useMemo(() => filterEvents(entries, query, scope, namespace), [entries, query, scope, namespace]);
  return <section id="inspector-events" className="flex min-w-0 flex-col gap-2 p-2">
    <div className="flex flex-wrap items-center gap-2">
      <Input aria-label="Buscar eventos" placeholder="Buscar eventos…" value={query} onChange={e => setQuery(e.target.value)} />
      <select aria-label="Escopo" value={scope} onChange={e => setScope(e.target.value)}><option value="all">Todos os escopos</option><option value="local">Local</option><option value="shared">Shared</option></select>
      <select aria-label="Namespace" value={namespace} onChange={e => setNamespace(e.target.value)}><option value="all">Todos os namespaces</option>{namespaces.map(n => <option key={n} value={n}>{n}</option>)}</select>
      <Button size="xs" variant="outline" onClick={onToggle}>{paused ? "Retomar" : "Pausar"}</Button>
      <Button size="xs" variant="ghost" onClick={() => { onClear(); setNamespace("all"); }}>Limpar</Button>
    </div>
    <div className="text-xs text-muted-foreground">{filtered.length} / {entries.length} eventos · {paused ? "Pausado" : "Ao vivo"}</div>
    {filtered.length === 0 && <p className="text-xs text-muted-foreground">Nenhum evento encontrado.</p>}
    {filtered.map((entry, idx) => <details key={idx}><summary>{entry.scope} · {entry.name} · {entry.time}</summary><ObjectInspector data={entry} options={{ expandDepth: 1 }} /></details>)}
  </section>;
}
