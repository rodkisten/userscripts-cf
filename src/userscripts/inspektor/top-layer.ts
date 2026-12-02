/**
 * Keeps the inspector surface in the document top layer where supported.
 * Browsers do not guarantee absolute precedence over a later top-layer entry.
 */
export function createInspectorTopLayer(document: Document, host: HTMLElement): {
  ensure(): void;
  dispose(): void;
} {
  let closed = false;
  let pending = false;
  const supportsPopover = typeof host.showPopover === "function";
  if (supportsPopover) host.setAttribute("popover", "manual");

  host.style.setProperty("position", "fixed", "important");
  host.style.setProperty("z-index", "2147483647", "important");
  host.style.setProperty("pointer-events", "auto", "important");
  host.style.setProperty("visibility", "visible", "important");

  const ensure = () => {
    if (closed || !document.documentElement) return;
    if (!host.isConnected || host.parentElement !== document.documentElement) document.documentElement.append(host);
    if (supportsPopover && !host.matches(":popover-open")) {
      try { host.showPopover(); } catch { /* Unsupported state, retain maximum z-index fallback. */ }
    }
  };
  const observer = new (document.defaultView?.MutationObserver ?? MutationObserver)((mutations) => {
    if (closed || pending) return;
    if (!mutations.some((record) => record.type === "childList" && (
      !host.isConnected ||
      [...record.addedNodes].some((node) => node.nodeType === 1 && (node as Element).matches?.("[popover], dialog[open]"))
    ))) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      ensure();
    });
  });

  const onToggle = () => {
    if (closed || pending || !supportsPopover || host.matches(":popover-open")) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      ensure();
    });
  };

  host.addEventListener("toggle", onToggle);
  observer.observe(document, { childList: true, subtree: true });
  ensure();

  return {
    ensure,
    dispose() {
      if (closed) return;
      closed = true;
      observer.disconnect();
      host.removeEventListener("toggle", onToggle);
      if (supportsPopover && host.matches(":popover-open")) {
        try { host.hidePopover(); } catch { /* Browser may already have dismissed the popover. */ }
      }
      host.remove();
    },
  };
}
