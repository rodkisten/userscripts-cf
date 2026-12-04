import { parseSync } from "rolldown/utils";

const cache = new Map();
const maxEntries = 128;

function deepFreeze(root) {
  const stack = [root];
  const seen = new Set();
  while (stack.length) {
    const current = stack.pop();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    for (const value of Object.values(current)) {
      if (value && typeof value === "object" && !Object.isFrozen(value)) {
        stack.push(value);
      }
    }
    Object.freeze(current);
  }
  return root;
}

export function parseSource(filename, source, { sourceType = "unambiguous" } = {}) {
  const cacheKey = `${sourceType}\0${filename}`;
  const cached = cache.get(cacheKey);
  if (cached?.source === source) {
    cache.delete(cacheKey);
    cache.set(cacheKey, cached);
    return cached.result;
  }
  const result = parseSync(filename, source, { sourceType });
  if (result.errors.length) throw new Error("BROTO E119: " + filename + ": " + JSON.stringify(result.errors));
  // Materialize and freeze the AST once so consumers cannot mutate cached nodes.
  const value = deepFreeze({ program: result.program, module: result.module, comments: result.comments });
  cache.delete(cacheKey);
  cache.set(cacheKey, { source, result: value });
  if (cache.size > maxEntries) cache.delete(cache.keys().next().value);
  return value;
}

export function clearSourceParserCache() {
  cache.clear();
}
