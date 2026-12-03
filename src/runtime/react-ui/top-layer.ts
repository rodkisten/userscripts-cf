/**
 * Owns a nonmodal top-layer surface for the Inspektor. Later modal dialogs can
 * still outrank it, so the observer re-promotes after relevant changes.
 */
export function createTopLayer(
  document: Document,
  host: HTMLElement,
  options: { usePopover?: boolean } = {},
): {
  ensure(): void;
  dispose(): void;
} {
  let closed = false;
  let pending = false;
  const supportsPopover =
    options.usePopover !== false &&
    typeof host.showPopover === "function" &&
    typeof host.hidePopover === "function";
  if (supportsPopover) {
    host.setAttribute("popover", "manual");
  }

  host.style.setProperty("position", "fixed", "important");
  host.style.setProperty("z-index", "2147483647", "important");
  host.style.setProperty("visibility", "visible", "important");
  host.style.setProperty("margin", "0", "important");
  host.style.setProperty("padding", "0", "important");
  host.style.setProperty("border", "0", "important");
  host.style.setProperty("background", "transparent", "important");
  if (!host.style.inset) {
    host.style.setProperty("left", "auto", "important");
    host.style.setProperty("top", "auto", "important");
  }

  const isOpen = () => {
    try {
      return host.matches(":popover-open");
    } catch {
      return false;
    }
  };

  const ensure = () => {
    if (closed || !document.documentElement) {
      return;
    }
    if (host.parentElement !== document.documentElement) {
      document.documentElement.append(host);
    }
    if (supportsPopover && !isOpen()) {
      try {
        host.showPopover();
      } catch {
        // Keep the fixed-position fallback when the popover API rejects.
      }
    }
  };

  const promote = () => {
    if (closed) {
      return;
    }
    ensure();
    if (!supportsPopover) {
      if (host.parentElement === document.documentElement) {
        document.documentElement.append(host);
      }
      return;
    }
    if (!isOpen()) {
      return;
    }
    try {
      host.hidePopover();
      host.showPopover();
    } catch {
      // Do not interrupt the inspected page.
    }
  };

  const schedule = (promoteLater: boolean) => {
    if (closed || pending) {
      return;
    }
    pending = true;
    queueMicrotask(() => {
      pending = false;
      if (promoteLater) {
        promote();
      } else {
        ensure();
      }
    });
  };

  const relevant = (node: Node): boolean => {
    if (node.nodeType !== 1 || node === host) {
      return false;
    }
    const element = node as Element;
    if (element.closest("[data-rod-inspektor-launcher], [data-rod-inspektor-panel-layer], [data-rod-dock]")) {
      return false;
    }
    try {
      return (
        element.matches("dialog[open], [popover]:popover-open") ||
        !!element.querySelector("dialog[open], [popover]:popover-open")
      );
    } catch {
      return false;
    }
  };

  const observer = new (document.defaultView?.MutationObserver ?? MutationObserver)((mutations) => {
    if (closed) {
      return;
    }
    if (!host.isConnected || host.parentElement !== document.documentElement) {
      schedule(false);
      return;
    }
    if (
      mutations.some((mutation) =>
        mutation.type === "attributes" ? relevant(mutation.target) : [...mutation.addedNodes].some(relevant),
      )
    ) {
      schedule(true);
    }
  });

  const onToggle = (event: Event) => {
    const target = event.target as Node | null;
    if (target && target.nodeType === 1 && relevant(target)) {
      schedule(true);
    }
  };
  const onOwnToggle = () => {
    if (!closed && supportsPopover && !isOpen()) {
      schedule(false);
    }
  };

  observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] });
  document.addEventListener("toggle", onToggle, true);
  host.addEventListener("toggle", onOwnToggle);
  ensure();

  return {
    ensure,
    dispose() {
      if (closed) {
        return;
      }
      closed = true;
      observer.disconnect();
      document.removeEventListener("toggle", onToggle, true);
      host.removeEventListener("toggle", onOwnToggle);
      if (supportsPopover && isOpen()) {
        try {
          host.hidePopover();
        } catch {
          // The browser may already have dismissed the popover.
        }
      }
      host.remove();
    },
  };
}
