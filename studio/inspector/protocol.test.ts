import { describe, it, expect } from "vitest";
import { envelope, readPayload, readCommand } from "../../src/shared/inspector/protocol";
describe("Inspector bridge", () => {
  it("accepts legacy event envelopes", () => { const p = {kind:"event",session:"abc",channel:"network",data:{status:200}}; expect(readPayload(envelope(p))).toEqual(p); });
  it("rejects malformed snapshots", () => expect(readPayload(envelope({kind:"snapshot",session:"abc",html:42}))).toBeNull());
  it("accepts selection metadata", () => { const p = {kind:"selection",session:"abc",selector:"#app",tag:"div",attributes:["id"]}; expect(readPayload(envelope(p))).toEqual(p); });
  it("validates commands", () => { expect(readCommand({rodInspector:1,kind:"ready"})).toEqual({kind:"ready"}); expect(readCommand({rodInspector:1,kind:"highlight",selector:42})).toBeNull(); });
});

import { validStructure } from "../../src/shared/inspector/protocol";
describe("structural validation", () => {
  it("accepts bounded trees", () => expect(validStructure({ tag: "html", id: "1", children: [{ tag: "body", children: [] }] })).toBe(true));
  it("rejects cycles", () => { const node = { tag: "div", children: [] as unknown[] }; node.children.push(node); expect(validStructure(node)).toBe(false); });
  it("rejects excessive width", () => expect(validStructure({ tag: "html", children: Array.from({length: 3000}, () => ({tag:"div",children:[]})) })).toBe(false));
  it("rejects invalid tags", () => expect(validStructure({tag:"<script>",children:[]})).toBe(false));
});
