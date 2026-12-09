import { transform } from "rolldown/utils";
import { createHash } from "node:crypto";

// Shared across target builds in this process. Bound memory and deduplicate in-flight work.
const CACHE_KEY = Symbol.for("rodkisten.userscripts.vendor-minify.safari15.v1");
const state = globalThis[CACHE_KEY] ??= {
  cache: new Map(),
  bytes: 0,
  metrics: { hits: 0, misses: 0, evictions: 0 },
};
const { cache, metrics } = state;
const MAX_CACHE_BYTES = 32 * 1024 * 1024;

export function vendorCacheMetrics() {
  return { ...metrics, entries: cache.size, bytes: state.bytes };
}

// Match path segments, including pnpm's nested node_modules directories.
export function isVendorModule(id) {
  return (
    !id.startsWith("\0") &&
    /(?:^|\/)node_modules\//.test(id.split("?")[0].replaceAll("\\", "/")) &&
    /\.(?:[cm]?js|jsx|tsx?)$/.test(id.split("?")[0])
  );
}

function trimCache() {
  while (state.bytes > MAX_CACHE_BYTES || cache.size > 4096) {
    const [key, entry] = cache.entries().next().value;
    cache.delete(key);
    state.bytes -= entry.bytes;
    metrics.evictions++;
  }
}

export function vendorMinify() {
  return {
    name: "rod-vendor-minify",
    enforce: "post",
    transform: {
      filter: { id: /(?:^|[/\\])node_modules[/\\]/ },
      async handler(code, id) {
      if (!isVendorModule(id)) return null;
      const sourceMap = process.env.ROD_VENDOR_ATTRIBUTION === "1" || process.env.ROD_VENDOR_COMPACT === "1";
      const key = createHash("sha256").update(sourceMap ? "mapped:" : "plain:").update(id).update("\\0").update(code).digest("hex");
      const hit = cache.get(key);
      if (hit) {
        metrics.hits++;
        cache.delete(key);
        cache.set(key, hit);
        return hit.promise;
      }
      metrics.misses++;
      const entry = { bytes: Buffer.byteLength(code), promise: null };
      entry.promise = (async () => {
        const result = await transform(id.split("?")[0], code, {
          target: "safari15",
          sourcemap: sourceMap,
          minify: { compress: true, mangle: true, whitespace: true },
        });
        if (result.errors?.length)
          throw new Error("Vendor minification failed: " + id + " " + JSON.stringify(result.errors));
        return { code: result.code, map: result.map ?? null };
      })().then((result) => {
        if (cache.get(key) === entry) {
          const bytes = Buffer.byteLength(result.code) + Buffer.byteLength(JSON.stringify(result.map));
          state.bytes += bytes - entry.bytes;
          entry.bytes = bytes;
          trimCache();
        }
        return result;
      }).catch((error) => {
        if (cache.get(key) === entry) {
          cache.delete(key);
          state.bytes -= entry.bytes;
        }
        throw error;
      });
      cache.set(key, entry);
      state.bytes += entry.bytes;
      trimCache();
      return entry.promise;
      },
    },
  };
}
