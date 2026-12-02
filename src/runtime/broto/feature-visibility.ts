type Callback = () => void;
type Shared = { observer: IntersectionObserver; callbacks: Map<Element, Set<Callback>> };
const observers = new WeakMap<Document, Shared>();

export function whenVisible(element: Element, callback: Callback): Callback {
  if (typeof IntersectionObserver === "undefined") {
    callback();
    return () => {};
  }
  const document = element.ownerDocument;
  let shared = observers.get(document);
  if (!shared) {
    const callbacks = new Map<Element, Set<Callback>>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const pending = callbacks.get(entry.target);
        if (!pending) continue;
        callbacks.delete(entry.target);
        observer.unobserve(entry.target);
        for (const notify of pending) {
          try {
            notify();
          } catch (error) {
            console.error("[Broto visibility]", error);
          }
        }
      }
      if (!callbacks.size) {
        observer.disconnect();
        if (observers.get(document)?.observer === observer) observers.delete(document);
      }
    });
    shared = { observer, callbacks };
    observers.set(document, shared);
  }
  const current = shared;
  let pending = current.callbacks.get(element);
  if (!pending) {
    pending = new Set();
    current.callbacks.set(element, pending);
    current.observer.observe(element);
  }
  pending.add(callback);
  return () => {
    const listeners = current.callbacks.get(element);
    if (!listeners?.delete(callback)) return;
    if (!listeners.size) {
      current.callbacks.delete(element);
      current.observer.unobserve(element);
    }
    if (!current.callbacks.size) {
      current.observer.disconnect();
      if (observers.get(document) === current) observers.delete(document);
    }
  };
}
