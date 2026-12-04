import { parseSync } from "rolldown/utils";

const cache = new Map();
const maxEntries = 128;

export function parseSource(filename, source) {
  const cached = cache.get(filename);
  if (cached?.source === source) {
    cache.delete(filename);
    cache.set(filename, cached);
    return cached.result;
  }
  const result = parseSync(filename, source, { sourceType: "module" });
  if (result.errors.length) throw new Error("BROTO E119: " + filename + ": " + JSON.stringify(result.errors));
  // Materialize the AST once, not once per consumer.
  const value = { program: result.program, module: result.module, comments: result.comments };
  cache.delete(filename);
  cache.set(filename, { source, result: value });
  if (cache.size > maxEntries) cache.delete(cache.keys().next().value);
  return value;
}

export function clearSourceParserCache() { cache.clear(); }
