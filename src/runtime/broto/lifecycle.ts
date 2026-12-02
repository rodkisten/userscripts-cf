import { createOwnerScope, getOwner, onOwnerCleanup } from "@/runtime/broto/owner.js";
import type { Owner, OwnerScope } from "@/runtime/broto/types.js";

export type FeatureScope = "global" | "route" | "element" | "interaction";
export type FeaturePriority = "critical" | "interactive" | "visible" | "on-demand" | "idle";
export type FeatureState = "registered" | "initializing" | "active" | "dormant" | "failed";
type Cleanup = () => void;

export interface FeatureContext {
  readonly signal: AbortSignal;
  readonly owner: Owner;
  readonly url?: URL;
  readonly element?: Element;
  onDispose(cleanup: Cleanup): void;
  run<T>(callback: () => T): T;
}

export interface FeatureDefinition {
  readonly id: string;
  readonly scope: FeatureScope;
  readonly priority?: FeaturePriority;
  setup(ctx: FeatureContext): void | Cleanup | Promise<void | Cleanup>;
}

interface Activation {
  controller: AbortController;
  scope: OwnerScope;
  cleanups: Cleanup[];
  ready: Promise<void>;
}

interface Entry {
  definition: FeatureDefinition;
  state: FeatureState;
  activation?: Activation;
}

export class FeatureRegistry {
  private readonly entries = new Map<string, Entry>();
  private closed = false;

  constructor(
    private readonly parent: Owner | null = getOwner(),
    private readonly reportError: (id: string, error: unknown) => void = () => {},
  ) {
    if (parent?.disposed) throw new Error("Cannot attach registry to disposed owner");
    if (parent) parent.cleanups.push(() => this.dispose());
  }

  register(definition: FeatureDefinition): Cleanup {
    if (this.closed) throw new Error("Feature registry disposed");
    if (!definition.id.trim() || this.entries.has(definition.id)) {
      throw new Error("Invalid or duplicate feature: " + definition.id);
    }
    const entry: Entry = { definition: { ...definition }, state: "registered" };
    this.entries.set(definition.id, entry);
    return () => {
      if (this.entries.get(definition.id) !== entry) return;
      this.entries.delete(definition.id);
      this.stop(entry);
    };
  }

  state(id: string): FeatureState | undefined {
    return this.entries.get(id)?.state;
  }

  activate(id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (this.closed || this.parent?.disposed || !entry) {
      return Promise.reject(new Error("Feature unavailable: " + id));
    }
    if (entry.activation) return entry.activation.ready;
    const controller = new AbortController();
    const scope = createOwnerScope({ parent: this.parent, name: "feature:" + id });
    const activation: Activation = { controller, scope, cleanups: [], ready: Promise.resolve() };
    entry.activation = activation;
    scope.run(() => onOwnerCleanup(() => this.stop(entry, activation)));
    entry.state = "initializing";
    const context: FeatureContext = {
      signal: controller.signal,
      owner: scope.owner,
      run: (callback) => scope.run(callback),
      onDispose: (cleanup) => {
        if (controller.signal.aborted) this.clean(id, cleanup);
        else activation.cleanups.push(cleanup);
      },
    };
    activation.ready = Promise.resolve().then(async () => {
      if (controller.signal.aborted) return;
      try {
        const cleanup = await scope.run(() => entry.definition.setup(context));
        if (typeof cleanup === "function") context.onDispose(cleanup);
        if (entry.activation === activation) entry.state = "active";
      } catch (error) {
        if (entry.activation !== activation) return;
        this.stop(entry, activation);
        entry.state = "failed";
        this.report(id, error);
        throw error;
      }
    });
    return activation.ready;
  }

  deactivate(id: string): void {
    const entry = this.entries.get(id);
    if (entry) this.stop(entry);
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    for (const entry of Array.from(this.entries.values()).reverse()) this.stop(entry);
    this.entries.clear();
  }

  private stop(entry: Entry, expected = entry.activation): void {
    if (!expected || entry.activation !== expected) return;
    entry.activation = undefined;
    entry.state = "dormant";
    expected.controller.abort();
    for (const cleanup of expected.cleanups.splice(0).reverse()) {
      this.clean(entry.definition.id, cleanup);
    }
    expected.scope.dispose();
  }

  private clean(id: string, cleanup: Cleanup): void {
    try {
      cleanup();
    } catch (error) {
      this.report(id, error);
    }
  }

  private report(id: string, error: unknown): void {
    try {
      this.reportError(id, error);
    } catch {
      // Diagnostics must never interrupt disposal.
    }
  }
}
