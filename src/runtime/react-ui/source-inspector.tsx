import { RodMirrorPreview } from "../../editor/rodmirror-preview.js";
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

export function SourceInspector({ scope, revision, snippet }: { scope: string; revision?: string; snippet?: string }) {
  const [status,setStatus] = useState("");
  const location = parseSourceLocation(scope);
  const fixture = location?.file.startsWith("src/userscripts/studio-playground/");
  const href = location && !fixture ? "https://github.com/rodkisten/userscripts-cf/blob/" + (revision && /^[a-f0-9]{40}$/i.test(revision) ? revision : "main") + "/" + location.file.split("/").map(encodeURIComponent).join("/") + "#L" + location.line : null;
  return <section className="devtools-detail" aria-label="Source Inspector">
    <div className="devtools-title"><strong>Source</strong><small>{fixture ? "Fixture" : location ? "AST · Original" : "Origem bruta"}</small></div>
    <code style={{overflowWrap:"anywhere"}}>{location?.file ?? scope}</code>
    {location && <small>Linha {location.line} · Coluna {location.column}</small>}
    <div className="devtools-filters">
      <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(scope).then(()=>setStatus("Copiado"),()=>setStatus("Falha ao copiar")); }}>Copiar localização</Button>
      {href && <a href={href} target="_blank" rel="noopener noreferrer">Abrir no GitHub ({revision?.slice(0,7) ?? "main"})</a>}
    </div>
    {snippet && <div aria-label="Trecho original da consulta" style={{ padding: 8, maxHeight: 240, overflow: "auto" }}><RodMirrorPreview code={snippet} language="typescript" maxCharacters={1000} /></div>}
    <small role="status">{status}</small>
    <small className="devtools-muted">{fixture ? "Localização simulada pelo Studio." : "A linha é registrada na compilação; sem SHA, a branch main pode ter mudado."}</small>
  </section>;
}
