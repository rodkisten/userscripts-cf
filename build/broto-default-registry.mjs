export const brotoRegistry = Object.freeze([
  Object.freeze({ id: "dom", source: "src/runtime/broto/capabilities/dom", name: "dom" }),
  Object.freeze({ id: "http", source: "src/runtime/broto/capabilities/http", name: "http" }),
  Object.freeze({
    id: "storage", source: "src/runtime/broto/capabilities/storage", name: "storage",
    grants: Object.freeze(["GM.getValue", "GM.setValue", "GM.deleteValue", "GM_getValue", "GM_setValue", "GM_deleteValue"]),
  }),
]);
