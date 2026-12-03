import { test } from "vitest";
import assert from "node:assert/strict";
import { diagnosticPrelude } from "../build/diagnostics.mjs";
import { install } from "../build/bridge.js";
import { readRuntimeDiagnostic } from "@/runtime/diagnostic-events.js";

test("serialized diagnostic prelude emits sanitized custom events", () => {
  const source = diagnosticPrelude.toString();
  assert.match(source, /rod-diagnostics:event/);
  assert.match(source, /new root\.CustomEvent\(diagnosticEvent/);
  assert.match(source, /message: String\(record\.message/);
  assert.match(source, /stack: String\(record\.stack/);
  assert.doesNotMatch(source, /detail:\s*error/);
  assert.match(source, /state\.testRemote = \(\) =>/);
  assert.match(source, /diagnostics\.manual-test/);
  assert.match(source, /responseBody\.ok === true/);
  assert.match(source, /INVALID_RESPONSE: capture endpoint did not acknowledge JSON ok/);
});

test("page bridge uses the injected script element as a synchronous cross-world acknowledgement", () => {
  const source = install.toString();
  assert.match(source, /document\.currentScript/);
  assert.match(source, /data-userscripts-cf-boot/);
  assert.match(source, /acknowledge\(script\.getAttribute/);
});

test("runtime diagnostic reader rejects oversized or malformed page events", () => {
  const valid = {
    version: 1,
    kind: "dom-miss",
    script: "rodx-studio",
    source: "runtime.dom",
    operation: "querySelector",
    selector: "main",
    time: new Date().toISOString(),
    url: "https://x.com/home",
  };
  assert.deepEqual(readRuntimeDiagnostic(valid), valid);
  assert.equal(readRuntimeDiagnostic({ ...valid, selector: "x".repeat(2049) }), null);
  assert.equal(readRuntimeDiagnostic({ ...valid, kind: "arbitrary-page-event" }), null);
});
