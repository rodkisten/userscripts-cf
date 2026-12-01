import { test } from "vitest";
import assert from "node:assert/strict";
import { diagnosticPrelude } from "../build/diagnostics.mjs";

test("serialized diagnostic prelude emits sanitized custom events", () => {
  const source = diagnosticPrelude.toString();
  assert.match(source, /rod-diagnostics:event/);
  assert.match(source, /new root\.CustomEvent\(diagnosticEvent/);
  assert.match(source, /message: String\(record\.message/);
  assert.match(source, /stack: String\(record\.stack/);
  assert.doesNotMatch(source, /detail:\s*error/);
});
