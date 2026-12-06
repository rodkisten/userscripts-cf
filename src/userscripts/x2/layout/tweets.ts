import { selectors } from "../shared/selectors.js";
import { handleFromHref } from "../identity/account.js";
import { createRepostAction } from "./repost.js";

const actions = [
  { selector: selectors.repost, label: "Repostar", icon: "↻" },
  { selector: selectors.like, label: "Curtir", icon: "♡" },
  { selector: selectors.bookmark, label: "Salvar", icon: "♧" },
] as const;

export function createTweetLayout(onDispose: (callback: () => void) => void) {
  const repost = createRepostAction(onDispose);
  const bars = new Map<HTMLElement, HTMLElement>();
  onDispose(() => {
    for (const bar of bars.values()) {
bar.remove();
}
    bars.clear();
  });
  return (root: ParentNode) => {
    for (const [article, bar] of bars) {
      if (!article.isConnected) { bar.remove(); bars.delete(article); }
    }
    for (const article of root.querySelectorAll<HTMLElement>(selectors.tweet)) {
      if (article.parentElement?.closest(selectors.article)) {
continue;
}
      const author = article.querySelector(selectors.tweetAuthor);
      if (!author) {
continue;
}
      const handle = Array.from(author.querySelectorAll<HTMLAnchorElement>(selectors.anchor))
        .map(link => handleFromHref(link.getAttribute("href"))).find(Boolean);
      if (!handle) {
continue;
}
      let bar = bars.get(article);
      if (!bar) {
        bar = document.createElement("div");
        bar.dataset.x2TweetTopbar = "";
        for (const action of actions) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = action.icon;
          button.title = action.label;
          button.setAttribute("aria-label", action.label);
          button.addEventListener("click", event => {
            event.preventDefault();
            event.stopPropagation();
            const native = article.querySelector<HTMLElement>(action.selector);
            if (native?.closest(selectors.article) !== article) {
return;
}
            if (action.selector === selectors.repost) {
repost(native);
}
            else {
native.click();
}
          });
          bar.append(button);
        }
        bars.set(article, bar);
      }
      if (bar.previousElementSibling !== author) {
author.after(bar);
}
      actions.forEach((action, index) => {
        const button = bar.children.item(index);
        const native = article.querySelector<HTMLElement>(action.selector);
        if (!(button instanceof HTMLButtonElement)) {
return;
}
        button.hidden = !native || native.closest(selectors.article) !== article;
        button.setAttribute("aria-pressed", String(native?.getAttribute("aria-pressed") === "true" || /unlike|unretweet|removeBookmark/.test(native?.dataset.testid ?? "")));
      });
    }
  };
}
