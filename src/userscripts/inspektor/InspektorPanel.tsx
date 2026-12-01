import type { ReactElement, ReactNode } from "react";
import { useMemo, useState, useSyncExternalStore } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import { readRuntimeDiagnostic } from "@/runtime/diagnostic-events.js";

export interface InspektorRecord {
  kind?: string;
  [key: string]: unknown;
}

export interface InspektorStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): number;
  records(channel: "console" | "network" | "runtime"): readonly InspektorRecord[];
  pick(): void;
  selection(): { selector: string; tag: string; attributes: readonly string[] } | null;
  close(): void;
  openExternal(): void;
}

const searchIndexCache = new WeakMap<InspektorRecord, string>();

const formatPlain = (value: unknown): string => {
  try {
    return typeof value === "string" ? value : (JSON.stringify(value, null, 2) ?? String(value));
  } catch {
    return "[Unserializable]";
  }
};

const getSearchableText = (entry: InspektorRecord): string => {
  let cached = searchIndexCache.get(entry);
  if (cached === undefined) {
    cached = formatPlain(entry).slice(0, 16000).toLowerCase();
    searchIndexCache.set(entry, cached);
  }
  return cached;
};

function tryParseEmbeddedJson(value: string): { ok: true; parsed: unknown } | { ok: false } {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]")))
  ) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === "object" && parsed !== null) {
        return { ok: true, parsed };
      }
    } catch {
      /* Não é JSON válido */
    }
  }
  return { ok: false };
}

function JsonNode({
  value,
  name,
  depth = 0,
  isLast = true,
}: {
  value: unknown;
  name?: string;
  depth?: number;
  isLast?: boolean;
}): ReactElement {
  const [open, setOpen] = useState(depth < 2);
  const comma = isLast ? "" : ",";

  if (typeof value === "string") {
    const embedded = tryParseEmbeddedJson(value);
    if (embedded.ok) {
      return <JsonNode value={embedded.parsed} name={name} depth={depth} isLast={isLast} />;
    }
  }

  if (value === null || typeof value !== "object") {
    let renderedValue: ReactNode;
    if (value === null) {
      renderedValue = <span className="ins-json-null">null</span>;
    } else if (typeof value === "string") {
      renderedValue = <span className="ins-json-string">{JSON.stringify(value)}</span>;
    } else if (typeof value === "number" || typeof value === "bigint") {
      renderedValue = <span className="ins-json-number">{String(value)}</span>;
    } else if (typeof value === "boolean") {
      renderedValue = <span className="ins-json-boolean">{String(value)}</span>;
    } else {
      renderedValue = <span className="ins-json-null">{String(value)}</span>;
    }

    return (
      <div className="ins-json-line">
        {name !== undefined && (
          <>
            <span className="ins-json-key">{JSON.stringify(name)}</span>
            <span>: </span>
          </>
        )}
        {renderedValue}
        {comma}
      </div>
    );
  }

  const isArray = Array.isArray(value);
  const entries = isArray ? value : Object.entries(value as Record<string, unknown>);
  const count = entries.length;
  const openBracket = isArray ? "[" : "{";
  const closeBracket = isArray ? "]" : "}";

  if (count === 0) {
    return (
      <div className="ins-json-line">
        {name !== undefined && (
          <>
            <span className="ins-json-key">{JSON.stringify(name)}</span>
            <span>: </span>
          </>
        )}
        {openBracket}
        {closeBracket}
        {comma}
      </div>
    );
  }

  const preview = isArray
    ? ` ${count} ${count === 1 ? "item" : "items"} `
    : ` ${count} ${count === 1 ? "key" : "keys"} `;

  return (
    <div className="ins-json-node">
      <button type="button" className="ins-json-trigger" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="ins-json-arrow" aria-hidden="true" />
        {name !== undefined && (
          <>
            <span className="ins-json-key">{JSON.stringify(name)}</span>
            <span>: </span>
          </>
        )}
        <span>{openBracket}</span>
        {!open && (
          <span className="ins-json-preview">
            {preview}
            {closeBracket}
            {comma}
          </span>
        )}
      </button>

      {open && (
        <div className="ins-json-content">
          <div className="ins-json-children">
            {isArray
              ? (value as unknown[]).map((item, idx) => (
                  <JsonNode key={idx} value={item} depth={depth + 1} isLast={idx === count - 1} />
                ))
              : (entries as [string, unknown][]).map(([k, v], idx) => (
                  <JsonNode key={k} name={k} value={v} depth={depth + 1} isLast={idx === count - 1} />
                ))}
          </div>
          <div className="ins-json-line">
            {closeBracket}
            {comma}
          </div>
        </div>
      )}
    </div>
  );
}

function getStatusTone(entry: InspektorRecord): "ok" | "warn" | "err" | "neutral" {
  if (entry.error) {
    return "err";
  }
  const status = typeof entry.status === "number" ? entry.status : 0;
  if (status >= 500) {
    return "err";
  }
  if (status >= 400) {
    return "warn";
  }
  if (status >= 200 && status < 300) {
    return "ok";
  }
  return "neutral";
}

function getLevelTone(level: unknown): "ok" | "warn" | "err" | "neutral" {
  if (level === "error") {
    return "err";
  }
  if (level === "warn") {
    return "warn";
  }
  if (level === "info") {
    return "ok";
  }
  return "neutral";
}

export function InspektorPanel({ store }: { store: InspektorStore }) {
  const revision = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  void revision;

  const [tab, setTab] = useState<"dom" | "network" | "console" | "runtime">("network");
  const [query, setQuery] = useState("");
  const [runtimeScript, setRuntimeScript] = useState("");
  const [runtimeKind, setRuntimeKind] = useState("");
  const [runtimeStage, setRuntimeStage] = useState("");
  const [selectedEntry, setSelectedEntry] = useState<InspektorRecord | null>(null);
  const [copied, setCopied] = useState(false);

  const entries = tab === "dom" ? [] : store.records(tab);
  const selection = store.selection();

  const runtimeOptions = useMemo(() => {
    const diagnostics = entries
      .map((entry) =>
        readRuntimeDiagnostic(entry.diagnostic ?? (Array.isArray(entry.args) ? entry.args[0] : null)),
      )
      .filter((detail) => detail !== null);
    return {
      scripts: [...new Set(diagnostics.map((detail) => detail.script))].sort(),
      stages: [
        ...new Set(
          diagnostics
            .filter((detail) => !runtimeScript || detail.script === runtimeScript)
            .map((detail) => detail.source),
        ),
      ].sort(),
    };
  }, [entries, runtimeScript]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (normalized && !getSearchableText(entry).includes(normalized)) return false;
      if (tab !== "runtime") return true;
      const detail = readRuntimeDiagnostic(
        entry.diagnostic ?? (Array.isArray(entry.args) ? entry.args[0] : null),
      );
      return (
        (!runtimeScript || detail?.script === runtimeScript) &&
        (!runtimeKind || detail?.kind === runtimeKind) &&
        (!runtimeStage || detail?.source === runtimeStage)
      );
    });
  }, [entries, query, tab, runtimeScript, runtimeKind, runtimeStage]);

  const bootstrap = useMemo(() => {
    if (tab !== "runtime" || !runtimeScript) return [];
    const stages = [
      "page.inject",
      "page.enter",
      "page.boot",
      "module.init",
      "ui.shadow",
      "react.host",
      "react.root",
      "react.portal",
      "react.commit",
      "module.ready",
    ];
    const observed = entries
      .map((entry) =>
        readRuntimeDiagnostic(entry.diagnostic ?? (Array.isArray(entry.args) ? entry.args[0] : null)),
      )
      .filter((detail) => detail !== null && detail.script === runtimeScript && detail.kind === "lifecycle");
    const ordered = observed
      .filter((detail) => Number.isFinite(Date.parse(detail.time)))
      .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
    const start = ordered[0] ? Date.parse(ordered[0].time) : undefined;
    return stages.map((stage) => {
      const event = ordered.find((detail) => detail.source === stage);
      return {
        stage,
        observed: Boolean(event),
        elapsed: event && start !== undefined ? Date.parse(event.time) - start : undefined,
      };
    });
  }, [entries, tab, runtimeScript]);

  const handleCopy = () => {
    if (!selectedEntry) {
      return;
    }
    navigator.clipboard?.writeText(formatPlain(selectedEntry));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <section aria-label="Inspektor" role="dialog" aria-modal="false" className="inspektor-panel">
      <header className="inspektor-header">
        <strong>🔎 Inspektor</strong>
        {tab !== "dom" && (
          <span className="inspektor-count">
            {filtered.length !== entries.length ? `${filtered.length}/${entries.length}` : entries.length}{" "}
            events
          </span>
        )}
        <button type="button" className="ins-btn" onClick={store.openExternal}>
          Pop out
        </button>
        <button type="button" className="ins-btn" aria-label="Close Inspektor" onClick={store.close}>
          ×
        </button>
      </header>

      <Tabs.Root
        value={tab}
        onValueChange={(value) => {
          setTab(value as "dom" | "network" | "console" | "runtime");
          setSelectedEntry(null);
        }}
        className="inspektor-tabs-root"
      >
        <Tabs.List aria-label="Inspector tabs" className="inspektor-tabs">
          <Tabs.Trigger value="dom" className="ins-tab-trigger">
            DOM
          </Tabs.Trigger>
          <Tabs.Trigger value="network" className="ins-tab-trigger">
            NETWORK
          </Tabs.Trigger>
          <Tabs.Trigger value="console" className="ins-tab-trigger">
            CONSOLE
          </Tabs.Trigger>
          <Tabs.Trigger value="runtime" className="ins-tab-trigger">
            RUNTIME
          </Tabs.Trigger>
        </Tabs.List>

        <Tabs.Content value="dom" className="inspektor-content">
          <p className="inspektor-muted">Inspect a page element without exporting the full DOM.</p>
          {selection ? (
            <div className="inspektor-dom-card">
              <div className="inspektor-dom-tag">&lt;{selection.tag}&gt;</div>
              <pre className="inspektor-detail">{selection.selector}</pre>
              {selection.attributes.length > 0 && (
                <div className="inspektor-attrs">
                  {selection.attributes.map((attribute) => (
                    <span key={attribute} className="inspektor-attr-chip">
                      {attribute}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="inspektor-muted">No element selected.</p>
          )}
          <button type="button" className="ins-btn inspektor-primary" onClick={store.pick}>
            Select element
          </button>
        </Tabs.Content>

        {(["network", "console", "runtime"] as const).map((channel) => (
          <Tabs.Content key={channel} value={channel} className="inspektor-channel">
            <input
              className="ins-input"
              aria-label="Filter events"
              placeholder="Filter by URL, status, method or payload..."
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />

            {channel === "runtime" && (
              <div className="ins-runtime-filters">
                <select
                  className="ins-input"
                  aria-label="Userscript"
                  value={runtimeScript}
                  onChange={(event) => {
                    setRuntimeScript(event.target.value);
                    setRuntimeStage("");
                    setSelectedEntry(null);
                  }}
                >
                  <option value="">All userscripts</option>
                  {runtimeOptions.scripts.map((script) => (
                    <option key={script} value={script}>
                      {script}
                    </option>
                  ))}
                </select>
                <select
                  className="ins-input"
                  aria-label="Diagnostic category"
                  value={runtimeKind}
                  onChange={(event) => {
                    setRuntimeKind(event.target.value);
                    setSelectedEntry(null);
                  }}
                >
                  <option value="">All categories</option>
                  <option value="lifecycle">Lifecycle</option>
                  <option value="dom-miss">DOM misses</option>
                  <option value="error">Errors</option>
                </select>
                <select
                  className="ins-input"
                  aria-label="Runtime stage"
                  value={runtimeStage}
                  onChange={(event) => {
                    setRuntimeStage(event.target.value);
                    setSelectedEntry(null);
                  }}
                >
                  <option value="">All stages</option>
                  {runtimeOptions.stages.map((stage) => (
                    <option key={stage} value={stage}>
                      {stage}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="ins-btn"
                  onClick={() => {
                    setRuntimeScript("");
                    setRuntimeKind("");
                    setRuntimeStage("");
                    setQuery("");
                    setSelectedEntry(null);
                  }}
                >
                  Reset
                </button>
              </div>
            )}

            {channel === "runtime" && bootstrap.length > 0 && (
              <details className="ins-bootstrap">
                <summary>
                  Bootstrap · {bootstrap.filter((step) => step.observed).length}/{bootstrap.length} observed
                </summary>
                <div className="ins-bootstrap-steps">
                  {bootstrap.map((step) => (
                    <div key={step.stage} className="ins-bootstrap-step">
                      <span className={`ins-badge tone-${step.observed ? "ok" : "neutral"}`}>
                        {step.observed ? "Seen" : "Not seen"}
                      </span>
                      <code>{step.stage}</code>
                      <span className="ins-ms">
                        {step.elapsed === undefined ? "—" : `+${step.elapsed}ms`}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="inspektor-muted">
                  Optional stages may be absent. Timing is relative to the first retained lifecycle event.
                </p>
              </details>
            )}

            <div className="ins-scroll-root">
              <div className="ins-scroll-viewport">
                <div className="inspektor-events">
                  {filtered.length === 0 ? (
                    <p className="inspektor-muted">No events captured yet.</p>
                  ) : (
                    filtered.map((entry, index) => {
                      const isSelected = selectedEntry === entry;
                      if (channel === "network") {
                        const tone = getStatusTone(entry);
                        const statusLabel = entry.error ? "ERR" : String(entry.status ?? "—");
                        return (
                          <button
                            key={index}
                            type="button"
                            className={`inspektor-event${isSelected ? " is-selected" : ""}`}
                            aria-expanded={isSelected}
                            onClick={() => setSelectedEntry(isSelected ? null : entry)}
                          >
                            <span className={`ins-badge tone-${tone}`}>{statusLabel}</span>
                            <span className="ins-method">{String(entry.method ?? "GET")}</span>
                            <span className="ins-url">{String(entry.url ?? "")}</span>
                            {typeof entry.ms === "number" && <span className="ins-ms">{entry.ms}ms</span>}
                          </button>
                        );
                      }

                      const diagnostic = readRuntimeDiagnostic(
                        entry.diagnostic ?? (Array.isArray(entry.args) ? entry.args[0] : null),
                      );
                      if (diagnostic) {
                        const tone =
                          diagnostic.kind === "error"
                            ? "err"
                            : diagnostic.kind === "dom-miss" || diagnostic.source === "page.unconfirmed"
                              ? "warn"
                              : "ok";
                        const label =
                          diagnostic.kind === "dom-miss"
                            ? "DOM MISS"
                            : diagnostic.kind === "error"
                              ? "ERROR"
                              : "LIFECYCLE";
                        return (
                          <button
                            key={index}
                            type="button"
                            className={`inspektor-event${isSelected ? " is-selected" : ""}`}
                            aria-expanded={isSelected}
                            onClick={() => setSelectedEntry(isSelected ? null : entry)}
                          >
                            <span className={`ins-badge tone-${tone}`}>{label}</span>
                            <span className="ins-runtime-summary">
                              <strong>
                                {diagnostic.script} · {diagnostic.source}
                              </strong>
                              <span>
                                {[diagnostic.operation, diagnostic.selector, diagnostic.message]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            </span>
                            {diagnostic.count !== undefined && (
                              <span className="ins-ms">×{diagnostic.count}</span>
                            )}
                            <time className="ins-ms" dateTime={diagnostic.time}>
                              {diagnostic.time.slice(11, 19)}
                            </time>
                          </button>
                        );
                      }
                      const level = String(entry.level ?? "log");
                      const tone = getLevelTone(level);
                      const summary = Array.isArray(entry.args)
                        ? entry.args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")
                        : formatPlain(entry.args ?? entry.name ?? "");

                      return (
                        <button
                          key={index}
                          type="button"
                          className={`inspektor-event${isSelected ? " is-selected" : ""}`}
                          aria-expanded={isSelected}
                          onClick={() => setSelectedEntry(isSelected ? null : entry)}
                        >
                          <span className={`ins-badge tone-${tone}`}>{level}</span>
                          <span className="ins-url">{summary.slice(0, 240)}</span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            {selectedEntry && (
              <div className="inspektor-inspector">
                <div className="inspektor-inspector-bar">
                  <span>Payload &amp; Metadata</span>
                  <button type="button" className="ins-btn inspektor-copy" onClick={handleCopy}>
                    {copied ? "Copied ✓" : "Copy JSON"}
                  </button>
                </div>
                <div className="ins-detail-scroll">
                  <div className="ins-detail-viewport">
                    <div className="inspektor-detail ins-json-root">
                      <JsonNode value={selectedEntry} />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </Tabs.Content>
        ))}
      </Tabs.Root>
    </section>
  );
}

export const inspektorStyles = `
.inspektor-panel {
  /* Fonts */
  --ins-font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  --ins-font-mono: ui-monospace, SFMono-Regular, Menlo, monospace;

  /* Radii & Spacing */
  --ins-radius-sm: 4px;
  --ins-radius-md: 7px;
  --ins-radius-lg: 8px;
  --ins-radius-xl: 12px;
  --ins-gap: 8px;

  /* Surfaces (Darkest -> Lightest) */
  --ins-bg-deep: #0d0e11;
  --ins-bg-panel: #121316;
  --ins-bg-surface: #16181d;
  --ins-bg-elevated: #1a1c21;
  --ins-bg-hover: #23262e;
  --ins-bg-active: #262934;

  /* Borders */
  --ins-border-subtle: #23262e;
  --ins-border-default: #2b2e36;
  --ins-border-strong: #3d424e;

  /* Text */
  --ins-text-primary: #eceef2;
  --ins-text-secondary: #9ca3af;
  --ins-text-muted: #7c8290;
  --ins-text-inverse: #ffffff;

  /* Accents & Status Tones */
  --ins-accent: #5e6ad2;
  --ins-accent-soft: #a5b4fc;
  --ins-tone-ok: #4ade80;
  --ins-tone-warn: #fbbf24;
  --ins-tone-err: #f87171;
  --ins-tone-neutral: #9ca3af;

  /* JSON Syntax Highlighting */
  --ins-json-key: #9cdcfe;
  --ins-json-string: #ce9178;
  --ins-json-number: #b5cea8;
  --ins-json-boolean: #569cd6;

  /* Panel Layout */
  position: fixed;
  inset: auto 12px 12px auto;
  z-index: 2147483646;
  display: flex;
  flex-direction: column;
  gap: var(--ins-gap);
  width: min(540px, calc(100vw - 24px));
  max-height: min(76vh, 680px);
  padding: 12px;
  border: 1px solid var(--ins-border-default);
  border-radius: var(--ins-radius-xl);
  background: var(--ins-bg-panel);
  color: var(--ins-text-primary);
  box-shadow: 0 20px 60px oklch(0% 0 0 / 0.73);
  font: 12px/1.45 var(--ins-font-sans);

  *, *::before, *::after {
    box-sizing: border-box;
  }
}

/* Controls & Inputs */
:is(.ins-btn, .ins-tab-trigger, .ins-input) {
  font: inherit;
  color: inherit;
  border: 1px solid var(--ins-border-default);
  background: var(--ins-bg-elevated);
  border-radius: var(--ins-radius-md);
  padding: 5px 9px;
  transition: background-color 0.12s ease, border-color 0.12s ease;
}

.ins-input {
  width: 100%;

  &:focus {
    outline: none;
    border-color: var(--ins-accent);
    background: var(--ins-bg-surface);
  }
}

:is(.ins-btn, .ins-tab-trigger) {
  cursor: pointer;
  text-align: start;

  &:hover {
    background: var(--ins-bg-hover);
    border-color: var(--ins-border-strong);
  }
}

.ins-tab-trigger[data-state="active"],
.inspektor-primary {
  background: var(--ins-bg-active);
  border-color: var(--ins-accent);
  color: var(--ins-text-inverse);
}

.inspektor-primary {
  align-self: flex-start;
}

/* Header & Navigation */
:is(.inspektor-header, .inspektor-tabs) {
  display: flex;
  align-items: center;
  gap: 6px;
}

.inspektor-header strong {
  margin-inline-end: auto;
  font-size: 13px;
  letter-spacing: -0.01em;
}

:is(.inspektor-count, .inspektor-muted) {
  color: var(--ins-text-muted);
  font-size: 11px;
  margin: 0;
}

/* Tabs & Channels */
:is(.inspektor-tabs-root, .inspektor-channel) {
  display: flex;
  flex-direction: column;
  gap: var(--ins-gap);
  min-height: 0;
}

:is(.inspektor-channel, .inspektor-content)[data-state="inactive"] {
  display: none;
}

.inspektor-content {
  display: flex;
  flex-direction: column;
  gap: var(--ins-gap);
  padding-block: 6px;
}

/* Scroll Areas */
.ins-scroll-root {
  position: relative;
  overflow: hidden;
  border-radius: var(--ins-radius-lg);
  max-height: 30vh;
  min-height: 72px;
}

.ins-scroll-viewport {
  width: 100%;
  height: 100%;
  max-height: 30vh;
}

.ins-scrollbar {
  display: flex;
  user-select: none;
  touch-action: none;
  padding: 2px;
  background: transparent;

  &[data-orientation="vertical"] { width: 8px; }
  &[data-orientation="horizontal"] { flex-direction: column; height: 8px; }
}

.ins-scroll-thumb {
  flex: 1;
  position: relative;
  border-radius: 9999px;
  background: var(--ins-border-default);

  &:hover {
    background: var(--ins-border-strong);
  }
}

/* Event List */
.inspektor-events {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.inspektor-event {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 5px 8px;
  border: 1px solid var(--ins-border-subtle);
  border-radius: var(--ins-radius-md);
  background: var(--ins-bg-surface);
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: pointer;

  &:hover {
    background: var(--ins-bg-hover);
  }

  &.is-selected {
    background: var(--ins-bg-active);
    border-color: var(--ins-accent);
  }
}

/* Status Badges (Dynamic color-mix tones) */
.ins-badge {
  --_tone: var(--ins-tone-neutral);
  flex-shrink: 0;
  padding: 2px 5px;
  border-radius: var(--ins-radius-sm);
  font: 600 10px/1 var(--ins-font-mono);
  text-transform: uppercase;
  color: var(--_tone);
  background: color-mix(in srgb, var(--_tone) 14%, var(--ins-bg-panel));
  border: 1px solid color-mix(in srgb, var(--_tone) 32%, var(--ins-bg-panel));

  &.tone-ok { --_tone: var(--ins-tone-ok); }
  &.tone-warn { --_tone: var(--ins-tone-warn); }
  &.tone-err { --_tone: var(--ins-tone-err); }
  &.tone-neutral { --_tone: var(--ins-tone-neutral); }
}

.ins-bootstrap { border: 1px solid var(--ins-border-default); border-radius: var(--ins-radius-md); padding: 6px 8px; }
.ins-bootstrap summary { cursor: pointer; color: var(--ins-text-secondary); }
.ins-bootstrap-steps { display: grid; gap: 4px; max-height: 140px; overflow: auto; margin-block: 6px; }
.ins-bootstrap-step { display: grid; grid-template-columns: 64px minmax(0, 1fr) auto; align-items: center; gap: 6px; }
.ins-bootstrap-step code { overflow-wrap: anywhere; font-size: 11px; }
.ins-runtime-filters { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; }
.ins-runtime-filters select { min-width: 0; }
.ins-runtime-summary { flex: 1; min-width: 0; display: grid; gap: 2px; overflow-wrap: anywhere; }
.ins-runtime-summary strong { font-size: 11px; }
.ins-runtime-summary > span { color: var(--ins-text-secondary); font: 11px var(--ins-font-mono); }

.ins-method {
  flex-shrink: 0;
  font: 600 11px/1 var(--ins-font-mono);
  color: var(--ins-accent-soft);
}

.ins-url {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font: 11px var(--ins-font-mono);
}

.ins-ms {
  flex-shrink: 0;
  color: var(--ins-text-muted);
  font: 10px/1 var(--ins-font-mono);
}

/* Inspector & JSON Viewer */
.inspektor-inspector {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--ins-border-default);
  border-radius: var(--ins-radius-lg);
  background: var(--ins-bg-deep);
}

.inspektor-inspector-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 9px;
  background: var(--ins-bg-surface);
  border-block-end: 1px solid var(--ins-border-subtle);
  font-size: 11px;
  color: var(--ins-text-secondary);
}

.inspektor-copy {
  padding: 2px 7px;
  font-size: 11px;
}

.ins-detail-scroll {
  position: relative;
  overflow: hidden;
  max-height: 240px;
}

.ins-detail-viewport {
  width: 100%;
  height: 100%;
  max-height: 240px;
}

.inspektor-detail {
  margin: 0;
  padding: 8px 10px;
  font: 11px/1.5 var(--ins-font-mono);
}

.ins-json-root {
  white-space: pre;
}

.ins-json-children {
  padding-inline-start: 14px;
  margin-inline-start: 4px;
  border-inline-start: 1px solid var(--ins-border-subtle);
}

.ins-json-trigger {
  display: inline-flex;
  align-items: center;
  padding: 0 3px;
  margin: 0;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: pointer;

  &:hover {
    background: rgb(255 255 255 / 0.04);
  }

  &[data-state="open"] > .ins-json-arrow::before {
    content: "▼";
  }
}

.ins-json-arrow::before {
  content: "▶";
  display: inline-block;
  width: 12px;
  font-size: 8px;
  color: var(--ins-text-muted);
}

.ins-json-preview { color: var(--ins-text-muted); font-style: italic; }
.ins-json-key { color: var(--ins-json-key); }
.ins-json-string { color: var(--ins-json-string); white-space: pre-wrap; word-break: break-word; }
.ins-json-number { color: var(--ins-json-number); }
.ins-json-boolean { color: var(--ins-json-boolean); }
.ins-json-null { color: var(--ins-text-muted); font-style: italic; }

/* DOM Tab */
.inspektor-dom-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.inspektor-dom-tag {
  font: 600 12px var(--ins-font-mono);
  color: var(--ins-accent-soft);
}

.inspektor-attrs {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
}

.inspektor-attr-chip {
  padding: 2px 6px;
  border: 1px solid var(--ins-border-default);
  border-radius: 5px;
  background: var(--ins-bg-elevated);
  color: var(--ins-text-primary);
  font: 11px var(--ins-font-mono);
}
`;

export function renderInspektor(store: InspektorStore): ReactElement {
  return <InspektorPanel store={store} />;
}
