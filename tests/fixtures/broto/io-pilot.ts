import { defineScript } from "@/runtime/broto/capabilities/manifest.js";
import { http } from "@/runtime/broto/capabilities/http.js";
import { storage } from "@/runtime/broto/capabilities/storage.js";

export default defineScript({
  id: "io-pilot",
  matches: ["https://example.com/*"],
  capabilities: { http: http(), storage: storage() },
  async setup(ctx) {
    const response = await ctx.http.request("/");
    if (response.ok) await ctx.storage.set("status", response.status);
  },
});
