import { defineCapability } from "./core.js";

export function scope() {
  return defineCapability({
    id: "scope",
    create(_context, signal) {
      const callbacks: (() => void | Promise<void>)[] = [];
      function onDispose(callback: () => void | Promise<void>) {
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        callbacks.push(callback);
      }
      function listen(target: EventTarget, type: string, callback: EventListener, options?: AddEventListenerOptions) {
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        target.addEventListener(type, callback, options);
        onDispose(() => target.removeEventListener(type, callback, options));
      }
      return { api: Object.freeze({ onDispose, listen }), async dispose() {
        const errors: unknown[] = [];
        for (const callback of callbacks.splice(0).reverse()) {
          try { await callback(); } catch (error) { errors.push(error); }
        }
        if (errors.length) throw new AggregateError(errors, "BROTO: Scope cleanup failed");
      } };
    },
  });
}
