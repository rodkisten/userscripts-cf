import { defineCapability } from "./core.js";

// Minimal DOM capability; deliberately independent of the legacy runtime.
export function dom() {
  return defineCapability({
    id: "dom",
    create(_context, signal) {
      return { api: Object.freeze({
        query: (selector: string) => document.querySelector(selector),
        listen(target: EventTarget, type: string, listener: EventListener) {
          target.addEventListener(type, listener, { signal });
        },
      }) };
    },
  });
}
