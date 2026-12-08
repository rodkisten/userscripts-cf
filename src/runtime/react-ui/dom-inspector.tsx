/** @jsxImportSource react */
import { useEffect, useMemo, useState } from "react";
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
        <small className="devtools-muted">Origem</small><code style={{overflowWrap:"anywhere"}}>{active.scope}</code>
        <small className="devtools-muted">Operação · {active.method}</small>
        <small className="devtools-muted">Último evento · {new Date(active.timestamp).toLocaleTimeString()}</small>
        <div className="devtools-filters">
          <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(active.selector).then(() => setCopyStatus("Copiado"), () => setCopyStatus("Falha ao copiar")); }}>Copiar seletor</Button>
          <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(JSON.stringify(active, null, 2)).then(() => setCopyStatus("Copiado"), () => setCopyStatus("Falha ao copiar")); }}>Copiar JSON</Button>
        </div><small role="status">{copyStatus}</small>
      </div>}
    </section>
  );
}
