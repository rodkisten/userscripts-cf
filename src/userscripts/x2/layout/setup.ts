import { cleanRecommendations } from "../feeds/recommendations.js";
import { createHygiene } from "./hygiene.js";

export function setupLayout(signal: AbortSignal, onDispose: (callback: () => void) => void) {
  const marker = "data-x2-layout-hidden";
  const style = document.createElement("style");
  style.textContent = "[data-x2-layout-hidden]{display:none!important}";
  document.head.append(style);
  const hygiene = createHygiene();
  const hide = (element: HTMLElement) => element.setAttribute(marker, "");
  let frame: number | undefined;
  const scan = () => {
    frame = undefined;
    if (signal.aborted) return;
    cleanRecommendations(document, hide);
    hygiene(document, hide);
  };
  const schedule = () => {
    if (frame === undefined && !signal.aborted) frame = requestAnimationFrame(scan);
  };
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true });
  onDispose(() => {
    observer.disconnect();
    if (frame !== undefined) cancelAnimationFrame(frame);
    style.remove();
    for (const element of document.querySelectorAll("[data-x2-layout-hidden]")) element.removeAttribute(marker);
  });
  schedule();
}
