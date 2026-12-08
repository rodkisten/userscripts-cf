import { useRef, useState } from "react";
import { observeDomQuery } from "../src/runtime/broto/monkey";

const scope = "src/userscripts/studio-playground/demo.ts:1:1";
const selector = "#studio-lab-target";

export function DiagnosticsLab({ open }: { open: () => void }) {
  const fixture = useRef<HTMLDivElement>(null);
  const [last, setLast] = useState("Pronto");
  function run(kind: "missing" | "invalid" | "recovered" | "burst") {
    const root = fixture.current;
    if (!root) return;
    root.replaceChildren();
    if (kind === "recovered") {
      observeDomQuery(scope, "querySelector", selector, () => root.querySelector(selector));
      const target = document.createElement("span");
      target.id = "studio-lab-target";
      target.textContent = "Fixture recuperada";
      root.append(target);
    }
    const query = kind === "invalid" ? "[" : selector;
    const count = kind === "burst" ? 100 : 1;
    for (let index = 0; index < count; index++) {
      try { observeDomQuery(scope, "querySelector", query, () => root.querySelector(query)); }
      catch { /* Deliberate invalid selector scenario. */ }
    }
    setLast(kind + " · " + count + " consultas");
    open();
  }
  return <section className="studio-panel" aria-label="Diagnostics Lab">
    <h2>Diagnostics Lab</h2>
    <p className="studio-hint">Consultas reais em uma fixture isolada do Studio.</p>
    <div className="studio-segments">
      <button type="button" onClick={() => run("missing")}>Missing</button>
      <button type="button" onClick={() => run("invalid")}>Invalid</button>
      <button type="button" onClick={() => run("recovered")}>Recovery</button>
      <button type="button" onClick={() => run("burst")}>Burst ×100</button>
      <button type="button" onClick={open}>Abrir Dock</button>
    </div>
    <div ref={fixture} />
    <p role="status">{last}</p>
  </section>;
}
