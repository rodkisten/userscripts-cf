/** @jsxImportSource react */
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
    <small className="devtools-muted">30 min · pico {peak === 1 && !values.some(Boolean) ? 0 : peak}/min</small>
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
    <section className="devtools" aria-label="DOM Inspector">
      <div className="devtools-title"><strong>DOM Inspector</strong><small>● Local · Live</small></div>
      <div className="devtools-health">
        {(["missing", "invalid", "recovered"] as const).map(status => (
          <button type="button" key={status} className="devtools-health-card" aria-pressed={filter === status}
            data-state={status === "invalid" ? "error" : status === "missing" ? "pending" : "ok"}
            onClick={() => setFilter(filter === status ? "all" : status)}>
            <span className="devtools-health-dot" />
            <span><strong>{issues.filter(item => item.status === status).length}</strong><small>{labels[status]}</small></span>
          </button>
        ))}
      </div>
      <input className="devtools-query" aria-label="Buscar seletores" placeholder="Seletor, script ou arquivo..." value={search} onChange={event => setSearch(event.target.value)} />
      <div className="devtools-title"><small>{visible.length} problemas agrupados</small><Button size="sm" variant="outline" onClick={() => setFilter("all")}>Todos</Button></div>
      <div className="devtools-list">
        {!visible.length && <p className="devtools-muted">Nenhum problema encontrado.</p>}
        {visible.map(item => <button type="button" key={domIssueKey(item)} className={"devtools-event" + (active === item ? " is-selected" : "")} onClick={() => setSelected(domIssueKey(item))}>
          <span className={"devtools-severity " + (item.status === "invalid" ? "error" : item.status === "missing" ? "dom-miss" : "")} />
          <span className="devtools-event-text"><strong style={{fontFamily:"var(--rd-font-mono)"}}>{item.selector}</strong><small>{item.scope.split("/")[2]} · {item.method}</small></span>
          <small>×{item.occurrences}</small>
        </button>)}
      </div>
      {active && <div className="devtools-detail">
        <div className="devtools-detail-header"><strong>{labels[active.status]}</strong><small>×{active.occurrences}</small></div>
        <pre className="diagnostic-stack">{active.selector}</pre>
        <SourceInspector key={active.scope} scope={active.scope} revision={active.revision} snippet={active.snippet} />
        <small className="devtools-muted">Operação · {active.method}</small>
        <IssueFrequency issue={active} />
        <small className="devtools-muted">Primeiro evento · {new Date(active.firstSeen).toLocaleTimeString()}</small>
        <small className="devtools-muted">Último evento · {new Date(active.timestamp).toLocaleTimeString()}</small>
        <div className="devtools-filters">
          <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(active.selector).then(() => setCopyStatus("Copiado"), () => setCopyStatus("Falha ao copiar")); }}>Copiar seletor</Button>
          <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(JSON.stringify(active, null, 2)).then(() => setCopyStatus("Copiado"), () => setCopyStatus("Falha ao copiar")); }}>Copiar JSON</Button>
        </div><small role="status">{copyStatus}</small>
        <SelectorPlayground key={domIssueKey(active)} selector={active.method === "getElementById" ? "#" + CSS.escape(active.selector) : active.selector} />
      </div>}
    </section>
  );
}
