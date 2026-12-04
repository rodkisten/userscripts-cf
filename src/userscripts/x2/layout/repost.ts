import { selectors } from "../shared/selectors.js";

export function createRepostAction(onDispose: (callback: () => void) => void) {
  let cancel: (() => void) | undefined;
  onDispose(() => cancel?.());
  return (native: HTMLElement) => {
    if (cancel) return;
    const selector = native.dataset.testid === "unretweet" ? selectors.undoRepostConfirm : selectors.repostConfirm;
    if (document.querySelector(selector)) return;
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
      if (candidates.length !== 1) return;
      stop();
      candidates[0].click();
    };
    const observer = new MutationObserver(confirm);
    cancel = stop;
    observer.observe(document.body, { childList: true, subtree: true });
    timer = setTimeout(stop, 1200);
    native.click();
    confirm();
  };
}
