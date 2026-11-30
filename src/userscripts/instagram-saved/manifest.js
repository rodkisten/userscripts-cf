/** @userscript Instagram salvos → XTelegram */
export default {
  name: "Instagram salvos → XTelegram",
  unified: false,
  world: "sandbox",
  matches: ["https://www.instagram.com/*"],
  exclude: [],
  grants: [
    "unsafeWindow",
    "GM_getValue",
    "GM_setValue",
    "GM.getValue",
    "GM.setValue",
    "GM_registerMenuCommand",
    "GM_unregisterMenuCommand",
    "GM_xmlhttpRequest",
    "GM.xmlHttpRequest",
  ],
  connect: ["xtelegram-cf.migos.club"],
};
