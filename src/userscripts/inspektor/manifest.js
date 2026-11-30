/** @userscript Rod Inspektor · DOM + Network + Console */
export default {
  name: "Rod Inspektor · DOM + Network + Console",
  world: "sandbox",
  unified: false,
  tags: ["development", "inspector", "diagnostics"],
  matches: ["http://*/*", "https://*/*"],
  exclude: ["https://rod.migos.club/userscripts/inspector*"],
  grants: [],
  runAt: "document-start",
};
