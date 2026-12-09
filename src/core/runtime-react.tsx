/** @jsxImportSource react */
import { Component, useEffect, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Root } from "react-dom/client";
import { createRuntimeRoot } from "./react-root-owner.js";
import { RuntimeMount } from "@/core/runtime-mount-react.js";
import type { ReactScriptContext } from "@/core/react-context-contract.js";
import { bindRuntime, useContext, useRuntime, useRuntimeWorld } from "@/core/runtime-context-react.js";
import { createCoreRuntime, type ScriptDefinition, type RuntimeAPI } from "@/core/runtime.js";
import { captureDiagnostic } from "@/runtime/diagnostics.js";
import {
  createPortalRegistry,
  type PortalId,
  type PortalRegistry,
  type PortalTarget,
} from "@/core/portal-registry.js";

// ============================================================================
// REUSABLE TYPES (Extraction Candidates)
// ============================================================================

// TODO(extract): Move to `@shared/runtime/contracts.ts` if shared across multiple runtime hosts (e.g., Vanilla, Vue, Solid).
export interface RuntimeBridge {
  call(method: string, payload: unknown): Promise<unknown>;
  dispose?(): void;
}

// TODO(extract): Move to `@shared/runtime/contracts.ts`.
export interface RuntimeReleaseMetadata {
  readonly id: string;
  readonly version: string;
  readonly manifestURL: string;
}

// TODO(extract): Move to `@shared/runtime/contracts.ts` for generic component mounting lifecycles.
export interface MountedReactHandle {
  update(component: ReactElement): void;
  dispose(): void;
}

export type ReactBundleRuntime = RuntimeAPI & {
  mountSharedReact(component: ReactElement, container: HTMLElement): MountedReactHandle;
};

// ============================================================================
// CONSTANTS & HELPERS
// ============================================================================

const REACT_MOUNT_SOURCE = "react.mount" as const;

// IMPROVEMENT: Replaced magic number `11` (`Node.DOCUMENT_FRAGMENT_NODE`) with a proper type guard.
// Why: Eliminates unsafe `as ShadowRoot` casts and makes ShadowRoot host resolution self-documenting and type-safe.
function isShadowRoot(target: PortalTarget): target is ShadowRoot {
  return target.nodeType === 11 && "host" in target;
}

function getTargetHostNode(target: PortalTarget): Node {
  return isShadowRoot(target) ? target.host : target;
}

// ============================================================================
// INTERNAL COMPONENTS
// ============================================================================

// IMPROVEMENT: Renamed internal component from `PortalRegistry` to `PortalOutlet` to avoid shadowing the imported `PortalRegistry` type.
// Why: Value/type name collisions make code harder to read and refactor safely.
function emitMountStage(
  host: Window & typeof globalThis,
  script: string,
  source: string,
  message: string,
): void {
  try {
    host.document.dispatchEvent(
      new host.CustomEvent("rod-diagnostics:event", {
        detail: {
          version: 1,
          kind: "lifecycle",
          script,
          source,
          message,
          url: host.location.origin + host.location.pathname,
          time: new Date().toISOString(),
        },
      }),
    );
  } catch {}
}

function MountProbe({ children, onCommit }: { children: ReactNode; onCommit: () => void }) {
  useEffect(() => {
    onCommit();
  }, [onCommit]);
  return <>{children}</>;
}

class ScriptPortalBoundary extends Component<
  { children: ReactNode; report: (error: unknown) => void },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    this.props.report(error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function PortalOutlet({
  registry,
  releaseRemoved,
  reportScriptError,
}: {
  registry: PortalRegistry<ReactNode, ReactScriptContext>;
  releaseRemoved: (active: ReadonlySet<PortalId>) => void;
  reportScriptError: (error: unknown, script: string) => void;
}): ReactElement {
  const entries = useSyncExternalStore(registry.subscribe, registry.getSnapshot);
  useEffect(() => {
    releaseRemoved(new Set(entries.map((entry) => entry.id)));
  }, [entries, releaseRemoved]);
  return (
    <>
      {entries.map(({ id, target, node, context }) =>
        createPortal(
          context ? (
            <ScriptPortalBoundary report={(error) => reportScriptError(error, context.id)}>
              <RuntimeMount context={context}>{node}</RuntimeMount>
            </ScriptPortalBoundary>
          ) : (
            node
          ),
          target,
          String(id),
        ),
      )}
    </>
  );
}

// ============================================================================
// RUNTIME FACTORY
// ============================================================================

export function createRuntime(
  definitions: ScriptDefinition[],
  bridge: RuntimeBridge,
  host: Window & typeof globalThis = window,
  release?: RuntimeReleaseMetadata,
): ReactBundleRuntime {
  const helpers = { useContext, useRuntime, useRuntimeWorld, bindRuntime } as const;
  type HelperKey = keyof typeof helpers;

  const registry = createPortalRegistry<ReactNode, ReactScriptContext>();
  const portalDisposers = new Map<PortalId, () => void>();
  const pendingContainerRemoval = new Map<PortalId, Element>();
  const releaseRemoved = (active: ReadonlySet<PortalId>): void => {
    for (const [id, container] of pendingContainerRemoval) {
      if (!active.has(id)) {
        pendingContainerRemoval.delete(id);
        container.remove();
      }
    }
  };

  let nextId = 0;
  let reactHost: HTMLDivElement | undefined;
  let reactRoot: Root | undefined;
  let portalObserver: MutationObserver | undefined;
  const shadowObservers = new Map<ShadowRoot, MutationObserver>();
  let runtimeDisposed = false;

  const nextPortalId = (): PortalId => ++nextId as PortalId;

  // Observe each shadow boundary because document observers cannot see inside it.
  const handlePortalMutations = (records: MutationRecord[]): void => {
    const entries = registry.getSnapshot();
    if (!entries.length) return;
    // Only detached targets with unknown connection history need mutation ancestry checks.
    const connectedTargets = new Set<PortalTarget>();
    for (const { target, wasConnected } of entries) {
      if (wasConnected || target.isConnected) continue;
      const candidates: Node[] = [];
      let node = getTargetHostNode(target);
      while (true) {
        candidates.push(node);
        const root = node.getRootNode();
        if (root.nodeType !== 11 || !("host" in root)) break;
        node = (root as ShadowRoot).host;
      }
      for (const record of records) {
        if (
          Array.from(record.addedNodes).some((added) =>
            candidates.some((candidate) => added === candidate || added.contains(candidate)),
          )
        ) {
          connectedTargets.add(target);
          break;
        }
      }
    }
    for (const id of registry.pruneDisconnected(connectedTargets)) portalDisposers.get(id)?.();
    // Registry changes already synchronize observers through the subscription.
    // Recheck unchanged entries only when nodes moved between DOM boundaries.
    if (registry.getSnapshot() === entries && records.some((record) => record.removedNodes.length > 0 || record.addedNodes.length > 0)) {
      syncShadowObservers();
    }
  };

  const syncShadowObservers = (): void => {
    const roots = new Set<ShadowRoot>();
    for (const { target } of registry.getSnapshot()) {
      let node: Node = target;
      while (true) {
        const root = node.getRootNode();
        if (root.nodeType !== 11 || !("host" in root)) break;
        const shadow = root as ShadowRoot;
        roots.add(shadow);
        node = shadow.host;
      }
    }
    for (const [root, observer] of shadowObservers) {
      if (!roots.has(root)) {
        observer.disconnect();
        shadowObservers.delete(root);
      }
    }
    for (const root of roots) {
      if (shadowObservers.has(root)) continue;
      const observer = new host.MutationObserver(handlePortalMutations);
      observer.observe(root, { childList: true, subtree: true });
      shadowObservers.set(root, observer);
    }
  };

  const ensureReactHost = (): void => {
    if (runtimeDisposed) throw new Error("React bundle runtime already disposed");
    if (reactRoot) {
      if (reactHost && !reactHost.isConnected) {
        const parent = host.document.body || host.document.documentElement;
        if (!parent) throw new Error("Document root is not available");
        parent.append(reactHost);
        emitMountStage(host, release?.id ?? "runtime", "react.reattach", "Shared React host reattached");
      }
      return;
    }

    reactHost = host.document.createElement("div");
    reactHost.dataset.rodReactHost = "bundle";
    (host.document.body || host.document.documentElement).append(reactHost);

    portalObserver = new host.MutationObserver(handlePortalMutations);

    portalObserver.observe(host.document, { childList: true, subtree: true });
    emitMountStage(host, release?.id ?? "runtime", "react.host", "Shared React host attached");
    reactRoot = createRuntimeRoot(reactHost, {
      onUncaughtError: (error) => captureDiagnostic(error, "react.uncaught", release?.id ?? "runtime", host),
      onRecoverableError: (error) =>
        captureDiagnostic(error, "react.recoverable", release?.id ?? "runtime", host),
    });
    emitMountStage(host, release?.id ?? "runtime", "react.root", "Shared React root created");
    reactRoot.render(
      <PortalOutlet
        registry={registry}
        releaseRemoved={releaseRemoved}
        reportScriptError={(error, script) => captureDiagnostic(error, "react.uncaught", script, host)}
      />,
    );
  };

  const unsubscribeShadowObservers = registry.subscribe(syncShadowObservers);

  const disposeReactHost = (): void => {
    runtimeDisposed = true;
    unsubscribeShadowObservers();
    for (const observer of shadowObservers.values()) observer.disconnect();
    shadowObservers.clear();
    portalObserver?.disconnect();
    portalObserver = undefined;

    for (const dispose of [...portalDisposers.values()]) {
      dispose();
    }
    portalDisposers.clear();
    registry.clear();

    try {
      reactRoot?.unmount();
    } finally {
      releaseRemoved(new Set());
    }
    reactRoot = undefined;
    reactHost?.remove();
    reactHost = undefined;
  };

  const mountSharedReact = (component: ReactElement, container: HTMLElement): MountedReactHandle => {
    if (runtimeDisposed) throw new Error("React bundle runtime already disposed");

    // ReactDOM requires a browser-global window even when the runtime receives
    // an injected Window (for example happy-dom in unit tests). Keep the
    // container lifecycle valid in non-browser hosts without creating a fake
    // global window. Real userscript/browser execution always takes the normal
    // portal path below.
    if (typeof window === "undefined") {
      return {
        update() {},
        dispose() {},
      };
    }

    const id = nextPortalId();
    let disposed = false;

    const dispose = (): void => {
      if (disposed) return;
      disposed = true;
      portalDisposers.delete(id);
      registry.remove(id);
    };

    portalDisposers.set(id, dispose);

    // BUG FIX: Added `runtimeDisposed` check inside `update` and fixed initial mount behavior when `container` is initially disconnected.
    // Why:
    // 1. Calling `update()` after `runtime.dispose()` previously bypassed the top-level guard and threw inside `ensureReactHost()`, instead of being a safe no-op like `disposed`.
    // 2. If `mountSharedReact` was called with a detached container that is appended synchronously right after, skipping the initial `registry.add` prevented `PortalRegistry.pruneDisconnected` (which tracks `wasConnected: false -> true`) from ever adopting it once connected.
    let initialized = false;
    const update = (next: ReactElement): void => {
      if (disposed || runtimeDisposed) return;
      if (initialized && !container.isConnected) return;
      initialized = true;
      ensureReactHost();
      registry.add({ id, target: container, node: next, retainOnDetach: true });
    };

    try {
      update(component);
    } catch (error) {
      dispose();
      throw error;
    }
    return { update, dispose };
  };

  const runtime = createCoreRuntime(definitions, bridge, host, release, {
    mountSharedReact: (component, container) => mountSharedReact(component, container),

    installHelpers: () => {
      const installed: HelperKey[] = [];
      for (const name of Object.keys(helpers) as HelperKey[]) {
        if (name in host) continue;
        Object.defineProperty(host, name, {
          configurable: true,
          value: helpers[name],
          writable: false,
        });
        installed.push(name);
      }
      return installed;
    },

    removeHelpers: (installed) => {
      const hostRecord = host as unknown as Record<string, unknown>;
      for (const name of installed) {
        if (Object.prototype.hasOwnProperty.call(helpers, name)) {
          const helperKey = name as HelperKey;
          if (hostRecord[helperKey] === helpers[helperKey]) {
            delete hostRecord[helperKey];
          }
        }
      }
    },

    createSpecificContext: ({ definition, abort, onDispose, ensureUIRoot, getContext, ui }) => {
      onDispose(() => {
        const context = getContext();
        for (const entry of registry.getSnapshot()) {
          if (entry.context === context) {
            portalDisposers.get(entry.id)?.();
          }
        }
      });

      if (!ui) return {};

      return {
        ui: Object.freeze({
          get root() {
            return ui.root;
          },

          get host() {
            return ui.host;
          },

          mount: ui.mount,
          style: ui.style,
          pageStyle: ui.pageStyle,
          registerStyles: ui.registerStyles,

          mountReact(component: ReactElement, container?: PortalTarget) {
            if (abort.signal.aborted) throw new Error("ScriptContext already disposed");

            const owned = !container;
            const mountPoint: PortalTarget = container ?? host.document.createElement("div");
            if (owned) ensureUIRoot().append(mountPoint);

            const id = nextPortalId();
            let disposed = false;

            const dispose = (): void => {
              if (disposed) return;
              disposed = true;
              portalDisposers.delete(id);
              if (owned && !isShadowRoot(mountPoint)) {
                if (reactRoot && registry.getSnapshot().some((entry) => entry.id === id)) {
                  pendingContainerRemoval.set(id, mountPoint);
                } else {
                  mountPoint.remove();
                }
              }
              registry.remove(id);
            };

            portalDisposers.set(id, dispose);

            try {
              ensureReactHost();
              emitMountStage(
                host,
                definition.id,
                "react.portal",
                `Portal registered; connected=${mountPoint.isConnected}`,
              );
              const onCommit = () =>
                emitMountStage(
                  host,
                  definition.id,
                  "react.commit",
                  `Portal committed; connected=${mountPoint.isConnected}`,
                );
              registry.add({
                id,
                target: mountPoint,
                node: <MountProbe onCommit={onCommit}>{component}</MountProbe>,
                context: getContext(),
                retainOnDetach:
                  !owned && !isShadowRoot(mountPoint) && mountPoint.hasAttribute("data-broto-managed-mount"),
              });
              onDispose(dispose);
            } catch (error) {
              dispose();
              captureDiagnostic(error, REACT_MOUNT_SOURCE, definition.id, host);
              throw error;
            }

            return dispose;
          },
        }),
      };
    },
  });

  const disposeRuntime = runtime.dispose.bind(runtime);

  return {
    mountSharedReact,
    get ready() {
      return runtime.ready;
    },
    get active() {
      return runtime.active;
    },
    navigate: () => runtime.navigate(),
    dispose: async () => {
      try {
        await disposeRuntime();
      } finally {
        disposeReactHost();
      }
    },
  };
}
