import type { DomStructure } from "./structure";
export const INSPECTOR_ORIGIN = "https://userscripts-playground.migos.club";
export const INSPECTOR_URL = INSPECTOR_ORIGIN + "/design-system.html#dom-inspector";
export type InspectorPayload =
  | { kind: "snapshot"; session: string; url: string; title: string; time: string; userAgent: string; html: string; structure?: DomStructure; network: unknown[]; console: unknown[]; events?: unknown[] }
  | { kind: "structure"; session: string; structure: DomStructure }
  | { kind: "event"; session: string; channel: "network" | "console" | "events"; data: unknown }
  | { kind: "selection"; session: string; selector: string; tag?: string; attributes?: string[]; path?: number[] };
export type InspectorCommand = { kind: "ready" | "pick" } | { kind: "highlight"; selector: string };
export function envelope<T extends object>(payload: T) { return { rodInspector: 1 as const, payload }; }
export function readPayload(value: unknown): InspectorPayload | null {
  if (!value || typeof value !== "object") return null;
  const m = value as { rodInspector?: number; payload?: Record<string, unknown> };
  const p = m.payload;
  if (m.rodInspector !== 1 || !p || typeof p.session !== "string" || !p.session) return null;
  if (p.kind === "snapshot" && typeof p.html === "string" && typeof p.url === "string" && Array.isArray(p.network) && Array.isArray(p.console)) return p as InspectorPayload;
  if (p.kind === "structure" && p.structure && typeof p.structure === "object") return p as InspectorPayload;
  if (p.kind === "event" && (p.channel === "network" || p.channel === "console" || p.channel === "events") && "data" in p) return p as InspectorPayload;
  if (p.kind === "selection" && typeof p.selector === "string") return p as InspectorPayload;
  return null;
}
export function readCommand(value: unknown): InspectorCommand | null {
  if (!value || typeof value !== "object") return null;
  const m = value as Record<string, unknown>;
  if (m.rodInspector !== 1) return null;
  if (m.kind === "ready" || m.kind === "pick") return { kind: m.kind };
  if (m.kind === "highlight" && typeof m.selector === "string") return { kind: "highlight", selector: m.selector };
  return null;
}
