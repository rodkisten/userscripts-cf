type Listener = (mutations: readonly MutationRecord[]) => void;

const observers = new WeakMap<Document, { observer: MutationObserver; listeners: Set<Listener> }>();

export function observeFeatureDom(document: Document, listener: Listener): () => void {
  let shared = observers.get(document);
  if (!shared) {
    const listeners = new Set<Listener>();
    const Observer = document.defaultView?.MutationObserver ?? MutationObserver;
    const observer = new Observer((mutations) => {
      for (const notify of [...listeners]) {
        try {
          notify(mutations);
        } catch (error) {
          console.error("[Broto DOM]", error);
        }
      }
    });
    observer.observe(document, { childList: true, subtree: true, attributes: true });
    shared = { observer, listeners };
    observers.set(document, shared);
  }
  const current = shared;
  current.listeners.add(listener);
  return () => {
    if (!current.listeners.delete(listener)) return;
    if (!current.listeners.size) {
      current.observer.disconnect();
      if (observers.get(document) === current) observers.delete(document);
    }
  };
}

export class IncrementalElements {
  private readonly matches = new Map<string, Set<Element>>();

  constructor(private readonly document: Document) {}

  get(id: string, selector: string): ReadonlySet<Element> {
    let found = this.matches.get(id);
    if (!found) {
      found = new Set(this.document.querySelectorAll(selector));
      this.matches.set(id, found);
    }
    return found;
  }

  clear(id?: string): void {
    if (id !== undefined) this.matches.delete(id);
    else this.matches.clear();
  }

  update(
    definitions: readonly { id: string; selector: string }[],
    mutations: readonly MutationRecord[],
  ): void {
    if (!mutations.length || !definitions.length) return;
    for (const { id, selector } of definitions) {
      const found = this.get(id, selector) as Set<Element>;
      // Structural selectors depend on siblings or on the absence of children.
      // For these cases favor a full scan over stale element ownership.
      if (/:has\(|:nth-|:(?:first|last|only)-(?:child|of-type)|:empty|[+~]/i.test(selector)) {
        this.matches.set(id, new Set(this.document.querySelectorAll(selector)));
        continue;
      }

      const descendantSelector = /[\s>]/.test(selector);
      const collect = (root: Element) => {
        if (!root.isConnected || !this.document.contains(root)) return;
        if (root.matches(selector)) found.add(root);
        for (const element of root.querySelectorAll(selector)) found.add(element);
      };

      for (const mutation of mutations) {
        if (mutation.type === "attributes") {
          if (mutation.target.nodeType !== 1) continue;
          const root = mutation.target as Element;
          if (!descendantSelector) {
            found.delete(root);
            if (root.isConnected && this.document.contains(root) && root.matches(selector)) found.add(root);
          } else {
            // An ancestor class or attribute can change descendant eligibility.
            for (const element of found) {
              if (element === root || root.contains(element)) found.delete(element);
            }
            collect(root);
          }
          continue;
        }

        if (mutation.type !== "childList") continue;
        for (const removed of mutation.removedNodes) {
          if (removed.nodeType !== 1) continue;
          const root = removed as Element;
          for (const element of found) {
            if (element !== root && !root.contains(element)) continue;
            if (!element.isConnected || !this.document.contains(element) || !element.matches(selector)) {
              found.delete(element);
            }
          }
        }
        for (const added of mutation.addedNodes) {
          if (added.nodeType === 1) collect(added as Element);
        }
      }
    }
  }
}

export class ElementIdentity {
  private readonly ids = new WeakMap<Element, number>();
  private serial = 0;

  get(element: Element): number {
    let id = this.ids.get(element);
    if (id === undefined) {
      id = ++this.serial;
      this.ids.set(element, id);
    }
    return id;
  }
}
