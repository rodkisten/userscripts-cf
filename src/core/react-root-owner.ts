import { createRoot, type RootOptions } from "react-dom/client";

// The sole production createRoot callsite, shared by both runtime generations.
export function createRuntimeRoot(container: Element | DocumentFragment, options?: RootOptions) {
  return createRoot(container, options);
}
