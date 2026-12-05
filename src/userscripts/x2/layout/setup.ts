import { cleanRecommendations } from "../feeds/recommendations.js";
import { createHygiene } from "./hygiene.js";
import { createDirectLinks } from "../links/direct.js";
import { createSocialLinks } from "../links/social.js";
import { createTweetLayout } from "./tweets.js";
import { selectors, layoutHiddenAttribute } from "../shared/selectors.js";

export function setupLayout(signal: AbortSignal, onDispose: (callback: () => void) => void) {
  const marker = layoutHiddenAttribute;
  const style = document.createElement("style");
  style.textContent = `${selectors.layoutHidden}{display:none!important}${selectors.socialLink}{text-decoration:underline;text-decoration-style:dotted;text-underline-offset:3px}${selectors.tweetTopbar}{display:flex;gap:8px;align-items:center}${selectors.tweetTopbarButton}{font:inherit;color:inherit;background:transparent;border:0;cursor:pointer;padding:4px 8px}`;
  (document.head ?? document.documentElement).append(style);
  const hygiene = createHygiene();
  const directLinks = createDirectLinks(onDispose);
  const socialLinks = createSocialLinks(onDispose);
  const tweets = createTweetLayout(onDispose);
  const hide = (element: HTMLElement) => element.setAttribute(marker, "");
  let frame: number | undefined;
  const scan = () => {
    frame = undefined;
    if (signal.aborted) {
      return;
    }
    cleanRecommendations(document, hide);
    hygiene(document, hide);
    directLinks(document);
    socialLinks(document);
    tweets(document);
  };
  const schedule = () => {
    if (frame === undefined && !signal.aborted) {
      frame = requestAnimationFrame(scan);
    }
  };
  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  onDispose(() => {
    observer.disconnect();
    if (frame !== undefined) {
      cancelAnimationFrame(frame);
    }
    style.remove();
    for (const element of document.querySelectorAll(selectors.layoutHidden)) {
      element.removeAttribute(marker);
    }
  });
  schedule();
}
