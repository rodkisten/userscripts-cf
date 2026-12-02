type Listener = (mutations: readonly MutationRecord[]) => void;
const observers = new WeakMap<Document, { observer: MutationObserver; listeners: Set<Listener> }>();

export function observeFeatureDom(document: Document, listener: Listener): () => void {
  let shared = observers.get(document);
  if (!shared) {
    const listeners = new Set<Listener>();
    const Observer = document.defaultView?.MutationObserver ?? MutationObserver;
    const observer = new Observer((mutations) => {
      for (const notify of [...listeners]) {
        try { notify(mutations); } catch (error) { console.error("[Broto DOM]", error); }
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

  update(definitions: readonly { id: string; selector: string }[], mutations: readonly MutationRecord[]): void {
    if (!mutations.length || !definitions.length) return;
    for (const { id, selector } of definitions) {
      const found = this.get(id, selector) as Set<Element>;
      const changed = new Set<Element>();
      for (const mutation of mutations) {
        if (mutation.type === "attributes") {
          // Attribute selectors and ancestor combinators may change matching descendants.
          if (mutation.target.nodeType === 1) changed.add(mutation.target as Element);
        } else {
          if (mutation.target.nodeType === 1) changed.add(mutation.target as Element);
          for (const child of mutation.addedNodes) if (child.nodeType === 1) changed.add(child as Element);
          for (const child of mutation.removedNodes) if (child.nodeType === 1) changed.add(child as Element);
        }
      }

      // Prune detached elements, but retain nodes moved within the same mutation batch.
      for (const element of found) {
        if (!element.isConnected || !this.document.contains(element)) found.delete(element);
      }
      for (const root of changed) {
        // Ancestor and sibling selectors require a conservative subtree refresh.
        const affected = root.parentElement ?? root;
        for (const element of found) {
          if (affected === element || affected.contains(element)) found.delete(element);
        }
        if (!affected.isConnected || !this.document.contains(affected)) continue;
        if (affected.matches(selector)) found.add(affected);
        for (const element of affected.querySelectorAll(selector)) found.add(element);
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
