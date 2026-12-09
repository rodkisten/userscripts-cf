import { useLayoutEffect, useState } from "react";

export type DockTimings = {
  installStart: number;
  launcherReady?: number;
  firstOpen?: number;
  firstCommit?: number;
  runtimeBootMs?: number;
};

export function DockPerformance({ timings }: { timings: DockTimings }) {
  const [, refresh] = useState(0);
  useLayoutEffect(() => {
    if (timings.firstCommit === undefined) {
      timings.firstCommit = performance.now();
      refresh((value) => value + 1);
    }
  }, [timings]);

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

  return (
    <details className="module">
      <summary>⏱ Performance · {timings.runtimeBootMs === undefined ? "—" : Math.round(timings.runtimeBootMs) + " ms boot"}</summary>
      <p className="devtools-muted">Milliseconds since navigation, except durations. — = unavailable or pending.</p>
      {rows.map(([label, value]) => (
        <div className="script-row" key={label}>
          <span>{label}</span>
          <strong>{value === undefined ? "—" : Math.round(value) + " ms"}</strong>
        </div>
      ))}
      <button type="button" onClick={() => refresh((value) => value + 1)}>Refresh</button>
    </details>
  );
}
