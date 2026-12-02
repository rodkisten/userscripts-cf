import { describe, expect, it } from "vitest";
import { createVendorPlan, groupVendorImports, publishVendors } from "../build/vendor.mjs";
import { readFileSync } from "node:fs";

describe("page runtime source preservation", () => {
  it("does not enable whole-page minification even when requested", () => {
    const source = readFileSync(new URL("../build/bundle-runtime.mjs", import.meta.url), "utf8");
    expect(source).not.toContain("ROD_COMPACT_PAGE");
    expect(source).not.toContain("rod-compact-page-entry");
    expect(source).toContain("let bundled = cssPrelude + chunk.code;");
  });
  it("keeps local banners independently from dependencies", () => {
    const source = readFileSync(new URL("../vite.config.js", import.meta.url), "utf8");
    expect(source).toContain("fileBanners({ ignoreNodeModules: true })");
    expect(source).toContain("minify: false");
  });
});

describe("RodVendor discovery", () => {
  it("collects eligible imports once, including parser subpaths", () => {
    const plan = createVendorPlan();
    expect(plan.external("prettier/standalone")).toBe(true);
    expect(plan.external("prettier/plugins/typescript")).toBe(true);
    expect(plan.external("prettier/standalone")).toBe(true);
    expect([...plan.imports]).toEqual(["prettier/standalone", "prettier/plugins/typescript"]);
  });
  it("keeps local and identity-sensitive dependencies internal", () => {
    const plan = createVendorPlan();
    for (const id of ["./local.ts", "@/runtime", "react", "@codemirror/state", "prettier/unknown"]) {
      expect(plan.external(id)).toBe(false);
    }
    expect(plan.imports.size).toBe(0);
  });
  it("uses deterministic distinct global identifiers", () => {
    const a = createVendorPlan();
    const b = createVendorPlan();
    expect(a.globals("prettier/standalone")).toBe(b.globals("prettier/standalone"));
    expect(a.globals("prettier/standalone")).not.toBe(a.globals("prettier/plugins/babel"));
  });
});

describe("RodVendor editor identity", () => {
  it("groups editor imports deterministically", () => {
    expect(groupVendorImports(["@lezer/common", "@codemirror/state", "@codemirror/state"])).toEqual([
      { id: "codemirror", imports: ["@codemirror/state", "@lezer/common"] },
    ]);
  });
  it("rejects retained editor modules only when externalized", () => {
    const plan = createVendorPlan({ editor: true });
    expect(plan.external("@codemirror/state")).toBe(true);
    expect(() => plan.assertNoEditorOverlap(["/repo/node_modules/@codemirror/state/dist/index.js"])).toThrow(
      "identity overlap",
    );
    expect(() => plan.assertNoEditorOverlap(["/repo/src/editor.ts"])).not.toThrow();
  });
});

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";

it("publishes a real Prettier IIFE and formats through its exported namespace", async () => {
  const out = await mkdtemp(path.join(tmpdir(), "rod-vendor-"));
  try {
    const plan = createVendorPlan();
    for (const id of ["prettier/standalone", "prettier/plugins/babel", "prettier/plugins/estree"])
      plan.external(id);
    const { manifest } = await publishVendors(process.cwd(), out, "https://example.com", plan);
    const realm = vm.createContext({ console, setTimeout, clearTimeout, TextEncoder, TextDecoder });
    for (const artifact of manifest)
      vm.runInContext(await readFile(path.join(out, "vendor", artifact.file), "utf8"), realm);
    const get = (id) => vm.runInContext(plan.globals(id), realm);
    const result = await get("prettier/standalone").format("const x={a:1}", {
      parser: "babel",
      plugins: [get("prettier/plugins/babel").default, get("prettier/plugins/estree").default],
    });
    expect(result).toBe("const x = { a: 1 };\n");
  } finally {
    await rm(out, { recursive: true, force: true });
  }
}, 60000);

describe("React vendor identity", () => {
  it("groups React entrypoints and rejects retained copies", () => {
    const plan = createVendorPlan({ react: true });
    for (const id of ["react", "react-dom/client", "react/jsx-runtime", "react-dom"])
      expect(plan.external(id)).toBe(true);
    expect(groupVendorImports(plan.imports)).toEqual([
      { id: "react", imports: ["react", "react-dom", "react-dom/client", "react/jsx-runtime"] },
    ]);
    expect(() => plan.assertNoReactOverlap(["/repo/node_modules/react/index.js"])).toThrow(
      "identity overlap",
    );
    expect(() => plan.assertNoReactOverlap(["/repo/src/react.ts"])).not.toThrow();
  });
  it("publishes React and its renderer in one executable IIFE", async () => {
    const out = await mkdtemp(path.join(tmpdir(), "rod-react-"));
    try {
      const plan = createVendorPlan({ react: true });
      for (const id of ["react", "react-dom/client", "react/jsx-runtime"]) plan.external(id);
      const { manifest } = await publishVendors(process.cwd(), out, "https://example.com", plan);
      expect(manifest).toHaveLength(1);
      const realm = vm.createContext({
        console,
        setTimeout,
        clearTimeout,
        MessageChannel: globalThis.MessageChannel,
      });
      vm.runInContext(await readFile(path.join(out, "vendor", manifest[0].file), "utf8"), realm);
      const get = (id) => vm.runInContext(plan.globals(id), realm);
      const element = get("react/jsx-runtime").jsx("div", { children: "Rod" });
      expect(get("react").isValidElement(element)).toBe(true);
      expect(typeof get("react-dom/client").createRoot).toBe("function");
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  }, 60000);
});

it("externalizes tailwind-merge only when opted in and runs its real IIFE", async () => {
  expect(createVendorPlan().external("tailwind-merge")).toBe(false);
  const plan = createVendorPlan({ utilities: true });
  expect(plan.external("tailwind-merge")).toBe(true);
  expect(plan.external("tailwind-merge")).toBe(true);
  expect(groupVendorImports(plan.imports)).toEqual([{ id: "tailwind-merge", imports: ["tailwind-merge"] }]);
  const out = await mkdtemp(path.join(tmpdir(), "rod-utilities-"));
  try {
    const { manifest } = await publishVendors(process.cwd(), out, "https://example.com", plan);
    expect(manifest).toHaveLength(1);
    expect(manifest[0].imports).toEqual(["tailwind-merge"]);
    const realm = vm.createContext({ console });
    vm.runInContext(await readFile(path.join(out, "vendor", manifest[0].file), "utf8"), realm);
    const twMerge = vm.runInContext(plan.globals("tailwind-merge"), realm).twMerge;
    expect(twMerge("p-2 p-4")).toBe("p-4");
    expect(twMerge("hover:p-2 hover:p-4")).toBe("hover:p-4");
  } finally {
    await rm(out, { recursive: true, force: true });
  }
}, 60000);

it("never externalizes the TypeScript compiler while retaining the Prettier parser", () => {
  expect(createVendorPlan().external("typescript")).toBe(false);
  expect(createVendorPlan({ typescript: true }).external("typescript")).toBe(false);
  expect(createVendorPlan().external("prettier/plugins/typescript")).toBe(true);
});

import {
  formatDocument,
  formatterPlugins,
  supportsFormatting,
} from "@/userscripts/github/editor/format-yaml.ts";

describe("formatter parser resolution", () => {
  it("selects only required parsers for simple formats", () => {
    expect(formatterPlugins("workflow.YAML")).toEqual(["yaml"]);
    expect(formatterPlugins("package.json")).toEqual(["babel", "estree"]);
    expect(formatterPlugins("style.css")).toEqual(["postcss"]);
    expect(supportsFormatting("image.png")).toBe(false);
  });
  it("uses the shared Babel parser for TypeScript and browser formats", () => {
    expect(formatterPlugins("main.ts")).toEqual(["babel", "estree"]);
    expect(formatterPlugins("main.tsx")).toEqual(["babel", "estree"]);
    expect(formatterPlugins("main.mts")).toEqual(["babel", "estree"]);
    expect(formatterPlugins("main.jsx")).toEqual(["babel", "estree"]);
    expect(formatterPlugins("index.html")).toEqual(["html", "babel", "estree", "postcss"]);
    expect(formatterPlugins("README.md")).toEqual(["markdown", "html", "babel", "estree"]);
  });
  it("preserves TypeScript generics, decorators and TSX output", async () => {
    const cases = [
      ["main.ts", "const value:number=1", "const value: number = 1;\n"],
      [
        "view.tsx",
        "const View=({name}:{name:string})=><div>{name}</div>",
        "const View = ({ name }: { name: string }) => <div>{name}</div>;\n",
      ],
      [
        "decorator.ts",
        "@sealed class Example { constructor(public value:string){} }",
        "@sealed\nclass Example {\n  constructor(public value: string) {}\n}\n",
      ],
      ["generic.ts", "const id=<T,>(value:T):T=>value;", "const id = <T>(value: T): T => value;\n"],
      ["module.mts", "export type Box<T>={value:T};", "export type Box<T> = { value: T };\n"],
    ];
    for (const [filename, source, expected] of cases)
      expect(await formatDocument(source, filename)).toBe(expected);
  });
  it("formats concurrent documents and rejects unsupported formats", async () => {
    const results = await Promise.all([
      formatDocument("a:  1", "a.yaml"),
      formatDocument("b:  2", "b.yml"),
      formatDocument('{"a":1}', "package.json"),
      formatDocument("a{color:red}", "style.css"),
      formatDocument("const x:number=1", "main.ts"),
    ]);
    expect(results).toEqual([
      "a: 1\n",
      "b: 2\n",
      '{\n  "a": 1\n}\n',
      "a {\n  color: red;\n}\n",
      "const x: number = 1;\n",
    ]);
    await expect(formatDocument("x", "image.png")).rejects.toThrow("Unsupported formatter");
  });
});
