import { createOwnerScope, getOwner, onOwnerCleanup } from "@/runtime/broto/owner.js";
import { FeatureJournal, type FeatureDiagnostic } from "@/runtime/broto/feature-diagnostics.js";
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
  generation: number;
  started: number;
}

interface Entry {
  definition: FeatureDefinition;
  state: FeatureState;
  activation?: Activation;
}

export class FeatureRegistry {
  private readonly entries = new Map<string, Entry>();
  private closed = false;
  private generation = 0;
  readonly diagnostics = new FeatureJournal();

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
    this.emit(entry, "registered", 0);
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
    const scope = createOwnerScope({
      parent: this.parent,
      name: "feature:" + id,
      onError: (error) => {
        this.report(id, error);
        return true;
      },
    });
    const activation: Activation = {
      controller,
      scope,
      cleanups: [],
      ready: Promise.resolve(),
      generation: ++this.generation,
      started: performance.now(),
    };
    entry.activation = activation;
    scope.run(() => onOwnerCleanup(() => this.stop(entry, activation, true)));
    entry.state = "initializing";
    this.emit(entry, "initializing", activation.generation);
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
        if (entry.activation === activation) {
          entry.state = "active";
          const duration = performance.now() - activation.started;
          this.emit(entry, "ready", activation.generation, duration);
          if (duration >= 50) this.emit(entry, "slow", activation.generation, duration);
        }
      } catch (error) {
        if (entry.activation !== activation) return;
        this.stop(entry, activation);
        entry.state = "failed";
        this.emit(entry, "failed", activation.generation, performance.now() - activation.started);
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

  private stop(entry: Entry, expected = entry.activation, fromOwner = false): void {
    if (!expected || entry.activation !== expected) return;
    entry.activation = undefined;
    entry.state = "dormant";
    const started = performance.now();
    const cleanupCount = expected.cleanups.length;
    expected.controller.abort();
    for (const cleanup of expected.cleanups.splice(0).reverse()) {
      this.clean(entry.definition.id, cleanup);
    }
    if (!fromOwner) expected.scope.dispose();
    this.emit(entry, "disposed", expected.generation, performance.now() - started, cleanupCount);
  }

  private emit(
    entry: Entry,
    phase: FeatureDiagnostic["phase"],
    generation: number,
    durationMs?: number,
    cleanupCount?: number,
  ): void {
    this.diagnostics.record({
      id: entry.definition.id,
      scope: entry.definition.scope,
      priority: entry.definition.priority ?? "interactive",
      phase,
      generation,
      time: Date.now(),
      durationMs,
      cleanupCount,
    });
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
