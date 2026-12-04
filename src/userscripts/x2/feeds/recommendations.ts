const labels = /^(?:sugerid[oa]s?|quem seguir|who to follow|suggested(?: for you)?|recommended(?: for you)?|talvez você curta|you might like)$/i;

export function cleanRecommendations(root: ParentNode, hide: (element: HTMLElement) => void) {
  for (const element of root.querySelectorAll<HTMLElement>('[data-testid="UserRecommendations"],[data-testid="whoToFollow"]')) {
    if (!element.closest('article') && !element.querySelector('article')) hide(element);
  }
  for (const heading of root.querySelectorAll('aside h2,[role="complementary"] [role="heading"]')) {
    if (!labels.test(heading.textContent?.trim() ?? "")) continue;
    const box = heading.closest<HTMLElement>('section,[data-testid="UserRecommendations"],[data-testid="whoToFollow"]');
    if (box && !box.closest('article') && !box.querySelector('article')) hide(box);
  }
}
