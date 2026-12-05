import { afterEach, expect, it, vi } from "vitest";
import { Window as HappyWindow } from "happy-dom";
import { initializeCapabilities, defineCapability } from "../src/runtime/broto/capabilities/core.js";
import { defineScript } from "../src/runtime/broto/capabilities/manifest.js";
import { mountScript } from "../src/runtime/broto/capabilities/browser.js";
import { gmHttp } from "../src/runtime/broto/capabilities/gm-http.js";
import { styles } from "../src/runtime/broto/capabilities/styles.js";
import { dockClient } from "../src/runtime/broto/capabilities/dock-client.js";
import { scope } from "../src/runtime/broto/capabilities/scope.js";
import { createX2CapabilityTransport } from "../src/userscripts/x2/capability-transport.js";

it("uses GM first and never replays an uncertain mutation through native fetch", async () => {
  vi.stubGlobal("location", new URL("https://x.com/"));
  const request = vi.fn(async () => { throw new TypeError("GM request failed"); });
  const native = vi.fn(async () => new Response("native"));
  const transport = createX2CapabilityTransport({ gm: { request, available: true }, native: { request: native } });
  expect(await (await transport.request("/api")).text()).toBe("native");
  await expect(transport.request("/api", { method: "POST", body: "{}" })).rejects.toThrow("GM request failed");
  await expect(transport.request("https://abs.twimg.com/script.js", { transport: "gm" })).rejects.toThrow("GM request failed");
  expect(native).toHaveBeenCalledTimes(1);
});


afterEach(() => { vi.unstubAllGlobals(); });
it("limits GM HTTP to literal HTTPS hosts and cancels the underlying handle", async () => {
  vi.stubGlobal("location", new URL("https://example.com/"));
  vi.stubGlobal("GM", undefined);
  const abort = vi.fn();
  const send = vi.fn((_details: any) => ({ abort }));
  vi.stubGlobal("GM_xmlhttpRequest", send);
  expect(() => gmHttp({ connect: ["*"] })).toThrow("exact lowercase");
  const runtime = await initializeCapabilities({ gm: gmHttp({ connect: ["api.example.com"] }) });
  for (const url of ["https://bad.example/", "http://api.example.com/", "https://api.example.com:8443/", "https://a.api.example.com/"]) {
    await expect(runtime.context.gm.request(url)).rejects.toThrow("destination");
  }
  expect(send).not.toHaveBeenCalled();
  const pending = runtime.context.gm.request("https://api.example.com/data");
  const details = send.mock.calls[0][0];
  expect(details).toMatchObject({ anonymous: true, redirect: "error" });
  details.onload({ status: 200, response: new TextEncoder().encode("ok").buffer, finalUrl: details.url });
  expect(await (await pending).text()).toBe("ok");
  const redirected = runtime.context.gm.request("https://api.example.com/data");
  send.mock.calls[1][0].onload({ status: 200, finalUrl: "https://bad.example/" });
  await expect(redirected).rejects.toThrow("destination");
  const active = expect(runtime.context.gm.request("https://api.example.com/data")).rejects.toMatchObject({ name: "AbortError" });
  await runtime.dispose();
  await active;
  expect(abort).toHaveBeenCalledTimes(1);
});

it("reference counts CSS, unregisters Dock actions and removes scoped listeners", async () => {
  const host = new HappyWindow();
  vi.stubGlobal("document", host.document);
  vi.stubGlobal("CustomEvent", host.CustomEvent);
  try {
    const runtime = await initializeCapabilities({ styles: styles(), dock: dockClient({ id: "pilot", name: "Pilot" }), scope: scope() });
    const a = runtime.context.styles.add("p{color:red}");
    const b = runtime.context.styles.add("p{color:red}");
    expect(host.document.querySelectorAll("[data-broto-style]")).toHaveLength(1);
    a(); a();
    expect(host.document.querySelectorAll("[data-broto-style]")).toHaveLength(1);
    b();
    expect(host.document.querySelectorAll("[data-broto-style]")).toHaveLength(0);
    runtime.context.styles.add("body{color:blue}");
    const events: any[] = [];
    host.document.addEventListener("rod-dock:registry", (event: any) => events.push(event.detail));
    const run = vi.fn();
    runtime.context.dock.register([{ id: "open", label: "Open", run }]);
    host.document.dispatchEvent(new host.CustomEvent("rod-dock:ready"));
    expect(events.map(event => event.type)).toEqual(["register", "register"]);
    events[0].module.actions[0].run();
    expect(run).toHaveBeenCalledTimes(1);
    const target = new EventTarget();
    const listener = vi.fn();
    runtime.context.scope.listen(target, "test", listener);
    target.dispatchEvent(new Event("test"));
    await runtime.dispose();
    target.dispatchEvent(new Event("test"));
    expect(listener).toHaveBeenCalledTimes(1);
    events[0].module.actions[0].run();
    expect(run).toHaveBeenCalledTimes(1);
    expect(events.at(-1).type).toBe("unregister");
    expect(host.document.querySelectorAll("[data-broto-style]")).toHaveLength(0);
  } finally { await host.happyDOM.close(); }
});

it("emits startup diagnostics in the supplied browser realm", async () => {
  const host = new HappyWindow();
  const events: string[] = [];
  host.document.addEventListener("rod-diagnostics:event", (event) => {
    events.push((event as unknown as CustomEvent<{ source: string }>).detail.source);
  });
  try {
    const mount = mountScript(
      defineScript({ id: "pilot", matches: ["https://example.com/*"], capabilities: {}, setup() {} }),
      host as unknown as Window,
    );
    await mount.started;
    expect(events).toEqual(["broto.starting", "broto.ready"]);
    await mount.dispose();
  } finally {
    await host.happyDOM.close();
  }
});

it("disposes generated mount on pagehide but preserves bfcache suspension", async () => {
  const host = new EventTarget();
  const cleanup = vi.fn();
  const mount = mountScript(defineScript({ id: "pilot", matches: ["https://example.com/*"], capabilities: {}, setup: () => cleanup }), host as unknown as Window);
  const runtime = await mount.started;
  host.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
  expect(runtime.signal.aborted).toBe(false);
  host.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: false }));
  await mount.dispose();
  expect(runtime.signal.aborted).toBe(true);
  expect(cleanup).toHaveBeenCalledTimes(1);
});

it("cleans up async initialization if pagehide races startup", async () => {
  const host = new EventTarget();
  let release: () => void;
  const cleanup = vi.fn();
  const setup = vi.fn();
  const cap = defineCapability({ id: "slow", async create() {
    await new Promise<void>(resolve => { release = resolve; });
    return { api: 1, dispose: cleanup };
  } });
  const mount = mountScript(defineScript({ id: "pilot", matches: ["https://example.com/*"], capabilities: { cap }, setup }), host as unknown as Window);
  host.dispatchEvent(new Event("pagehide"));
  release!();
  await mount.dispose();
  expect(cleanup).toHaveBeenCalledTimes(1);
  expect(setup).not.toHaveBeenCalled();
});
