/** @jsxImportSource react */
import { ObjectInspector } from "./uai/object-inspector.js";
import { StackFrameInspector } from "./stack-frame-inspector.js";
import { NetworkInspector } from "./network-inspector.js";
import { DomInspector } from "./dom-inspector.js";
import { useMemo, useState, useRef } from "react";
import { CodeEditor } from "@/runtime/react-ui/uai/code-editor.js";
import { Button } from "@/runtime/react-ui/uai/button.js";
import type { DiagnosticRecord } from "@/runtime/diagnostics.js";
import { getDiagnostics } from "@/runtime/diagnostics.js";
import type { RuntimeDiagnosticDetail } from "@/runtime/diagnostic-events.js";
import {
  buildDiagnosticEntries,
  buildDiagnosticHealth,
  type DiagnosticEntry,
} from "@/runtime/react-ui/diagnostic-workbench-model.js";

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
  const [panel, setPanel] = useState<"diagnostics" | "network">("diagnostics");
  const [filter, setFilter] = useState("all");
  const [scope, setScope] = useState<"session" | "history">("session");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const [scrollTop, setScrollTop] = useState(0);
  const [frozen, setFrozen] = useState<DiagnosticEntry[] | null>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const [captureTestStatus, setCaptureTestStatus] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<"stack" | "payload" | "response" | "context">("stack");
  const [detailMode, setDetailMode] = useState<"tree" | "text">("tree");
  const entries = useMemo(() => buildDiagnosticEntries(records, live), [records, live]);
  const health = useMemo(() => buildDiagnosticHealth(live), [live]);
  const visible = (frozen ?? entries).filter(
    (item) =>
      (scope === "history" || item.session) &&
      (filter === "all" || item.kind === filter) &&
      (item.message + " " + item.source + " " + item.script).toLowerCase().includes(search.toLowerCase()),
  );
  const rowHeight = 84;
  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - 4);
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
              operation: active.operation,
              selector: active.selector,
              url: active.url,
              kind: active.kind,
              time: active.time,
              count: active.count,
            });
  const structured = useMemo(() => {
    try {
      const value: unknown = JSON.parse(code);
      return value !== null && typeof value === "object" ? { value } : null;
    } catch { return null; }
  }, [code]);
  return (
    <section className="devtools" aria-label="Central de erros">
      <div className="devtools-filters">
        <Button size="sm" variant={panel === "diagnostics" ? "default" : "outline"} onClick={() => setPanel("diagnostics")}>Diagnósticos</Button>
        <Button size="sm" variant={panel === "network" ? "default" : "outline"} onClick={() => setPanel("network")}>Network</Button>
      </div>
      {panel === "network" ? <NetworkInspector entries={entries} sanitize={safeDiagnosticText} /> : <>
      <DomInspector />
      <div className="devtools-title">
        <strong>DevTools</strong>
        <small>{entries.length} ocorrências</small>
      </div>
      <div className="devtools-health" aria-label="Saúde da sessão">
        {health.map((item) => (
          <div className="devtools-health-card" data-state={item.state} key={item.id}>
            <span className="devtools-health-dot" aria-hidden="true" />
            <span>
              <strong>{item.label}</strong>
              <small>{item.detail}</small>
            </span>
          </div>
        ))}
      </div>
      <div className="devtools-filters">
        <Button
          type="button"
          size="sm"
          variant={scope === "session" ? "default" : "outline"}
          onClick={() => setScope("session")}
        >
          Sessão
        </Button>
        <Button
          type="button"
          size="sm"
          variant={scope === "history" ? "default" : "outline"}
          onClick={() => setScope("history")}
        >
          Histórico
        </Button>
      </div>
      <div className="devtools-filters">
        {(["all", "error", "warning", "dom-miss", "lifecycle"] as const).map((kind) => (
          <Button
            key={kind}
            type="button"
            size="sm"
            variant={filter === kind ? "default" : "outline"}
            onClick={() => setFilter(kind)}
          >
            {{ all: "Todos", error: "Erros", warning: "Avisos", "dom-miss": "DOM", lifecycle: "Logs" }[kind]}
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
      <div className="devtools-actions">
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            const diagnostics = getDiagnostics();
            if (!diagnostics?.testRemote) {
              setCaptureTestStatus("Capture indisponível");
              return;
            }
            diagnostics.testRemote();
            setCaptureTestStatus("Teste enviado; acompanhe o card Capture");
          }}
        >
          Testar Capture
        </Button>
        <small role="status">{captureTestStatus}</small>
      </div>
      <div className="devtools-actions">
        <Button size="sm" variant="outline" onClick={() => setFrozen(entries)}>Pausar</Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setFrozen(null);
            setScrollTop(0);
            if (listRef.current) listRef.current.scrollTop = 0;
          }}
        >
          Retomar / atualizar{frozen ? ` (${entries.length})` : ""}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            void navigator.clipboard
              .writeText(entries.map((entry) => safeDiagnosticText(entry)).join("\n\n"))
              .then(
                () => setCopyStatus("Copiado"),
                () => setCopyStatus("Falha ao copiar"),
              );
          }}
        >
          Copiar todos
        </Button>
        <small role="status">{copyStatus}</small>
      </div>
      <div
        className="devtools-list"
        ref={listRef}
        style={{ height: 252, overflowY: "auto", overflowAnchor: "none", gap: 0, padding: 0 }}
        onScroll={(event) => {
          setScrollTop(event.currentTarget.scrollTop);
          if (!frozen && event.currentTarget.scrollTop > 0) setFrozen(entries);
        }}
      >
        <div style={{ height: start * rowHeight, flexShrink: 0 }} />
        {!visible.length && (
          <p className="devtools-muted">
            {scope === "session" ? "Nenhum evento nesta sessão." : "Nenhum evento encontrado."}
          </p>
        )}
        {visible.slice(start, start + 12).map((item) => (
          <button
            key={item.id}
            style={{ height: rowHeight, minHeight: rowHeight, overflow: "hidden", flexShrink: 0, margin: 0 }}
            type="button"
            onClick={() => {
              setFrozen((previous) => previous ?? entries);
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
        <div style={{ height: Math.max(0, visible.length - start - 12) * rowHeight, flexShrink: 0 }} />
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
          {tab === "stack" && active.stack && <StackFrameInspector key={active.id} stack={safeDiagnosticText(active.stack)} />}
          {structured && <div className="devtools-filters">
            <Button size="sm" variant={detailMode === "tree" ? "default" : "outline"} onClick={() => setDetailMode("tree")}>Objeto</Button>
            <Button size="sm" variant={detailMode === "text" ? "default" : "outline"} onClick={() => setDetailMode("text")}>JSON</Button>
          </div>}
          {structured && detailMode === "tree" ? (
            <div className="devtools-code">
              <ObjectInspector key={active.id + tab} data={structured.value} options={{ expandDepth: 2, inspectDepth: 12, inspectItems: 1000 }} />
            </div>
          ) : code ? (
            <div className="devtools-code">
              <CodeEditor
                key={active.id + tab}
                value={code}
                onChange={() => {}}
                disabled
                theme="material-darker"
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
      </>}
    </section>
  );
}
