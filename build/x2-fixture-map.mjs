import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const names = ["00-timeline", "02-search-results", "03-profile", "04-lists", "05-list"];
const reserved = new Set([
  "i",
  "home",
  "search",
  "explore",
  "messages",
  "notifications",
  "bookmarks",
  "settings",
  "compose",
]);
const tally = (values) =>
  [...values.reduce((map, value) => map.set(value, (map.get(value) ?? 0) + 1), new Map())].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );

function routeTemplate(href) {
  try {
    const url = new URL(href.replaceAll("&amp;", "&"), "https://x.com");
    if (!["x.com", "twitter.com"].includes(url.hostname)) return null;
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] && /^[A-Za-z0-9_]{1,15}$/.test(parts[0]) && !reserved.has(parts[0])) {
      parts[0] = ":user";
    }
    for (let i = 0; i < parts.length; i++) {
      if (/^\d{6,30}$/.test(parts[i])) parts[i] = ":id";
    }
    return "/" + parts.join("/");
  } catch {
    return null;
  }
}

for (const name of names) {
  const html = await fs.readFile(path.join(root, "src/userscripts/x2/fixtures", name + ".txt"), "utf8");
  const start = html.search(/<body\b/i);
  const body = start < 0 ? "" : html.slice(start);
  const ids = [...body.matchAll(/data-testid=["']([^"'<>]{1,100})["']/g)].map((match) =>
    match[1].replace(/^UserAvatar-Container-.*/, "UserAvatar-Container-:user"),
  );
  const anchors = [...body.matchAll(/<a\b[^>]{0,2500}>/g)].map((match) => match[0]);
  const routes = anchors
    .map((tag) => tag.match(/\bhref=["']([^"'<>]{1,500})["']/)?.[1])
    .filter(Boolean)
    .map(routeTemplate)
    .filter(Boolean);
  const markerCounts = {
    primaryColumn: body.includes('data-testid="primaryColumn"'),
    home: body.includes('data-testid="AppTabBar_Home_Link"'),
    profileName: body.includes('data-testid="UserName"'),
    accountSwitcher: body.includes('data-testid="SideNav_AccountSwitcher_Button"'),
    nativeListLinks: routes.filter((route) => route.includes("/lists")).length,
    navigationElements: [...body.matchAll(/<nav\\b/gi)].length,
    mainElements: [...body.matchAll(/<main\\b/gi)].length,
  };
  const rootHtml = html.slice(0, 900);
  const htmlTheme = rootHtml.match(/<html\b[^>]*\bdata-theme="([^"]+)"/)?.[1] || null;
  const scheme = rootHtml.match(/color-scheme:\s*(dark|light)/)?.[1] || null;
  console.log(
    JSON.stringify({
      fixture: name,
      bytes: html.length,
      bodyOffset: start,
      bodyBytes: body.length,
      completeDom: start >= 0 && html.includes("</body>"),
      theme: htmlTheme,
      colorScheme: scheme,
      markerCounts,
      testIds: tally(ids).slice(0, 60),
      listRoutes: tally(routes.filter((route) => route.includes("/lists"))).slice(0, 35),
      navigationRoutes: tally(
        routes.filter(
          (route) =>
            route.includes("/home") ||
            route.includes("/search") ||
            route.includes("/profile") ||
            route.includes("/notifications") ||
            route.includes("/explore") ||
            route.includes("/messages"),
        ),
      ).slice(0, 25),
    }),
  );
}
