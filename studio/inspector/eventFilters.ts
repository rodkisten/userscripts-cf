export type RuntimeEvent = { name?: string; namespace?: string; scope?: string; time?: string; transport?: string; listeners?: number };
export function filterEvents(entries: RuntimeEvent[], query: string, scope: string, namespace: string) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return entries.filter(entry => entry && (scope === "all" || entry.scope === scope) && (namespace === "all" || entry.namespace === namespace) && terms.every(term => [entry.name, entry.namespace, entry.scope, entry.transport].join(" ").toLowerCase().includes(term)));
}
