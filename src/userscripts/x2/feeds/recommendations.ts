import { selectors } from "../shared/selectors.js";

const labels = /^(?:sugerid[oa]s?|quem seguir|who to follow|suggested(?: for you)?|recommended(?: for you)?|talvez você curta|you might like)$/i;

export function cleanRecommendations(root: ParentNode, hide: (element: HTMLElement) => void) {
  for (const element of root.querySelectorAll<HTMLElement>(selectors.recommendations)) {
    if (!element.closest(selectors.article) && !element.querySelector(selectors.article)) {
hide(element);
}
  }
  for (const heading of root.querySelectorAll(selectors.sidebarHeadings)) {
    if (!labels.test(heading.textContent?.trim() ?? "")) {
continue;
}
    const box = heading.closest<HTMLElement>(selectors.recommendationContainer);
    if (box && !box.closest(selectors.article) && !box.querySelector(selectors.article)) {
hide(box);
}
  }
}
