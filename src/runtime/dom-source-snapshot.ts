/** Compact, non-executable DOM capture for structural inspection.
 * Keep native test IDs, roles, labels and link paths; CSS and app bundles must not consume the snapshot budget.
 */
export function captureSemanticDomSource(
  document: Document,
  secretAttribute: RegExp,
  maxChars = 500_000,
): string {
  const root = document.documentElement.cloneNode(true) as Element;
  root
    .querySelectorAll(
      "script, style, svg, template, noscript, input, textarea, link[rel='stylesheet'], [data-userscripts-cf-ui], [data-userscripts-cf-shadow], [data-rod-inspektor-launcher]",
    )
    .forEach((node) => node.remove());

  for (const node of [root, ...Array.from(root.querySelectorAll("*"))]) {
    for (const attr of Array.from(node.attributes)) {
      if (
        secretAttribute.test(attr.name) ||
        /^on/i.test(attr.name) ||
        /^(value|srcdoc|data-rod-node-id|class|style|srcset|sizes|nonce|integrity)$/i.test(attr.name) ||
        /^data-userscripts-cf-/i.test(attr.name)
      ) {
        node.removeAttribute(attr.name);
      }
    }
  }
  const doctype = document.doctype ? "<!DOCTYPE " + document.doctype.name + ">\n" : "";
  const source = doctype + root.outerHTML;
  if (source.length <= maxChars) return source;
  return source.slice(0, Math.max(0, maxChars - 45)) + "\n<!-- Snapshot parcial: limite de tamanho -->";
}
