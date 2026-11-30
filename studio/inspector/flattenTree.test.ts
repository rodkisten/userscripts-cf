import { describe, it, expect } from "vitest";
import { flattenTree } from "./flattenTree";
describe("flattenTree", () => {
 const children = (n: string) => n === "root" ? ["a","b"] : n === "a" ? ["c"] : [];
 it("omits collapsed descendants", () => expect(flattenTree(["root"],new Set<string>(),children).map(r=>r.node)).toEqual(["root"]));
 it("preserves preorder and depth", () => expect(flattenTree(["root"],new Set(["root","a"]),children).map(r=>[r.node,r.depth])).toEqual([["root",0],["a",1],["c",2],["b",1]]));
 it("does not truncate wide branches", () => expect(flattenTree([-1],new Set([-1]),n=>n===-1?Array.from({length:1000},(_,i)=>i):[])).toHaveLength(1001));
});
