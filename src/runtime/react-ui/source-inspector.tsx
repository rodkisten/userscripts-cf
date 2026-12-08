import { useState } from "react";
import { Button } from "./uai/button.js";

export function parseSourceLocation(scope: string) {
  const match = /^(src\/userscripts\/[\w./-]+):(\d+):(\d+)$/.exec(scope);
  if (!match || match[1].split("/").some(part => part === ".." || part === "." || !part)) return null;
  const line = Number(match[2]);
  const column = Number(match[3]);
  if (!Number.isSafeInteger(line) || !Number.isSafeInteger(column) || line < 1 || column < 1) return null;
  return { file: match[1], line, column };
}

export function SourceInspector({ scope }: { scope: string }) {
  const [status,setStatus] = useState("");
  const location = parseSourceLocation(scope);
  const fixture = location?.file.startsWith("src/userscripts/studio-playground/");
  const href = location && !fixture ? "https://github.com/rodkisten/userscripts-cf/blob/main/" + location.file.split("/").map(encodeURIComponent).join("/") + "#L" + location.line : null;
  return <section className="devtools-detail" aria-label="Source Inspector">
    <div className="devtools-title"><strong>Source</strong><small>{fixture ? "Fixture" : location ? "AST · Original" : "Origem bruta"}</small></div>
    <code style={{overflowWrap:"anywhere"}}>{location?.file ?? scope}</code>
    {location && <small>Linha {location.line} · Coluna {location.column}</small>}
    <div className="devtools-filters">
      <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(scope).then(()=>setStatus("Copiado"),()=>setStatus("Falha ao copiar")); }}>Copiar localização</Button>
      {href && <a href={href} target="_blank" rel="noopener noreferrer">Abrir no GitHub (main)</a>}
    </div>
    <small role="status">{status}</small>
    <small className="devtools-muted">{fixture ? "Localização simulada pelo Studio." : "A linha é registrada na compilação; a branch main pode ter mudado desde o build."}</small>
  </section>;
}
