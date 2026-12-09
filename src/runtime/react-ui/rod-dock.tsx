/** @jsxImportSource react */
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { createTopLayer } from "@/runtime/react-ui/top-layer.js";
import { findDockHost, createDockClient } from "@/runtime/dock-host.js";
import type { ReactElement } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import themeCss from "./theme.css?inline";
import { registerShadowStyles } from "./shadow-styles";
import * as Checkbox from "@radix-ui/react-checkbox";
import { Button } from "@/runtime/react-ui/uai/button.js";
import * as Dialog from "@radix-ui/react-dialog";
import { DockPerformance, type DockTimings } from "./dock-performance.js";
import { DockPanel, DockSearch } from "@/runtime/react-ui/dock-primitives.js";
import {
  matches,
  readScriptRules,
  saveScriptRules,
  type ScriptRulesRecord,
} from "@/core/script-manager.js";
import { DOM_ISSUE_EVENT, readDomIssue } from "@/runtime/broto/dom-issue-transport.js";
import { getDiagnostics } from "@/runtime/diagnostics.js";
import { readRuntimeDiagnostic, type RuntimeDiagnosticDetail } from "@/runtime/diagnostic-events.js";

const DiagnosticWorkbench = lazy(() =>
  import("@/runtime/react-ui/diagnostic-workbench.js").then((module) => ({
    default: module.DiagnosticWorkbench,
  })),
);

export type DockAction = {
  id: string;
  label: string;
  run: () => void;
  reorder?: (targetId: string) => void;
};

export type DockModule = {
  id: string;
  name: string;
  actions: DockAction[];
};

export type DockScript = {
  id: string;
  name?: string;
  matches?: string[];
  includes?: string[];
  exclude?: string[];
  excludeMatches?: string[];
  excludes?: string[];
};

type DockController = {
  timings: DockTimings;
  modules: DockModule[];
  scripts: DockScript[];
  open: boolean;
  setOpen: (value: boolean) => void;
  portal: HTMLElement;
};

type InstalledDock = {
  host: HTMLElement;
  setModules(next: DockModule[]): void;
  setScripts(next: DockScript[]): void;
  open(): void;
  close(): void;
  ensure(): void;
  dispose(): void;
};

type RegisterMenu = (caption: string, callback: () => void) => string | number | undefined;
type UnregisterMenu = (id: string | number) => void;

const DOCK_POSITION_KEY = "rod-dock:position";

const css = `
  :host {
    --rd-bg-panel: var(--background, #09090b);
    --rd-bg-surface: var(--card, #18181b);
    --rd-bg-control: var(--secondary, #27272a);
    --rd-bg-control-hover: var(--muted, #323238);
    --rd-bg-overlay: rgba(0, 0, 0, 0.6);

    --rd-glass-bg: rgba(24, 24, 27, 0.58);
    --rd-glass-bg-hover: rgba(39, 39, 42, 0.78);
    --rd-glass-border: rgba(255, 255, 255, 0.16);
    --rd-glass-highlight: rgba(255, 255, 255, 0.22);

    --rd-border-subtle: var(--border, #27272a);
    --rd-border-strong: var(--border, #3f3f46);

    --rd-text-primary: var(--foreground, #fafafa);
    --rd-text-secondary: var(--muted-foreground, #a1a1aa);
    --rd-text-muted: var(--muted-foreground, #71717a);

    --rd-accent: var(--primary, #7c3aed);
    --rd-accent-hover: var(--primary, #6d28d9);
    --rd-accent-soft: var(--ring, #a78bfa);

    --rd-font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    --rd-font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    --rd-font-xs: 11px;
    --rd-font-sm: 12px;
    --rd-font-base: 13px;
    --rd-font-title: 15px;

    --rd-radius-sm: 6px;
    --rd-radius-md: 8px;
    --rd-radius-lg: 10px;
    --rd-radius-launcher: 11px 0 0 11px;

    --rd-z-base: 2147483646;
    --rd-z-top: 2147483647;

    --rd-shadow-panel: -12px 0 40px rgba(0, 0, 0, 0.55);
    --rd-shadow-launcher:
      0 6px 20px rgba(0, 0, 0, 0.4),
      inset 0 1px 0 var(--rd-glass-highlight);

    all: initial;
    color-scheme: dark;
    font-family: var(--rd-font-family);
    font-size: var(--rd-font-base);
    line-height: 1.4;
    color: var(--rd-text-primary);
    position: fixed;
    inset: 0;
    z-index: var(--rd-z-base);
    pointer-events: none;
  }

  *,
  *::before,
  *::after {
    box-sizing: border-box;
  }

  .rod-dock-root {
    position: fixed;
    inset: 0;
    pointer-events: none;
  }

  .rod-dock-root > * {
    pointer-events: auto;
  }

  button,
  input {
    font-family: inherit;
    font-size: var(--rd-font-sm);
    color: inherit;
  }

  button {
    cursor: pointer;
  }

  .launcher {
    pointer-events: auto;
    position: fixed;
    right: 0;
    top: 46%;
    z-index: var(--rd-z-top);
    touch-action: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 52px;
    height: 44px;
    padding: 0 2px 0 4px;
    border: 1px solid var(--rd-glass-border);
    border-right: 0;
    border-radius: var(--rd-radius-launcher);
    background: var(--rd-glass-bg);
    -webkit-backdrop-filter: blur(14px) saturate(160%);
    backdrop-filter: blur(14px) saturate(160%);
    color: rgba(250, 250, 250, 0.9);
    font-size: 23px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1;
    box-shadow: var(--rd-shadow-launcher);
    opacity: 0.92;
    transform: translateX(0);
    transition:
      opacity 0.28s cubic-bezier(0.22, 1, 0.36, 1),
      transform 0.28s cubic-bezier(0.22, 1, 0.36, 1),
      background-color 0.18s ease,
      border-color 0.18s ease;
  }

  .launcher[data-errors]::after {
    content: attr(data-errors);
    position: absolute;
    top: 1px;
    left: 1px;
    min-width: 14px;
    height: 14px;
    font-size: 9px;
    line-height: 14px;
    color: white;
    border-radius: 50%;
    background: #ef4444;
    box-shadow: 0 0 0 2px var(--rd-bg-panel);
  }

  .launcher.launcher--scrolling {
    opacity: 0.14;
    transform: translateX(4px);
  }

  .launcher:hover,
  .launcher:focus-visible,
  .launcher:active {
    opacity: 1;
    transform: translateX(0);
    background: var(--rd-glass-bg-hover);
    border-color: rgba(167, 139, 250, 0.45);
  }

  .overlay {
    position: fixed;
    inset: 0;
    background: var(--rd-bg-overlay);
    z-index: var(--rd-z-base);
    pointer-events: auto;
  }

  .overlay--secondary {
    z-index: var(--rd-z-top);
  }

  .panel {
    pointer-events: auto;
    position: fixed;
    top: 0;
    right: 0;
    width: min(390px, 94vw);
    height: 100vh;
    max-height: 100vh;
    height: 100dvh;
    max-height: 100dvh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--rd-bg-panel);
    color: var(--rd-text-primary);
    border-left: 1px solid var(--rd-border-strong);
    z-index: var(--rd-z-top);
    box-shadow: var(--rd-shadow-panel);
  }

  .panel-header {
    flex-shrink: 0;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    padding: calc(14px + env(safe-area-inset-top, 0px)) calc(16px + env(safe-area-inset-right, 0px)) 10px 16px;
    border-bottom: 1px solid var(--rd-border-subtle);
  }

  .panel-title {
    margin: 0;
    font-size: var(--rd-font-title);
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .panel-description {
    margin: 0 0 12px;
    font-size: var(--rd-font-sm);
    color: var(--rd-text-secondary);
  }

  .panel-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    touch-action: pan-y;
    padding: 14px calc(16px + env(safe-area-inset-right, 0px)) calc(24px + env(safe-area-inset-bottom, 0px)) 16px;
  }

  .panel-body::-webkit-scrollbar {
    width: 6px;
  }

  .panel-body::-webkit-scrollbar-track {
    background: transparent;
  }

  .panel-body::-webkit-scrollbar-thumb {
    background: var(--rd-border-strong);
    border-radius: 999px;
  }

  .btn[data-reorder-id] {
    touch-action: none;
    user-select: none;
    cursor: grab;
  }

  .btn[data-reorder-id]:active {
    cursor: grabbing;
  }

  .btn.drop-target {
    outline: 2px solid var(--rd-accent-soft);
    outline-offset: 2px;
  }

  .dock-search { min-height: 36px; }
  @media (pointer: coarse) {
    .dock-search { font-size: 16px; }
    .launcher { min-width: 32px; min-height: 44px; }
  }
  .launcher[hidden] { display: none; }
  .input--spaced {
    margin-top: 10px;
  }

  .input--block {
    margin-block: 10px;
  }

  .module {
    margin: 10px 0;
    padding: 10px 12px;
    border: 1px solid var(--rd-border-subtle);
    border-radius: var(--rd-radius-lg);
    background: var(--rd-bg-surface);
  }

  .module summary {
    cursor: pointer;
    font-size: var(--rd-font-base);
    font-weight: 600;
    user-select: none;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 10px;
  }

  .script-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    padding: 8px 0;
    border-bottom: 1px solid var(--rd-border-subtle);
    font-size: var(--rd-font-base);
    cursor: pointer;
  }

  .script-row:last-child {
    border-bottom: 0;
    padding-bottom: 2px;
  }

  .script-info {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .script-status {
    display: block;
    font-size: var(--rd-font-xs);
    color: var(--rd-text-secondary);
    margin-top: 2px;
  }

  .checkbox {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: 1px solid var(--rd-border-strong);
    border-radius: 4px;
    background: var(--rd-bg-control);
    color: var(--rd-text-primary);
    width: 16px;
    height: 16px;
    cursor: pointer;
  }

  .checkbox[data-state="checked"] {
    background: var(--rd-accent);
    color: var(--primary-foreground, #fff);
  }
  .checkbox:focus-visible { outline: 2px solid var(--rd-accent-soft); }

  .dock-perf { display: grid; gap: 12px; padding-top: 12px; }
  .dock-perf-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8px; }
  .dock-perf-card { display: grid; gap: 6px; padding: 12px; border: 1px solid var(--rd-border-subtle); border-radius: var(--rd-radius-md); background: var(--rd-bg-surface); }
  .dock-perf-card small { color: var(--rd-text-secondary); font-size: var(--rd-font-xs); }
  .dock-perf-card strong { font-size: 22px; font-variant-numeric: tabular-nums; letter-spacing: -.04em; }
  .dock-perf h4 { margin: 4px 0 0; font-size: var(--rd-font-base); }
  .dock-perf-event { display: grid; gap: 5px; }
  .dock-perf-event > div:first-child { display: flex; justify-content: space-between; gap: 8px; font-size: var(--rd-font-sm); }
  .dock-perf-track { height: 5px; border-radius: 999px; background: var(--rd-bg-control); overflow: hidden; }
  .dock-perf-track span { display: block; height: 100%; background: var(--rd-accent-soft); border-radius: inherit; }
  .dock-perf button { border: 1px solid var(--rd-border-strong); border-radius: var(--rd-radius-sm); background: var(--rd-bg-control); padding: 8px 12px; }
  .devtools { display: grid; gap: 12px; }
  .devtools-health { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .devtools-health-card { display: flex; align-items: flex-start; gap: 7px; min-width: 0; padding: 8px; border: 1px solid var(--rd-border-subtle); border-radius: 8px; background: var(--rd-bg-surface); }
  .devtools-health-card > span:last-child { display: grid; min-width: 0; gap: 1px; }
  .devtools-health-card strong { font-size: 11px; font-weight: 600; }
  .devtools-health-card small { color: var(--rd-text-secondary); font-size: 10px; line-height: 1.3; overflow-wrap: anywhere; }
  .devtools-health-dot { flex: none; width: 7px; height: 7px; margin-top: 4px; border-radius: 50%; background: #a1a1aa; }
  .devtools-health-card[data-state="ok"] .devtools-health-dot { background: #22c55e; }
  .devtools-health-card[data-state="pending"] .devtools-health-dot { background: #fbbf24; }
  .devtools-health-card[data-state="error"] .devtools-health-dot { background: #f87171; }
  .devtools-title, .devtools-detail-header, .devtools-actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .devtools-title small, .devtools-event-text small, .devtools-muted { color: var(--rd-text-secondary); font-size: 12px; }
  .devtools-filters { display: flex; flex-wrap: wrap; gap: 5px; }
  .devtools-query { width: 100%; min-height: 38px; border-radius: 8px; border: 1px solid var(--rd-border-strong); background: var(--rd-bg-panel); padding: 8px 10px; }
  .devtools-list { display: grid; gap: 4px; max-height: 260px; overflow-y: auto; }
  .devtools-event { display: flex; align-items: flex-start; gap: 8px; width: 100%; text-align: left; border: 1px solid var(--rd-border-subtle); border-radius: 8px; background: var(--rd-bg-surface); padding: 10px 8px; }
  .devtools-event.is-selected { border-color: var(--rd-accent-soft); background: var(--rd-bg-control); }
  .devtools-severity { flex: none; margin-top: 4px; width: 7px; height: 7px; border-radius: 50%; background: #71717a; }
  .devtools-severity.error { background: #f87171; }
  .devtools-severity.warning, .devtools-severity.dom-miss { background: #fbbf24; }
  .devtools-event-text { display: grid; flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .devtools-event-text strong { font-size: 12px; font-weight: 550; }
  .devtools-detail { border-top: 1px solid var(--rd-border-subtle); padding-top: 12px; display: grid; gap: 8px; min-width: 0; }
  .devtools-code { overflow: hidden; border: 1px solid var(--rd-border-subtle); border-radius: 8px; max-height: 360px; overflow-y: auto; }
  .devtools-code .cm-editor { font-size: 12px; min-height: 70px; }
  .diagnostic-item {
    margin: 8px 0 0;
    padding: 8px 10px;
    border: 1px solid var(--rd-border-subtle);
    border-radius: var(--rd-radius-md);
    background: var(--rd-bg-panel);
  }

  .diagnostic-item summary {
    font-size: var(--rd-font-xs);
    font-weight: 500;
    overflow-wrap: anywhere;
  }

  .diagnostic-stack {
    margin: 8px 0 0;
    font-family: var(--rd-font-mono);
    font-size: var(--rd-font-xs);
    color: var(--rd-text-secondary);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .field-label {
    display: block;
    font-size: var(--rd-font-sm);
    font-weight: 500;
    color: var(--rd-text-secondary);
  }

  @media (max-width: 600px) {
    .panel input:not([type="checkbox"]),
    .panel textarea,
    .panel select {
      font-size: 16px;
    }
  }
`;

function getElementFromPoint(root: Node, x: number, y: number): Element | null {
  if (root instanceof ShadowRoot) {
    return root.elementFromPoint(x, y);
  }
  return document.elementFromPoint(x, y);
}

function DockView({ controller }: { controller: DockController }) {
  const { scripts, modules, open, setOpen, portal, timings } = controller;
  const [preferences, setPreferences] = useState<ScriptRulesRecord>(() => readScriptRules(localStorage));
  const [diagnostics, setDiagnostics] = useState(() => [...(getDiagnostics()?.history ?? [])]);
  const [liveDiagnostics, setLiveDiagnostics] = useState<RuntimeDiagnosticDetail[]>([]);
  const [view, setView] = useState<"overview" | "performance" | "diagnostics" | "scripts">("overview");
  useLayoutEffect(() => { if (timings.firstCommit === undefined) timings.firstCommit = performance.now(); }, [timings]);
  const [search, setSearch] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSearch, setSettingsSearch] = useState("");
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [suppressClick, setSuppressClick] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => setDiagnostics([...(getDiagnostics()?.history ?? [])]);
    const onRulesChange = () => setPreferences(readScriptRules(localStorage));
    const onRuntime = (event: Event) => {
      const detail = readRuntimeDiagnostic((event as CustomEvent).detail);
      if (detail) setLiveDiagnostics((items) => [...items.slice(-149), detail]);
    };
    const onReplay = (event: Event) => {
      try {
        const payload = JSON.parse((event as CustomEvent<string>).detail);
        if (!Array.isArray(payload)) return;
        const events: RuntimeDiagnosticDetail[] = [];
        for (const item of payload.slice(-150)) {
          const detail = readRuntimeDiagnostic(JSON.parse(item));
          if (detail) events.push(detail);
        }
        setLiveDiagnostics(events);
      } catch {
        /* Ignore malformed replay. */
      }
    };
    document.addEventListener("rod-diagnostics:event", onRuntime);
    document.addEventListener("rod-diagnostics:replay", onReplay);
    document.dispatchEvent(new CustomEvent("rod-diagnostics:replay-request"));

    document.addEventListener("rod-diagnostics:change", refresh);
    document.addEventListener("rod-script-manager:change", onRulesChange);

    return () => {
      document.removeEventListener("rod-diagnostics:event", onRuntime);
      document.removeEventListener("rod-diagnostics:replay", onReplay);
      document.removeEventListener("rod-diagnostics:change", refresh);
      document.removeEventListener("rod-script-manager:change", onRulesChange);
    };
  }, []);

  const visibleModules = useMemo(() => {
    const grouped = new Map<string, DockModule>();
    for (const module of modules) {
      const key = module.name.trim().toLowerCase();
      const old = grouped.get(key);
      const actions = new Map((old?.actions ?? []).map((action) => [action.id, action]));
      for (const action of module.actions ?? []) {
        actions.set(action.id, action);
      }
      grouped.set(key, { ...module, actions: [...actions.values()] });
    }
    return [...grouped.values()];
  }, [modules]);

  const filteredScripts = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    if (!term) return scripts;
    return scripts.filter((script) => `${script.name ?? ""} ${script.id}`.toLocaleLowerCase().includes(term));
  }, [scripts, search]);

  const runtimeStatus = useMemo(() => {
    const states = new Map<string, string>();
    for (let index = liveDiagnostics.length - 1; index >= 0; index -= 1) {
      const item = liveDiagnostics[index];
      if (states.has(item.script)) continue;
      if (item.kind === "error" && item.source === "module.init") {
        states.set(item.script, "Falhou");
      } else if (item.source === "module.ready" || item.source === "rodx.ready") {
        states.set(item.script, "Ativo");
      } else if (item.source === "module.init" || item.source === "module.context") {
        states.set(item.script, "Iniciando");
      } else if (item.source === "module.dispose") {
        states.set(item.script, "Parado");
      }
    }
    return states;
  }, [liveDiagnostics]);

  const toggleScript = (id: string, enabled: boolean) => {
    const next = { ...preferences, [id]: { ...preferences[id], enabled } };
    setPreferences(next);
    saveScriptRules(localStorage, next);
    document.dispatchEvent(new CustomEvent("rod-script-manager:change"));
  };

  return (
    <>
      <DockPanel
        open={open}
        portal={portal}
        title="Rod Dock"
        closeLabel="Fechar"
        description="Diagnósticos e atividade dos userscripts nesta página."
        onOpenChange={(next) => {
          if (!next) setSettingsOpen(false);
          setOpen(next);
        }}
      >
        <Tabs.Root value={view} onValueChange={(value) => setView(value as typeof view)}>
          <Tabs.List aria-label="Área da Dock" className="grid grid-cols-4 gap-1 rounded-lg bg-muted p-1">
            {(["overview", "performance", "diagnostics", "scripts"] as const).map((item) => (
              <Tabs.Trigger key={item} value={item} className="min-w-0 rounded-md border-0 bg-transparent px-1 py-2 text-xs font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:bg-background data-[state=active]:text-foreground">
                {{ overview: "Overview", performance: "Performance", diagnostics: "Logs", scripts: "Scripts" }[item]}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        <Tabs.Content value="overview"><section className="dock-perf"><div className="dock-perf-grid"><div className="dock-perf-card"><small>Registered modules</small><strong>{modules.length}</strong></div><div className="dock-perf-card"><small>Catalog scripts</small><strong>{scripts.length}</strong></div><div className="dock-perf-card"><small>Runtime boot</small><strong>{timings.runtimeBootMs === undefined ? "—" : Math.round(timings.runtimeBootMs) + " ms"}</strong></div><div className="dock-perf-card"><small>Diagnostic records</small><strong>{diagnostics.length}</strong></div></div><div className="actions"><Button size="sm" variant="outline" onClick={() => setView("performance")}>Startup timeline</Button><Button size="sm" variant="outline" onClick={() => setView("diagnostics")}>Inspect logs</Button></div></section></Tabs.Content>
        <Tabs.Content value="performance"><DockPerformance timings={timings} /></Tabs.Content>
        <Tabs.Content value="diagnostics">
          {open && view === "diagnostics" && (
            <Suspense fallback={<p className="devtools-muted">Carregando DevTools…</p>}>
              <DiagnosticWorkbench records={diagnostics} live={liveDiagnostics} />
            </Suspense>
          )}
        </Tabs.Content>
        <Tabs.Content value="scripts">
        <Button
          variant="outline"
          type="button"
          className="btn"
          onClick={() => {
            setSettingsSearch(search);
            setSettingsOpen(true);
          }}
        >
          Preferências
        </Button>

        <details className="module">
          <summary>Scripts ({scripts.length})</summary>
          <DockSearch
            placeholder="Buscar script..."
            variant="spaced"
            label="Filtrar scripts"
            value={search}
            onChange={setSearch}
          />
          <div>
            {filteredScripts.map((script) => {
              const enabled = preferences[script.id]?.enabled !== false;
              const permitted = matches(
                { ...script, name: script.name ?? script.id },
                location.href,
                preferences[script.id],
              );

              return (
                <label className="script-row" key={script.id}>
                  <span className="script-info">
                    {script.name ?? script.id}
                    <small className="script-status">
                      {!enabled
                        ? "Desativado"
                        : !permitted
                          ? "Fora da página"
                          : (runtimeStatus.get(script.id) ?? "Permitido · sem inicializar")}
                    </small>
                  </span>
                  <Checkbox.Root
                    className="checkbox"
                    aria-label={`Ativar ${script.name ?? script.id}`}
                    checked={enabled}
                    onCheckedChange={(checked) => toggleScript(script.id, checked === true)}
                  >
                    <Checkbox.Indicator>✓</Checkbox.Indicator>
                  </Checkbox.Root>
                </label>
              );
            })}
          </div>
        </details>

        {visibleModules.map((module) => (
          <details className="module" key={module.id}>
            <summary>{module.name}</summary>
            <div className="actions">
              {module.actions.map((action) => (
                <Button
                  variant="outline"
                  type="button"
                  className={`btn${dropTarget === action.id ? " drop-target" : ""}`}
                  key={action.id}
                  onClick={(event) => {
                    if (suppressClick === action.id) {
                      event.preventDefault();
                      setSuppressClick(null);
                      return;
                    }
                    action.run();
                  }}
                  onPointerDown={(event) => {
                    if (!action.reorder || (event.pointerType === "mouse" && event.button !== 0)) {
                      return;
                    }

                    const source = event.currentTarget;
                    const root = source.getRootNode();
                    const startX = event.clientX;
                    const startY = event.clientY;
                    let moved = false;

                    source.setPointerCapture(event.pointerId);

                    const cleanup = () => {
                      source.removeEventListener("pointermove", onMove);
                      source.removeEventListener("pointerup", onFinish);
                      source.removeEventListener("pointercancel", onCancel);
                    };

                    const onMove = (next: PointerEvent) => {
                      if (!moved && Math.hypot(next.clientX - startX, next.clientY - startY) < 10) {
                        return;
                      }
                      moved = true;
                      setDragging(action.id);
                      const target = getElementFromPoint(root, next.clientX, next.clientY);
                      setDropTarget(
                        target?.closest?.("[data-reorder-id]")?.getAttribute("data-reorder-id") ?? null,
                      );
                    };

                    const onFinish = (next: PointerEvent) => {
                      cleanup();
                      const target = getElementFromPoint(root, next.clientX, next.clientY);
                      const targetId = target
                        ?.closest?.("[data-reorder-id]")
                        ?.getAttribute("data-reorder-id");

                      setDragging(null);
                      setDropTarget(null);

                      if (moved) {
                        setSuppressClick(action.id);
                        if (targetId && targetId !== action.id) {
                          action.reorder?.(targetId);
                        }
                      }
                    };

                    const onCancel = () => {
                      cleanup();
                      setDragging(null);
                      setDropTarget(null);
                    };

                    source.addEventListener("pointermove", onMove);
                    source.addEventListener("pointerup", onFinish);
                    source.addEventListener("pointercancel", onCancel, { once: true });
                  }}
                  data-reorder-id={action.reorder ? action.id : undefined}
                  aria-grabbed={action.reorder ? dragging === action.id : undefined}
                >
                  {action.label}
                </Button>
              ))}
            </div>
          </details>
        ))}
        </Tabs.Content>
        </Tabs.Root>
      </DockPanel>

      <DockPanel
        secondary
        open={open && settingsOpen}
        portal={portal}
        title="Preferências do Rod Dock"
        closeLabel="Fechar preferências"
        onOpenChange={setSettingsOpen}
      >
        <label className="field-label" htmlFor="rod-dock-filter">
          Filtrar scripts
        </label>
        <DockSearch
          placeholder="Buscar script..."
          id="rod-dock-filter"
          variant="block"
          value={settingsSearch}
          onChange={setSettingsSearch}
        />
        <div className="actions">
          <Button
            variant="outline"
            type="button"
            className="btn"
            onClick={() => {
              setSearch(settingsSearch);
              setSettingsOpen(false);
            }}
          >
            Aplicar
          </Button>
          <Dialog.Close asChild>
            <Button type="button" variant="outline">
              Cancelar
            </Button>
          </Dialog.Close>
        </div>
      </DockPanel>
    </>
  );
}

const gmMenu = globalThis as typeof globalThis & {
  GM_registerMenuCommand?: RegisterMenu;
  GM_unregisterMenuCommand?: UnregisterMenu;
  __rodDockCleanup?: () => void;
  __rodDockInstance?: InstalledDock;
};

export function installRodDock({
  modules = [],
  scripts = [],
  label = "R",
  registerMenu = gmMenu.GM_registerMenuCommand,
  mountSharedReact,
  runtimeBootMs,
}: {
  runtimeBootMs?: number;
  modules?: DockModule[];
  scripts?: DockScript[];
  label?: string;
  registerMenu?: RegisterMenu;
  mountSharedReact: (
    component: ReactElement,
    container: HTMLElement,
  ) => { update: (component: ReactElement) => void; dispose: () => void };
}) {
  const timings: DockTimings = { installStart: performance.now(), runtimeBootMs };
  const owned = gmMenu.__rodDockInstance;
  // A document-level host is shared by all targets, including separate realms.
  // A joining runtime must never replace the owner's registry or dispose its UI.
  const existing = findDockHost(document, owned?.host);
  if (existing) {
    const proxy = createDockClient(document, existing);
    proxy.setModules(modules);
    proxy.ensure();
    return proxy;
  }
  if (owned) {
    owned.dispose();
  } else {
    gmMenu.__rodDockCleanup?.();
  }

  const host = document.createElement("div");
  host.dataset.rodDock = "";
  host.style.cssText = "position:fixed!important;inset:0!important;width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;overflow:visible!important;pointer-events:none!important;";
  // Safari can leave a manual popover visually present but outside reliable hit-testing
  // after repeated top-layer promotions. The Dock uses a stable fixed host instead.
  const layer = createTopLayer(document, host, { usePopover: false });

  const shadow = host.attachShadow({ mode: "open" });
  const releaseTheme = registerShadowStyles(shadow, [themeCss]);

  const style = document.createElement("style");
  style.dataset.rodDockStyles = "";
  style.textContent = css;

  const mountPoint = document.createElement("div");
  mountPoint.className = "rod-dock-root rod-theme dark";

  const portalPoint = document.createElement("div");
  portalPoint.className = "rod-dock-root rod-theme dark";

  const launcher = document.createElement("button");
  launcher.className = "launcher";
  launcher.type = "button";
  launcher.textContent = label.slice(0, 4);
  launcher.setAttribute("aria-label", "Abrir Rod Dock");

  let savedPosition = NaN;
  try {
    savedPosition = Number(localStorage.getItem(DOCK_POSITION_KEY));
  } catch {
    // Storage can be unavailable in restricted browser contexts.
  }
  const initialTop =
    Number.isFinite(savedPosition) && savedPosition >= 12 && savedPosition <= 88 ? savedPosition : 46;
  launcher.style.top = `${initialTop}%`;

  shadow.append(style, mountPoint, portalPoint, launcher);
  let unread = (getDiagnostics()?.history ?? []).length;
  const refreshErrorDot = () => {
    if (unread) launcher.setAttribute("data-errors", unread > 99 ? "99+" : String(unread));
    else launcher.removeAttribute("data-errors");
    launcher.setAttribute("aria-label", unread ? `Abrir Rod Dock: ${unread} diagnósticos não lidos` : "Abrir Rod Dock");
  };
  const onDiagnostic = (event: Event) => {
    const kind = (event as CustomEvent<{ kind?: string }>).detail?.kind;
    if (kind === "error" || kind === "warning") {
      unread++;
      refreshErrorDot();
    }
  };
  const onDomIssue = (event: Event) => {
    const issue = readDomIssue((event as CustomEvent).detail);
    if (issue && issue.status !== "recovered" && !launcher.hidden) { unread++; refreshErrorDot(); }
  };
  document.addEventListener(DOM_ISSUE_EVENT, onDomIssue);
  document.addEventListener("rod-diagnostics:event", onDiagnostic);
  refreshErrorDot();

  let suppressLauncherClick = false;
  let scrollFadeTimer: number | null = null;
  let dragStart: { x: number; y: number; top: number; moved: boolean } | null = null;

  const onPageScroll = () => {
    if (launcher.hidden || dragStart) return;
    launcher.classList.add("launcher--scrolling");
    if (scrollFadeTimer !== null) {
      window.clearTimeout(scrollFadeTimer);
    }
    scrollFadeTimer = window.setTimeout(() => {
      launcher.classList.remove("launcher--scrolling");
      scrollFadeTimer = null;
    }, 650);
  };

  window.addEventListener("scroll", onPageScroll, { capture: true, passive: true });

  launcher.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.stopPropagation();
    suppressLauncherClick = false;
    launcher.classList.remove("launcher--scrolling");
    dragStart = {
      x: event.clientX,
      y: event.clientY,
      top: parseFloat(launcher.style.top) || 46,
      moved: false,
    };
    try {
      launcher.setPointerCapture(event.pointerId);
    } catch {
      // Click remains available when pointer capture is unsupported.
    }
  });

  launcher.addEventListener("pointermove", (event) => {
    if (!dragStart) return;
    if (!dragStart.moved && Math.hypot(event.clientX - dragStart.x, event.clientY - dragStart.y) < 10) {
      return;
    }
    dragStart.moved = true;
    const nextTop = Math.max(
      12,
      Math.min(88, dragStart.top + ((event.clientY - dragStart.y) * 100) / window.innerHeight),
    );
    launcher.style.top = `${nextTop}%`;
  });

  launcher.addEventListener("pointerup", (event) => {
    event.stopPropagation();
    if (!dragStart) {
      return;
    }
    const { moved } = dragStart;
    dragStart = null;
    suppressLauncherClick = moved;
    if (moved) {
      try {
        localStorage.setItem(DOCK_POSITION_KEY, String(parseFloat(launcher.style.top)));
      } catch {
        // Keep the current position even when persistence is unavailable.
      }
    } else {
      setOpen(true);
    }
  });

  launcher.addEventListener("pointercancel", () => {
    dragStart = null;
  });

  launcher.addEventListener(
    "touchend",
    () => {
      if (!suppressLauncherClick && !dragStart) {
        setOpen(true);
      }
    },
    { passive: true },
  );

  launcher.addEventListener("click", (event) => {
    event.stopPropagation();
    if (!suppressLauncherClick || event.detail === 0) {
      setOpen(true);
    }
    suppressLauncherClick = false;
  });

  let sharedMount: ReturnType<typeof mountSharedReact> | undefined;
  let disposed = false;
  let currentModules = modules;
  let currentScripts = scripts;
  let isOpen = false;

  const render = () => {
    if (disposed || !isOpen) return;
    const view = (
      <DockView
        controller={{
          timings,
          modules: currentModules,
          scripts: currentScripts,
          open: isOpen,
          setOpen,
          portal: portalPoint,
        }}
      />
    );
    if (sharedMount) {
      sharedMount.update(view);
    } else {
      sharedMount = mountSharedReact(view, mountPoint);
    }
  };

  const setOpen = (next: boolean) => {
    if (disposed) return;
    layer.ensure();
    isOpen = next;
    launcher.hidden = next;
    if (next) {
      unread = 0;
      refreshErrorDot();
      launcher.classList.remove("launcher--scrolling");
    }
    if (next && timings.firstOpen === undefined) timings.firstOpen = performance.now();
    if (next) render();
    else if (sharedMount) {
      sharedMount.dispose();
      sharedMount = undefined;
    }
  };

  const setModules = (next: DockModule[]) => {
    currentModules = next;
    render();
  };

  const setScripts = (next: DockScript[]) => {
    currentScripts = next;
    render();
  };

  const onRegistration = (event: Event) => {
    const detail = (event as CustomEvent<{ type: string; module?: DockModule; id?: string }>).detail;
    if (detail?.type === "register" && detail.module) {
      setModules([...currentModules.filter((item) => item.id !== detail.module?.id), detail.module]);
    }
    if (detail?.type === "unregister" && detail.id) {
      setModules(currentModules.filter((item) => item.id !== detail.id || (detail.module && item !== detail.module)));
    }
  };

  const onMenu = (event: Event) => {
    const detail = (
      event as CustomEvent<{
        type: string;
        moduleId: string;
        id: string;
        label: string;
        callback: () => void;
      }>
    ).detail;
    if (!detail?.moduleId) return;

    const existingModule = currentModules.find((item) => item.id === detail.moduleId) ?? {
      id: detail.moduleId,
      name: detail.moduleId,
      actions: [],
    };
    const actions = existingModule.actions.filter((action) => action.id !== detail.id);
    if (detail.type === "register" && typeof detail.callback === "function") {
      actions.push({ id: String(detail.id), label: detail.label, run: detail.callback });
    }
    setModules([
      ...currentModules.filter((item) => item.id !== existingModule.id),
      { ...existingModule, actions },
    ]);
  };

  const onExternalOpen = () => setOpen(true);
  const onExternalClose = () => setOpen(false);
  const onExternalEnsure = () => layer.ensure();

  document.addEventListener("rod-dock:registry", onRegistration);
  document.addEventListener("rod-dock:menu", onMenu);
  host.addEventListener("rod-dock:open", onExternalOpen);
  host.addEventListener("rod-dock:close", onExternalClose);
  host.addEventListener("rod-dock:ensure", onExternalEnsure);

  layer.ensure();

  timings.launcherReady = performance.now();
  document.dispatchEvent(new CustomEvent("rod-dock:ready"));

  const command =
    typeof registerMenu === "function" ? registerMenu("Abrir Rod Dock", () => setOpen(true)) : null;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (scrollFadeTimer !== null) {
      window.clearTimeout(scrollFadeTimer);
    }
    window.removeEventListener("scroll", onPageScroll, { capture: true });
    document.removeEventListener(DOM_ISSUE_EVENT, onDomIssue);
    document.removeEventListener("rod-diagnostics:event", onDiagnostic);
    document.removeEventListener("rod-dock:registry", onRegistration);
    document.removeEventListener("rod-dock:menu", onMenu);
    host.removeEventListener("rod-dock:open", onExternalOpen);
    host.removeEventListener("rod-dock:close", onExternalClose);
    host.removeEventListener("rod-dock:ensure", onExternalEnsure);
    host.removeEventListener("rod-dock:dispose", dispose);
    sharedMount?.dispose();
    releaseTheme();
    layer.dispose();
    if (command != null && typeof gmMenu.GM_unregisterMenuCommand === "function") {
      gmMenu.GM_unregisterMenuCommand(command);
    }
    if (gmMenu.__rodDockCleanup === dispose) {
      Reflect.deleteProperty(gmMenu, "__rodDockCleanup");
    }
    if (gmMenu.__rodDockInstance === instance) {
      Reflect.deleteProperty(gmMenu, "__rodDockInstance");
    }
  };

  const instance: InstalledDock = {
    host,
    setModules,
    setScripts,
    open: () => setOpen(true),
    close: () => setOpen(false),
    ensure: () => layer.ensure(),
    dispose,
  };

  host.addEventListener("rod-dock:dispose", dispose, { once: true });
  gmMenu.__rodDockCleanup = dispose;
  gmMenu.__rodDockInstance = instance;

  return instance;
}
