import { selectors } from "../shared/selectors.js";
import { safeDestination } from "./direct.js";

const brands = {
  telegram: "Telegram",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
} as const;

export function identifySocial(raw: string) {
  const safe = safeDestination(raw);
  if (!safe) {
return null;
}
  const url = new URL(safe);
  const host = url.hostname.toLowerCase();
  if (["t.me", "telegram.me", "telegram.dog"].includes(host) && url.pathname.length > 1) {
return "telegram";
}
  if ((host === "chat.whatsapp.com" && url.pathname.length > 1) || (["whatsapp.com", "www.whatsapp.com"].includes(host) && /^\/channel\/[\w-]+\/?$/.test(url.pathname))) {
return "whatsapp";
}
  if (["instagram.com", "www.instagram.com"].includes(host) && /^\/(?:[\w.]+|p\/[\w-]+|reel\/[\w-]+)\/?$/.test(url.pathname)) {
return "instagram";
}
  return null;
}

export function createSocialLinks(onDispose: (callback: () => void) => void) {
  const changes = new Map<HTMLAnchorElement, { title: string | null; applied: string }>();
  function restore(anchor: HTMLAnchorElement) {
    const change = changes.get(anchor);
    if (change && anchor.title === change.applied) {
      if (change.title === null) {
anchor.removeAttribute("title");
}
      else {
anchor.title = change.title;
}
    }
    anchor.classList.remove("x2-social-link");
    changes.delete(anchor);
  }
  onDispose(() => {
    for (const anchor of changes.keys()) {
restore(anchor);
}
  });
  return (root: ParentNode) => {
    for (const anchor of changes.keys()) {
      if (!anchor.isConnected || !identifySocial(anchor.href)) {
restore(anchor);
}
    }
    for (const anchor of root.querySelectorAll<HTMLAnchorElement>(selectors.tweetLinks)) {
      const brand = identifySocial(anchor.href);
      if (!brand) {
continue;
}
      const applied = `Abrir no ${brands[brand]}`;
      if (changes.get(anchor)?.applied === applied) {
continue;
}
      if (changes.has(anchor)) {
restore(anchor);
}
      changes.set(anchor, { title: anchor.getAttribute("title"), applied });
      anchor.title = applied;
      anchor.classList.add("x2-social-link");
    }
  };
}
