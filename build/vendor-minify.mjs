import { transform } from "rolldown/utils";

// Match path segments, including pnpm's nested node_modules directories.
export function isVendorModule(id) {
  return (
    !id.startsWith("\0") &&
    /(?:^|\/)node_modules\//.test(id.split("?")[0].replaceAll("\\", "/")) &&
    /\.(?:[cm]?js|jsx|tsx?)$/.test(id.split("?")[0])
  );
}

export function vendorMinify() {
  return {
    name: "rod-vendor-minify",
    enforce: "post",
    async transform(code, id) {
      if (!isVendorModule(id)) return null;
      const result = await transform(id.split("?")[0], code, {
        target: "safari15",
        minify: { compress: true, mangle: true, whitespace: true },
      });
      if (result.errors?.length)
        throw new Error("Vendor minification failed: " + id + " " + JSON.stringify(result.errors));
      return { code: result.code, map: result.map ?? null };
    },
  };
}
