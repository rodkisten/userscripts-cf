import type { FeaturePriority } from "@/runtime/broto/lifecycle.js";

const rank: Record<FeaturePriority, number> = {
  critical: 0,
  interactive: 1,
  visible: 2,
  "on-demand": 3,
  idle: 4,
};

export class FeatureScheduler {
  private readonly jobs = new Map<string, { priority: FeaturePriority; run: () => void }>();
  private pending?: { cancel: () => void; idle: boolean };
  private closed = false;

  enqueue(id: string, priority: FeaturePriority, run: () => void): void {
    if (this.closed) return;
    this.jobs.set(id, { priority, run });
    if (priority !== "idle" && this.pending?.idle) this.clearPending();
    this.schedule();
  }

  cancel(id: string): void {
    this.jobs.delete(id);
    if (!this.jobs.size) this.clearPending();
  }

  dispose(): void {
    this.closed = true;
    this.clearPending();
    this.jobs.clear();
  }

  private clearPending(): void {
    this.pending?.cancel();
    this.pending = undefined;
  }

  private schedule(): void {
    if (this.closed || this.pending || !this.jobs.size) return;
    const idle = [...this.jobs.values()].every((job) => job.priority === "idle");
    const run = () => {
      this.pending = undefined;
      if (this.closed) return;
      const next = [...this.jobs].sort((a, b) => rank[a[1].priority] - rank[b[1].priority])[0];
      if (!next) return;
      this.jobs.delete(next[0]);
      // One activation per task allows setup microtasks to run before the next job.
      try {
        next[1].run();
      } finally {
        this.schedule();
      }
    };
    if (idle && typeof requestIdleCallback === "function" && typeof cancelIdleCallback === "function") {
      const handle = requestIdleCallback(run, { timeout: 1000 });
      this.pending = { idle, cancel: () => cancelIdleCallback(handle) };
    } else {
      const handle = setTimeout(run, idle ? 32 : 0);
      this.pending = { idle, cancel: () => clearTimeout(handle) };
    }
  }
}
