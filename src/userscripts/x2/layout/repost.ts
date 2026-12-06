import { selectors } from "../shared/selectors.js";

export function createRepostAction(onDispose: (callback: () => void) => void) {
  let cancel: (() => void) | undefined;
  onDispose(() => cancel?.());
  let forwarding = false;
  const repost = (native: HTMLElement) => {
    if (cancel) {
return;
}
    const selector = native.dataset.testid === "unretweet" ? selectors.undoRepostConfirm : selectors.repostConfirm;
    if (document.querySelector(selector)) {
return;
}
    const article = native.closest(selectors.article);
    let timer: ReturnType<typeof setTimeout>;
    const stop = () => {
      observer.disconnect();
      clearTimeout(timer);
      cancel = undefined;
    };
    const confirm = () => {
      if (!native.isConnected || native.closest(selectors.article) !== article) { stop(); return; }
      const candidates = document.querySelectorAll<HTMLElement>(selector);
      if (candidates.length !== 1) {
return;
}
      stop();
      candidates[0].click();
    };
    const observer = new MutationObserver(confirm);
    cancel = stop;
    observer.observe(document.body, { childList: true, subtree: true });
    timer = setTimeout(stop, 1200);
    forwarding = true;
    try { native.click(); } finally { forwarding = false; }
    confirm();
  };
  const intercept = (event: MouseEvent) => {
    if (forwarding || event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
return;
}
    const native = event.target instanceof Element ? event.target.closest<HTMLElement>(selectors.repost) : null;
    if (!native || !native.closest(selectors.tweet)) {
return;
}
    event.preventDefault();
    event.stopImmediatePropagation();
    repost(native);
  };
  document.addEventListener("click", intercept, true);
  onDispose(() => document.removeEventListener("click", intercept, true));
  return repost;
}
