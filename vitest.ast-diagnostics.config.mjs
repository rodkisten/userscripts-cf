import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "ast-diagnostics",
    environment: "node",
    include: ["tests/ast-diagnostics.test.mjs"],
  },
});
