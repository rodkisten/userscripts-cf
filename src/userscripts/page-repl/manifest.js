/** @userscript Page REPL — JavaScript execution laboratory */
export default {
  enabled: false,
  unified: false,
  name: "Page REPL — JavaScript execution laboratory",
  namespace: "https://rod.migos.club/page-repl",
  world: "sandbox",
  matches: ["http://*/*", "https://*/*"],
  exclude: [],
  grants: [
    "unsafeWindow",
    "GM_addElement",
    "GM.addElement",
    "GM_setClipboard",
    "GM_info",
    "GM_registerMenuCommand",
    "GM_xmlhttpRequest",
  ],
  connect: ["*"],
};
