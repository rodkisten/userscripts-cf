/** @jsxImportSource react */
import { RodMirrorPreview } from "../../editor/rodmirror-preview.js";
import { ObjectInspector } from "./uai/object-inspector.js";
import { StackFrameInspector } from "./stack-frame-inspector.js";
import { NetworkInspector } from "./network-inspector.js";
import { DomInspector } from "./dom-inspector.js";
import * as ScrollArea from "@radix-ui/react-scroll-area";
import * as Tabs from "@radix-ui/react-tabs";
import { Input } from "./uai/input";
import { useMemo, useState, useRef, useEffect } from "react";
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
  useEffect(() => {
    setScrollTop(0);
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [scope, filter, search]);
  const rowHeight = 84;
  const start = Math.min(Math.max(0, visible.length - 3), Math.max(0, Math.floor(scrollTop / rowHeight) - 4));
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
    <section className="grid min-w-0 gap-3 pt-3" aria-label="Central de erros">
      <Tabs.Root value={panel} onValueChange={(value) => setPanel(value as typeof panel)}>
        <Tabs.List aria-label="Inspector" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          {(["diagnostics", "network"] as const).map((name) => <Tabs.Trigger key={name} value={name} className="rounded-md border-0 bg-transparent p-2 text-xs text-muted-foreground data-[state=active]:bg-background data-[state=active]:text-foreground">{name === "diagnostics" ? "Diagnósticos" : "Network"}</Tabs.Trigger>)}
        </Tabs.List>
      </Tabs.Root>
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
      <Input
        className="w-full"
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
      <ScrollArea.Root className="relative overflow-hidden rounded-lg border border-solid border-border">
      <ScrollArea.Viewport
        className="w-full"
        ref={listRef}
        style={{ height: 252, overflowAnchor: "none" }}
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
            aria-pressed={active?.id === item.id}
            className="flex w-full items-start gap-2 border-0 border-b border-solid border-border bg-background p-3 text-left hover:bg-muted aria-pressed:bg-muted"
          >
            <span className={`mt-1 size-2 shrink-0 rounded-full ${item.kind === "error" ? "bg-destructive" : item.kind === "warning" || item.kind === "dom-miss" ? "bg-warning" : "bg-muted-foreground"}`} aria-hidden="true" />
            <span className="grid min-w-0 flex-1 gap-1">
              <strong className="line-clamp-2 text-xs font-medium break-words">{item.message}</strong>
              <small className="truncate text-xs text-muted-foreground">
                {item.script} · {item.source}
              </small>
            </span>
            <small className="rounded bg-muted px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground">×{item.count}</small>
          </button>
        ))}
        <div style={{ height: Math.max(0, visible.length - start - 12) * rowHeight, flexShrink: 0 }} />
      </ScrollArea.Viewport>
      <ScrollArea.Scrollbar orientation="vertical" className="flex w-2 touch-none select-none p-0.5"><ScrollArea.Thumb className="relative flex-1 rounded-full bg-border" /></ScrollArea.Scrollbar>
      </ScrollArea.Root>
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
              <div key={active.id + tab} aria-label={"Diagnóstico " + tab} style={{ padding: 8, maxHeight: 360, overflow: "auto" }}><RodMirrorPreview code={code} language={/^[\s]*[\[{]/.test(code) ? "json" : "text"} maxCharacters={18000} /></div>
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
