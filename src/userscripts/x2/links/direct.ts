import { selectors } from "../shared/selectors.js";

export function safeDestination(raw: string | null): string | null {
  if (!raw || /…|\.\.\./.test(raw)) {
return null;
}
  try {
    const url = new URL(raw.trim());
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || /(?:^|\.)t\.co$/i.test(url.hostname)) {
return null;
}
    return url.href;
  } catch {
    return null;
  }
}

export function knownDestination(anchor: HTMLAnchorElement): string | null {
  for (const attr of ["data-expanded-url", "data-full-url", "data-url", "title"]) {
    const url = safeDestination(anchor.getAttribute(attr));
    if (url) {
return url;
}
  }
  return safeDestination(anchor.textContent);
}

export function createDirectLinks(onDispose: (callback: () => void) => void) {
  const changes = new Map<HTMLAnchorElement, { original: string; expanded: string }>();
  onDispose(() => {
    for (const [anchor, change] of changes) {
      if (anchor.href === change.expanded) {
anchor.href = change.original;
}
    }
    changes.clear();
  });
  return (root: ParentNode) => {
    for (const anchor of changes.keys()) {
if (!anchor.isConnected) {
changes.delete(anchor);
}
}
    for (const anchor of root.querySelectorAll<HTMLAnchorElement>(selectors.tweetLinks)) {
      if (!/^https?:\/\/t\.co\/[a-z0-9]+(?:[?#].*)?$/i.test(anchor.href)) {
continue;
}
      const expanded = knownDestination(anchor);
      if (!expanded) {
continue;
}
      changes.set(anchor, { original: anchor.href, expanded });
      anchor.href = expanded;
    }
  };
}
