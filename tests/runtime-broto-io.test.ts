import { afterEach, expect, it, vi } from "vitest";
import { initializeCapabilities } from "../src/runtime/broto/capabilities/core.js";
import { http } from "../src/runtime/broto/capabilities/http.js";
import { storage } from "../src/runtime/broto/capabilities/storage.js";

afterEach(() => vi.unstubAllGlobals());

it("uses native same-origin HTTP without privileged grants or redirect following", async () => {
  vi.stubGlobal("location", new URL("https://example.com/page"));
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response("ok"));
  vi.stubGlobal("fetch", fetch);
  const runtime = await initializeCapabilities({ http: http() });
  const response = await runtime.context.http.request("/api", { mode: "cors", redirect: "follow" });
  expect(await response.text()).toBe("ok");
  expect(fetch).toHaveBeenCalledWith("https://example.com/api", expect.objectContaining({ mode: "same-origin", redirect: "error" }));
  await expect(runtime.context.http.request("https://other.example/api")).rejects.toThrow("same-origin");
  await expect(runtime.context.http.request("https://user@example.com/api")).rejects.toThrow("same-origin");
  expect(fetch).toHaveBeenCalledTimes(1);
  await runtime.dispose();
  await expect(runtime.context.http.request("/api")).rejects.toMatchObject({ name: "AbortError" });
});

it("aborts pending requests on caller cancellation or runtime disposal", async () => {
  vi.stubGlobal("location", new URL("https://example.com/"));
  vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
  })));
  const runtime = await initializeCapabilities({ http: http() });
  const caller = new AbortController();
  const a = expect(runtime.context.http.request("/", { signal: caller.signal })).rejects.toMatchObject({ name: "AbortError" });
  caller.abort();
  await a;
  const b = expect(runtime.context.http.request("/")).rejects.toMatchObject({ name: "AbortError" });
  await runtime.dispose();
  await b;
});

it("uses modern GM storage, preserves falsy values and surfaces errors", async () => {
  const values = new Map<string, unknown>();
  const gm = {
    async getValue(key: string, fallback: unknown) { expect(this).toBe(gm); return values.has(key) ? values.get(key) : fallback; },
    async setValue(key: string, value: unknown) { values.set(key, value); },
    async deleteValue(key: string) { values.delete(key); },
  };
  vi.stubGlobal("GM", gm);
  const runtime = await initializeCapabilities({ storage: storage() });
  const api = runtime.context.storage;
  expect(await api.get("missing", 42)).toBe(42);
  for (const value of [false, 0, "", null]) {
    await api.set("key", value);
    expect(await api.get("key", 42)).toBe(value);
  }
  await api.delete("key");
  expect(await api.get("key", 42)).toBe(42);
  await expect(api.set("", 1)).rejects.toThrow("Invalid storage key");
  await runtime.dispose();
  await expect(api.get("key")).rejects.toMatchObject({ name: "AbortError" });
});

it("supports legacy GM storage and fails closed without complete manager APIs", async () => {
  vi.stubGlobal("GM", undefined);
  vi.stubGlobal("GM_getValue", (_key: string, fallback: unknown) => fallback);
  vi.stubGlobal("GM_setValue", () => { throw new Error("quota"); });
  vi.stubGlobal("GM_deleteValue", () => {});
  const runtime = await initializeCapabilities({ storage: storage() });
  expect(await runtime.context.storage.get("key", "fallback")).toBe("fallback");
  await expect(runtime.context.storage.set("key", 1)).rejects.toThrow("quota");
  await runtime.dispose();
  vi.stubGlobal("GM_deleteValue", undefined);
  await expect(initializeCapabilities({ storage: storage() })).rejects.toThrow("GM storage unavailable");
});
