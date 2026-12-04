// Experimental candidate; the existing release entry is unchanged.
import { defineScript } from "@/runtime/broto/capabilities/manifest.js";
import { scope } from "@/runtime/broto/capabilities/scope.js";
import { http } from "@/runtime/broto/capabilities/http.js";
import { gmHttp } from "@/runtime/broto/capabilities/gm-http.js";
import { storage } from "@/runtime/broto/capabilities/storage.js";
import { query } from "@/runtime/broto/capabilities/query.js";
import { reactUi } from "@/runtime/broto/capabilities/react-ui.js";
import { dockHost } from "@/runtime/broto/capabilities/dock-host.js";
import { createManagedScriptSDK } from "@/runtime/broto/sdk.js";
import { createElement, type ReactElement } from "react";
import { RuntimeMount } from "@/core/runtime-mount-react.js";
import { setupX2 } from "./lists/index.js";
import { setupLayout } from "./layout/setup.js";
import { createX2CapabilityTransport } from "./capability-transport.js";

export default defineScript({
  id: "x2",
  name: "X2 · Listas",
  namespace: "https://migos.club/x2",
  matches: ["https://x.com/*", "https://twitter.com/*"],
  runAt: "document-idle",
  capabilities: {
    ui: reactUi(), dock: dockHost(), scope: scope(), query: query(), storage: storage(),
    native: http(), gm: gmHttp({ connect: ["x.com", "twitter.com", "abs.twimg.com"], credentialedSameOrigin: true, optional: true }),
  },
  setup(ctx) {
    const runtime = {
      id: ctx.id, signal: ctx.signal, onDispose: ctx.scope.onDispose,
      query: ctx.query, storage: ctx.storage, http: createX2CapabilityTransport(ctx),
      ui: {
        mountReact(component: ReactElement, target: HTMLElement) {
          return ctx.ui.mountReact(createElement(RuntimeMount, { context: runtime, children: component }), target);
        },
      },
    };
    setupX2(createManagedScriptSDK(runtime));
    setupLayout(ctx.signal, ctx.scope.onDispose);
  },
});
