import { defineScript } from "@/runtime/broto/sdk.js";
import { setupX2 } from "@/userscripts/x2/setup.js";

export default defineScript({
  id: "x2",
  setup: setupX2,
});
