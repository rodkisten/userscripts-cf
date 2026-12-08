import { useState } from "react";
import { Button } from "./uai/button.js";

export function parseStackFrames(stack: string) {
  return stack.split(/\r?\n/).slice(0,200).flatMap(raw => {
    const text = raw.trim();
    const v8 = /^at\s+(?:(.*?)\s+\()?(.+?):(\d+):(\d+)\)?$/.exec(text);
    const webkit = /^(.*?)@(.+?):(\d+):(\d+)$/.exec(text);
    const match = v8 ?? webkit;
    if (!match) return [];
    const file = match[2];
    return [{ name: match[1] || "(anonymous)", file, line: Number(match[3]), column: Number(match[4]), raw, internal: /(?:^|\/)src\/runtime\//.test(file) }];
  });
}

export function StackFrameInspector({ stack }: { stack: string }) {
  const frames = parseStackFrames(stack);
  const [selected,setSelected] = useState(0);
  const [hideInternal,setHideInternal] = useState(false);
  const [status,setStatus] = useState("");
  const visible = frames.map((frame,index)=>({frame,index})).filter(({frame})=>!hideInternal||!frame.internal);
  const active = visible.find(item=>item.index===selected)?.frame ?? visible[0]?.frame;
  if (!frames.length) return null;
  return <section className="devtools-detail" aria-label="Stack frames">
    <div className="devtools-title"><strong>Stack frames</strong><small>{frames.length} frames</small></div>
    <label><input type="checkbox" checked={hideInternal} onChange={event=>setHideInternal(event.target.checked)} /> Ocultar runtime identificado</label>
    <div className="devtools-list">
      {visible.map(({frame,index})=><button type="button" key={index} className={"devtools-event"+(active===frame?" is-selected":"")} onClick={()=>setSelected(index)}>
        <span className="devtools-event-text"><strong>{frame.name}</strong><small>{frame.file}:{frame.line}:{frame.column}</small></span>
        <small>{frame.internal?"Runtime":"Frame"}</small>
      </button>)}
    </div>
    {active && <div className="devtools-detail">
      <code style={{overflowWrap:"anywhere"}}>{active.file}:{active.line}:{active.column}</code>
      <Button size="sm" variant="outline" onClick={()=>{void navigator.clipboard.writeText(active.raw).then(()=>setStatus("Copiado"),()=>setStatus("Falha ao copiar"));}}>Copiar frame</Button>
      <small role="status">{status}</small>
    </div>}
    <small className="devtools-muted">Coordenadas da stack original, sem resolução de source maps.</small>
  </section>;
}
