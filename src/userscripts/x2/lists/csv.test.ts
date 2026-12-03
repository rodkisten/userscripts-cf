import { describe, expect, it } from "vitest";
import { memberCSV } from "@/userscripts/x2/lists/csv.js";

describe("X2 CSV export", () => {
  it("escapes spreadsheet fields and skips unverified handles", () => {
    const content = memberCSV([
      { listId: "123", username: "rod", name: 'A, "B"' },
      { listId: "abc", username: "user" },
      { listId: "444", username: "=1+1" },
    ]);
    expect(content).toContain('"123","rod","A, ""B"""');
    expect(content).not.toContain('"abc"');
    expect(content).not.toContain("=1+1");
  });
});
