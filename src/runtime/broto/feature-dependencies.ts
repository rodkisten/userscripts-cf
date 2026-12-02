export interface DependencyNode {
  readonly id: string;
  readonly scope: string;
  readonly dependencies?: readonly string[];
}

export function resolveDependencies<T extends DependencyNode>(
  root: T,
  definitions: ReadonlyMap<string, T>,
): T[] {
  const ordered: T[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(node: T): void {
    if (visiting.has(node.id))
      throw new Error("Feature dependency cycle: " + [...visiting, node.id].join(" -> "));
    if (visited.has(node.id)) return;
    visiting.add(node.id);
    for (const id of node.dependencies ?? []) {
      const dependency = definitions.get(id);
      if (!dependency) throw new Error("Missing feature dependency: " + id);
      if (dependency.scope !== "global") throw new Error("Dependency must have global scope: " + id);
      visit(dependency);
    }
    visiting.delete(node.id);
    visited.add(node.id);
    ordered.push(node);
  }
  visit(root);
  return ordered;
}
