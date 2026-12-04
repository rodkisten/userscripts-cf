import { defineScript } from "@/runtime/broto/capabilities/manifest.js";
import { dom } from "@/runtime/broto/capabilities/dom.js";

export default defineScript({
  id: "dom-pilot",
  matches: ["https://example.com/*"],
  capabilities: { dom: dom() },
  setup(ctx) {
    const element = ctx.dom.query("body");
    if (element) ctx.dom.listen(element, "click", () => console.debug("Broto pilot"));
  },
});
