import { test } from "vitest";
import assert from "node:assert/strict";
import { runtimeHelpers } from "../build/runtime-helpers.mjs";

const transform = (source) => runtimeHelpers().transform(source, "/src/example.ts")?.code ?? source;

test("rewrites native calls only inside a context-bound function", () => {
  const output = transform(
    `fetch("/outside"); function init(ctx) { fetch("/inside"); document.querySelector(".x"); document.querySelectorAll(".x"); }`,
  );
  assert.match(output, /fetch\("\/outside"\)/);
  assert.match(output, /ctx\.http\.fetch\("\/inside"\)/);
  assert.match(output, /ctx\.dom\.querySelector\("\.x"\)/);
  assert.match(output, /ctx\.dom\.querySelectorAll\("\.x"\)/);
});

test("supports @keep single-line and multiline comments", () => {
  const output = transform(`function init(ctx) {
    // @keep
    fetch("/one");
    /* @keep */
    document.querySelector(".a");
    fetch("/two");
  }`);
  assert.match(output, /fetch\("\/one"\)/);
  assert.match(output, /document\.querySelector\("\.a"\)/);
  assert.match(output, /ctx\.http\.fetch\("\/two"\)/);
});

test("does not rewrite shadowed browser globals", () => {
  const output = transform(`function init(ctx) {
    { const fetch = customFetch; fetch("/local"); }
    { const document = localDocument; document.querySelector(".local"); }
    fetch("/global");
    document.querySelectorAll(".global");
  }`);
  assert.match(output, /fetch\("\/local"\)/);
  assert.match(output, /document\.querySelector\("\.local"\)/);
  assert.match(output, /ctx\.http\.fetch\("\/global"\)/);
  assert.match(output, /ctx\.dom\.querySelectorAll\("\.global"\)/);
});

test("does not rewrite calls when context is shadowed by a nested function", () => {
  const output = transform(`function init(ctx) {
    function inner(ctx) { fetch("/inner"); }
    fetch("/outer");
  }`);
  assert.match(output, /ctx\.http\.fetch\("\/outer"\)/);
});

test("rewrites inferred element queries without changing unrelated objects", () => {
  const output = transform(`function init(ctx) {
    const container = document.querySelector("#app");
    const item = container.querySelector(".item");
    const items = container.querySelectorAll(".item");
    const owner = container.closest("main");
    const service = createService();
    service.querySelector(".custom");
  }`);
  assert.match(output, /ctx\.dom\.scope\(container\)\.querySelector\("\.item"\)/);
  assert.match(output, /ctx\.dom\.scope\(container\)\.querySelectorAll\("\.item"\)/);
  assert.match(output, /ctx\.dom\.scope\(container\)\.closest\("main"\)/);
  assert.match(output, /service\.querySelector\("\.custom"\)/);
});

test("rewrites closest on typed element parameters", () => {
  const output = transform(`function inspect(ctx, element: HTMLElement) {
    return element.closest("article");
  }`);
  assert.match(output, /ctx\.dom\.scope\(element\)\.closest\("article"\)/);
});

test("rewrites modern and legacy GM calls but honors @keep", () => {
  const output = transform(`function init(ctx) {
    GM.getValue("token");
    GM_setValue("token", "value");
    GM.xmlHttpRequest({ url: "/api" });
    // @keep
    GM_getValue("native");
  }`);
  assert.match(output, /ctx\.gm\.modern\.getValue\("token"\)/);
  assert.match(output, /ctx\.gm\.legacy\.setValue\("token", "value"\)/);
  assert.match(output, /ctx\.gm\.modern\.xmlHttpRequest\(/);
  assert.match(output, /GM_getValue\("native"\)/);
});

test("rewrites GM aliases and optional calls", () => {
  const output = transform(`function init(ctx) {
    const read = GM.getValue;
    const legacyRead = GM_getValue;
    GM?.setValue?.("key", 1);
    GM_getValue?.("key");
  }`);
  assert.match(output, /const read = ctx\.gm\.modern\.getValue/);
  assert.match(output, /const legacyRead = ctx\.gm\.legacy\.getValue/);
  assert.match(output, /ctx\.gm\.modern\?\.setValue\?\.\("key", 1\)/);
  assert.match(output, /ctx\.gm\.legacy\.getValue\?\.\("key"\)/);
});

test("does not rewrite shadowed GM bindings", () => {
  const output = transform(`function init(ctx) {
    { const GM = custom; GM.getValue("local"); }
    { const GM_getValue = custom; GM_getValue("local"); }
    GM.getValue("native");
  }`);
  assert.match(output, /GM\.getValue\("local"\)/);
  assert.match(output, /GM_getValue\("local"\)/);
  assert.match(output, /ctx\.gm\.modern\.getValue\("native"\)/);
});

test("rewrites GM object destructuring and preserves property names", () => {
  const output = transform(`function init(ctx) {
    const { getValue, setValue: write } = GM;
    const api = GM;
    const options = { GM_getValue: true };
    const read = GM_getValue;
  }`);
  assert.match(output, /\{ getValue, setValue: write \} = ctx\.gm\.modern/);
  assert.match(output, /const api = ctx\.gm\.modern/);
  assert.match(output, /\{ GM_getValue: true \}/);
  assert.match(output, /const read = ctx\.gm\.legacy\.getValue/);
});

test("rewrites runtime helpers inside init, destructuring and nested callbacks", () => {
  const output = transform(`function init(ctx) {
    const { storage, menu: actions } = useContext();
    const { signal } = useRuntime();
    const { emit } = useRuntimeWorld();
    async function sync() { return useContext().http; }
  }`);
  assert.match(output, /\{ storage, menu: actions \} = ctx/);
  assert.match(output, /\{ signal \} = ctx/);
  assert.match(output, /\{ emit \} = ctx\.events\.shared/);
  assert.match(output, /return ctx\.http/);
});

test("does not rewrite locally shadowed helpers", () => {
  const output = transform(`function init(ctx) {
    const useContext = () => ({ local: true });
    const { local } = useContext();
  }`);
  assert.match(output, /const \{ local \} = useContext\(\)/);
});

test("binds shared factory helpers to the factory context in nested async methods", () => {
  const output = transform(`export function createBookmarks(ctx) {
    return {
      async start() {
        const { storage: db, signal } = useContext();
        await Promise.resolve();
        return useRuntime().id + db + signal;
      },
    };
  }`);
  assert.match(output, /\{ storage: db, signal \} = ctx/);
  assert.match(output, /return ctx\.id \+ db \+ signal/);
});

test("preserves explicitly imported runtime helper names", () => {
  const output = transform(`import { useContext, useRuntime as localRuntime } from "./runtime-context";
  function init(ctx) { return useContext() + localRuntime(); }`);
  assert.match(output, /return useContext\(\) \+ localRuntime\(\)/);
});

test("rejects module-scope context without an owning script", () => {
  assert.throws(() => transform("const shared = useContext();"), /Unbound useContext\(\).*example\.ts:1:16/);
});

test("lowers React TSX before Rolldown parses it and preserves ctx rewrites", () => {
  const source = `export function init(ctx: { http: { fetch: typeof fetch } }) {
    const element = <button onClick={() => fetch("/api")}>Ready</button>;
    return element;
  }`;
  const output = runtimeHelpers().transform(source, "/src/example.tsx")?.code;
  assert.ok(output);
  assert.ok(output.includes("react/jsx-runtime"));
  assert.ok(output.includes("jsx("));
  assert.ok(output.includes('ctx.http.fetch("/api")'));
  assert.ok(!output.includes("<button"));
  assert.ok(!output.includes("ctx: {"));
});

test("lowers TSX even without context rewrites", () => {
  const output = runtimeHelpers().transform(
    `export const Badge = ({ title }: { title: string }) => <span>{title}</span>;`,
    "/src/Badge.tsx",
  )?.code;
  assert.ok(output);
  assert.ok(output.includes("react/jsx-runtime"));
  assert.ok(!output.includes("<span"));
  assert.ok(!output.includes("title: string"));
});
