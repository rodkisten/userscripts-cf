import type {
  TokenKind,
  LexerToken,
  EditorDiagnostic,
  EditorLinkDecoration,
} from "./rodmirror-types";

const TOKEN_CSS_STYLES: Record<TokenKind, string> = {
  comment: "color:#6b7280;font-style:italic",
  string: "color:#a3e635",
  number: "color:#fbbf24",
  keyword: "color:#c084fc;font-weight:500",
  type: "color:#38bdf8",
  builtin: "color:#f472b6",
  variable: "color:#38bdf8",
  operator: "color:#94a3b8",
  property: "color:#38bdf8",
};

const styledDocuments = new WeakSet<Document>();

export function ensureCustomHighlightStyles(doc: Document) {
  if (styledDocuments.has(doc) || !doc?.head) return;
  styledDocuments.add(doc);

  const style = doc.createElement("style");
  style.setAttribute("data-headless-editor-highlights", "true");
  style.textContent = `
    ::highlight(hce-comment)  { color: #6b7280; font-style: italic; }
    ::highlight(hce-string)   { color: #a3e635; }
    ::highlight(hce-number)   { color: #fbbf24; }
    ::highlight(hce-keyword)  { color: #c084fc; }
    ::highlight(hce-type)     { color: #38bdf8; }
    ::highlight(hce-builtin)  { color: #f472b6; }
    ::highlight(hce-variable) { color: #38bdf8; }
    ::highlight(hce-operator) { color: #94a3b8; }
    ::highlight(hce-property) { color: #38bdf8; }

    /* Diagnostics (Erros, Warnings, Info) */
    ::highlight(hce-diag-error)   { text-decoration: wavy underline #ef4444 1.5px; background-color: rgba(239, 68, 68, 0.14); }
    ::highlight(hce-diag-warning) { text-decoration: wavy underline #f59e0b 1.5px; background-color: rgba(245, 158, 11, 0.12); }
    ::highlight(hce-diag-info)    { text-decoration: dotted underline #38bdf8 1.5px; }

    /* Link Decorations (Docs / Referências Clicáveis) */
    ::highlight(hce-link) {
      color: #60a5fa;
      text-decoration: underline solid rgba(96, 165, 250, 0.75) 1px;
      background-color: rgba(56, 189, 248, 0.10);
    }
  `;
  doc.head.appendChild(style);
}

export function supportsCustomHighlightAPI(win: typeof window): boolean {
  return (
    typeof win !== "undefined" &&
    "CSS" in win &&
    "highlights" in (win as any).CSS &&
    typeof (win as any).Highlight === "function"
  );
}

export function renderTokensWithSpans(
  el: HTMLElement,
  code: string,
  tokens: LexerToken[],
  diagnostics: EditorDiagnostic[],
  links: EditorLinkDecoration[],
) {
  const escapeHtml = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const boundaries = new Set<number>([0, code.length]);
  for (const t of tokens) {
    boundaries.add(Math.max(0, Math.min(code.length, t.start)));
    boundaries.add(Math.max(0, Math.min(code.length, t.end)));
  }
  for (const d of diagnostics) {
    boundaries.add(Math.max(0, Math.min(code.length, d.start)));
    boundaries.add(Math.max(0, Math.min(code.length, d.end)));
  }
  for (const l of links) {
    boundaries.add(Math.max(0, Math.min(code.length, l.start)));
    boundaries.add(Math.max(0, Math.min(code.length, l.end)));
  }

  const sorted = Array.from(boundaries).sort((a, b) => a - b);
  let html = "";

  for (let i = 0; i < sorted.length - 1; i++) {
    const start = sorted[i];
    const end = sorted[i + 1];
    if (start === end) continue;

    const slice = escapeHtml(code.slice(start, end));
    const tok = tokens.find((t) => t.start <= start && t.end >= end);
    const diag = diagnostics.find((d) => d.start <= start && d.end >= end);
    const link = links.find((l) => l.start <= start && l.end >= end);

    if (!tok && !diag && !link) {
      html += slice;
      continue;
    }

    const styles: string[] = [];
    if (tok) styles.push(TOKEN_CSS_STYLES[tok.kind]);
    if (link) {
      styles.push(
        "text-decoration:underline;text-decoration-color:rgba(96,165,250,0.75);background:rgba(56,189,248,0.10);cursor:pointer",
      );
    }
    if (diag) {
      const color =
        diag.severity === "error"
          ? "#ef4444"
          : diag.severity === "warning"
            ? "#f59e0b"
            : "#38bdf8";
      styles.push(`text-decoration:wavy underline ${color}`);
    }

    const dataAttrs = [
      link?.id ? `data-link-id="${escapeHtml(link.id)}"` : "",
      diag?.id ? `data-diag-id="${escapeHtml(diag.id)}"` : "",
    ]
      .filter(Boolean)
      .join(" ");

    html += `<span ${dataAttrs} style="${styles.join(";")}">${slice}</span>`;
  }

  el.innerHTML = html;
}
