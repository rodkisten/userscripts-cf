// Build-only registry. Never import runtime factories to discover metadata.
export function resolveManifestCapabilities(manifest, registry) {
  const active = new Set();
  const resolved = new Map();
  const grants = new Set();
  const connects = new Set();
  function visit(id, chain = []) {
    if (active.has(id)) throw new Error("BROTO E130: Capability cycle: " + [...chain, id].join(" -> "));
    if (resolved.has(id)) return;
    const descriptor = registry.find(item => item.id === id);
    if (!descriptor) throw new Error("BROTO E131: Unknown capability " + id);
    active.add(id);
    for (const dependency of descriptor.dependencies ?? []) visit(dependency, [...chain, id]);
    active.delete(id);
    resolved.set(id, descriptor);
    for (const grant of descriptor.grants ?? []) grants.add(grant);
    for (const connect of descriptor.connects ?? []) connects.add(connect);
  }
  if (new Set(registry.map(item => item.id)).size !== registry.length) throw new Error("BROTO E132: Duplicate registry ID");
  const direct = manifest.capabilities.map(capability => {
    const matches = registry.filter(item => item.source === capability.source && item.name === capability.name);
    if (matches.length !== 1) throw new Error("BROTO E133: Unregistered or ambiguous factory " + capability.source + ":" + capability.name);
    const descriptor = matches[0];
    if (capability.options.length && !descriptor.validateOptions) throw new Error("BROTO E134: Unsupported factory options " + descriptor.id);
    if (descriptor.validateOptions && !descriptor.validateOptions(capability.options)) throw new Error("BROTO E134: Invalid factory options " + descriptor.id);
    visit(descriptor.id);
    for (const connect of descriptor.optionConnects?.(capability.options) ?? []) connects.add(connect);
    return { key: capability.key, id: descriptor.id, options: capability.options };
  });
  if (grants.has("none") && grants.size > 1) throw new Error("BROTO E135: Conflicting grants");
  for (const value of [...grants, ...connects]) {
    if (typeof value !== "string" || !value || /\s/.test(value)) throw new Error("BROTO E136: Invalid permission token");
  }
  return { direct, resolved: [...resolved.keys()], grants: [...grants].sort(), connects: [...connects].sort() };
}
