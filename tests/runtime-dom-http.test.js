import { test } from "vitest";
import assert from "node:assert/strict";
import { createHttpClient } from "../src/runtime/http-client.js";
import { createDomEngine } from "../src/runtime/dom-engine.js";

// Runtime HTTP intentionally uses GM, including same-origin requests.
function gmResponse(body, headers = "") {
  return (options) => {
    queueMicrotask(() =>
      options.onload({
        status: 200,
        statusText: "OK",
        response: new TextEncoder().encode(body).buffer,
        responseHeaders: headers,
      }),
    );
    return { abort() {} };
  };
}

test("HTTP caches GET responses and clones bodies", async () => {
  let count = 0;
  const host = {
    location: { href: "https://example.com/", origin: "https://example.com" },
    GM_xmlhttpRequest: (options) => {
      count++;
      return gmResponse('{"ok":true}', "Content-Type: application/json")(options);
    },
  };
  const client = createHttpClient({ host });
  assert.deepEqual(await client.json("https://example.com/data"), { ok: true });
  assert.deepEqual(await client.json("https://example.com/data"), { ok: true });
  assert.equal(count, 1);
  assert.equal(client.stats.hits, 1);
  client.dispose();
});

test("HTTP does not cache authorization or POST", async () => {
  let count = 0;
  const host = {
    location: { href: "https://example.com/", origin: "https://example.com" },
    GM_xmlhttpRequest: (options) => {
      count++;
      return gmResponse("ok")(options);
    },
  };
  const client = createHttpClient({ host });
  await client.text("https://example.com/private", { headers: { Authorization: "Bearer secret" } });
  await client.text("https://example.com/private", { headers: { Authorization: "Bearer secret" } });
  await client.request("https://example.com/create", { method: "POST" });
  await client.request("https://example.com/create", { method: "POST" });
  assert.equal(count, 4);
});

test("GM HEAD creates a bodyless response", async () => {
  const host = {
    location: { href: "https://example.com/", origin: "https://example.com" },
    GM_xmlhttpRequest: (options) => {
      queueMicrotask(() =>
        options.onload({
          status: 200,
          statusText: "OK",
          response: new ArrayBuffer(0),
          responseHeaders: "Content-Length: 0",
        }),
      );
      return { abort() {} };
    },
  };
  const client = createHttpClient({ host });
  const response = await client.request("https://remote.example/", { method: "HEAD", transport: "gm" });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "");
});

test("DOM engine queries and invalidates cache explicitly", () => {
  let calls = 0;
  const node = {};
  const root = {
    querySelector: () => {
      calls++;
      return node;
    },
    querySelectorAll: () => [node],
  };
  const dom = createDomEngine({ root });
  assert.equal(dom.one(".item"), node);
  assert.equal(dom.one(".item"), node);
  dom.invalidate();
  assert.equal(dom.one(".item"), node);
  assert.equal(calls, 3); // Without MutationObserver there is no cache.
  dom.dispose();
});

test("DOM engine emits bounded, deduplicated diagnostics for missing selectors", () => {
  const events = [];
  class FakeCustomEvent extends Event {
    constructor(type, init) {
      super(type);
      this.detail = init.detail;
    }
  }
  const root = new EventTarget();
  root.querySelector = () => null;
  root.querySelectorAll = () => [];
  root.addEventListener("rod-diagnostics:event", (event) => events.push(event.detail));
  const host = {
    CustomEvent: FakeCustomEvent,
    location: { origin: "https://x.com", pathname: "/home" },
  };

  const dom = createDomEngine({ root, host, owner: "rodx-studio" });
  assert.equal(dom.querySelector('[data-testid="primaryColumn"]'), null);
  assert.equal(dom.querySelector('[data-testid="primaryColumn"]'), null);
  assert.deepEqual(events, [
    {
      version: 1,
      kind: "dom-miss",
      script: "rodx-studio",
      source: "runtime.dom",
      operation: "querySelector",
      selector: '[data-testid="primaryColumn"]',
      count: 1,
      message: undefined,
      stack: undefined,
      time: events[0].time,
      url: "https://x.com/home",
    },
  ]);
  dom.dispose();
});

test("auto transport attempts GM first and falls back to fetch for a failed GET", async () => {
  let gmCalls = 0;
  let fetchCalls = 0;
  const host = {
    location: { href: "https://x.com/home", origin: "https://x.com" },
    GM_xmlhttpRequest: (options) => {
      gmCalls++;
      queueMicrotask(() => options.onerror());
      return { abort() {} };
    },
    fetch: async (_url, options) => {
      fetchCalls++;
      assert.equal(options.credentials, "include");
      assert.equal(options.cache, "no-store");
      return new Response('{"ok":true}', { status: 200 });
    },
  };
  const client = createHttpClient({ host });
  assert.deepEqual(
    await (
      await client.request("/i/api/example", {
        credentials: "include",
        cacheMode: "off",
      })
    ).json(),
    { ok: true },
  );
  assert.equal(gmCalls, 1);
  assert.equal(fetchCalls, 1);
  client.dispose();
});

test("auto transport never replays failed POST mutations", async () => {
  let nativeCalls = 0;
  const host = {
    location: { href: "https://x.com/home", origin: "https://x.com" },
    GM_xmlhttpRequest: (options) => {
      queueMicrotask(() => options.onerror());
      return { abort() {} };
    },
    fetch: async () => {
      nativeCalls++;
      return new Response("unexpected");
    },
  };
  const client = createHttpClient({ host });
  await assert.rejects(() => client.request("/i/api/write", { method: "POST" }), /GM request failed/);
  assert.equal(nativeCalls, 0);
  client.dispose();
});

test("explicit native fetch and absent GM use the existing transport contract", async () => {
  let gmCalls = 0;
  let nativeCalls = 0;
  const host = {
    location: { href: "https://x.com/home", origin: "https://x.com" },
    GM_xmlhttpRequest: (options) => {
      gmCalls++;
      return gmResponse("from GM")(options);
    },
    fetch: async () => {
      nativeCalls++;
      return new Response("from fetch");
    },
  };
  const client = createHttpClient({ host });
  assert.equal(await (await client.request("/i/api/read", { transport: "fetch" })).text(), "from fetch");
  assert.equal(gmCalls, 0);
  assert.equal(nativeCalls, 1);
  client.dispose();

  const noGm = createHttpClient({
    host: {
      location: { href: "https://x.com/home", origin: "https://x.com" },
      fetch: async () => new Response("native POST", { status: 200 }),
    },
  });
  assert.equal(await (await noGm.request("/i/api/write", { method: "POST" })).text(), "native POST");
  noGm.dispose();
});

test("native HTTP error responses do not trigger fallback retries", async () => {
  let nativeCalls = 0;
  const host = {
    location: { href: "https://x.com/home", origin: "https://x.com" },
    GM_xmlhttpRequest: (options) => {
      queueMicrotask(() =>
        options.onload({
          status: 429,
          statusText: "Rate limited",
          response: new ArrayBuffer(0),
          responseHeaders: "",
        }),
      );
      return { abort() {} };
    },
    fetch: async () => {
      nativeCalls++;
      return new Response("unexpected");
    },
  };
  const client = createHttpClient({ host });
  assert.equal((await client.request("/i/api/read")).status, 429);
  assert.equal(nativeCalls, 0);
  client.dispose();
});

test("DOM cache shares observers and avoids unrelated attribute invalidation under load", () => {
  const previous = globalThis.MutationObserver;
  const observers = [];
  class FakeObserver {
    records = [];
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe() {}
    disconnect() { this.disconnected = true; }
    takeRecords() { return this.records.splice(0); }
  }
  globalThis.MutationObserver = FakeObserver;
  let calls = 0;
  const node = {};
  const root = { nodeType: 9, querySelector() { calls++; return node; } };
  const a = createDomEngine({ root });
  const b = createDomEngine({ root });
  try {
    const start = performance.now();
    for (let i = 0; i < 1000; i++) {
      a.one('[data-testid="tweet"]');
      b.one('[data-testid="tweet"]');
      observers[0].records.push({ type: "attributes", attributeName: "class" });
    }
    assert.equal(observers.length, 1);
    assert.equal(calls, 2);
    assert.equal(a.stats.hits + b.stats.hits, 1998);
    observers[0].records.push({ type: "attributes", attributeName: "data-testid" });
    a.one('[data-testid="tweet"]');
    b.one('[data-testid="tweet"]');
    assert.equal(calls, 4);
    a.dispose();
    assert.equal(observers[0].disconnected, undefined);
    console.info("DOM cache synthetic benchmark", { queries: 2002, nativeCalls: calls, observers: observers.length, elapsedMs: performance.now() - start });
  } finally {
    a.dispose();
    b.dispose();
    if (previous === undefined) delete globalThis.MutationObserver;
    else globalThis.MutationObserver = previous;
  }
  assert.equal(observers[0].disconnected, true);
});
