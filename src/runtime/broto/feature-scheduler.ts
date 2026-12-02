import type { FeaturePriority } from "@/runtime/broto/lifecycle.js";

const rank: Record<FeaturePriority, number> = {
  critical: 0, interactive: 1, visible: 2, "on-demand": 3, idle: 4,
};

export class FeatureScheduler {
  private readonly jobs = new Map<string, { priority: FeaturePriority; run: () => void }>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private closed = false;

  enqueue(id: string, priority: FeaturePriority, run: () => void): void {
    if (this.closed) return;
    this.jobs.set(id, { priority, run });
    this.schedule();
  }

  cancel(id: string): void {
    this.jobs.delete(id);
  }

  dispose(): void {
    this.closed = true;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.jobs.clear();
  }

  private schedule(): void {
    if (this.closed || this.timer !== undefined || !this.jobs.size) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const started = performance.now();
      const jobs = [...this.jobs].sort((a, b) => rank[a[1].priority] - rank[b[1].priority]);
      for (const [id, job] of jobs) {
        if (this.jobs.get(id) !== job) continue;
        this.jobs.delete(id);
        job.run();
        if (performance.now() - started >= 8) break;
      }
      this.schedule();
    }, 0);
  }
}
