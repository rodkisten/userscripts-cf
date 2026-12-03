import { test } from "node:test";
import assert from "node:assert/strict";
import { publicationVersion } from "./version-registry.mjs";

test("CI publication version is stable across matrix jobs", () => {
  assert.equal(
    publicationVersion("0.1.0", { GITHUB_RUN_ID: "47086168273", GITHUB_RUN_ATTEMPT: "2" }),
    "0.1.0.47086168273.2",
  );
});
test("local builds preserve release version", () => {
  assert.equal(publicationVersion("0.1.0", {}), "0.1.0");
});
test("rejects malformed publication metadata", () => {
  assert.throws(() => publicationVersion("0.1.0", { GITHUB_RUN_ID: "invalid" }));
});
