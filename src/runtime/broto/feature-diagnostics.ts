import type { FeatureScope, FeaturePriority } from "@/runtime/broto/lifecycle.js";

export interface FeatureDiagnostic {
  readonly id: string;
  readonly scope: FeatureScope;
  readonly priority: FeaturePriority;
  readonly phase: "registered" | "initializing" | "ready" | "disposed" | "failed" | "slow";
  readonly generation: number;
  readonly time: number;
  readonly durationMs?: number;
  readonly cleanupCount?: number;
}

export class FeatureJournal {
  private readonly events: FeatureDiagnostic[] = [];
  private readonly listeners = new Set<(event: FeatureDiagnostic) => void>();

  record(event: FeatureDiagnostic): void {
    const entry = Object.freeze({ ...event, id: event.id.slice(0, 200) });
    this.events.push(entry);
    if (this.events.length > 256) this.events.shift();
    for (const listener of [...this.listeners]) {
      try {
        listener(entry);
      } catch {
        /* Diagnostics are isolated. */
      }
    }
  }

  snapshot(): readonly FeatureDiagnostic[] {
    return this.events.slice();
  }

  subscribe(listener: (event: FeatureDiagnostic) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
