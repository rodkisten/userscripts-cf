/** @jsxImportSource react */
import { useMemo, useState } from "react";
import { CodeEditor } from "@/runtime/react-ui/uai/code-editor.js";
import { Button } from "@/runtime/react-ui/uai/button.js";
import type { DiagnosticRecord } from "@/runtime/diagnostics.js";
import { getDiagnostics } from "@/runtime/diagnostics.js";
import type { RuntimeDiagnosticDetail } from "@/runtime/diagnostic-events.js";

type Entry = {
  id: string;
  kind: string;
  script: string;
  source: string;
  message: string;
  stack?: string;
  url?: string;
  time: string;
  count: number;
  request?: unknown;
  response?: unknown;
};

export function safeDiagnosticText(value: unknown): string {
  let raw: string;
  try {
    raw = typeof value === "string" ? value : (JSON.stringify(value, null, 2) ?? "");
  } catch {
    raw = "[unserializable]";
  }
  return raw
    .slice(0, 18000)
    .replace(/(Bearer\s+)[\w.~-]+/gi, "$1[REDACTED]")
    .replace(/([?&](?:token|key|secret|password|authorization)=)[^&#\s]+/gi, "$1[REDACTED]")
    .replace(
      /("(?:password|passwd|secret|token|authorization|cookie|api[_-]?key)"\s*:\s*")[^"]*(")/gi,
      "$1[REDACTED]$2",
    );
}

export function DiagnosticWorkbench({
  records,
  live,
}: {
  records: DiagnosticRecord[];
  live: readonly RuntimeDiagnosticDetail[];
}) {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const [tab, setTab] = useState<"stack" | "payload" | "response" | "context">("stack");
  const entries = useMemo<Entry[]>(() => {
    const persisted: Entry[] = records.map((item) => ({
      id: item.fingerprint,
      kind: "error",
      script: item.script,
      source: item.source,
      message: item.message,
      stack: item.stack,
      url: item.url,
      time: item.lastSeen,
      count: item.count,
      request: item.request,
      response: item.response,
    }));
    const current: Entry[] = live.map((item, index) => ({
      id: "live:" + item.time + ":" + index,
      kind: item.kind,
      script: item.script,
      source: item.source,
      message: item.message ?? item.source,
      stack: item.stack,
      url: item.url,
      time: item.time,
      count: item.count ?? 1,
    }));
    return [...current, ...persisted].sort((a, b) => b.time.localeCompare(a.time)).slice(0, 250);
  }, [records, live]);
  const visible = entries.filter(
    (item) =>
      (filter === "all" || item.kind === filter) &&
      (item.message + " " + item.source + " " + item.script).toLowerCase().includes(search.toLowerCase()),
  );
  const active = visible.find((item) => item.id === selected) ?? visible[0];
  const code = !active
    ? ""
    : tab === "stack"
      ? safeDiagnosticText(active.stack || active.message)
      : tab === "payload"
        ? safeDiagnosticText(active.request)
        : tab === "response"
          ? safeDiagnosticText(active.response)
          : safeDiagnosticText({
              script: active.script,
              source: active.source,
              url: active.url,
              kind: active.kind,
              time: active.time,
              count: active.count,
            });
  return (
    <section className="devtools" aria-label="Central de erros">
      <div className="devtools-title">
        <strong>DevTools</strong>
        <small>{entries.length} ocorrências</small>
      </div>
      <div className="devtools-filters">
        {(["all", "error", "warning", "dom-miss"] as const).map((kind) => (
          <Button
            key={kind}
            type="button"
            size="sm"
            variant={filter === kind ? "default" : "outline"}
            onClick={() => setFilter(kind)}
          >
            {{ all: "Todos", error: "Erros", warning: "Avisos", "dom-miss": "DOM" }[kind]}
          </Button>
        ))}
      </div>
      <input
        className="devtools-query"
        aria-label="Buscar diagnósticos"
        placeholder="Buscar erro, origem ou script..."
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <div className="devtools-list">
        {!visible.length && <p className="devtools-muted">Nenhum evento encontrado.</p>}
        {visible.slice(0, 80).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setSelected(item.id);
              setTab("stack");
            }}
            className={"devtools-event" + (active?.id === item.id ? " is-selected" : "")}
          >
            <span className={"devtools-severity " + item.kind} aria-hidden="true" />
            <span className="devtools-event-text">
              <strong>{item.message}</strong>
              <small>
                {item.script} · {item.source}
              </small>
            </span>
            <small>×{item.count}</small>
          </button>
        ))}
      </div>
      {active && (
        <div className="devtools-detail">
          <div className="devtools-detail-header">
            <strong>
              {active.kind.toUpperCase()} · {active.script}
            </strong>
            <Button
              size="sm"
              variant="outline"
              type="button"
              onClick={() => void navigator.clipboard?.writeText(code)}
            >
              Copiar
            </Button>
          </div>
          <div className="devtools-filters">
            {(["stack", "payload", "response", "context"] as const).map((name) => (
              <Button
                type="button"
                size="sm"
                key={name}
                variant={tab === name ? "default" : "outline"}
                onClick={() => setTab(name)}
              >
                {{ stack: "Stack", payload: "Payload", response: "Resposta", context: "Contexto" }[name]}
              </Button>
            ))}
          </div>
          {code ? (
            <div className="devtools-code">
              <CodeEditor
                key={active.id + tab}
                value={code}
                onChange={() => {}}
                disabled
                toolbar={false}
                lineWrapping
                language={tab === "stack" ? "text" : "json"}
                ariaLabel={"Diagnóstico " + tab}
              />
            </div>
          ) : (
            <p className="devtools-muted">Sem dados nesta aba.</p>
          )}
        </div>
      )}
      <div className="devtools-actions">
        <Button
          size="sm"
          variant="outline"
          type="button"
          onClick={() => {
            const blob = new Blob([safeDiagnosticText(getDiagnostics()?.export() ?? entries)], {
              type: "application/json",
            });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download = "rod-diagnostics.json";
            anchor.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
        >
          Exportar JSON
        </Button>
        <Button size="sm" variant="outline" type="button" onClick={() => getDiagnostics()?.clear()}>
          Limpar histórico
        </Button>
      </div>
    </section>
  );
}
