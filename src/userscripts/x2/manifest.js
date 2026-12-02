/** @userscript X2 · lists smoke test */
export default {
  name: "X2 · Listas",
  namespace: "https://migos.club/x2",
  world: "sandbox",
  unified: false,
  tags: ["x", "lists", "experimental"],
  matches: ["https://x.com/*", "https://twitter.com/*"],
  exclude: [],
  grants: ["GM_xmlhttpRequest", "GM.xmlHttpRequest"],
  connect: ["x.com", "twitter.com"],
};
