import { FeatureRuntime } from "@/runtime/broto/feature-runtime.js";
import type { FeatureContext } from "@/runtime/broto/lifecycle.js";

type Dispose = () => void;

export interface InspectorHostLifecycle {
  readonly signal: AbortSignal;
  onDispose(cleanup: Dispose): void;
  listen(target: EventTarget, type: string, callback: EventListener, options?: AddEventListenerOptions): void;
}

export interface InspectorPanelLifecycle {
  open(): void;
  close(): void;
  setMount(mount: (feature: FeatureContext) => void): void;
}

/** A single Broto runtime owns both persistent capture and ephemeral panel UI. */
export function mountInspectorBroto<Context extends InspectorHostLifecycle>(
  win: Window,
  context: Context,
  setupCapture: (context: Context, panel: InspectorPanelLifecycle) => void,
  onError: (id: string, error: unknown) => void = (id, error) =>
    console.error("[Inspektor Broto]", id, error),
): FeatureRuntime {
  const runtime = new FeatureRuntime(win, null, onError);
  let closed = false;
  let mountPanel: ((feature: FeatureContext) => void) | undefined;

  const dispose = () => {
    if (closed) {
      return;
    }
    closed = true;
    context.signal.removeEventListener("abort", dispose);
    runtime.dispose();
    mountPanel = undefined;
  };
  context.onDispose(dispose);
  context.signal.addEventListener("abort", dispose, { once: true });
  if (context.signal.aborted) {
    dispose();
    return runtime;
  }

  runtime.register({
    id: "inspektor.capture",
    scope: "global",
    priority: "critical",
    setup(feature) {
      const scoped = {
        ...context,
        signal: feature.signal,
        onDispose: (cleanup: Dispose) => feature.onDispose(cleanup),
        listen(
          target: EventTarget,
          type: string,
          callback: EventListener,
          options?: AddEventListenerOptions,
        ) {
          if (feature.signal.aborted) {
            return;
          }
          target.addEventListener(type, callback, options);
          feature.onDispose(() => target.removeEventListener(type, callback, options));
        },
      } as Context;

      feature.onDispose(() => {
        runtime.close("inspektor.panel");
        mountPanel = undefined;
      });

      setupCapture(scoped, {
        open() {
          if (!closed && !feature.signal.aborted) {
            runtime.open("inspektor.panel");
          }
        },
        close() {
          if (!closed) {
            runtime.close("inspektor.panel");
          }
        },
        setMount(mount) {
          if (!feature.signal.aborted) {
            mountPanel = mount;
          }
        },
      });
    },
  });

  runtime.register({
    id: "inspektor.panel",
    scope: "interaction",
    priority: "on-demand",
    dependencies: ["inspektor.capture"],
    setup(feature) {
      if (!mountPanel || feature.signal.aborted) {
        return;
      }
      mountPanel(feature);
    },
  });
  runtime.start();
  return runtime;
}
