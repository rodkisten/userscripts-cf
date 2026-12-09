import { useMemo, useState } from "react";
import { RodMirrorVirtualPreview } from "./rodmirror-virtual-preview";
import { ALL_BUILTIN_EXTENSIONS } from "./rodmirror-languages";

export function RodMirrorPreviewLab() {
  const [count, setCount] = useState(1000);
  const [result, setResult] = useState<{ ms: number; tokens: number } | null>(null);
  const code = useMemo(() => Array.from({ length: count }, (_, i) =>
    `export function worker${i}() {\n  const config = { retries: 3, region: "sa-east-1" };\n  return config;\n}`
  ).join("\n"), [count]);
  return <section className="rm-lab-panel">
    <h2>Virtual preview</h2>
    <div className="rm-lab-toolbar">
      {[10, 1000, 10000, 25000].map(n => <button key={n} aria-pressed={count === n} onClick={() => { setCount(n); setResult(null); }}>{n * 4} lines</button>)}
      <button onClick={() => {
        const lexer = ALL_BUILTIN_EXTENSIONS.find(ext => ext.id === "typescript");
        const start = performance.now();
        const tokens = lexer?.tokenize(code).length ?? 0;
        setResult({ ms: performance.now() - start, tokens });
      }}>Benchmark lexer</button>
    </div>
    <p>{code.length.toLocaleString()} UTF-16 units · {count * 4} lines · {code.length > 500000 ? "Plain preview (size limit)" : "Syntax enabled"}</p>
    {result && <p role="status">{result.tokens.toLocaleString()} tokens · {result.ms.toFixed(2)} ms (single local scan)</p>}
    <div style={{height: 440, minWidth: 0}}><RodMirrorVirtualPreview code={code} language="typescript" /></div>
  </section>;
}
