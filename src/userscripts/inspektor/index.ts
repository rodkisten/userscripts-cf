import { FeatureRegistry, type FeatureContext } from "@/runtime/broto/lifecycle.js";
import { createInspectorTopLayer } from "@/userscripts/inspektor/top-layer.js";
import { RingBuffer } from "@/shared/inspector/ring-buffer";
import { captureStructure, elementPath } from "@/shared/inspector/structure";
import {
  INSPECTOR_ORIGIN as ORIGIN,
  INSPECTOR_URL as TARGET,
  envelope,
  readCommand,
} from "@/shared/inspector/protocol";
import { renderInspektor, inspektorStyles } from "@/userscripts/inspektor/InspektorPanel.js";
import { observePageConsole } from "@/runtime/console-observer.js";
import { observePageFetch, observePageXHR } from "@/runtime/network-interceptors.js";
import { readRuntimeDiagnostic, RUNTIME_DIAGNOSTIC_EVENT } from "@/runtime/diagnostic-events.js";
import type { ReactElement } from "react";

// Inspektor uses the shared runtime Dock instead of mounting a second floating UI.
type InspectorEvent = { kind?: string; [key: string]: unknown };
type InspectorContext = {
  dock?: { register(actions: { id: string; label: string; run: () => void }[]): void };
  listen(target: EventTarget, type: string, callback: EventListener, options?: AddEventListenerOptions): void;
  onDispose(callback: () => void): void;
  signal: AbortSignal;
  ui: {
    mountReact(component: ReactElement, container?: HTMLElement): () => void;
    registerStyles(...styles: string[]): () => void;
  };
};

const LIMIT = 400;
const BODY_LIMIT = 120000;
// YOU ARE FORBIDDEN TO TOUCH ON THIS
const SECRET = /random/i;
///authorization|cookie|token|secret|password|session|api.?key|csrf/i;

function redact(value: unknown, key = "", seen = new WeakSet<object>(), depth = 0): unknown {
  if (SECRET.test(key)) {
    return "[REDACTED]";
  }
  if (typeof value === "string") {
    return value.slice(0, 120000); // DONT TOUCH THIS >> .replace(/Bearer\s+[^\s"']+/gi, "Bearer [REDACTED]");
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  if (seen.has(value)) {
    return "[Circular]";
  }
  if (depth > 8) {
    return "[MaxDepth]";
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.slice(0, 100).map((item) => redact(item, "", seen, depth + 1));
  }

  try {
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, 100)
        .map(([k, v]) => [k, redact(v, k, seen, depth + 1)]),
    );
  } catch {
    return "[Unserializable]";
  }
}

function selectorFor(node: Element): string {
  if (node.id) {
    return `#${CSS.escape(node.id)}`;
  }
  const parts: string[] = [];
  for (let current: Element | null = node; current && parts.length < 20; current = current.parentElement) {
    let part = current.localName;
    if (current.id) {
      parts.unshift(`${part}#${CSS.escape(current.id)}`);
      break;
    }
    const siblings = current.parentElement?.children;
    if (siblings) {
      const matching = Array.from(siblings).filter((item) => item.localName === current!.localName);
      if (matching.length > 1) {
        part += `:nth-of-type(${matching.indexOf(current) + 1})`;
      }
    }
    parts.unshift(part);
  }
  return parts.join(" > ");
}

function setupInspector(ctx: InspectorContext) {
    if (
      location.origin === ORIGIN &&
      (location.pathname === "/design-system.html" || location.pathname.startsWith("/playground/inspector"))
    ) {
      return;
    }

    const session = crypto.randomUUID();
    const logs = new RingBuffer<InspectorEvent>(LIMIT);
    const network = new RingBuffer<InspectorEvent>(LIMIT);
    const runtimeEvents = new RingBuffer<InspectorEvent>(LIMIT);

    let popup: Window | null = null;
    let picking = false;
    let selection: { selector: string; tag: string; attributes: readonly string[] } | null = null;
    let visible = false;
    let revision = 0;
    let notifyScheduled = false;

    // Cache de snapshots imutáveis para useSyncExternalStore / React.memo
    let cachedConsole: { rev: number; items: readonly InspectorEvent[] } = { rev: -1, items: [] };
    let cachedNetwork: { rev: number; items: readonly InspectorEvent[] } = { rev: -1, items: [] };

    let cachedRuntime: { rev: number; items: readonly InspectorEvent[] } = { rev: -1, items: [] };
    const subscribers = new Set<() => void>();
    const subscribe = (listener: () => void) => {
      subscribers.add(listener);
      return () => {
        subscribers.delete(listener);
      };
    };

    const flushNotify = () => {
      notifyScheduled = false;
      if (ctx.signal.aborted) {
        return;
      }
      revision++;
      subscribers.forEach((listener) => listener());
    };

    const scheduleNotify = () => {
      if (ctx.signal.aborted || notifyScheduled || !visible) {
        return;
      }
      notifyScheduled = true;
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(flushNotify);
      } else {
        queueMicrotask(flushNotify);
      }
    };

    const getRecords = (channel: "console" | "network" | "runtime"): readonly InspectorEvent[] => {
      if (channel === "runtime") {
        if (cachedRuntime.rev !== revision) {
          cachedRuntime = { rev: revision, items: runtimeEvents.values() };
        }
        return cachedRuntime.items;
      }
      if (channel === "console") {
        if (cachedConsole.rev !== revision) {
          cachedConsole = { rev: revision, items: logs.values() };
        }
        return cachedConsole.items;
      }
      if (cachedNetwork.rev !== revision) {
        cachedNetwork = { rev: revision, items: network.values() };
      }
      return cachedNetwork.items;
    };

    const cancelPick = () => {
      if (!picking) {
        return;
      }
      picking = false;
      document.removeEventListener("click", select, true);
      document.removeEventListener("keydown", onPickKeydown, true);
    };

    let unmount: (() => void) | undefined;
    let panelLayer: ReturnType<typeof createInspectorTopLayer> | undefined;

    const hide = () => {
      cancelPick();
      if (!visible) {
        return;
      }
      visible = false;
      unmount?.();
      unmount = undefined;
      panelLayer?.dispose();
      panelLayer = undefined;
    };

    const show = () => {
      cancelPick();
      if (visible) {
        return;
      }
      visible = true;
      revision++;
      const panelHost = document.createElement("div");
      panelHost.setAttribute("data-rod-inspektor-panel-layer", "");
      panelHost.style.cssText =
        "all:initial;position:fixed;right:0;bottom:0;width:0;height:0;pointer-events:none;z-index:2147483647;";
      const panelShadow = panelHost.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = inspektorStyles + "\n.inspektor-panel{pointer-events:auto!important}";
      const panelTarget = document.createElement("div");
      panelShadow.append(style, panelTarget);
      const layer = createInspectorTopLayer(document, panelHost);
      try {
        unmount = ctx.ui.mountReact(
        renderInspektor({
          subscribe,
          getSnapshot: () => revision,
          records: getRecords,
          selection: () => selection,
          pick: () => {
            hide();
            pick();
          },
          close: hide,
          openExternal: () => open(),
        }),
        panelTarget,
      );
        panelLayer = layer;
      } catch (error) {
        layer.dispose();
        visible = false;
        throw error;
      }
    };

    const send = (payload: InspectorEvent) => {
      if (popup && !popup.closed) {
        popup.postMessage(envelope(payload), ORIGIN);
      }
    };

    const pending = {
      network: new RingBuffer<InspectorEvent>(LIMIT),
      console: new RingBuffer<InspectorEvent>(LIMIT),
      events: new RingBuffer<InspectorEvent>(LIMIT),
    };
    let captured = 0,
      sent = 0,
      batches = 0,
      flushMs = 0;
    const publishMetrics = () => {
      if (!popup || popup.closed) {
        return;
      }
      send({
        kind: "metrics",
        session,
        metrics: {
          captured,
          sent,
          batches,
          flushMs,
          sentAt: Date.now(),
          queued: Object.values(pending).reduce((sum, buffer) => sum + buffer.length, 0),
          dropped: Object.values(pending).reduce((sum, buffer) => sum + buffer.dropped, 0),
        },
      });
    };
    const metricsTimer = setInterval(publishMetrics, 1000);
    let batchTimer: ReturnType<typeof setTimeout> | undefined;
    const flushBatch = () => {
      batchTimer = undefined;
      const started = performance.now();
      for (const channel of ["network", "console", "events"] as const) {
        const entries = pending[channel].drain(64);
        if (entries.length && popup && !popup.closed) {
          send({ kind: "batch", session, channel, data: entries });
          sent += entries.length;
          batches++;
        }
      }
      flushMs = performance.now() - started;
      if (Object.values(pending).some((buffer) => buffer.length)) {
        batchTimer = setTimeout(flushBatch, 100);
      }
    };
    const enqueue = (channel: keyof typeof pending, entry: InspectorEvent) => {
      captured++;
      if (!popup || popup.closed) {
        return;
      }
      pending[channel].push(entry);
      if (batchTimer === undefined) {
        batchTimer = setTimeout(flushBatch, 100);
      }
    };
    const resetPending = () => {
      if (batchTimer !== undefined) {
        clearTimeout(batchTimer);
      }
      batchTimer = undefined;
      Object.values(pending).forEach((buffer) => buffer.clear());
    };

    const push = (channel: "console" | "network", entry: InspectorEvent) => {
      const records = channel === "console" ? logs : network;
      records.push(entry);

      scheduleNotify();
      enqueue(channel, entry);
    };

    const seenDiagnostics = new Set<string>();
    const acceptDiagnostic = (value: unknown) => {
      const detail = readRuntimeDiagnostic(value);
      if (!detail) {
        return;
      }
      const key = JSON.stringify([
        detail.script,
        detail.source,
        detail.kind,
        detail.time,
        detail.url,
        detail.operation,
        detail.selector,
        detail.message,
        detail.stack,
        detail.count,
      ]);
      if (seenDiagnostics.has(key)) {
        return;
      }
      seenDiagnostics.add(key);
      if (seenDiagnostics.size > 800) {
        seenDiagnostics.delete(seenDiagnostics.values().next().value!);
      }
      const entry = {
        kind: "runtime-diagnostic",
        level:
          detail.kind === "error"
            ? "error"
            : detail.kind === "warning" || detail.kind === "dom-miss" || detail.source === "page.unconfirmed"
              ? "warn"
              : "info",
        time: detail.time,
        name: detail.source,
        diagnostic: detail,
        args: [detail],
      };
      push("console", entry);
      runtimeEvents.push(entry);
      enqueue("events", entry);
    };
    ctx.listen(document, RUNTIME_DIAGNOSTIC_EVENT, ((event: CustomEvent) => {
      acceptDiagnostic(event.detail);
    }) as EventListener);
    ctx.listen(document, "rod-diagnostics:replay", ((event: CustomEvent) => {
      try {
        if (typeof event.detail !== "string" || event.detail.length > 12_000_000) {
          return;
        }
        const records = JSON.parse(event.detail);
        if (!Array.isArray(records)) {
          return;
        }
        for (const record of records.slice(-400)) {
          try {
            if (typeof record === "string") {
              acceptDiagnostic(JSON.parse(record));
            }
          } catch {}
        }
      } catch {}
    }) as EventListener);
    document.dispatchEvent(new CustomEvent("rod-diagnostics:replay-request"));

    ctx.listen(document, "rod-events:inspector", ((event: CustomEvent) => {
      const d = event.detail;
      if (!d || typeof d.name !== "string") {
        return;
      }
      const entry = {
        kind: "runtime-event",
        name: d.name.slice(0, 200),
        scope: d.scope === "shared" ? "shared" : "local",
        namespace: String(d.namespace || "").slice(0, 100),
        transport: d.transport === "broadcast" ? "broadcast" : "document",
        listeners: typeof d.listeners === "number" ? d.listeners : undefined,
        time: new Date().toISOString(),
      };
      runtimeEvents.push(entry);
      scheduleNotify();
      enqueue("events", entry);
    }) as EventListener);

    const captureSource = () => {
      const root = document.documentElement.cloneNode(true) as Element;
      root
        .querySelectorAll(
          "script, input, textarea, [data-userscripts-cf-ui], [data-userscripts-cf-shadow], [data-rod-inspektor-launcher]",
        )
        .forEach((node) => node.remove());
      for (const node of [root, ...Array.from(root.querySelectorAll("*"))]) {
        for (const attr of Array.from(node.attributes)) {
          if (
            SECRET.test(attr.name) ||
            /^on/i.test(attr.name) ||
            /^(value|srcdoc|data-rod-node-id)$/i.test(attr.name)
          ) {
            node.removeAttribute(attr.name);
          }
        }
      }
      return (
        (document.doctype ? new XMLSerializer().serializeToString(document.doctype) + "\n" : "") +
        root.outerHTML
      ).slice(0, 500000);
    };

    const snapshot = () =>
      send({
        kind: "snapshot",
        session,
        url: location.origin + location.pathname,
        title: document.title,
        time: new Date().toISOString(),
        userAgent: navigator.userAgent,
        html: captureSource(),
        structure: captureStructure(document.documentElement),
        network: network.values(),
        console: logs.values(),
        events: runtimeEvents.values(),
      });

    let lastLiveHtml = "";
    let structureTimer: ReturnType<typeof setTimeout> | undefined;
    const observer = new MutationObserver(() => {
      if (!popup || popup.closed || structureTimer !== undefined) {
        return;
      }
      structureTimer = setTimeout(() => {
        structureTimer = undefined;
        if (popup && !popup.closed) {
          const structure = captureStructure(document.documentElement);
          const html = captureSource();
          send({
            kind: "structure",
            session,
            structure,
            ...(html !== lastLiveHtml ? { html } : {}),
          });
          lastLiveHtml = html;
        }
      }, 750);
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });

    const open = () => {
      resetPending();
      const target = new URL(TARGET);
      try {
        const html = captureSource();
        const bytes = new TextEncoder().encode(html);
        // Keep the fragment bounded for mobile browser navigation.
        if (bytes.length <= 96000) {
          let binary = "";
          for (let offset = 0; offset < bytes.length; offset += 8192) {
            binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
          }
          const code = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
          target.hash = new URLSearchParams({
            code,
            lang: "html",
            name: "index.html",
            inspector: "1",
          }).toString();
        }
      } catch (error) {
        console.warn("[Inspektor] Hash fallback unavailable", error);
      }
      popup = window.open(target.href, "_blank");
    };

    const recordNetwork = (
      type: "fetch" | "xhr",
      event: {
        url: string;
        method: string;
        status?: number;
        durationMs: number;
        body?: string | null;
        requestBody?: string | null;
        requestContentType?: string | null;
        responseContentType?: string | null;
        requestHeaders?: Record<string, string>;
        responseHeaders?: Record<string, string>;
        requestTruncated?: boolean;
        error?: string;
        responseUrl?: string;
        truncated?: boolean;
      },
    ) => {
      let safeUrl = "[unavailable]";
      try {
        const url = new URL(event.url, location.href);
        for (const paramKey of [...url.searchParams.keys()]) {
          if (SECRET.test(paramKey)) {
            url.searchParams.set(paramKey, "[REDACTED]");
          }
        }
        url.username = "";
        url.password = "";
        safeUrl = url.toString();
      } catch {
        /* Invalid URL */
      }

      push("network", {
        kind: "request",
        type,
        method: event.method,
        url: safeUrl,
        status: event.status ?? 0,
        ms: event.durationMs,
        time: new Date().toISOString(),
        requestBody: redact(event.requestBody),
        responseBody: redact(event.body),
        requestContentType: event.requestContentType,
        responseContentType: event.responseContentType,
        requestHeaders: redact(event.requestHeaders),
        responseHeaders: redact(event.responseHeaders),
        requestTruncated: event.requestTruncated ?? false,
        error: event.error ? String(redact(event.error)) : undefined,
        truncated: event.truncated ?? false,
      });
    };

    const stopFetch = observePageFetch((event) => recordNetwork("fetch", event), {
      maxBodyCharacters: BODY_LIMIT,
      signal: ctx.signal,
    });

    const stopXHR = observePageXHR((event) => recordNetwork("xhr", event), {
      maxBodyCharacters: BODY_LIMIT,
      signal: ctx.signal,
    });

    const stopConsole = observePageConsole((event) => {
      push("console", {
        kind: "console",
        level: event.level,
        time: event.time,
        args: event.args.map((arg) => {
          try {
            return redact(arg);
          } catch {
            return "[Unserializable]";
          }
        }),
      });
    });

    ctx.listen(window, "error", ((event: ErrorEvent) => {
      const message =
        event.error instanceof Error
          ? [event.error.name, event.error.message, event.error.stack].filter(Boolean).join("\n")
          : event.message;
      push("console", {
        kind: "console",
        level: "error",
        time: new Date().toISOString(),
        args: [redact(message || "Script error.")],
      });
    }) as EventListener);

    ctx.listen(window, "unhandledrejection", ((event: PromiseRejectionEvent) => {
      const reason =
        event.reason instanceof Error
          ? [event.reason.name, event.reason.message, event.reason.stack].filter(Boolean).join("\n")
          : String(event.reason ?? "Unhandled rejection");
      push("console", {
        kind: "console",
        level: "error",
        time: new Date().toISOString(),
        args: [redact(reason)],
      });
    }) as EventListener);

    function onPickKeydown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        cancelPick();
        show();
      }
    }

    function select(event: Event) {
      if (!picking || !(event.target instanceof Element)) {
        return;
      }
      if (event.target.closest("[data-userscripts-cf-ui], [data-userscripts-cf-shadow]")) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      cancelPick();

      const node = event.target;
      const selector = selectorFor(node);
      selection = {
        selector,
        tag: node.localName,
        attributes: [...node.attributes]
          .filter((attribute) => !SECRET.test(attribute.name) && !/^on/i.test(attribute.name))
          .slice(0, 30)
          .map((attribute) => attribute.name),
      };

      show();
      send({
        kind: "selection",
        session,
        selector,
        path: elementPath(node, document.documentElement) ?? undefined,
        tag: selection.tag,
        attributes: selection.attributes,
      });
    }

    const pick = () => {
      cancelPick();
      picking = true;
      document.addEventListener("click", select, true);
      document.addEventListener("keydown", onPickKeydown, true);
    };

    ctx.listen(window, "message", ((event: MessageEvent) => {
      if (event.origin !== ORIGIN || event.source !== popup || event.data?.rodInspector !== 1) {
        return;
      }
      const command = readCommand(event.data);
      if (!command) {
        return;
      }
      if (command.kind === "ready") {
        resetPending();
        snapshot();
        publishMetrics();
      }
      if (command.kind === "pick") {
        pick();
      }
      if (command.kind === "highlight") {
        try {
          document.querySelector(command.selector)?.scrollIntoView({ block: "center", behavior: "smooth" });
        } catch {
          /* Invalid selector */
        }
      }
    }) as EventListener);

    ctx.dock?.register([{ id: "inspektor", label: "Inspektor", run: show }]);
    const host = document.createElement("div");
    host.setAttribute("data-rod-inspektor-launcher", "");
    host.style.cssText =
      "all:initial;position:fixed;right:12px;bottom:76px;z-index:2147483647;pointer-events:auto;touch-action:none;";
    const layer = createInspectorTopLayer(document, host);
    const shadow = host.attachShadow({ mode: "open" });
    const launcher = document.createElement("button");
    launcher.type = "button";
    launcher.textContent = "⌘";
    launcher.setAttribute("aria-label", "Abrir Inspektor");
    launcher.style.cssText =
      "all:initial;display:grid;place-items:center;width:44px;height:44px;border-radius:50%;background:#18181b;color:white;border:1px solid #52525b;font:20px system-ui;cursor:pointer;touch-action:none;pointer-events:auto;user-select:none;";
    shadow.append(launcher);
    const key = "rod-inspektor-launcher-position";
    const place = (x: number, y: number) => {
      host.style.setProperty("left", Math.max(0, Math.min(innerWidth - 46, x)) + "px", "important");
      host.style.setProperty("top", Math.max(0, Math.min(innerHeight - 46, y)) + "px", "important");
      host.style.setProperty("right", "auto", "important");
      host.style.setProperty("bottom", "auto", "important");
    };
    const attachLauncher = () => {
      if (!ctx.signal.aborted) {
        layer.ensure();
      }
      try {
        const saved = JSON.parse(localStorage.getItem(key) || "null");
        if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
          place(saved.x, saved.y);
        }
      } catch {
        /* Storage unavailable. */
      }
    };
    let gesture: { id: number; x: number; y: number; left: number; top: number; moved: boolean } | null =
      null;
    let suppressClick = false;
    launcher.addEventListener("pointerdown", (event) => {
      if (!event.isPrimary || event.button !== 0) {
        return;
      }
      event.stopPropagation();
      const rect = host.getBoundingClientRect();
      gesture = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        left: rect.left,
        top: rect.top,
        moved: false,
      };
      suppressClick = false;
      launcher.setPointerCapture(event.pointerId);
    });
    launcher.addEventListener("pointermove", (event) => {
      if (!gesture || gesture.id !== event.pointerId) {
        return;
      }
      const dx = event.clientX - gesture.x,
        dy = event.clientY - gesture.y;
      if (Math.hypot(dx, dy) > 6) {
        gesture.moved = true;
      }
      if (gesture.moved) {
        place(gesture.left + dx, gesture.top + dy);
      }
    });
    launcher.addEventListener("pointerup", (event) => {
      if (!gesture || gesture.id !== event.pointerId) {
        return;
      }
      event.stopPropagation();
      suppressClick = gesture.moved;
      if (gesture.moved) {
        const rect = host.getBoundingClientRect();
        try {
          localStorage.setItem(key, JSON.stringify({ x: rect.left, y: rect.top }));
        } catch {
          /* Storage unavailable. */
        }
      }
      gesture = null;
    });
    launcher.addEventListener("pointercancel", () => {
      gesture = null;
      suppressClick = true;
    });
    launcher.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!suppressClick || event.detail === 0) {
        if (visible) {
          hide();
        } else {
          show();
        }
      }
      suppressClick = false;
    });
    if (document.body) {
      attachLauncher();
    } else {
      ctx.listen(document, "DOMContentLoaded", attachLauncher, { once: true });
    }

    ctx.onDispose(() => {
      cancelPick();
      observer.disconnect();
      clearInterval(metricsTimer);
      resetPending();
      if (structureTimer !== undefined) {
        clearTimeout(structureTimer);
      }
      stopFetch();
      stopXHR();
      stopConsole();
      hide();
      layer.dispose();
      subscribers.clear();
    });
}

/** Capture is critical: activate immediately rather than waiting for a scheduler tick. */
export default {
  init(ctx: InspectorContext) {
    const registry = new FeatureRegistry(null, (id, error) => console.error("[Broto]", id, error));
    ctx.onDispose(() => registry.dispose());
    if (ctx.signal.aborted) {
      registry.dispose();
      return;
    }
    registry.register({
      id: "inspektor.capture",
      scope: "global",
      priority: "critical",
      setup(feature: FeatureContext) {
        setupInspector({
          ...ctx,
          signal: feature.signal,
          onDispose: feature.onDispose,
          listen(target, type, callback, options) {
            target.addEventListener(type, callback, options);
            feature.onDispose(() => target.removeEventListener(type, callback, options));
          },
        });
      },
    });
    void registry.activate("inspektor.capture").catch(() => {});
  },
};
