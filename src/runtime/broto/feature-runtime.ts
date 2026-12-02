import { FeatureRegistry, type FeatureDefinition } from "@/runtime/broto/lifecycle.js";
import { FeatureScheduler } from "@/runtime/broto/feature-scheduler.js";
import { observeNavigation } from "@/runtime/broto/feature-navigation.js";
import { resolveDependencies } from "@/runtime/broto/feature-dependencies.js";
import { ElementIdentity, IncrementalElements, observeFeatureDom } from "@/runtime/broto/feature-dom.js";
import { whenVisible } from "@/runtime/broto/feature-visibility.js";
import { getOwner } from "@/runtime/broto/owner.js";
import type { Owner } from "@/runtime/broto/types.js";

export interface RouteFeature extends FeatureDefinition {
  dependencies?: readonly string[];
  selector?: string;
  match?: (url: URL) => boolean;
  routeKey?: (url: URL) => string;
}

export class FeatureRuntime {
  private readonly registry: FeatureRegistry;
  private readonly scheduler = new FeatureScheduler();
  private readonly definitions = new Map<string, RouteFeature>();
  private readonly active = new Map<
    string,
    { key: string; unregister: () => void; cancelVisibility?: () => void }
  >();
  private readonly demanded = new Set<string>();
  private unsubscribe?: () => void;
  private unsubscribeDom?: () => void;
  private readonly identities = new ElementIdentity();
  private readonly elements: IncrementalElements;
  private domQueued = false;
  private closed = false;

  constructor(
    private readonly win: Window,
    parent: Owner | null = getOwner(),
    private readonly report: (id: string, error: unknown) => void = () => {},
  ) {
    this.registry = new FeatureRegistry(parent, report);
    this.elements = new IncrementalElements(win.document);
    if (parent) parent.cleanups.push(() => this.dispose());
  }

  get diagnostics() {
    return this.registry.diagnostics;
  }

  register(feature: RouteFeature): () => void {
    if (this.closed || this.definitions.has(feature.id) || !feature.id.trim())
      throw new Error("Invalid feature: " + feature.id);
    if (feature.scope === "element" && !feature.selector)
      throw new Error("Element scope requires a selector");
    if (feature.id.includes("#")) throw new Error("Feature IDs cannot contain #");
    if (feature.selector) this.win.document.querySelector(feature.selector);
    const definition = { ...feature, dependencies: [...(feature.dependencies ?? [])] };
    this.definitions.set(feature.id, definition);
    this.elements.clear(feature.id);
    this.updateDomObserver();
    this.reconcile();
    return () => {
      if (this.definitions.get(feature.id) !== definition) return;
      this.definitions.delete(feature.id);
      this.elements.clear(feature.id);
      this.demanded.delete(feature.id);
      this.updateDomObserver();
      this.reconcile();
    };
  }

  start(): void {
    if (this.closed || this.unsubscribe) return;
    this.unsubscribe = observeNavigation(this.win, () => this.reconcile());
    this.updateDomObserver();
    this.reconcile();
  }

  open(id: string): void {
    this.demanded.add(id);
    this.reconcile();
  }
  close(id: string): void {
    this.demanded.delete(id);
    this.reconcile();
  }

  refresh(): void {
    this.reconcile();
  }

  private updateDomObserver(): void {
    const needed =
      !!this.unsubscribe && [...this.definitions.values()].some((feature) => feature.scope === "element");
    if (!needed) {
      this.unsubscribeDom?.();
      this.unsubscribeDom = undefined;
    } else if (!this.unsubscribeDom) {
      this.unsubscribeDom = observeFeatureDom(this.win.document, (mutations) => {
        this.elements.update(
          [...this.definitions.values()]
            .filter((feature) => feature.scope === "element")
            .map((feature) => ({ id: feature.id, selector: feature.selector! })),
          mutations,
        );
        if (this.domQueued) return;
        this.domQueued = true;
        queueMicrotask(() => {
          this.domQueued = false;
          this.reconcile();
        });
      });
    }
  }

  private reconcile(): void {
    if (this.closed || !this.unsubscribe) return;
    const url = new URL(this.win.location.href);
    const desired = new Map<string, { key: string; feature: RouteFeature; element?: Element }>();
    for (const [id, feature] of this.definitions) {
      try {
        if ((feature.scope === "interaction" || feature.priority === "on-demand") && !this.demanded.has(id))
          continue;
        if (feature.match && !feature.match(url)) continue;
        const ordered = resolveDependencies(feature, this.definitions);
        const elements: readonly (Element | undefined)[] =
          feature.scope === "element" ? [...this.elements.get(feature.id, feature.selector!)] : [undefined];
        if (!elements.length) continue;
        for (const node of ordered) {
          const key = JSON.stringify(
            resolveDependencies(node, this.definitions).map((dep) => [dep.id, dep.routeKey?.(url) ?? ""]),
          );
          if (node.scope === "element") {
            for (const element of elements) {
              if (element)
                desired.set(node.id + "#" + this.identities.get(element), { key, feature: node, element });
            }
          } else desired.set(node.id, { key, feature: node });
        }
      } catch (error) {
        this.report(id, error);
      }
    }
    for (const [id, instance] of [...this.active].reverse()) {
      if (desired.get(id)?.key === instance.key) continue;
      instance.cancelVisibility?.();
      this.scheduler.cancel(id);
      instance.unregister();
      this.active.delete(id);
    }
    for (const [id, { key, feature, element }] of desired) {
      if (this.active.has(id)) continue;
      const unregister = this.registry.register({
        ...feature,
        id,
        setup: async (ctx) => {
          for (const dependency of feature.dependencies ?? []) {
            await this.registry.activate(dependency);
            if (ctx.signal.aborted) return;
            if (this.registry.state(dependency) !== "active")
              throw new Error("Dependency unavailable: " + dependency);
          }
          if (element && !element.isConnected) return;
          return ctx.run(() => feature.setup(Object.assign(ctx, { url, element })));
        },
      });
      const instance: { key: string; unregister: () => void; cancelVisibility?: () => void } = {
        key,
        unregister,
      };
      this.active.set(id, instance);
      const enqueue = () => {
        if (this.closed || this.active.get(id) !== instance) return;
        this.scheduler.enqueue(id, feature.priority ?? "interactive", () => {
          void this.registry.activate(id).catch(() => {});
        });
      };
      if (element && feature.priority === "visible")
        instance.cancelVisibility = whenVisible(element, enqueue);
      else enqueue();
    }
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.unsubscribe?.();
    this.unsubscribeDom?.();
    for (const instance of this.active.values()) instance.cancelVisibility?.();
    this.scheduler.dispose();
    this.registry.dispose();
    this.active.clear();
    this.definitions.clear();
    this.elements.clear();
    this.demanded.clear();
  }
}
