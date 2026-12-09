import { useEffect, useState } from "react";
import { Button } from "./uai/button";
import { Copy, RefreshCw } from "lucide-react";
import type { RuntimeDiagnosticDetail } from "../diagnostic-events";

function moduleTimings(events: readonly RuntimeDiagnosticDetail[]) {
  const starts = new Map<string, number>();
  const completed = new Map<string, number>();
  const contexts = new Map<string, number>();
  const phases = new Map<string, { contextMs?: number; totalMs: number; monotonic: boolean }>();
  for (const event of events) {
    const time = Date.parse(event.time);
    if (!Number.isFinite(time)) continue;
    if (event.source === "module.init" && event.kind === "lifecycle") {
      starts.set(event.script, time);
      contexts.delete(event.script);
    } else if (event.source === "module.context" && event.durationMs !== undefined) contexts.set(event.script, event.durationMs);
    else if (event.source === "module.ready" && event.kind === "lifecycle") {
      const start = starts.get(event.script);
      const duration = event.durationMs ?? (start !== undefined && time >= start ? time - start : undefined);
      if (duration !== undefined) {
        completed.set(event.script, duration);
        phases.set(event.script, { totalMs: duration, contextMs: contexts.get(event.script), monotonic: event.durationMs !== undefined });
      }
      contexts.delete(event.script);
      starts.delete(event.script);
    } else if (event.source === "module.dispose" || (event.source === "module.init" && event.kind === "error")) starts.delete(event.script);
  }
  return { ranking: [...completed].sort((a, b) => b[1] - a[1]), phases };
}

export function DockMetric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="grid min-w-0 gap-2 rounded-lg border border-solid border-border bg-background p-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <strong className="text-xl font-semibold tracking-tight tabular-nums">{value}</strong>
    </div>
  );
}

export type DockTimings = {
  installStart: number;
  launcherReady?: number;
  firstOpen?: number;
  firstCommit?: number;
  runtimeBootMs?: number;
};

type BrowserSample = { entryType: string; name: string; startTime: number; duration: number };
function useBrowserSamples() {
  const [samples, setSamples] = useState<BrowserSample[]>([]);
  const supported = typeof PerformanceObserver !== "undefined" ? PerformanceObserver.supportedEntryTypes ?? [] : [];
  useEffect(() => {
    if (typeof PerformanceObserver === "undefined") return;
    const observers: PerformanceObserver[] = [];
    for (const type of ["longtask", "event"]) {
      if (!PerformanceObserver.supportedEntryTypes?.includes(type)) continue;
      const observer = new PerformanceObserver((list) => {
        const next = list.getEntries().map(({ entryType, name, startTime, duration }) => ({ entryType, name, startTime, duration }));
        setSamples((previous) => [...previous, ...next].slice(-100));
      });
      try {
        observer.observe({ type, buffered: true });
        observers.push(observer);
      } catch { observer.disconnect(); }
    }
    return () => observers.forEach((observer) => observer.disconnect());
  }, []);
  return { samples, supported };
}

export function DockPerformance({ timings, live }: { timings: DockTimings; live: readonly RuntimeDiagnosticDetail[] }) {
  const { ranking: modules, phases } = moduleTimings(live);
  const { samples, supported } = useBrowserSamples();
  const [, refresh] = useState(0);
  const [copyStatus, setCopyStatus] = useState("");

  const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  const paint = performance.getEntriesByName("first-contentful-paint")[0];
  const input = performance.getEntriesByType("first-input")[0];
  const rows: [string, number | undefined][] = [
    ["Runtime boot (duration)", timings.runtimeBootMs],
    ["Dock installation (duration)", timings.launcherReady === undefined ? undefined : timings.launcherReady - timings.installStart],
    ["Launcher ready", timings.launcherReady],
    ["First Dock open", timings.firstOpen],
    ["First React commit", timings.firstCommit],
    ["Open to commit (duration)", timings.firstCommit === undefined || timings.firstOpen === undefined ? undefined : timings.firstCommit - timings.firstOpen],
    ["DOM interactive", navigation?.domInteractive || undefined],
    ["First contentful paint", paint?.startTime],
    ["First page input (browser)", input?.startTime],
  ];

  const format = (value: number | undefined) => value === undefined ? "—" : Math.round(value) + " ms";
  const milestones = rows.filter(([label]) => !label.includes("(duration)")).sort((a, b) => (a[1] ?? Infinity) - (b[1] ?? Infinity));
  const max = Math.max(1, ...milestones.map(([, value]) => value ?? 0));
  return (
    <section className="grid gap-4 pt-4">
      <div className="flex items-center justify-between gap-2"><strong>Performance</strong><small className="text-xs text-muted-foreground">Navigation timing</small></div>
      <div className="grid grid-cols-2 gap-2">
        {[rows[0], rows[1], rows[5], rows[7]].map(([label, value]) => (
          <DockMetric key={label} label={label.replace(" (duration)", "")} value={format(value)} />
        ))}
      </div>
      <h4 className="m-0 text-sm font-medium">Module initialization</h4>
      <div className="grid gap-1 rounded-lg border border-solid border-border p-2">
        {modules.length === 0 && <p className="m-0 p-2 text-xs text-muted-foreground">No complete lifecycle pairs in recent diagnostics.</p>}
        {modules.map(([name, duration]) => (
          <div key={name} className="grid gap-1 p-2">
            <div className="flex justify-between gap-2 text-xs"><span className="min-w-0 truncate">{name}</span><strong className="shrink-0 tabular-nums">{format(duration)}</strong></div>
            <div className="h-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: duration / Math.max(1, modules[0]?.[1] ?? 0) * 100 + "%" }} /></div>
            {phases.get(name)?.contextMs !== undefined && <small className="text-xs text-muted-foreground">Context {format(phases.get(name)?.contextMs)} · Remaining {format(Math.max(0, duration - (phases.get(name)?.contextMs ?? 0)))}</small>}
          </div>
        ))}
      </div>
      <p className="m-0 text-xs text-muted-foreground">Latest completed initialization per module. Monotonic durations when available, timestamp estimates for older events. Includes asynchronous waits and lifecycle overhead; not CPU time.</p>
      <h4 className="m-0 text-sm font-medium">Browser responsiveness</h4>
      <div className="grid grid-cols-2 gap-2">
        <DockMetric label="Long tasks (sample)" value={supported.includes("longtask") ? samples.filter((item) => item.entryType === "longtask").length : "Unavailable"} />
        <DockMetric label="Longest event (sample)" value={supported.includes("event") ? format(samples.filter((item) => item.entryType === "event").reduce<number | undefined>((max, item) => Math.max(max ?? 0, item.duration), undefined)) : "Unavailable"} />
      </div>
      <p className="m-0 text-xs text-muted-foreground">Page-wide browser observations, not attributed to individual scripts. Up to 100 recent entries while this panel is open; buffered entries depend on browser support.</p>
      <h4 className="m-0 text-sm font-medium">Startup timeline</h4>
      {milestones.map(([label, value]) => (
        <div className="grid gap-1.5" key={label}>
          <div className="flex justify-between gap-2 text-xs"><span className="text-muted-foreground">{label}</span><strong className="font-medium tabular-nums">{format(value)}</strong></div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: value === undefined ? "0%" : Math.max(1, value / max * 100) + "%" }} /></div>
        </div>
      ))}
      <p className="m-0 text-xs leading-relaxed text-muted-foreground">Times relative to navigation. Durations are measured separately. Missing browser metrics are shown as —.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => refresh((value) => value + 1)}><RefreshCw />Refresh</Button>
        <Button variant="outline" size="sm" onClick={async () => {
          try {
            await navigator.clipboard.writeText(JSON.stringify({ timeOrigin: performance.timeOrigin, timings, metrics: Object.fromEntries(rows), moduleInitializationMs: Object.fromEntries(modules), modulePhases: Object.fromEntries(phases), browserSamples: samples, supportedEntryTypes: supported }, null, 2));
            setCopyStatus("Copied");
          } catch { setCopyStatus("Clipboard unavailable"); }
        }}><Copy />Copy JSON</Button>
        <small role="status">{copyStatus}</small>
      </div>
    </section>
  );
}
