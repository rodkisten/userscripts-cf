export interface StyleRegistry {
  add(css: string, target: ParentNode, key?: string): HTMLStyleElement;

  dispose(): void;
}

interface StyleEntry {
  node: HTMLStyleElement;
  anonymous: Set<string>;
  named: Map<string, string>;
}

export function createStyleRegistry(document: Document, name: string): StyleRegistry {
  const entries = new Map<ParentNode, StyleEntry>();

  let disposed = false;

  function add(css: string, target: ParentNode, key?: string): HTMLStyleElement {
    if (disposed) {
      throw new Error("Style registry already disposed");
    }

    let entry = entries.get(target);

    if (!entry) {
      const node = document.createElement("style");

      node.setAttribute("data-rod-userscript", name);

      entry = {
        node,
        anonymous: new Set(),
        named: new Map(),
      };

      entries.set(target, entry);
    }

    const content = String(css);

    if (key) {
      // Estilos nomeados podem ser atualizados.
      entry.named.set(key, content);
    } else {
      // Estilos anônimos idênticos são deduplicados.
      entry.anonymous.add(content);
    }

    const combined = [...new Set([...entry.anonymous, ...entry.named.values()])].join("\n\n");

    // Evita reprocessar o CSS quando nada mudou.
    if (entry.node.textContent !== combined) {
      entry.node.textContent = combined;
    }

    // Recupera a folha caso tenha sido removida pelo site.
    if (entry.node.parentNode !== target) {
      target.append(entry.node);
    }

    return entry.node;
  }

  function dispose() {
    if (disposed) return;

    disposed = true;

    for (const entry of entries.values()) {
      entry.node.remove();
      entry.anonymous.clear();
      entry.named.clear();
    }

    entries.clear();
  }

  return { add, dispose };
}
