// Prefer the sandbox when a target includes it; page-only targets still get a Dock.
export function dockWorld(definitions) {
  if (definitions.some((definition) => definition.world === "sandbox")) return "sandbox";
  return definitions.length ? "page" : null;
}
