import { describe, expect, it } from "vitest";
import { Window } from "happy-dom";
import { captureSemanticDomSource } from "../src/runtime/dom-source-snapshot.js";

describe("runtime semantic DOM source serializer", () => {
  it("preserves page theme, body, native test IDs and navigation while stripping huge CSS", () => {
    const window = new Window();
    window.document.write(
      '<!doctype html><html data-theme="dark" style="color-scheme:dark"><head>' +
        "<style>" +
        "x".repeat(520_000) +
        "</style>" +
        "<script>window.evil=true</script></head><body>" +
        '<nav data-testid="BottomNav"><a href="/example/lists" class="ignored">Listas</a></nav>' +
        '<main data-testid="primaryColumn"><div data-testid="UserName">Perfil</div></main>' +
        '<input value="private"><div data-random="private"></div>' +
        "</body></html>",
    );
    const html = captureSemanticDomSource(window.document, /random/i);
    expect(html).toContain('data-theme="dark"');
    expect(html).toContain("<body>");
    expect(html).toContain('data-testid="primaryColumn"');
    expect(html).toContain('href="/example/lists"');
    expect(html).not.toContain("<style");
    expect(html).not.toContain("<script");
    expect(html).not.toContain('class="ignored"');
    expect(html).not.toContain("private");
    expect(html.length).toBeLessThan(500_000);
    void window.happyDOM.abort();
  });

  it("marks overly large captures as partial", () => {
    const window = new Window();
    window.document.write("<html><body><main>" + "a".repeat(2000) + "</main></body></html>");
    const html = captureSemanticDomSource(window.document, /random/i, 400);
    expect(html).toContain("Snapshot parcial");
    expect(html.length).toBeLessThanOrEqual(400);
    void window.happyDOM.abort();
  });
});
