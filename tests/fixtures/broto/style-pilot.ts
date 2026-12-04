import { defineScript } from "@/runtime/broto/capabilities/manifest.js";
import { styles } from "@/runtime/broto/capabilities/styles.js";
import { css } from "./style-pilot.module.css";

export default defineScript({
  id: "style-pilot",
  matches: ["https://example.com/*"],
  capabilities: { styles: styles() },
  setup(ctx) { return ctx.styles.add(css); },
});
