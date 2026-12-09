import { useState } from "react";

export type DockTimings = {
  installStart: number;
  launcherReady?: number;
  firstOpen?: number;
  firstCommit?: number;
  runtimeBootMs?: number;
};

export function DockPerformance({ timings }: { timings: DockTimings }) {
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
  const milestones = rows.filter(([label]) => !label.includes("(duration)"));
  const max = Math.max(1, ...milestones.map(([, value]) => value ?? 0));
  return (
    <section className="dock-perf">
      <div className="devtools-title"><strong>Performance</strong><small>Navigation timing</small></div>
      <div className="dock-perf-grid">
        {[rows[0], rows[1], rows[5], rows[7]].map(([label, value]) => (
          <div className="dock-perf-card" key={label}>
            <small>{label.replace(" (duration)", "")}</small>
            <strong>{format(value)}</strong>
          </div>
        ))}
      </div>
      <h4>Startup timeline</h4>
      {milestones.map(([label, value]) => (
        <div className="dock-perf-event" key={label}>
          <div><span>{label}</span><strong>{format(value)}</strong></div>
          <div className="dock-perf-track"><span style={{ width: value === undefined ? "0%" : Math.max(1, value / max * 100) + "%" }} /></div>
        </div>
      ))}
      <p className="devtools-muted">Times relative to navigation. Durations are measured separately. Missing browser metrics are shown as —.</p>
      <div className="actions">
        <button type="button" onClick={() => refresh((value) => value + 1)}>Refresh</button>
        <button type="button" onClick={async () => {
          try {
            await navigator.clipboard.writeText(JSON.stringify({ timeOrigin: performance.timeOrigin, timings, metrics: Object.fromEntries(rows) }, null, 2));
            setCopyStatus("Copied");
          } catch { setCopyStatus("Clipboard unavailable"); }
        }}>Copy JSON</button>
        <small role="status">{copyStatus}</small>
      </div>
    </section>
  );
}
