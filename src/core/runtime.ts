import { ensureDockRegistry } from "@/runtime/dock-host.js";
import { createStyleRegistry } from "@/core/style-registry.js";
import { createUpdateChecker } from "@/core/update-checker.js";
import { QueryClient } from "@tanstack/query-core";
import { captureDiagnostic, observeNetworkDiagnostics } from "@/runtime/diagnostics.js";
import type { createGMBridge } from "@/runtime/gm-bridge.js";
import { createGMFeature } from "@/runtime/modular/features/gm.js";
import type { GMBridge } from "@/runtime/gm-bridge.js";
import { createEventBus } from "@/runtime/events/event-bus.js";
import { createSharedEvents } from "@/runtime/events/shared-events.js";
import { matches, readScriptRules } from "@/core/script-manager.js";
import { createHttpFeature } from "@/runtime/modular/features/http.js";
import type { createClipboardManager } from "@/runtime/clipboard-manager.js";
import { createClipboardFeature } from "@/runtime/modular/features/clipboard.js";
import type { DomEngine } from "@/runtime/dom-engine.js";
import { createDomFeature } from "@/runtime/modular/features/dom.js";
import { createMenuFeature } from "@/runtime/modular/features/menu.js";
import { createToasterFeature } from "@/runtime/modular/features/toaster.js";
import { createStorageFeature } from "@/runtime/modular/features/storage.js";
import { createUIFeature } from "@/runtime/modular/features/ui.js";
import { createRuntimeCleanupScope } from "@/core/disposal.js";
import { bindRuntimeCallback, createScriptRuntimeScope } from "@/core/runtime-scope.js";

declare const __ROD_FEATURE_MENU__: boolean;
declare const __ROD_FEATURE_TOASTER__: boolean;
declare const __ROD_FEATURE_CLIPBOARD__: boolean;
declare const __ROD_FEATURE_HTTP__: boolean;
declare const __ROD_FEATURE_DOM__: boolean;
declare const __ROD_FEATURE_GM__: boolean;
declare const __ROD_FEATURE_QUERY__: boolean;
declare const __ROD_FEATURE_UI__: boolean;
declare const __ROD_FEATURE_CSS__: boolean;

import { installCoreStyles, applyComponentStyle, clearComponentStyle } from "@/core/css.js";
import { setCssProperty, setCssProperties } from "@/core/css-properties.js";

export const STORAGE_NAMESPACE_PREFIX = "userscripts-cf/";
export const DB_NAMESPACE_SEGMENT = "/db/";
export const CLIPBOARD_ID = "rod-clipboard";
export const CLIPBOARD_TITLE = "📋 Clipboard";
export const CLIPBOARD_DESCRIPTION = "Histórico local. Selecione um item para copiar novamente.";
export const CLIPBOARD_SEARCH_NAME = "query";
export const CLIPBOARD_SEARCH_LABEL = "Buscar";
export const CLIPBOARD_SEARCH_PLACEHOLDER = "Buscar no histórico";
export const CLIPBOARD_ITEM_NAME = "item";
export const CLIPBOARD_ITEM_LABEL = "Itens recentes";
export const CLIPBOARD_ACTION_COPY = "copy";
export const CLIPBOARD_ACTION_COPY_LABEL = "Copiar";
export const CLIPBOARD_ACTION_READ = "read";
export const CLIPBOARD_ACTION_READ_LABEL = "Ler clipboard";
export const CLIPBOARD_ACTION_CLEAR = "clear";
export const CLIPBOARD_ACTION_CLEAR_LABEL = "Excluir item";
export const UPDATE_PREFIX = "rod-update-";
export const UPDATE_LABEL = "Atualizar";
export const DOCK_REGISTRY_EVENT = "rod-dock:registry";
export const SCRIPT_MANAGER_CHANGE_EVENT = "rod-script-manager:change";
export const SOURCE_MANUAL = "manual";
export const SOURCE_STATE_SUBSCRIBER = "state.subscriber";
export const SOURCE_MODULE_INIT = "module.init";
export const LOG_TAG_EVENTS = "[Userscripts CF events]";
export const LOG_TAG_SUBSCRIBER = "[Userscripts CF subscriber]";
export const LOG_TAG_CLEANUP = "[Userscripts CF cleanup]";
export const LOG_TAG_SCRIPT_PREFIX = "[Userscripts CF: ";
export const DOM_EVENT_PREFIX = "dom.event:";
export const EVENT_PREFIX = "event:";
export const HISTORY_PUSH_STATE = "pushState";
export const HISTORY_REPLACE_STATE = "replaceState";
export const DATASET_UI_ATTR = "userscriptsCfUi";
export const DEFAULT_DATABASE_NAME = "default";
export const CLIPBOARD_HISTORY_LIMIT = 30;
export const CLIPBOARD_SNIPPET_LENGTH = 90;
export const QUERY_RETRY_COUNT = 1;
export const QUERY_GC_TIME = 300_000;
export const Z_INDEX_MAX = "2147483647";

// !!! LEGACY COMPATIBILITY: REMOVE DIRECT MODULE.INIT CONTRACT ONLY AFTER ALL USERSCRIPTS MIGRATE TO BROTO SDK AND BUILD ADAPTER IS REPLACED !!!
export interface ScriptDefinition {
  readonly id: string;
  readonly name?: string;
  readonly match?: string | ReadonlyArray<string>;
  readonly matches?: ReadonlyArray<string>;
  readonly includes?: ReadonlyArray<string>;
  readonly exclude?: ReadonlyArray<string>;
  readonly excludeMatches?: ReadonlyArray<string>;
  readonly excludes?: ReadonlyArray<string>;
  readonly module: {
    readonly init: (ctx: ScriptContext) => void | (() => void) | Promise<void | (() => void)>;
  };
}

export type ScriptContext = Record<string, unknown> & {
  readonly id: string;
  readonly signal: AbortSignal;
  readonly services: Record<string, unknown>;
  readonly events?: ReturnType<typeof createEventBus> & {
    readonly shared: ReturnType<typeof createSharedEvents>;
    readonly dom: DomEventsEngine;
  };
  readonly http: ReturnType<typeof createHttpFeature>["http"];
  readonly gm: ReturnType<typeof createGMFeature> | undefined;
  readonly dispose: () => Promise<void>;
  readonly storage: {
    readonly local: {
      getItem(key: string): Promise<string | null>;
      setItem(key: string, value: unknown): Promise<void>;
      removeItem(key: string): Promise<void>;
    };
    get(key: string, fallback?: unknown): Promise<unknown>;
    set(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<void>;
  };
  readonly dom: ReturnType<typeof createDomFeature>;
  readonly ui?: RuntimeUIBase & {
    mountReact(component: import("react").ReactElement, container?: Element | ShadowRoot): () => void;
  };
  readonly dock: { register(actions: ReadonlyArray<DockAction>): void };
  readonly observe: (
    target: Node,
    callback: MutationCallback,
    options: MutationObserverInit,
  ) => MutationObserver;
  readonly pageStyle: (cssContent: string) => HTMLStyleElement;
  readonly interval: (callback: () => void, milliseconds: number) => number;
  readonly listen: (
    target: EventTarget,
    event: string,
    callback: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean,
  ) => void;
  readonly menu: ReturnType<typeof createMenuFeature> | undefined;
  readonly toaster: ReturnType<typeof createToasterFeature> | undefined;
  readonly onDispose: (cleanup: () => void | Promise<void>) => void;
};

export interface DockAction {
  readonly id: string;
  readonly label: string;
  readonly run: () => void | Promise<void>;
}

export interface DomEventsEngine {
  add(
    target: EventTarget | null,
    type: string,
    callback: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void;
  remove(
    target: EventTarget | null,
    type: string,
    callback: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ): void;
  dispose(): void;
}

export type RuntimeUIBase = {
  readonly root: ShadowRoot;
  readonly host: HTMLDivElement;
  mount(node: Node): Node;
  style(css: string): HTMLStyleElement;
  pageStyle(css: string, options?: { id?: string }): HTMLStyleElement;
  registerStyles(...styles: import("@/runtime/react-ui/shadow-styles.js").ShadowStyle[]): () => void;
};

export interface RuntimeAPI {
  readonly ready: Promise<void>;
  navigate: () => Promise<void>;
  readonly active: ReadonlyArray<string>;
  dispose: () => Promise<void>;
}

export function initializeRodFeatures(
  host: Window & typeof globalThis,
  mountSharedReact?: Parameters<typeof createToasterFeature>[0],
) {
  return {
    menu:
      (typeof __ROD_FEATURE_MENU__ === "undefined" || __ROD_FEATURE_MENU__) && mountSharedReact
        ? createMenuFeature({ mountSharedReact })
        : undefined,
    toaster:
      (typeof __ROD_FEATURE_TOASTER__ === "undefined" || __ROD_FEATURE_TOASTER__) && mountSharedReact
        ? createToasterFeature(mountSharedReact, { ownerDocument: host.document })
        : undefined,
    get storage() {
      return createStorageFeature(host);
    },
  };
}

function showLightweightUpdateNotice(
  host: Window & typeof globalThis,
  update: {
    readonly id: string;
    readonly name: string;
    readonly installedVersion: string;
    readonly latestVersion: string;
    readonly downloadURL: string;
  },
  onDismiss: () => void,
): () => void {
  const document = host.document;
  const id = `${UPDATE_PREFIX}notice-${update.id}`;
  document.getElementById(id)?.remove();

  const notice = document.createElement("aside");
  notice.id = id;
  notice.setAttribute("role", "status");
  notice.style.cssText =
    "all:initial;position:fixed;right:12px;bottom:12px;z-index:2147483647;" +
    "display:grid;grid-template-columns:1fr auto;gap:8px 12px;max-width:min(360px,calc(100vw - 24px));" +
    "box-sizing:border-box;padding:12px 14px;border:1px solid rgba(255,255,255,.14);" +
    "border-radius:12px;background:#18181b;color:#fafafa;box-shadow:0 12px 36px rgba(0,0,0,.35);" +
    "font:13px/1.4 system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif";

  const copy = document.createElement("div");
  copy.style.cssText = "all:initial;display:grid;gap:2px;color:inherit;font:inherit";

  const title = document.createElement("strong");
  title.style.cssText = "all:initial;color:inherit;font:600 13px/1.4 system-ui,-apple-system,sans-serif";
  title.textContent = `Atualização disponível · ${update.name}`;

  const version = document.createElement("span");
  version.style.cssText = "all:initial;color:#a1a1aa;font:12px/1.4 system-ui,-apple-system,sans-serif";
  version.textContent = `${update.installedVersion} → ${update.latestVersion}`;
  copy.append(title, version);

  const close = document.createElement("button");
  close.type = "button";
  close.setAttribute("aria-label", "Dispensar atualização");
  close.textContent = "×";
  close.style.cssText =
    "all:initial;align-self:start;cursor:pointer;color:#a1a1aa;font:20px/1 system-ui,-apple-system,sans-serif";

  const action = document.createElement("a");
  action.href = update.downloadURL;
  action.target = "_blank";
  action.rel = "noopener noreferrer";
  action.textContent = UPDATE_LABEL;
  action.style.cssText =
    "all:initial;grid-column:1/-1;cursor:pointer;display:inline-flex;justify-content:center;" +
    "padding:7px 10px;border-radius:8px;background:#fafafa;color:#18181b;" +
    "font:600 12px/1.2 system-ui,-apple-system,sans-serif;text-decoration:none";

  const dispose = () => notice.remove();
  close.addEventListener(
    "click",
    () => {
      onDismiss();
      dispose();
    },
    { once: true },
  );

  notice.append(copy, close, action);
  (document.body || document.documentElement).append(notice);
  return dispose;
}

export function setupUpdateChecker(
  release: { readonly id: string; readonly version: string; readonly manifestURL: string },
  host: Window & typeof globalThis,
  rod: ReturnType<typeof initializeRodFeatures>,
  updaterInstanceRef: { current: ReturnType<typeof createUpdateChecker> | null },
) {
  let disposeLightweightNotice: (() => void) | undefined;
  const checker = createUpdateChecker({
    id: release.id,
    installedVersion: release.version,
    manifestURL: release.manifestURL,
    host,
    get storage() {
      try {
        return host.localStorage;
      } catch {
        return undefined;
      }
    },
    notify(update) {
      if (rod.toaster) {
        rod.toaster.warning({
          id: `${UPDATE_PREFIX}${update.id}-${update.latestVersion}`,
          title: `Atualização disponível · ${update.name}`,
          description: `${update.installedVersion} → ${update.latestVersion}`,
          duration: 0,
          closeButton: true,
          actions: [
            {
              label: UPDATE_LABEL,
              handle: () => {
                host.open(update.downloadURL, "_blank", "noopener,noreferrer");
              },
            },
          ],
          onDismiss: () => updaterInstanceRef.current?.dismiss(update.latestVersion),
        });
        return;
      }

      disposeLightweightNotice?.();
      disposeLightweightNotice = showLightweightUpdateNotice(host, update, () => {
        updaterInstanceRef.current?.dismiss(update.latestVersion);
      });
    },
  });

  return {
    ...checker,
    stop() {
      checker.stop();
      disposeLightweightNotice?.();
      disposeLightweightNotice = undefined;
    },
  };
}

export function createDomEventsEngine(
  definitionId: string,
  host: Window & typeof globalThis,
): DomEventsEngine {
  const domListeners = new Map<
    EventTarget,
    Map<
      string,
      Map<
        EventListenerOrEventListenerObject,
        Map<boolean, { readonly listener: EventListener; readonly options: unknown }>
      >
    >
  >();

  const captureOf = (options?: boolean | AddEventListenerOptions) =>
    typeof options === "boolean" ? options : !!(options as AddEventListenerOptions)?.capture;

  const engine: DomEventsEngine = Object.freeze({
    add(target, type, callback, options) {
      if (!target || typeof target.addEventListener !== "function")
        throw new TypeError("Expected EventTarget");
      let types = domListeners.get(target);
      if (!types) domListeners.set(target, (types = new Map()));
      let handlers = types.get(type);
      if (!handlers) types.set(type, (handlers = new Map()));
      let captures = handlers.get(callback);
      if (!captures) handlers.set(callback, (captures = new Map()));

      const capture = captureOf(options);
      if (captures.has(capture)) return;

      const once =
        typeof options === "object" && options !== null && (options as AddEventListenerOptions)?.once;
      const listener: EventListener = function (this: EventTarget, event: Event) {
        if (once) engine.remove(target, type, callback, options);
        try {
          const result: unknown =
            typeof callback === "function" ? callback.call(this, event) : callback.handleEvent(event);
          if (result && typeof (result as Promise<unknown>).then === "function") {
            void Promise.resolve(result).catch((error: unknown) => {
              captureDiagnostic(error, `${DOM_EVENT_PREFIX}${type}`, definitionId, host);
              console.error(`${LOG_TAG_SCRIPT_PREFIX}${definitionId}]`, error);
            });
          }
        } catch (error: unknown) {
          captureDiagnostic(error, `${DOM_EVENT_PREFIX}${type}`, definitionId, host);
          throw error;
        }
      };

      target.addEventListener(type, listener, options);
      captures.set(capture, { listener, options });
    },
    remove(target, type, callback, options) {
      if (!target) return;
      const capture = captureOf(options);
      const handlers = domListeners.get(target)?.get(type);
      const captures = handlers?.get(callback);
      const record = captures?.get(capture);
      target.removeEventListener(type, record?.listener ?? callback, options);
      captures?.delete(capture);
      if (captures && !captures.size) handlers.delete(callback);
    },
    dispose() {
      for (const [target, types] of domListeners)
        for (const [type, handlers] of types)
          for (const [, captures] of handlers)
            for (const [capture, record] of captures)
              target.removeEventListener(type, record.listener, capture);
      domListeners.clear();
    },
  });
  return engine;
}

export function createCoreRuntime(
  definitions: ReadonlyArray<ScriptDefinition>,
  bridge: {
    readonly call: (method: string, payload: unknown) => Promise<unknown>;
    readonly dispose?: () => void;
  },
  host: Window & typeof globalThis = window,
  release?: { readonly id: string; readonly version: string; readonly manifestURL: string },
  options?: {
    mountSharedReact?: Parameters<typeof createToasterFeature>[0];
    installHelpers?: () => Array<string>;
    removeHelpers?: (installedHelpers: Array<string>) => void;
    createSpecificContext: (params: {
      readonly definition: ScriptDefinition;
      readonly abort: AbortController;
      readonly getContext: () => ScriptContext;
      readonly onDispose: (cb: () => void | Promise<void>) => void;
      readonly ensureUIRoot: () => ShadowRoot;
      readonly addStyle: (css: string, target: ParentNode) => HTMLStyleElement;
      readonly storage: unknown;
      readonly db: (name?: string, options?: Record<string, unknown>) => unknown;
      readonly clipboard: unknown;
      readonly openClipboardMenu: () => void;
      readonly dom: unknown;
      readonly network: unknown;
      readonly rod: ReturnType<typeof initializeRodFeatures>;
      readonly queryService: unknown;
      readonly ui: RuntimeUIBase | undefined;
      readonly updaterInstance: ReturnType<typeof createUpdateChecker> | null;
      readonly host: Window & typeof globalThis;
      readonly desiredURL: string;
      readonly stateValues: Map<string, unknown>;
      readonly listeners: Map<string, Set<(value: unknown) => void>>;
      readonly publish: (id: string, value: unknown) => void;
    }) => Record<string, unknown>;
  },
) {
  // Runtime-wide passive recorder: captures failed page requests once even
  // when no individual userscript opts into diagnostics.
  const stopNetworkDiagnostics = observeNetworkDiagnostics(
    host,
    undefined,
    definitions.map((definition) => definition.id),
  );
  ensureDockRegistry(host.document);
  const rod = initializeRodFeatures(host, options?.mountSharedReact);
  const updaterInstanceRef = { current: null as ReturnType<typeof createUpdateChecker> | null };

  updaterInstanceRef.current = release ? setupUpdateChecker(release, host, rod, updaterInstanceRef) : null;
  updaterInstanceRef.current?.start();

  const installedHelpers = options?.installHelpers ? options.installHelpers() : [];

  const stores = new Map<string, ReturnType<typeof rod.storage.create>>();
  let queryClient: QueryClient | undefined;

  // Query is an optional runtime capability. Keeping the entire QueryClient
  // construction behind a compile-time feature flag lets Rolldown remove
  // @tanstack/query-core from userscripts that never touch ctx.query.
  const queryService =
    typeof __ROD_FEATURE_QUERY__ === "undefined" || __ROD_FEATURE_QUERY__
      ? (() => {
          const getQueryClient = () =>
            (queryClient ??= new QueryClient({
              defaultOptions: { queries: { retry: QUERY_RETRY_COUNT, gcTime: QUERY_GC_TIME } },
            }));

          return Object.freeze({
            get client() {
              return getQueryClient();
            },
            createAsyncOptions(
              createLoader: () => (
                query: string,
                context: { readonly signal?: AbortSignal },
              ) => Promise<unknown> | unknown,
              query: string,
              options: Record<string, unknown> = {},
            ) {
              const queryKey = Array.isArray(options.queryKey)
                ? options.queryKey
                : [options.queryKey ?? "async"];
              return {
                ...options,
                queryKey: [...queryKey, query],
                queryFn: ({ signal }: { readonly signal?: AbortSignal } = {}) =>
                  createLoader()(query, { signal }),
              };
            },
          });
        })()
      : undefined;

  const clipboard =
    typeof __ROD_FEATURE_CLIPBOARD__ === "undefined" || __ROD_FEATURE_CLIPBOARD__
      ? createClipboardFeature(host)
      : null;

  if (clipboard) (host as unknown as Record<string, unknown>).__RodClipboard = clipboard;

  function openClipboardMenu(): void {
    if (!clipboard) return;
    const entries = clipboard.list().slice(0, CLIPBOARD_HISTORY_LIMIT);
    rod.menu?.open({
      id: "rod-clipboard-history",
      title: CLIPBOARD_TITLE,
      presentation: "bottom-sheet",
      size: "lg",
      description: CLIPBOARD_DESCRIPTION,
      fields: [
        {
          type: "search",
          name: CLIPBOARD_SEARCH_NAME,
          label: CLIPBOARD_SEARCH_LABEL,
          placeholder: CLIPBOARD_SEARCH_PLACEHOLDER,
        },
        {
          type: "select",
          name: CLIPBOARD_ITEM_NAME,
          label: CLIPBOARD_ITEM_LABEL,
          searchable: true,
          options: entries.map((item: { readonly id: string; readonly text: string }) => ({
            value: item.id,
            label: item.text.slice(0, CLIPBOARD_SNIPPET_LENGTH),
          })),
        },
      ],
      actions: [
        {
          id: CLIPBOARD_ACTION_COPY,
          label: CLIPBOARD_ACTION_COPY_LABEL,
          handler: async (ctx: { readonly values: { readonly item?: unknown } }) => {
            const item = ctx.values.item;
            if (typeof item !== "string") return false;
            return clipboard.copy(item);
          },
        },
        { id: CLIPBOARD_ACTION_READ, label: CLIPBOARD_ACTION_READ_LABEL, handler: () => clipboard.read() },
        {
          id: CLIPBOARD_ACTION_CLEAR,
          label: CLIPBOARD_ACTION_CLEAR_LABEL,
          variant: "danger",
          handler: (ctx: { readonly values: { readonly item?: unknown } }) => {
            const item = ctx.values.item;
            if (typeof item !== "string") return;
            return clipboard.remove(item);
          },
        },
      ],
    });
  }

  const clipboardModule = {
    id: CLIPBOARD_ID,
    name: "Clipboard",
    actions: [
      { id: "open", label: "📋 Histórico", run: openClipboardMenu },
      { id: "read", label: CLIPBOARD_ACTION_READ_LABEL, run: () => clipboard?.read() },
    ],
  };

  if (clipboard) {
    host.document.dispatchEvent(
      new host.CustomEvent(DOCK_REGISTRY_EVENT, { detail: { type: "register", module: clipboardModule } }),
    );
  }

  const clipboardKeydown = (event: KeyboardEvent): void => {
    if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "v") {
      event.preventDefault();
      openClipboardMenu();
    }
  };

  if (clipboard) host.document.addEventListener("keydown", clipboardKeydown as EventListener, true);

  const rules = () => readScriptRules(host.localStorage);
  const scriptPreference = (definition: ScriptDefinition) => rules()[definition.id] ?? {};
  const permitted = (definition: ScriptDefinition, url: string) =>
    matches(
      {
        ...definition,
        name: definition.name ?? definition.id,
        matches: definition.matches ? [...definition.matches] : undefined,
        includes: definition.includes ? [...definition.includes] : undefined,
        exclude: definition.exclude ? [...definition.exclude] : undefined,
        excludeMatches: definition.excludeMatches ? [...definition.excludeMatches] : undefined,
        excludes: definition.excludes ? [...definition.excludes] : undefined,
      },
      url,
      scriptPreference(definition),
    );

  const onRulesChange = () => {
    void navigate();
  };

  host.addEventListener("storage", onRulesChange);
  host.document.addEventListener("rod-script-manager:change", onRulesChange);

  const active = new Map<
    string,
    {
      readonly definition: ScriptDefinition;
      readonly context: Record<string, unknown> & { readonly dispose: () => Promise<void> };
    }
  >();
  const stateValues = new Map<string, unknown>();
  const listeners = new Map<string, Set<(value: unknown) => void>>();
  const failures = new Map<string, string>();

  let desiredURL = host.location.href;
  let scheduled: Promise<void> | null = null;
  let closed = false;

  function publish(id: string, value: unknown): void {
    stateValues.set(id, value);
    const scriptListeners = listeners.get(id);
    if (!scriptListeners) return;

    for (const callback of scriptListeners) {
      try {
        callback(value);
      } catch (error: unknown) {
        captureDiagnostic(error, SOURCE_STATE_SUBSCRIBER, id, host);
        console.error(LOG_TAG_SUBSCRIBER, error);
      }
    }
  }

  function createContext(definition: ScriptDefinition) {
    const abort = new host.AbortController();
    const cleanupScope = createRuntimeCleanupScope((error) => {
      console.error(LOG_TAG_CLEANUP, error);
      captureDiagnostic(error, LOG_TAG_CLEANUP, definition.id, host);
    });
    const onDispose = cleanupScope.add;

    let styleRegistry: ReturnType<typeof createStyleRegistry> | undefined;

    function configureStyles(name: string) {
      if (abort.signal.aborted) {
        throw new Error("ScriptContext already disposed");
      }

      const normalized = name.trim();

      if (!normalized || !/^[a-zA-Z0-9_-]+$/.test(normalized)) {
        throw new Error("Invalid userscript style name");
      }

      if (styleRegistry) {
        throw new Error("Style registry already configured");
      }

      styleRegistry = createStyleRegistry(host.document, normalized);

      onDispose(() => styleRegistry?.dispose());
    }

    let uiHost: HTMLDivElement | undefined;
    let uiRoot: ShadowRoot | undefined;

    function ensureUIRoot(): ShadowRoot {
      if (abort.signal.aborted) throw new Error("ScriptContext already disposed");
      if (uiRoot?.isConnected) return uiRoot;
      const parent = host.document.body || host.document.documentElement;
      if (!parent) throw new Error("Document root is not available");

      // Reattach the owned host instead of discarding its shadow tree and portals.
      if (uiHost && uiRoot) {
        parent.append(uiHost);
        reportLifecycle(definition.id, "ui.reattach", "Existing shadow host reattached");
        return uiRoot;
      }

      uiHost = host.document.createElement("div");
      uiHost.dataset[DATASET_UI_ATTR] = definition.id;

      setCssProperties(
        uiHost,
        {
          all: "initial",
          position: "fixed",
          inset: "0",
          width: "0",
          height: "0",
          zIndex: Z_INDEX_MAX,
          pointerEvents: "none",
          visibility: "visible",
        },
        { important: true },
      );

      uiRoot = uiHost.attachShadow({ mode: "open" });
      parent.append(uiHost);
      reportLifecycle(definition.id, "ui.shadow", "Shadow root attached; connected=" + uiRoot.isConnected);

      onDispose(() => {
        uiHost?.remove();
        uiHost = undefined;
        uiRoot = undefined;
      });
      return uiRoot;
    }

    function addStyle(cssContent: string, target: ParentNode): HTMLStyleElement {
      if (abort.signal.aborted) throw new Error("ScriptContext already disposed");

      if (styleRegistry) {
        return styleRegistry.add(cssContent, target);
      }
      const node = host.document.createElement("style");
      node.textContent = String(cssContent);
      target.append(node);
      onDispose(() => node.remove());
      return node;
    }

    const uiFeature =
      typeof __ROD_FEATURE_UI__ === "undefined" || __ROD_FEATURE_UI__ ? createUIFeature() : undefined;
    const ui: RuntimeUIBase | undefined = uiFeature
      ? Object.freeze({
          get root() {
            return ensureUIRoot();
          },
          get host() {
            return ensureUIRoot().host as HTMLDivElement;
          },
          mount(node: Node) {
            ensureUIRoot().append(node);
            return node;
          },
          style(css: string) {
            return addStyle(css, ensureUIRoot());
          },
          pageStyle(css: string, options?: { id?: string }) {
            const target = host.document.head || host.document.documentElement;
            const id = options?.id;

            if (styleRegistry) {
              return styleRegistry.add(css, target, id);
            }

            const existing = id ? host.document.getElementById(id) : null;
            if (existing instanceof host.HTMLStyleElement) {
              existing.textContent = String(css);
              return existing;
            }
            const node = addStyle(css, target);
            if (id) node.id = id;
            return node;
          },
          registerStyles(...styles: import("@/runtime/react-ui/shadow-styles.js").ShadowStyle[]) {
            const dispose = uiFeature.registerShadowStyles(ensureUIRoot(), styles);
            onDispose(dispose);
            return dispose;
          },
        })
      : undefined;

    function getStore() {
      let store = stores.get(definition.id);
      if (!store) {
        store = rod.storage.create({
          namespace: `${STORAGE_NAMESPACE_PREFIX}${definition.id}`,
          backend: "auto",
        });
        stores.set(definition.id, store);
      }
      return store;
    }

    const databases = new Map<string, unknown>();
    function db(name: string = DEFAULT_DATABASE_NAME, options: Record<string, unknown> = {}) {
      if (abort.signal.aborted) throw new Error("ScriptContext already disposed");
      if (typeof name !== "string" || !name.trim() || name.includes("..")) {
        throw new TypeError("Database name must be a non-empty namespace segment");
      }
      if (databases.has(name)) return databases.get(name);

      const instance = rod.storage.create({
        ...options,
        namespace: `${STORAGE_NAMESPACE_PREFIX}${definition.id}${DB_NAMESPACE_SEGMENT}${name}`,
        backend: { preferred: "indexeddb", fallbacks: [] },
      });

      databases.set(name, instance);
      onDispose(() => (instance as { readonly close?: () => void })?.close?.());
      return instance;
    }

    // Compatibility layer for explicit async migration of legacy localStorage.
    // Native localStorage remains the source of truth when available; the
    // namespaced store is a fallback and receives imported values on reads.
    const localStorageCompat = Object.freeze({
      async getItem(key: string): Promise<string | null> {
        let nativeValue: string | null = null;
        try {
          nativeValue = host.localStorage.getItem(key);
        } catch {
          // Private browsing and denied storage access use the async backend.
        }
        if (nativeValue !== null) {
          await getStore().set("local:" + key, nativeValue);
          return nativeValue;
        }
        const stored = await getStore().get("local:" + key);
        return typeof stored === "string" ? stored : null;
      },
      async setItem(key: string, value: unknown): Promise<void> {
        const stringValue = String(value);
        await getStore().set("local:" + key, stringValue);
        try {
          host.localStorage.setItem(key, stringValue);
        } catch {
          // The namespaced backend already contains the new value.
        }
      },
      async removeItem(key: string): Promise<void> {
        await getStore().delete("local:" + key);
        try {
          host.localStorage.removeItem(key);
        } catch {
          // Removal from the async backend is already complete.
        }
      },
    });

    const storage = Object.freeze({
      local: localStorageCompat,
      async get(key: string, fallback?: unknown): Promise<unknown> {
        const value = await getStore().get(key);
        if (value !== undefined) return value;
        const legacy = await bridge.call("get", { id: definition.id, key, fallback: undefined });
        if (legacy !== undefined) {
          await getStore().set(key, legacy);
          return legacy;
        }
        return fallback;
      },
      async set(key: string, value: unknown): Promise<void> {
        await getStore().set(key, value);
        await bridge.call("set", { id: definition.id, key, value });
      },
      async delete(key: string): Promise<void> {
        await getStore().delete(key);
        await bridge.call("delete", { id: definition.id, key });
      },
    });

    const network =
      typeof __ROD_FEATURE_HTTP__ === "undefined" || __ROD_FEATURE_HTTP__
        ? createHttpFeature(host, abort.signal, storage, definition.id)
        : null;

    if (network) onDispose(() => network.dispose());

    const dom =
      typeof __ROD_FEATURE_DOM__ === "undefined" || __ROD_FEATURE_DOM__
        ? createDomFeature(host, abort.signal, definition.id)
        : (undefined as unknown as ReturnType<typeof createDomFeature>);

    if (dom) onDispose(() => dom.dispose());

    let events:
      | (ReturnType<typeof createEventBus> & {
          readonly shared: ReturnType<typeof createSharedEvents>;
          readonly dom: DomEventsEngine;
        })
      | undefined;

    function getEvents() {
      if (events) return events;

      const local = createEventBus({
        namespace: definition.id,
        onDiagnostic: () =>
          captureDiagnostic(
            new Error("Duplicate runtime event listener"),
            LOG_TAG_EVENTS,
            definition.id,
            host,
          ),
      });
      const shared = createSharedEvents({ host });
      const dom = createDomEventsEngine(definition.id, host);
      const disposeEvents = () => {
        local.dispose();
        shared.dispose();
        dom.dispose();
      };
      abort.signal.addEventListener("abort", disposeEvents, { once: true });

      events = Object.freeze(
        Object.defineProperties(
          {
            on: local.on,
            once: local.once,
            off: local.off,
            emit: local.emit,
            waitFor: local.waitFor,
            dispose: local.dispose,
            shared,
            dom,
          },
          {
            size: {
              enumerable: true,
              get: () => local.size,
            },
          },
        ),
      ) as ReturnType<typeof createEventBus> & {
        readonly shared: ReturnType<typeof createSharedEvents>;
        readonly dom: DomEventsEngine;
      };

      onDispose(() => {
        abort.signal.removeEventListener("abort", disposeEvents);
        disposeEvents();
        events = undefined;
      });

      return events;
    }

    let resolvedContext: ScriptContext;
    const getContext = () => resolvedContext;
    const specificContext = options?.createSpecificContext
      ? options.createSpecificContext({
          definition,
          abort,
          onDispose,
          getContext,
          ensureUIRoot,
          addStyle,
          storage,
          db,
          clipboard,
          openClipboardMenu,
          dom,
          network,
          rod,
          queryService,
          ui,
          updaterInstance: updaterInstanceRef.current,
          host,
          desiredURL,
          stateValues,
          listeners,
          publish,
        })
      : {};

    const instanceMenu =
      (typeof __ROD_FEATURE_MENU__ === "undefined" || __ROD_FEATURE_MENU__) && options?.mountSharedReact
        ? createMenuFeature({
            container: ensureUIRoot,
            onDispose,
            mountSharedReact: options.mountSharedReact,
          })
        : undefined;

    const baseContext = {
      id: definition.id,
      services: {},
      diagnostics: Object.freeze({
        capture: (error: unknown, source = SOURCE_MANUAL) =>
          captureDiagnostic(error, source, definition.id, host),
        observeNetwork: () => {
          const stop = observeNetworkDiagnostics(host, abort.signal, definition.id);
          onDispose(stop);
          return stop;
        },
      }),
      query: queryService,
      http: network?.http,
      interceptRequest: network?.interceptRequest ?? (() => {}),
      interceptResponse: network?.interceptResponse ?? (() => {}),
      gm:
        typeof __ROD_FEATURE_GM__ === "undefined" || __ROD_FEATURE_GM__
          ? createGMFeature(host, definition.id)
          : undefined,
      clipboard: clipboard && Object.freeze({ ...clipboard, open: openClipboardMenu }),
      dom,
      db,
      signal: abort.signal,
      get events() {
        return getEvents();
      },
      storage,
      ui,
      menu: typeof __ROD_FEATURE_MENU__ === "undefined" || __ROD_FEATURE_MENU__ ? instanceMenu : undefined,
      dock: Object.freeze({
        register(actions: ReadonlyArray<DockAction>) {
          const module = {
            id: definition.id,
            name: definition.name,
            actions: actions.map((action) => ({
              id: action.id,
              label: action.label,
              run: action.run,
            })),
          };
          host.document.dispatchEvent(
            new host.CustomEvent(DOCK_REGISTRY_EVENT, {
              detail: { type: "register", module },
            }),
          );
          onDispose(() => {
            host.document.dispatchEvent(
              new host.CustomEvent(DOCK_REGISTRY_EVENT, {
                detail: { type: "unregister", id: definition.id, module },
              }),
            );
          });
        },
      }),
      updates: updaterInstanceRef.current,
      toast: rod.toaster,
      toaster: rod.toaster,
      get url() {
        return new URL(desiredURL);
      },
      state: Object.freeze({
        get: () => stateValues.get(definition.id),
        set: (value: unknown) => publish(definition.id, value),
        subscribe(callback: (value: unknown) => void) {
          let set = listeners.get(definition.id);
          if (!set) {
            set = new Set();
            listeners.set(definition.id, set);
          }
          set.add(callback);
          const off = () => {
            set!.delete(callback);
          };
          onDispose(off);
          return off;
        },
      }),
      onDispose,
      observe(target: Node, callback: MutationCallback, options: MutationObserverInit) {
        if (abort.signal.aborted) throw new Error("ScriptContext already disposed");
        const observer = new host.MutationObserver(callback);
        observer.observe(target, options);
        onDispose(() => observer.disconnect());
        return observer;
      },
      interval(callback: () => void, milliseconds: number) {
        if (abort.signal.aborted) throw new Error("ScriptContext already disposed");
        const timer = host.setInterval(bindRuntimeCallback(callback, getContext()), milliseconds);
        onDispose(() => host.clearInterval(timer));
        return timer;
      },
      listen(
        target: EventTarget,
        event: string,
        callback: EventListenerOrEventListenerObject,
        options: AddEventListenerOptions | boolean = {},
      ) {
        if (abort.signal.aborted) throw new Error("ScriptContext already disposed");
        const invoke = bindRuntimeCallback(function (this: EventTarget, value: Event) {
          try {
            const result: unknown =
              typeof callback === "function" ? callback.call(this, value) : callback.handleEvent(value);
            if (result && typeof (result as Promise<unknown>).then === "function") {
              void Promise.resolve(result).catch((error: unknown) => {
                captureDiagnostic(error, `${EVENT_PREFIX}${event}`, definition.id, host);
                console.error(`${LOG_TAG_SCRIPT_PREFIX}${definition.id}]`, error);
              });
            }
          } catch (error: unknown) {
            captureDiagnostic(error, `${EVENT_PREFIX}${event}`, definition.id, host);
            throw error;
          }
        }, getContext());
        const wrapped: EventListener = function (this: EventTarget, value: Event) {
          return invoke.call(this, value);
        };
        // Explicit cleanup avoids AbortSignal listener quirks in embedded DOMs and
        // preserves boolean capture options on Safari/Tampermonkey.
        const listenerOptions = typeof options === "boolean" ? options : { ...options };
        target.addEventListener(event, wrapped, listenerOptions);
        onDispose(() => target.removeEventListener(event, wrapped, listenerOptions));
      },
      configureStyles,

      styleIn(target: ParentNode, cssContent: string, key?: string) {
        if (styleRegistry) {
          return styleRegistry.add(cssContent, target, key);
        }

        return addStyle(cssContent, target);
      },

      style(cssContent: string) {
        return addStyle(cssContent, ensureUIRoot());
      },
      pageStyle(cssContent: string, options?: { id?: string }) {
        const id = options?.id;

        if (styleRegistry) {
          return styleRegistry.add(cssContent, host.document.head || host.document.documentElement, id);
        }
        const existing = id ? host.document.getElementById(id) : null;
        if (existing instanceof host.HTMLStyleElement) {
          existing.textContent = String(cssContent);
          return existing;
        }
        const node = addStyle(cssContent, host.document.head || host.document.documentElement);
        if (id) node.id = id;
        return node;
      },
      css:
        typeof __ROD_FEATURE_CSS__ === "undefined" || __ROD_FEATURE_CSS__
          ? Object.freeze({
              installCoreStyles,
              applyComponentStyle,
              clearComponentStyle,
              setCssProperty,
              setCssProperties,
            })
          : undefined,
      async dispose() {
        const trace = (stage: string) => {
          if ((host as unknown as { __ROD_RUNTIME_TRACE__?: boolean }).__ROD_RUNTIME_TRACE__)
            console.info("[runtime lifecycle]", definition.id, stage);
        };
        trace("abort:start");
        if (!abort.signal.aborted) abort.abort();
        trace("abort:done");
        await cleanupScope.dispose();
        trace("cleanup:done");
        listeners.delete(definition.id);
        stateValues.delete(definition.id);
        trace("dispose:done");
      },
    };

    // The selected runtime layer completes framework-specific capabilities
    // (for example ui.mountReact) before script initialization. Keep the core
    // object framework-free while preserving the public ScriptContext contract.
    resolvedContext = Object.assign(baseContext, specificContext) as unknown as ScriptContext;
    return resolvedContext;
  }

  function reportLifecycle(script: string, source: string, message: string, durationMs?: number): void {
    try {
      host.document.dispatchEvent(
        new host.CustomEvent("rod-diagnostics:event", {
          detail: {
            version: 1,
            kind: "lifecycle",
            script,
            source,
            message,
            durationMs,
            time: new Date().toISOString(),
            url: host.location.origin + host.location.pathname,
          },
        }),
      );
    } catch {}
  }

  // Compatible runtimes in the same realm share module ownership, not contexts.
  const ownershipKey = Symbol.for("rodkisten.userscripts.module-ownership.v1");
  const ownershipHost = host as unknown as Record<symbol, unknown>;
  let ownership = ownershipHost[ownershipKey] as Map<string, symbol> | undefined;
  if (!(ownership instanceof Map)) {
    ownership = new Map<string, symbol>();
    try { Object.defineProperty(host, ownershipKey, { value: ownership, configurable: true }); } catch {}
  }
  const moduleOwners = ownership;
  const ownerToken = Symbol("runtime");
  const ownershipEvent = "rod-runtime:module-released:v1";
  let ownershipDirty = false;
  const releaseModule = (id: string) => {
    if (moduleOwners.get(id) !== ownerToken) return;
    moduleOwners.delete(id);
    try {
      host.dispatchEvent(new host.CustomEvent(ownershipEvent, { detail: id }));
    } catch {}
  };
  const onModuleReleased = (event: Event) => {
    const id = (event as CustomEvent<unknown>).detail;
    if (closed || typeof id !== "string" || !definitions.some((definition) => definition.id === id)) return;
    if (failures.get(id) === desiredURL || active.has(id)) return;
    ownershipDirty = true;
    void navigate();
  };
  host.addEventListener(ownershipEvent, onModuleReleased);

  async function reconcile(): Promise<void> {
    while (!closed) {
      const url = desiredURL;
      for (const [id, instance] of active) {
        if (permitted(instance.definition, url)) continue;
        active.delete(id);
        reportLifecycle(id, "module.dispose", "Module no longer matches route");
        try {
          await instance.context.dispose();
        } catch (error) {
          captureDiagnostic(error, "module.dispose", id, host);
        } finally {
          releaseModule(id);
        }
      }
      for (const definition of definitions) {
        if (closed || desiredURL !== url) break;
        if (active.has(definition.id) || failures.get(definition.id) === url) {
          continue;
        }
        if (!permitted(definition, url)) {
          const preference = scriptPreference(definition);
          reportLifecycle(
            definition.id,
            "module.skip",
            preference.enabled === false
              ? "Disabled by Script Manager"
              : "Current URL is not permitted by script rules",
          );
          continue;
        }
        if (moduleOwners.has(definition.id)) continue;
        moduleOwners.set(definition.id, ownerToken);
        const initStart = host.performance?.now();
        reportLifecycle(definition.id, "module.init", "Starting module initialization");
        let ctx: ReturnType<typeof createContext> | undefined;
        try {
          const context = createContext(definition);
          ctx = context;
          const contextReady = host.performance?.now();
          reportLifecycle(definition.id, "module.context", "Script context created", initStart === undefined || contextReady === undefined ? undefined : contextReady - initStart);
          const runtimeScope = createScriptRuntimeScope(context as unknown as ScriptContext);
          context.onDispose(() => runtimeScope.dispose());
          const cleanup = await runtimeScope.run(() =>
            definition.module.init(context as unknown as ScriptContext),
          );
          if (typeof cleanup === "function") ctx.onDispose(cleanup);
          if (closed || desiredURL !== url) {
            try { await ctx.dispose(); } finally { releaseModule(definition.id); }
          }
          else {
            active.set(definition.id, { definition, context: ctx });
            failures.delete(definition.id);
            const ready = host.performance?.now();
            reportLifecycle(definition.id, "module.ready", "Module initialization completed", initStart === undefined || ready === undefined ? undefined : ready - initStart);
          }
        } catch (error: unknown) {
          captureDiagnostic(error, SOURCE_MODULE_INIT, definition.id, host);
          failures.set(definition.id, url);
          try {
            await ctx?.dispose();
          } catch (cleanupError) {
            captureDiagnostic(cleanupError, "module.cleanup", definition.id, host);
          }
          releaseModule(definition.id);
          console.error(`${LOG_TAG_SCRIPT_PREFIX}${definition.id}]`, error);
        }
      }
      if (desiredURL === url) break;
    }
  }

  function navigate(): Promise<void> {
    if (closed) return Promise.resolve();
    desiredURL = host.location.href;
    if (!scheduled) {
      scheduled = Promise.resolve()
        .then(async () => {
          do {
            ownershipDirty = false;
            await reconcile();
          } while (!closed && ownershipDirty);
        })
        .finally(() => {
          scheduled = null;
          if (!closed && ownershipDirty) void navigate();
        });
    }
    return scheduled;
  }

  // One navigation observer per compatible runtime realm.
  type NavigationRegistry = {
    listeners: Set<() => Promise<void>>;
    dispose: () => void;
  };
  const navigationKey = Symbol.for("rodkisten.userscripts.navigation.v1");
  const navigationHost = host as unknown as Record<symbol, unknown>;
  let navigation = navigationHost[navigationKey] as NavigationRegistry | undefined;
  if (!navigation) {
    const listeners = new Set<() => Promise<void>>();
    const undo: Array<() => void> = [];
    const notify = () => {
      for (const listener of [...listeners]) {
        try { void listener().catch(() => {}); } catch {}
      }
    };
    for (const method of [HISTORY_PUSH_STATE, HISTORY_REPLACE_STATE] as const) {
      const original = host.history[method];
      const wrapper = function (this: History, ...args: Parameters<typeof original>) {
        const result = original.apply(this, args);
        notify();
        return result;
      };
      host.history[method] = wrapper as typeof original;
      undo.push(() => {
        if (host.history[method] === wrapper) host.history[method] = original;
      });
    }
    host.addEventListener("popstate", notify);
    host.addEventListener("hashchange", notify);
    navigation = {
      listeners,
      dispose() {
        host.removeEventListener("popstate", notify);
        host.removeEventListener("hashchange", notify);
        undo.forEach((restore) => restore());
      },
    };
    try { Object.defineProperty(host, navigationKey, { value: navigation, configurable: true }); } catch {}
  }
  const navigationRegistry = navigation;
  navigationRegistry.listeners.add(navigate);
  const stopNavigation = () => {
    navigationRegistry.listeners.delete(navigate);
    if (navigationRegistry.listeners.size !== 0) return;
    navigationRegistry.dispose();
    if (navigationHost[navigationKey] === navigationRegistry) delete navigationHost[navigationKey];
  };

  return {
    ready: navigate(),
    navigate,
    get active() {
      return Array.from(active.keys());
    },
    async dispose() {
      closed = true;
      host.removeEventListener(ownershipEvent, onModuleReleased);
      stopNetworkDiagnostics();
      if (options?.removeHelpers) {
        options.removeHelpers(installedHelpers);
      }
      updaterInstanceRef.current?.stop();
      host.document.removeEventListener("keydown", clipboardKeydown as EventListener, true);
      if ((host as unknown as Record<string, unknown>).__RodClipboard === clipboard)
        delete (host as unknown as Record<string, unknown>).__RodClipboard;

      clipboard?.dispose();
      if (clipboard) {
        host.document.dispatchEvent(
          new host.CustomEvent(DOCK_REGISTRY_EVENT, {
            detail: { type: "unregister", id: clipboardModule.id, module: clipboardModule },
          }),
        );
      }
      host.removeEventListener("storage", onRulesChange);
      host.document.removeEventListener("rod-script-manager:change", onRulesChange);
      stopNavigation();
      await scheduled;

      for (const [id, instance] of active) {
        try { await instance.context.dispose(); } catch (error) {
          captureDiagnostic(error, "module.dispose", id, host);
        } finally { releaseModule(id); }
      }
      // The toaster is runtime-owned (shared across script contexts), so release it
      // only after every context has completed its own cleanup.
      rod.toaster?.destroy();
      active.clear();
      failures.clear();
      stateValues.clear();
      listeners.clear();

      for (const store of stores.values()) (store as { readonly close?: () => void })?.close?.();
      stores.clear();

      queryClient?.clear();
      queryClient = undefined;
      bridge.dispose?.();
    },
  };
}
