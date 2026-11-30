export type TreeRow<T> = { node: T; depth: number; hasChildren: boolean };
export function flattenTree<T>(roots: readonly T[], expanded: ReadonlySet<T>, childrenOf: (node: T) => readonly T[]): TreeRow<T>[] {
  const rows: TreeRow<T>[] = [];
  const stack = roots.map(node => ({node, depth: 0})).reverse();
  while (stack.length) {
    const {node, depth} = stack.pop()!;
    const children = childrenOf(node);
    rows.push({node, depth, hasChildren: children.length > 0});
    if (expanded.has(node)) for (let i = children.length - 1; i >= 0; i--) stack.push({node: children[i], depth: depth + 1});
  }
  return rows;
}
