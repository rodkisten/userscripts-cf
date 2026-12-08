import { describe, expect, it } from "vitest";
import ts from "typescript";
import { transformDomQueries } from "../build/dom-query-transform.mjs";

function execute(code, receiver, selector) {
  const transformed = transformDomQueries(code, "src/userscripts/test.ts");
  expect(transformed).not.toBeNull();
  const js = ts.transpileModule(transformed.replace(/^import .*;\n/, ""), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const invoke = (_scope, _method, target, original, value) => Reflect.apply(original, target, [value]);
  return new Function("__rodInvokeDomQuery", "receiver", "selector", js)(invoke, receiver, selector);
}

describe("DOM query transform", () => {
  it("preserves receiver, getter and argument evaluation order", () => {
    const calls = [];
    const target = { get querySelector() { calls.push("getter"); return function (value) { expect(this).toBe(target); calls.push(value); return target; }; } };
    expect(execute("return receiver().querySelector(selector());", () => { calls.push("receiver"); return target; }, () => { calls.push("selector"); return "value"; })).toBe(target);
    expect(calls).toEqual(["receiver", "getter", "selector", "value"]);
  });
  it("short circuits optional receivers", () => {
    expect(execute("return receiver()?.querySelector(selector());", () => null, () => { throw new Error("unexpected evaluation"); })).toBeUndefined();
  });
  it("preserves generic queries", () => {
    expect(execute("return receiver().querySelector<HTMLDivElement>(selector());", () => ({ querySelector: (value) => value }), () => "ok")).toBe("ok");
  });
  it("preserves nested calls", () => {
    const target = { querySelector: () => target };
    expect(execute("return receiver().querySelector(selector()).querySelector(selector());", () => target, () => "ok")).toBe(target);
  });
});
