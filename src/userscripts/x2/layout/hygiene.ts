const grok = 'a[href="/i/grok"],a[href^="/i/grok/"],a[href^="/i/grok-redirect"],[data-testid="AppTabBar_Grok_Link"],[data-testid="SideNav_Grok_Link"],[data-testid="GrokDrawer"],[data-testid="grokButton"],[data-testid="grok"],button[data-testid*="grok" i],button[aria-label*="grok" i],[role="button"][aria-label*="grok" i]';
const more = /^(?:show more|read more|mostrar mais|ver mais|ler mais|mostra mais|afficher plus|voir plus)$/i;

export function createHygiene() {
  const expanded = new WeakSet<HTMLElement>();
  return (root: ParentNode, hide: (element: HTMLElement) => void) => {
    for (const element of root.querySelectorAll<HTMLElement>(grok)) {
      if (!element.closest('[data-testid="tweetText"]')) hide(element);
    }
    for (const item of root.querySelectorAll<HTMLElement>('[role="menuitem"],[role="option"]')) {
      if (/\bgrok\b/i.test(item.textContent ?? "") || /\bgrok\b/i.test(item.getAttribute("aria-label") ?? "")) hide(item);
    }
    for (const marker of root.querySelectorAll('[data-testid="promotedIndicator"]')) {
      const article = marker.closest<HTMLElement>('article');
      if (article) hide(article);
    }
    for (const control of root.querySelectorAll<HTMLElement>('article[data-testid="tweet"] [data-testid="tweet-text-show-more-link"],article[data-testid="tweet"] [data-testid="tweetText"] :is(button,[role="button"],a)')) {
      if (expanded.has(control) || !more.test(control.textContent?.trim() ?? "")) continue;
      const href = control.closest('a')?.getAttribute('href');
      if (href && href !== '#') continue;
      expanded.add(control);
      control.click();
    }
  };
}
