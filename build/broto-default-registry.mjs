export const brotoRegistry = Object.freeze([
  Object.freeze({ id: "dom", source: "src/runtime/broto/capabilities/dom", name: "dom" }),
  Object.freeze({ id: "http", source: "src/runtime/broto/capabilities/http", name: "http" }),
  Object.freeze({ id: "styles", source: "src/runtime/broto/capabilities/styles", name: "styles" }),
  Object.freeze({ id: "scope", source: "src/runtime/broto/capabilities/scope", name: "scope" }),
  Object.freeze({ id: "query", source: "src/runtime/broto/capabilities/query", name: "query" }),
  Object.freeze({ id: "react-ui", source: "src/runtime/broto/capabilities/react-ui", name: "reactUi" }),
  Object.freeze({ id: "dock-host", source: "src/runtime/broto/capabilities/dock-host", name: "dockHost", dependencies: Object.freeze(["react-ui"]) }),
  Object.freeze({
    id: "gm-http", source: "src/runtime/broto/capabilities/gm-http", name: "gmHttp",
    grants: Object.freeze(["GM.xmlHttpRequest", "GM_xmlhttpRequest"]),
    validateOptions(args) {
      const value = args[0];
      return args.length === 1 && value && Object.keys(value).every(key => ["connect", "credentialedSameOrigin", "optional"].includes(key)) &&
        (value.credentialedSameOrigin === undefined || typeof value.credentialedSameOrigin === "boolean") &&
        (value.optional === undefined || typeof value.optional === "boolean") &&
        Array.isArray(value.connect) && value.connect.length > 0 &&
        value.connect.every(host => typeof host === "string" && /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host));
    },
    optionConnects: args => args[0].connect,
  }),
  Object.freeze({
    id: "dock-client", source: "src/runtime/broto/capabilities/dock-client", name: "dockClient",
    validateOptions(args) {
      const value = args[0];
      return args.length === 1 && value && Object.keys(value).length === 2 &&
        typeof value.id === "string" && /^[a-z][a-z0-9-]*$/.test(value.id) &&
        typeof value.name === "string" && value.name.trim().length > 0;
    },
  }),
  Object.freeze({
    id: "storage", source: "src/runtime/broto/capabilities/storage", name: "storage",
    grants: Object.freeze(["GM.getValue", "GM.setValue", "GM.deleteValue", "GM_getValue", "GM_setValue", "GM_deleteValue"]),
  }),
]);
