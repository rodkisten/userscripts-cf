import { defineCapability } from "./core.js";

export function styles() {
  return defineCapability({
    id: "styles",
    create(_context, signal) {
      const entries = new Map<ParentNode, Map<string, { node: HTMLStyleElement; refs: number }>>();
      function add(css: string, target: HTMLElement | ShadowRoot = document.head ?? document.documentElement) {
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        let group = entries.get(target);
        if (!group) entries.set(target, group = new Map());
        let entry = group.get(css);
        if (!entry) {
          const node = target.ownerDocument.createElement("style");
          node.dataset.brotoStyle = "";
          node.textContent = css;
          entry = { node, refs: 0 };
          group.set(css, entry);
        }
        if (entry.node.parentNode !== target) target.append(entry.node);
        entry.refs++;
        let released = false;
        return () => {
          if (released) return;
          released = true;
          if (--entry.refs === 0) {
            entry.node.remove();
            group.delete(css);
            if (!group.size && entries.get(target) === group) entries.delete(target);
          }
        };
      }
      return { api: Object.freeze({ add }), dispose() {
        for (const group of entries.values()) for (const entry of group.values()) entry.node.remove();
        entries.clear();
      } };
    },
  });
}
