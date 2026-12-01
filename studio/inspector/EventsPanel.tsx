import { getBootstrapSteps } from "../../src/shared/inspector/bootstrap.js";
import { VirtualActivityList } from "./VirtualActivityList";
import { useMemo, useState } from "react";
import { Input } from "@/runtime/react-ui/uai/input";
import { Button } from "@/runtime/react-ui/uai/button";
import { ObjectInspector } from "@/runtime/react-ui/uai/object-inspector";
import { filterEvents, getEventDiagnostic, type RuntimeEvent } from "./eventFilters";
export function EventsPanel({
  entries,
  paused,
  onToggle,
  onClear,
}: {
  entries: RuntimeEvent[];
  paused: boolean;
  onToggle: () => void;
  onClear: () => void;
}) {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState("all");
  const [namespace, setNamespace] = useState("all");
  const [category, setCategory] = useState("all");
  const [script, setScript] = useState("all");
  const scripts = useMemo(
    () =>
      [
        ...new Set(
          entries
            .map((e) => getEventDiagnostic(e)?.script)
            .filter((value): value is string => Boolean(value)),
        ),
      ].sort(),
    [entries],
  );
  const namespaces = useMemo(
    () => [...new Set(entries.map((e) => e?.namespace).filter(Boolean))].sort(),
    [entries],
  );
  const filtered = useMemo(
    () => filterEvents(entries, query, scope, namespace, category, script),
    [entries, query, scope, namespace, category, script],
  );
  const bootstrap = useMemo(
    () => (script === "all" ? [] : getBootstrapSteps(entries, script)),
    [entries, script],
  );
  return (
    <section id="inspector-events" className="activity-panel">
      <div className="activity-heading">
        <strong>Runtime events</strong>
        <span>{paused ? "Pausado" : "Ao vivo"}</span>
      </div>
      <div className="activity-filters event-filters">
        <Input
          aria-label="Buscar eventos"
          placeholder="Buscar eventos…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select aria-label="Escopo" value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="all">Todos os escopos</option>
          <option value="local">Local</option>
          <option value="shared">Shared</option>
        </select>
        <select aria-label="Namespace" value={namespace} onChange={(e) => setNamespace(e.target.value)}>
          <option value="all">Todos os namespaces</option>
          {namespaces.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <select aria-label="Categoria" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="all">Todas as categorias</option>
          <option value="event">Eventos</option>
          <option value="lifecycle">Lifecycle</option>
          <option value="warning">Warnings</option>
          <option value="dom-miss">DOM misses</option>
          <option value="error">Erros</option>
        </select>
        <select aria-label="Userscript" value={script} onChange={(e) => setScript(e.target.value)}>
          <option value="all">Todos os userscripts</option>
          {scripts.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <Button size="xs" variant="outline" onClick={onToggle}>
          {paused ? "Retomar" : "Pausar"}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            onClear();
            setNamespace("all");
            setScript("all");
            setCategory("all");
          }}
        >
          Limpar
        </Button>
      </div>
      <div className="text-xs text-muted-foreground">
        {filtered.length} / {entries.length} eventos · {paused ? "Pausado" : "Ao vivo"}
      </div>
      {bootstrap.length > 0 && (
        <details className="rounded-md border p-2 text-xs">
          <summary className="cursor-pointer">
            Bootstrap · {bootstrap.filter((step) => step.observed).length}/{bootstrap.length} observed
          </summary>
          <div className="mt-2 grid gap-1">
            {bootstrap.map((step) => (
              <div key={step.stage} className="flex items-center gap-2">
                <span className="activity-kind" data-tone={step.observed ? "success" : undefined}>
                  {step.observed ? "Seen" : "Not seen"}
                </span>
                <code className="flex-1">{step.stage}</code>
                <span>{step.elapsed === undefined ? "—" : `+${step.elapsed}ms`}</span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-muted-foreground">
            Optional stages may be absent. Timing is relative to the first retained lifecycle event.
          </p>
        </details>
      )}
      {filtered.length === 0 && <p className="text-xs text-muted-foreground">Nenhum evento encontrado.</p>}
      {filtered.length > 0 && (
        <VirtualActivityList
          entries={filtered}
          renderSummary={(entry) => {
            const d = getEventDiagnostic(entry);
            return (
              <div className="activity-record">
                <span
                  className="activity-kind"
                  data-tone={
                    d?.kind === "error"
                      ? "error"
                      : d?.kind === "warning" || d?.kind === "dom-miss" || d?.source === "page.unconfirmed"
                        ? "warn"
                        : d
                          ? "success"
                          : undefined
                  }
                >
                  {d?.kind ?? entry.scope}
                </span>
                <span className="activity-message">
                  {d
                    ? [d.script, d.source, d.operation, d.selector, d.message].filter(Boolean).join(" · ")
                    : entry.name}
                </span>
                <small>
                  {d?.count !== undefined ? `×${d.count} · ` : ""}
                  {entry.time?.slice(11, 19)}
                </small>
              </div>
            );
          }}
          renderDetails={(entry) => <ObjectInspector data={entry} options={{ expandDepth: 1 }} />}
        />
      )}
    </section>
  );
}
