import { describe, it, expect } from "vitest";
import { envelope, readPayload, readCommand } from "../../src/shared/inspector/protocol";
describe("Inspector bridge", () => {
  it("accepts legacy event envelopes", () => { const p = {kind:"event",session:"abc",channel:"network",data:{status:200}}; expect(readPayload(envelope(p))).toEqual(p); });
  it("rejects malformed snapshots", () => expect(readPayload(envelope({kind:"snapshot",session:"abc",html:42}))).toBeNull());
  it("accepts selection metadata", () => { const p = {kind:"selection",session:"abc",selector:"#app",tag:"div",attributes:["id"]}; expect(readPayload(envelope(p))).toEqual(p); });
  it("validates commands", () => { expect(readCommand({rodInspector:1,kind:"ready"})).toEqual({kind:"ready"}); expect(readCommand({rodInspector:1,kind:"highlight",selector:42})).toBeNull(); });
});
