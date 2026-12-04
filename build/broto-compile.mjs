import { parseBrotoManifest, normalizeImportSource } from "./broto-manifest.mjs";
import { resolveManifestCapabilities } from "./broto-registry.mjs";

export function compileBrotoScript(source, filename, registry, options = {}) {
  const manifest = parseBrotoManifest(source, filename, options);
  const canonical = { ...manifest, capabilities: manifest.capabilities.map(capability => ({
    ...capability, source: normalizeImportSource(capability.source, filename, options.root),
  })) };
  const permissions = resolveManifestCapabilities(canonical, registry);
  return { ...canonical, ...permissions };
}

// The bundler must resolve these two imports and emit one classic IIFE.
export function generateBrotoEntrypoint(entry, runtime) {
  for (const value of [entry, runtime]) {
    if (typeof value !== "string" || !value || /[\r\n]/.test(value)) throw new Error("BROTO E140: Invalid entry module");
  }
  return [
    "import manifest from " + JSON.stringify(entry) + ";",
    "import { startScript } from " + JSON.stringify(runtime) + ";",
    "void startScript(manifest).catch(error => console.error('[Broto]', error));",
  ].join("\n");
}
