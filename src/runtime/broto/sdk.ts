import type { ReactElement } from "react";
import type { ScriptContext } from "@/core/runtime.js";
import { bindRuntimeCallback } from "@/core/runtime-scope.js";
import { observeFeatureDom } from "@/runtime/broto/feature-dom.js";
import { observeNavigation } from "@/runtime/broto/feature-navigation.js";
import { registerShadowStyles, type ShadowStyle } from "@/runtime/react-ui/shadow-styles.js";
import { emitRuntimeDiagnostic } from "@/runtime/diagnostic-events.js";

type Cleanup = () => void;
type Component = ReactElement | ((root: ShadowRoot) => ReactElement);
export interface MountOptions {
  target?: string | (() => Element | null);
  position?: "append" | "prepend" | "after" | "before";
  styles?: readonly ShadowStyle[];
  attributes?: Record<string, string>;
  updateHost?: (host: HTMLElement, target: Element) => void;
}
export type ManagedMount = Cleanup & { retry(): void };

export interface BrotoScriptContext<C = ScriptContext> {
  ctx: C;
  ui: { mount(component: Component, options?: MountOptions): ManagedMount };
  watch(callback: Cleanup): Cleanup;
  log: { info(message: string): void; warn(message: string): void; error(message: string): void };
}
export interface BrotoScriptDefinition {
  id: string;
  metadata?: { name: string; matches: readonly string[]; [key: string]: unknown };
  setup(context: BrotoScriptContext): void | Cleanup | Promise<void | Cleanup>;
}

type ManagedContext = {
  readonly id: string;
  readonly signal: AbortSignal;
  readonly onDispose: (callback: Cleanup) => void;
  readonly ui?: { mountReact(component: ReactElement, container: HTMLElement): Cleanup };
};

export function createScriptSDK(ctx: ScriptContext): BrotoScriptContext {
  return createManagedScriptSDK(ctx, callback => bindRuntimeCallback(callback, ctx));
}

export function createManagedScriptSDK<C extends ManagedContext>(ctx: C, bind: (callback: Cleanup) => Cleanup = callback => callback): BrotoScriptContext<C> {
  const callbacks = new Set<Cleanup>();
  const mounts = new Set<Cleanup>();
  let frame: number | undefined;
  let disposed = false;
  const log = {
    info: (message: string) =>
      emitRuntimeDiagnostic(document, { kind: "lifecycle", script: ctx.id, source: "sdk", message }),
    warn: (message: string) =>
      emitRuntimeDiagnostic(document, { kind: "warning", script: ctx.id, source: "sdk", message }),
    error: (message: string) =>
      emitRuntimeDiagnostic(document, { kind: "error", script: ctx.id, source: "sdk", message }),
  };
  const invoke = (callback: Cleanup) => {
    if (disposed || ctx.signal.aborted) {
      return;
    }
    try {
      callback();
    } catch (error) {
      log.error(String(error));
    }
  };
  const schedule = () => {
    if (!callbacks.size || frame !== undefined || disposed || ctx.signal.aborted) {
      return;
    }
    frame = window.requestAnimationFrame(() => {
      frame = undefined;
      for (const callback of [...callbacks]) {
        invoke(callback);
      }
    });
  };
  const stopDom = observeFeatureDom(document, schedule);
  const stopRoute = observeNavigation(window, schedule);
  ctx.onDispose(() => {
    disposed = true;
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    callbacks.clear();
    for (const cleanup of [...mounts]) {
      cleanup();
    }
    stopDom();
    stopRoute();
  });
  const watch = (callback: Cleanup) => {
    if (disposed || ctx.signal.aborted) {
      return () => {};
    }
    const bound = bind(callback);
    callbacks.add(bound);
    invoke(bound);
    return () => {
      callbacks.delete(bound);
    };
  };
  const mount = (component: Component, options: MountOptions = {}) => {
    if (disposed || ctx.signal.aborted) {
      throw new Error("Broto SDK is disposed");
    }
    const react = ctx.ui;
    if (!react?.mountReact) {
      throw new Error("Broto SDK requires React UI capability");
    }
    const host = document.createElement("div");
    host.dataset.brotoScript = ctx.id;
    for (const [key, value] of Object.entries(options.attributes ?? {})) host.setAttribute(key, value);
    const shadow = host.attachShadow({ mode: "open" });
    const releaseStyles = registerShadowStyles(shadow, options.styles ?? []);
    const container = document.createElement("div");
    container.setAttribute("data-broto-managed-mount", "");
    shadow.append(container);
    let releaseReact: Cleanup | undefined;
    const reconcile = () => {
      const target =
        typeof options.target === "function"
          ? options.target()
          : options.target
            ? document.querySelector(options.target)
            : document.body;
      if (!target?.isConnected) {
        host.remove();
        return;
      }
      options.updateHost?.(host, target);
      switch (options.position) {
        case "before":
          if (target.parentNode && host.nextSibling !== target) {
            target.before(host);
          }
          break;
        case "after":
          if (target.parentNode && host.previousSibling !== target) {
            target.after(host);
          }
          break;
        case "prepend":
          if (target.firstChild !== host) {
            target.prepend(host);
          }
          break;
        default:
          if (host.parentNode !== target) {
            target.append(host);
          }
      }
      if (!releaseReact) {
        releaseReact = react.mountReact(
          typeof component === "function" ? component(shadow) : component,
          container,
        );
      }
    };
    const stop = watch(reconcile);
    let released = false;
    const cleanup = () => {
      if (released) {
        return;
      }
      released = true;
      mounts.delete(cleanup);
      stop();
      releaseReact?.();
      releaseStyles();
      host.remove();
    };
    mounts.add(cleanup);
    const retryBound = bind(() => {
      releaseReact?.();
      releaseReact = undefined;
      invoke(reconcile);
    });
    return Object.assign(cleanup, {
      retry() {
        if (released || disposed || ctx.signal.aborted) {
          return;
        }
        retryBound();
      },
    });
  };
  return { ctx, ui: { mount }, watch, log };
}

/** SDK adapter for the existing runtime module contract. */
export function defineScript(definition: BrotoScriptDefinition) {
  return {
    ...definition,
    init(ctx: ScriptContext) {
      const launch = bindRuntimeCallback(async () => {
        if (ctx.signal.aborted) {
          return;
        }
        if (ctx.id !== definition.id) {
          throw new Error("Broto SDK script ID mismatch");
        }
        const sdk = createScriptSDK(ctx);
        try {
          const cleanup = await definition.setup(sdk);
          if (typeof cleanup === "function") {
            if (ctx.signal.aborted) {
              cleanup();
            } else {
              ctx.onDispose(cleanup);
            }
          }
        } catch (error) {
          sdk.log.error(String(error));
          throw error;
        }
      }, ctx);
      if (document.readyState === "loading") {
        ctx.listen(
          document,
          "DOMContentLoaded",
          () => {
            void launch().catch(() => {});
          },
          { once: true },
        );
        return;
      }
      return launch();
    },
  };
}
