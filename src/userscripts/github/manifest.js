/** @userscript GitHub Tools · Studio · Workflows */
export default {
  name: "GitHub Tools · Studio · Workflows",
  namespace: "https://rod.migos.club/userscripts/github",
  world: "sandbox",
  unified: false,
  tags: ["github", "files", "workflows", "imports", "editor", "css", "development"],
  features: ["file-tools", "workflow-runner", "import-graph", "content-graph", "editor-history", "color-studio"],
  matches: ["https://github.com/*"],
  grants: [
    "GM_getValue",
    "GM_setValue",
    "GM_setClipboard",
    "GM_xmlhttpRequest",
    "GM.xmlHttpRequest",
    "GM_registerMenuCommand",
    "GM_unregisterMenuCommand",
  ],
  connect: [
    "github.com",
    "api.github.com",
    "raw.githubusercontent.com",
    "media.githubusercontent.com",
    "objects.githubusercontent.com",
  ],
};
