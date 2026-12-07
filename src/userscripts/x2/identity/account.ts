import { accountId } from "../shared/api/account-scope.js";
import { selectors } from "../shared/selectors.js";

const reserved = new Set(["home", "search", "explore", "notifications", "messages", "compose", "settings", "i", "hashtag", "login", "signup", "logout", "premium"]);

export function handleFromHref(href: string | null, origin = location.origin): string | null {
  if (!href) {
return null;
}
  try {
    const url = new URL(href, origin);
    const handle = /^\/([a-z0-9_]{1,15})\/?$/i.exec(url.pathname)?.[1]?.toLowerCase();
    return url.origin === origin && handle && !reserved.has(handle) ? handle : null;
  } catch {
    return null;
  }
}

export function readIdentity(root: ParentNode = document) {
  const id = accountId();
  let handle: string | null = null;
  for (const link of root.querySelectorAll<HTMLAnchorElement>(selectors.profileNavigation)) {
    handle = handleFromHref(link.getAttribute("href"));
    if (handle) {
break;
}
  }
  if (!handle) {
    const switcher = root.querySelector(selectors.accountSwitcher);
    const label = [switcher?.textContent, switcher?.getAttribute("aria-label")].join(" ");
    handle = /(?:^|[^\w])@([a-z0-9_]{1,15})(?!\w)/i.exec(label)?.[1]?.toLowerCase() ?? null;
  }
  return { id, handle, key: id ? `uid-${id}` : handle, label: handle ? `@${handle}` : id ? `ID ${id}` : "Conta não identificada" };
}
