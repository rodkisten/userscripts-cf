type Listener = () => void;
const observers = new WeakMap<Document, { observer: MutationObserver; listeners: Set<Listener> }>();

export function observeFeatureDom(document: Document, listener: Listener): Listener {
  let shared = observers.get(document);
  if (!shared) {
    const listeners = new Set<Listener>();
    const observer = new MutationObserver(() => {
      for (const notify of [...listeners]) {
        try { notify(); } catch (error) { console.error("[Broto DOM]", error); }
      }
    });
    observer.observe(document, { childList: true, subtree: true });
    shared = { observer, listeners };
    observers.set(document, shared);
  }
  const current = shared;
  current.listeners.add(listener);
  return () => {
    if (!current.listeners.delete(listener)) return;
    if (!current.listeners.size) {
      current.observer.disconnect();
      observers.delete(document);
    }
  };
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
