import { safeStructureAttribute, type DomStructure } from "./structure";
export const INSPECTOR_ORIGIN = "https://userscripts-playground.migos.club";
export const INSPECTOR_URL = INSPECTOR_ORIGIN + "/design-system.html#dom-inspector";
export type InspectorChannel = "network" | "console" | "events";
export type InspectorMetrics = { captured: number; sent: number; batches: number; queued: number; dropped: number; flushMs: number; sentAt: number };
export type InspectorPayload =
  | { kind: "metrics"; session: string; metrics: InspectorMetrics }
  | { kind: "batch"; session: string; channel: InspectorChannel; data: unknown[] }
  | { kind: "snapshot"; session: string; url: string; title: string; time: string; userAgent: string; html: string; structure?: DomStructure; network: unknown[]; console: unknown[]; events?: unknown[] }
  | { kind: "structure"; session: string; structure: DomStructure; html?: string }
  | { kind: "event"; session: string; channel: "network" | "console" | "events"; data: unknown }
  | { kind: "selection"; session: string; selector: string; tag?: string; attributes?: string[]; path?: number[] };
export type InspectorCommand = { kind: "ready" | "pick" } | { kind: "highlight"; selector: string };
export function envelope<T extends object>(payload: T) { return { rodInspector: 1 as const, payload }; }
export function validStructure(value: unknown): value is DomStructure {
  const stack = [{ node: value, depth: 0 }];
  const seen = new WeakSet<object>();
  let count = 0;
  while (stack.length) {
    const { node, depth } = stack.pop()!;
    if (!node || typeof node !== "object" || seen.has(node) || ++count > 3000 || depth > 40) return false;
    seen.add(node);
    const n = node as Record<string, unknown>;
    if (typeof n.tag !== "string" || !/^[a-z][a-z0-9-]{0,63}$/i.test(n.tag) || !Array.isArray(n.children)) return false;
    if (n.id !== undefined && (typeof n.id !== "string" || !/^\d{1,16}$/.test(n.id))) return false;
    if (n.attributes !== undefined && (!Array.isArray(n.attributes) || n.attributes.length > 20 || !n.attributes.every(pair => Array.isArray(pair) && pair.length === 2 && typeof pair[0] === "string" && safeStructureAttribute(pair[0]) && typeof pair[1] === "string" && pair[1].length <= 256))) {
      return false;
    }
    if (n.children.length + stack.length + count > 3000) return false;
    for (const child of n.children) stack.push({ node: child, depth: depth + 1 });
  }
  return true;
}
export function readPayload(value: unknown): InspectorPayload | null {
  if (!value || typeof value !== "object") return null;
  const m = value as { rodInspector?: number; payload?: Record<string, unknown> };
  const p = m.payload;
  if (m.rodInspector !== 1 || !p || typeof p.session !== "string" || !p.session || p.session.length > 128) return null;
  if (p.kind === "snapshot" && typeof p.html === "string" && typeof p.url === "string" && Array.isArray(p.network) && Array.isArray(p.console) && p.network.length <= 600 && p.console.length <= 600 && (p.events === undefined || (Array.isArray(p.events) && p.events.length <= 600)) && (p.structure === undefined || validStructure(p.structure))) return p as InspectorPayload;
  if (p.kind === "metrics" && p.metrics && typeof p.metrics === "object") {
    const metrics = p.metrics as Record<string, unknown>;
    if (["captured", "sent", "batches", "queued", "dropped", "flushMs", "sentAt"].every(key => typeof metrics[key] === "number" && Number.isFinite(metrics[key]) && (metrics[key] as number) >= 0)) return p as InspectorPayload;
  }
  if (p.kind === "structure" && validStructure(p.structure) && (p.html === undefined || (typeof p.html === "string" && p.html.length <= 1000020))) return p as InspectorPayload;
  if (p.kind === "batch" && (p.channel === "network" || p.channel === "console" || p.channel === "events") && Array.isArray(p.data) && p.data.length > 0 && p.data.length <= 64) return p as InspectorPayload;
  if (p.kind === "event" && (p.channel === "network" || p.channel === "console" || p.channel === "events") && "data" in p) return p as InspectorPayload;
  if (p.kind === "selection" && typeof p.selector === "string" && p.selector.length <= 8192 && (p.path === undefined || (Array.isArray(p.path) && p.path.length <= 40 && p.path.every(n => Number.isSafeInteger(n) && n >= 0)))) return p as InspectorPayload;
  return null;
}
export function readCommand(value: unknown): InspectorCommand | null {
  if (!value || typeof value !== "object") return null;
  const m = value as Record<string, unknown>;
  if (m.rodInspector !== 1) return null;
  if (m.kind === "ready" || m.kind === "pick") return { kind: m.kind };
  if (m.kind === "highlight" && typeof m.selector === "string" && m.selector.length <= 8192) return { kind: "highlight", selector: m.selector };
  return null;
}
