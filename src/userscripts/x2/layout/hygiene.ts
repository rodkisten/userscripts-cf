import { selectors } from "../shared/selectors.js";
const more = /^(?:show more|read more|mostrar mais|ver mais|ler mais|mostra mais|afficher plus|voir plus)$/i;

export function createHygiene() {
  const expanded = new WeakSet<HTMLElement>();
  return (root: ParentNode, hide: (element: HTMLElement) => void) => {
    for (const element of root.querySelectorAll<HTMLElement>(selectors.grok)) {
      if (!element.closest(selectors.tweetText)) {
hide(element);
}
    }
    for (const item of root.querySelectorAll<HTMLElement>(selectors.menuOptions)) {
      if (/\bgrok\b/i.test(item.textContent ?? "") || /\bgrok\b/i.test(item.getAttribute("aria-label") ?? "")) {
hide(item);
}
    }
    for (const marker of root.querySelectorAll(selectors.promotedIndicator)) {
      const article = marker.closest<HTMLElement>(selectors.article);
      if (article) {
hide(article);
}
    }
    for (const control of root.querySelectorAll<HTMLElement>(selectors.inlineMore)) {
      if (expanded.has(control) || !more.test(control.textContent?.trim() ?? "")) {
continue;
}
      const href = control.closest(selectors.anchor)?.getAttribute('href');
      if (href && href !== '#') {
continue;
}
      expanded.add(control);
      control.click();
    }
  };
}
