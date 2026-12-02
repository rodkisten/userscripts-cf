import { FeatureRegistry, type FeatureDefinition } from "@/runtime/broto/lifecycle.js";
import { FeatureScheduler } from "@/runtime/broto/feature-scheduler.js";
import { observeNavigation } from "@/runtime/broto/feature-navigation.js";
import { getOwner } from "@/runtime/broto/owner.js";
import type { Owner } from "@/runtime/broto/types.js";

export interface RouteFeature extends FeatureDefinition {
  match?: (url: URL) => boolean;
  routeKey?: (url: URL) => string;
}

export class FeatureRuntime {
  private readonly registry: FeatureRegistry;
  private readonly scheduler = new FeatureScheduler();
  private readonly definitions = new Map<string, RouteFeature>();
  private readonly active = new Map<string, { key: string; unregister: () => void }>();
  private readonly demanded = new Set<string>();
  private unsubscribe?: () => void;
  private closed = false;

  constructor(private readonly win: Window, parent: Owner | null = getOwner(), private readonly report: (id: string, error: unknown) => void = () => {}) {
    this.registry = new FeatureRegistry(parent, report);
    if (parent) parent.cleanups.push(() => this.dispose());
  }

  register(feature: RouteFeature): () => void {
    if (this.closed || this.definitions.has(feature.id) || !feature.id.trim()) throw new Error("Invalid feature: " + feature.id);
    if (feature.scope === "element") throw new Error("Element scope requires the upcoming DOM lifecycle adapter");
    this.definitions.set(feature.id, { ...feature });
    this.reconcile();
    return () => {
      this.definitions.delete(feature.id);
      this.demanded.delete(feature.id);
      this.reconcile();
    };
  }

  start(): void {
    if (this.closed || this.unsubscribe) return;
    this.unsubscribe = observeNavigation(this.win, () => this.reconcile());
    this.reconcile();
  }

  open(id: string): void { this.demanded.add(id); this.reconcile(); }
  close(id: string): void { this.demanded.delete(id); this.reconcile(); }

  private reconcile(): void {
    if (this.closed || !this.unsubscribe) return;
    const url = new URL(this.win.location.href);
    const desired = new Map<string, string>();
    for (const [id, feature] of this.definitions) {
      try {
        if ((feature.scope === "interaction" || feature.priority === "on-demand") && !this.demanded.has(id)) continue;
        if (feature.match && !feature.match(url)) continue;
        desired.set(id, feature.routeKey?.(url) ?? "");
      } catch (error) { this.report(id, error); }
    }
    for (const [id, instance] of this.active) {
      if (desired.get(id) === instance.key) continue;
      this.scheduler.cancel(id);
      instance.unregister();
      this.active.delete(id);
    }
    for (const [id, key] of desired) {
      if (this.active.has(id)) continue;
      const feature = this.definitions.get(id)!;
      const unregister = this.registry.register({
        ...feature,
        setup: (ctx) => feature.setup(Object.assign(ctx, { url })),
      });
      this.active.set(id, { key, unregister });
      this.scheduler.enqueue(id, feature.priority ?? "interactive", () => {
        void this.registry.activate(id).catch(() => {});
      });
    }
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.unsubscribe?.();
    this.scheduler.dispose();
    this.registry.dispose();
    this.active.clear();
    this.definitions.clear();
    this.demanded.clear();
  }
}
