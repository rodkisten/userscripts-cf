/** @jsxImportSource react */
import { Input } from "./uai/input";
import * as ScrollArea from "@radix-ui/react-scroll-area";
import { useEffect, useMemo, useState } from "react";
import { SourceInspector } from "./source-inspector.js";
import { SelectorPlayground } from "./selector-playground.js";
import { Button } from "./uai/button.js";
import { DOM_ISSUE_EVENT, DOM_ISSUE_REPLAY, domIssueKey, readDomIssue } from "../broto/dom-issue-transport.js";
import type { DomQueryDiagnostic } from "../broto/monkey.js";

const labels = { missing: "Não encontrado", invalid: "Inválido", recovered: "Recuperado" };
type Filter = "all" | DomQueryDiagnostic["status"];

function useIssues() {
  const [issues, setIssues] = useState<DomQueryDiagnostic[]>([]);
  useEffect(() => {
    const receive = (event: Event) => {
      const issue = readDomIssue((event as CustomEvent).detail);
      if (!issue) return;
      setIssues(previous => {
        const key = domIssueKey(issue);
        const old = previous.find(item => domIssueKey(item) === key);
        if (old && old.timestamp > issue.timestamp) return previous;
        return [...previous.filter(item => domIssueKey(item) !== key), issue].slice(-256);
      });
    };
    document.addEventListener(DOM_ISSUE_EVENT, receive);
    document.dispatchEvent(new CustomEvent(DOM_ISSUE_REPLAY));
    return () => document.removeEventListener(DOM_ISSUE_EVENT, receive);
  }, []);
  return issues;
}

function IssueFrequency({ issue }: { issue: DomQueryDiagnostic }) {
  const end = Math.floor(issue.timestamp / 60000);
  const values = Array.from({ length: 30 }, (_, index) =>
    issue.buckets.find(bucket => bucket.minute === end - 29 + index)?.count ?? 0);
  const peak = Math.max(1, ...values);
  return <div aria-label="Ocorrências nos 30 minutos até o último evento">
    <svg viewBox="0 0 150 32" width="100%" height="32" role="img" aria-label="Frequência por minuto">
      {values.map((count, index) => <rect key={index} x={index * 5} y={32 - Math.max(1, count / peak * 30)} width="3" height={Math.max(1, count / peak * 30)} rx="1" fill="currentColor" opacity={count ? 0.85 : 0.12}><title>{count} ocorrências</title></rect>)}
    </svg>
    <small className="text-xs text-muted-foreground">30 min · pico {peak === 1 && !values.some(Boolean) ? 0 : peak}/min</small>
  </div>;
}

export function DomInspector() {
  const issues = useIssues();
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const visible = useMemo(() => issues.filter(item =>
    (filter === "all" || item.status === filter) &&
    (item.scope + " " + item.selector + " " + item.method).toLowerCase().includes(search.toLowerCase())
  ).sort((a, b) => b.timestamp - a.timestamp), [issues, filter, search]);
  const active = visible.find(item => domIssueKey(item) === selected) ?? visible[0];
  return (
    <section className="grid min-w-0 gap-3" aria-label="DOM Inspector">
      <div className="flex items-center justify-between gap-2 text-xs"><strong>DOM Inspector</strong><small>● Local · Live</small></div>
      <div className="grid grid-cols-3 gap-1">
        {(["missing", "invalid", "recovered"] as const).map(status => (
          <button type="button" key={status} className="grid gap-1 rounded-md border border-solid border-border bg-background p-2 text-left aria-pressed:bg-muted" aria-pressed={filter === status}
            data-state={status === "invalid" ? "error" : status === "missing" ? "pending" : "ok"}
            onClick={() => setFilter(filter === status ? "all" : status)}>
            <span className={`size-2 rounded-full ${status === "invalid" ? "bg-destructive" : status === "missing" ? "bg-warning" : "bg-success"}`} />
            <span><strong>{issues.filter(item => item.status === status).length}</strong><small>{labels[status]}</small></span>
          </button>
        ))}
      </div>
      <Input className="w-full" aria-label="Buscar seletores" placeholder="Seletor, script ou arquivo..." value={search} onChange={event => setSearch(event.target.value)} />
      <div className="flex items-center justify-between gap-2 text-xs"><small>{visible.length} problemas agrupados</small><Button size="sm" variant="outline" onClick={() => setFilter("all")}>Todos</Button></div>
      <ScrollArea.Root className="relative overflow-hidden rounded-lg border border-solid border-border"><ScrollArea.Viewport className="max-h-64 w-full">
        {!visible.length && <p className="text-xs text-muted-foreground">Nenhum problema encontrado.</p>}
        {visible.map(item => <button type="button" key={domIssueKey(item)} aria-pressed={active === item} className="flex w-full items-start gap-2 border-0 border-b border-solid border-border bg-background p-3 text-left hover:bg-muted aria-pressed:bg-muted" onClick={() => setSelected(domIssueKey(item))}>
          <span className={`mt-1 size-2 shrink-0 rounded-full ${item.status === "invalid" ? "bg-destructive" : item.status === "missing" ? "bg-warning" : "bg-success"}`} />
          <span className="grid min-w-0 flex-1 gap-1 text-xs break-words"><strong className="font-mono text-xs font-medium">{item.selector}</strong><small>{item.scope.split("/")[2]} · {item.method}</small></span>
          <small>×{item.occurrences}</small>
        </button>)}
      </ScrollArea.Viewport><ScrollArea.Scrollbar orientation="vertical" className="flex w-2 touch-none select-none p-0.5"><ScrollArea.Thumb className="relative flex-1 rounded-full bg-border" /></ScrollArea.Scrollbar></ScrollArea.Root>
      {active && <div className="grid min-w-0 gap-2 rounded-lg border border-solid border-border p-3">
        <div className="flex items-center justify-between gap-2"><strong>{labels[active.status]}</strong><small>×{active.occurrences}</small></div>
        <pre className="m-0 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-2 font-mono text-xs">{active.selector}</pre>
        <SourceInspector key={active.scope} scope={active.scope} revision={active.revision} snippet={active.snippet} />
        <small className="text-xs text-muted-foreground">Operação · {active.method}</small>
        <IssueFrequency issue={active} />
        <small className="text-xs text-muted-foreground">Primeiro evento · {new Date(active.firstSeen).toLocaleTimeString()}</small>
        <small className="text-xs text-muted-foreground">Último evento · {new Date(active.timestamp).toLocaleTimeString()}</small>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(active.selector).then(() => setCopyStatus("Copiado"), () => setCopyStatus("Falha ao copiar")); }}>Copiar seletor</Button>
          <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(JSON.stringify(active, null, 2)).then(() => setCopyStatus("Copiado"), () => setCopyStatus("Falha ao copiar")); }}>Copiar JSON</Button>
        </div><small role="status">{copyStatus}</small>
        <SelectorPlayground key={domIssueKey(active)} selector={active.method === "getElementById" ? "#" + CSS.escape(active.selector) : active.selector} />
      </div>}
    </section>
  );
}
