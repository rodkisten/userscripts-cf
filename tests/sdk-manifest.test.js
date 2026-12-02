import { describe, expect, it } from "vitest";
import { readSDKManifest } from "../build/sdk-manifest.mjs";

const prefix = 'import { defineScript as script } from "@/runtime/broto/sdk.js";';

describe("Broto static manifest", () => {
  it("extracts literal metadata without executing setup", () => {
    const source =
      prefix +
      'export default script({id:"demo",metadata:{name:"Demo",matches:["https://example.com/*"],unified:false},setup(){throw Error("never execute")}})';
    expect(readSDKManifest(source, "demo")).toEqual({
      id: "demo",
      name: "Demo",
      matches: ["https://example.com/*"],
      unified: false,
    });
  });

  it("rejects dynamic metadata and mismatched IDs", () => {
    expect(() =>
      readSDKManifest(prefix + 'export default script({id:"demo",metadata:{matches:urls}})', "demo"),
    ).toThrow("static");
    expect(() =>
      readSDKManifest(
        prefix + 'export default script({id:"other",metadata:{matches:["https://example.com/*"]}})',
        "demo",
      ),
    ).toThrow("folder");
  });

  it("leaves legacy modules alone", () => {
    expect(readSDKManifest("export default { init() {} };", "demo")).toBeNull();
  });
});
