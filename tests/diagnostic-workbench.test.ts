import { describe, expect, it } from "vitest";
import {
  buildDiagnosticEntries,
  buildDiagnosticHealth,
} from "@/runtime/react-ui/diagnostic-workbench-model.js";

describe("buildDiagnosticEntries", () => {
  it("coalesces the same runtime error and keeps the cumulative count", () => {
    const live = [
      {
        version: 1 as const,
        kind: "error" as const,
        script: "rodx-studio",
        source: "bootstrap",
        message: "boom",
        time: "2026-12-02T20:00:00.000Z",
        url: "https://x.com/home",
        count: 1,
      },
      {
        version: 1 as const,
        kind: "error" as const,
        script: "rodx-studio",
        source: "bootstrap",
        message: "boom",
        time: "2026-12-02T20:00:05.000Z",
        url: "https://x.com/home",
        count: 10,
      },
    ];

    const entries = buildDiagnosticEntries([], live);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      count: 10,
      time: "2026-12-02T20:00:05.000Z",
      session: true,
    });
  });

  it("does not double count a persistent record mirrored by the live journal", () => {
    const records = [
      {
        fingerprint: "persisted",
        script: "rodx-studio",
        source: "bootstrap",
        message: "boom",
        stack: "Error: boom",
        count: 10,
        firstSeen: "2026-12-02T20:00:00.000Z",
        lastSeen: "2026-12-02T20:00:05.000Z",
        url: "https://x.com/home",
      },
    ];
    const live = [
      {
        version: 1 as const,
        kind: "error" as const,
        script: "rodx-studio",
        source: "bootstrap",
        message: "boom",
        stack: "Error: boom",
        time: "2026-12-02T20:00:05.000Z",
        url: "https://x.com/home",
        count: 10,
      },
    ];

    const entries = buildDiagnosticEntries(records, live);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ count: 10, session: true });
  });

  it("keeps DOM misses for different selectors separate and visible", () => {
    const live = [
      {
        version: 1 as const,
        kind: "dom-miss" as const,
        script: "x2",
        source: "runtime.dom",
        operation: "querySelector" as const,
        selector: "[data-testid='primaryColumn'] h2",
        time: "2026-12-03T09:45:54.000Z",
        url: "https://x.com/status/1",
        count: 4,
      },
      {
        version: 1 as const,
        kind: "dom-miss" as const,
        script: "x2",
        source: "runtime.dom",
        operation: "querySelector" as const,
        selector: "nav[role='navigation']",
        time: "2026-12-03T09:45:55.000Z",
        url: "https://x.com/status/1",
        count: 2,
      },
    ];

    const entries = buildDiagnosticEntries([], live);
    expect(entries).toHaveLength(2);
    expect(entries.map((entry) => entry.selector).sort()).toEqual([
      "[data-testid='primaryColumn'] h2",
      "nav[role='navigation']",
    ]);
    expect(entries[0]?.message).toContain(entries[0]?.selector);
  });

  it("keeps historical-only records outside the current session", () => {
    const entries = buildDiagnosticEntries(
      [
        {
          fingerprint: "old",
          script: "rodx-studio",
          source: "bootstrap",
          message: "old boom",
          stack: "Error: old boom",
          count: 2,
          firstSeen: "2026-12-01T20:00:00.000Z",
          lastSeen: "2026-12-01T20:00:05.000Z",
        },
      ],
      [],
    );
    expect(entries[0]?.session).toBe(false);
  });
});

describe("buildDiagnosticHealth", () => {
  it("treats an unused page world as healthy", () => {
    const page = buildDiagnosticHealth([]).find((item) => item.id === "page-world");
    expect(page).toMatchObject({ state: "ok", detail: "Não utilizado nesta sessão" });
  });

  it("reports a clean current-session bootstrap", () => {
    const live = [
      {
        version: 1 as const,
        kind: "lifecycle" as const,
        script: "standalone",
        source: "page.boot",
        message: "Runtime boot returned",
        time: "2026-12-02T20:00:00.000Z",
        url: "https://x.com/home",
      },
      {
        version: 1 as const,
        kind: "lifecycle" as const,
        script: "rodx-studio",
        source: "react.commit",
        message: "Portal committed",
        time: "2026-12-02T20:00:01.000Z",
        url: "https://x.com/home",
      },
      {
        version: 1 as const,
        kind: "lifecycle" as const,
        script: "rodx-studio",
        source: "rodx.ready",
        message: "RodX bootstrap completed",
        time: "2026-12-02T20:00:02.000Z",
        url: "https://x.com/home",
      },
      {
        version: 1 as const,
        kind: "lifecycle" as const,
        script: "rodx-studio",
        source: "diagnostics.remote",
        message: "Capture delivered",
        time: "2026-12-02T20:00:03.000Z",
        url: "https://x.com/home",
      },
    ];

    expect(buildDiagnosticHealth(live).map((item) => [item.id, item.state])).toEqual([
      ["page-world", "ok"],
      ["react", "ok"],
      ["rodx", "ok"],
      ["capture", "ok"],
    ]);
  });

  it("shows why RodX was skipped before initialization", () => {
    const live = [
      {
        version: 1 as const,
        kind: "lifecycle" as const,
        script: "rodx-studio",
        source: "module.skip",
        message: "Disabled by Script Manager",
        time: "2026-12-03T10:03:43.000Z",
        url: "https://x.com/home",
      },
    ];

    expect(buildDiagnosticHealth(live).find((item) => item.id === "rodx")).toMatchObject({
      state: "pending",
      detail: "Disabled by Script Manager",
    });
  });

  it("promotes current-session failures over earlier success", () => {
    const live = [
      {
        version: 1 as const,
        kind: "lifecycle" as const,
        script: "standalone",
        source: "page.boot",
        time: "2026-12-02T20:00:00.000Z",
        url: "https://x.com/home",
      },
      {
        version: 1 as const,
        kind: "error" as const,
        script: "rodx-studio",
        source: "rodx.bootstrap.network",
        message: "boom",
        time: "2026-12-02T20:00:01.000Z",
        url: "https://x.com/home",
      },
    ];

    const health = buildDiagnosticHealth(live);
    expect(health.find((item) => item.id === "rodx")?.state).toBe("error");
  });
});
