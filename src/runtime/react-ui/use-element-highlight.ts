import { useCallback, useEffect, useRef } from "react";

/** Owns one temporary, non-interactive overlay without styling the inspected node. */
export function useElementHighlight() {
  const cleanup = useRef<() => void>(() => {});
  const clear = useCallback(() => cleanup.current(), []);
  useEffect(() => clear, [clear]);
  const highlight = useCallback((node: Element) => {
    clear();
    if (!node.isConnected) return;
    const doc = node.ownerDocument;
    const win = doc.defaultView;
    if (!win || !doc.documentElement) return;
    node.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    const host = doc.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = "all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important";
    const root = host.attachShadow({ mode: "closed" });
    const box = doc.createElement("div");
    const label = doc.createElement("div");
    box.style.cssText = "position:fixed;box-sizing:border-box;border:1px solid #60a5fa;background:#60a5fa33;pointer-events:none";
    label.style.cssText = "position:fixed;max-width:calc(100vw - 16px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:#18181b;color:#e4e4e7;border:1px solid #60a5fa;border-radius:5px;padding:5px 8px;font:12px monospace;pointer-events:none";
    root.append(box, label);
    doc.documentElement.append(host);
    let frame = 0;
    let timer = 0;
    const stop = () => {
      win.cancelAnimationFrame(frame);
      win.clearTimeout(timer);
      win.removeEventListener("keydown", onKey);
      host.remove();
      cleanup.current = () => {};
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") stop(); };
    const draw = () => {
      if (!node.isConnected || !host.isConnected) { stop(); return; }
      const rect = node.getBoundingClientRect();
      Object.assign(box.style, { left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px" });
      label.textContent = node.localName + (node.id ? "#" + node.id : "") + " · " + Math.round(rect.width) + " × " + Math.round(rect.height);
      label.style.left = Math.max(8, Math.min(rect.left, win.innerWidth - label.offsetWidth - 8)) + "px";
      label.style.top = Math.max(8, Math.min(rect.top - 30, win.innerHeight - 30)) + "px";
      frame = win.requestAnimationFrame(draw);
    };
    cleanup.current = stop;
    win.addEventListener("keydown", onKey);
    timer = win.setTimeout(stop, 4000);
    draw();
  }, [clear]);
  return { highlight, clear };
}
