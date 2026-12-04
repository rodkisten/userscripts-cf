import { QueryClient } from "@tanstack/query-core";
import { defineCapability } from "./core.js";

export function query() {
  return defineCapability({
    id: "query",
    create() {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 300000 } } });
      client.mount();
      return { api: Object.freeze({ client }), async dispose() {
        try { await client.cancelQueries(); } finally { client.clear(); client.unmount(); }
      } };
    },
  });
}
