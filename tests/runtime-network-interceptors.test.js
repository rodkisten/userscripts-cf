import { describe, it, expect, vi } from "vitest";
import { createNetworkInterceptors, observePageFetch } from "../src/runtime/network-interceptors.js";

describe("context network interceptors", () => {
  it("modifies request and response without consuming the response body", async () => {
    const http = { request: vi.fn(async (url) => new Response(url)) };
    const hooks = createNetworkInterceptors(http);
    hooks.interceptRequest((request) => ({ ...request, url: "/changed" }));
    hooks.interceptResponse(async (response) => new Response((await response.clone().text()).toUpperCase()));
    const response = await hooks.request("/original");
    expect(await response.text()).toBe("/CHANGED");
    expect(http.request).toHaveBeenCalledWith("/changed", expect.objectContaining({ url: "/changed" }));
    hooks.dispose();
  });
  it("unsubscribes and isolates handler errors", async () => {
    const http = { request: vi.fn(async () => new Response("ok")) };
    const onError = vi.fn();
    const hooks = createNetworkInterceptors(http, { onError });
    const off = hooks.interceptResponse(() => {
      throw Error("broken");
    });
    expect(await (await hooks.request("/")).text()).toBe("ok");
    expect(onError).toHaveBeenCalledOnce();
    off();
    await hooks.request("/");
    expect(onError).toHaveBeenCalledOnce();
  });
});

describe("bounded page network capture", () => {
  it("captures a truncated response without consuming the original", async () => {
    const host = { fetch: async () => new Response("a".repeat(3000)) };
    const callback = vi.fn();
    const off = observePageFetch(callback, { host, maxBodyCharacters: 2000 });
    try {
      const response = await host.fetch("https://example.com");
      expect((await response.text()).length).toBe(3000);
      await vi.waitFor(() => expect(callback).toHaveBeenCalledOnce());
      expect(callback.mock.calls[0][0]).toMatchObject({ body: "a".repeat(2000), truncated: true });
    } finally {
      off();
    }
  });
});

it("forwards upload streams without cloning or teeing", async () => {
  const stream = new ReadableStream({ start(controller) { controller.close(); } });
  const tee = vi.spyOn(stream, "tee");
  const init = { method: "POST", body: stream };
  const original = vi.fn(async () => new Response("ok"));
  const host = { fetch: original };
  const callback = vi.fn();
  const off = observePageFetch(callback, { host, maxBodyCharacters: 2000 });
  try {
    await host.fetch("https://example.com", init);
    expect(original.mock.calls[0][1]).toBe(init);
    expect(tee).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(callback).toHaveBeenCalledOnce());
    expect(callback.mock.calls[0][0]).toMatchObject({ requestBody: null, requestTruncated: true });
  } finally {
    off();
  }
});

it("returns the native promise even if observer metadata extraction throws", async () => {
  const native = Promise.resolve(new Response("ok"));
  const original = vi.fn(() => native);
  const host = { fetch: original };
  const off = observePageFetch(vi.fn(), { host, maxBodyCharacters: 0 });
  const init = { get headers() { throw new Error("metadata unavailable"); } };
  try {
    expect(host.fetch("https://example.com", init)).toBe(native);
    expect(original).toHaveBeenCalledOnce();
    expect(await (await native).text()).toBe("ok");
  } finally {
    off();
  }
});

it("shares one fetch patch across independently loaded runtime modules", async () => {
  const original = vi.fn(async () => new Response("ok"));
  const host = { fetch: original };
  const first = vi.fn();
  const second = vi.fn();
  const offFirst = observePageFetch(first, { host, maxBodyCharacters: 0 });
  const patched = host.fetch;
  vi.resetModules();
  const other = await import("../src/runtime/network-interceptors.js");
  const offSecond = other.observePageFetch(second, { host, maxBodyCharacters: 0 });
  try {
    expect(host.fetch).toBe(patched);
    offFirst();
    expect(host.fetch).toBe(patched);
    await host.fetch("https://example.com");
    await vi.waitFor(() => expect(second).toHaveBeenCalledOnce());
    expect(first).not.toHaveBeenCalled();
    expect(original).toHaveBeenCalledOnce();
  } finally {
    offFirst();
    offSecond();
  }
  expect(host.fetch).toBe(original);
});
