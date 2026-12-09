import { useMemo, useState } from "react";
import { CodeEditor as RodMirror } from "../../../editor/rodmirror-react";
import { RodMirrorVirtualPreview } from "../../../editor/rodmirror-virtual-preview";
import type { EditorDiagnostic } from "../../../editor/rodmirror-types";

export type CodeEditorLanguage = "yaml" | "javascript" | "typescript" | "jsx" | "tsx" | "json" | "text";
export interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  script?: boolean;
  expression?: boolean;
  suggestions?: string[];
  ariaLabel?: string;
  language?: CodeEditorLanguage;
  theme?: "dark" | "light" | "material-darker";
  toolbar?: boolean;
  lineWrapping?: boolean;
  tabSize?: number;
  lintSource?: (source: string) => EditorDiagnostic[];
}

export function CodeEditor({value,onChange,disabled=false,placeholder="",script=false,expression=false,suggestions=[],ariaLabel="Code editor",language="text",theme="dark",toolbar=false,lineWrapping=true,tabSize=2,lintSource}:CodeEditorProps) {
  const [wrap,setWrap]=useState(lineWrapping);
  const resolved=language==="tsx"?"typescript":language==="jsx"?"javascript":language;
  const options=useMemo(()=>({tab:" ".repeat(Math.max(1,Math.min(16,tabSize)))}),[tabSize]);
  const diagnostics=useMemo(()=>{
    if(lintSource)return lintSource(value);
    if(language!=="json"||!value.trim())return [];
    try{JSON.parse(value);return [];}catch(error){
      const message=String(error);
      const start=Math.min(value.length,Number(message.match(/position\s+(\d+)/i)?.[1]??0));
      return [{start,end:Math.min(value.length,start+1),severity:"error" as const,message}];
    }
  },[value,language,lintSource]);
  return <div className="flex min-w-0 flex-col gap-1.5" aria-label={ariaLabel}>
    {disabled ? <div style={{height:script?320:160,minWidth:0}}><RodMirrorVirtualPreview code={value} language={resolved} defaultWrap={lineWrapping}/></div> :
      <>
        {toolbar&&<button type="button" onClick={()=>setWrap(v=>!v)}>{wrap?"No wrap":"Wrap"}</button>}
        {expression&&suggestions.length>0&&<select aria-label="Complete reference" value="" onChange={e=>{if(e.target.value)onChange(value+e.target.value)}}><option value="">Complete reference…</option>{[...new Set(suggestions)].map(s=><option key={s}>{s}</option>)}</select>}
        <RodMirror value={value} onChange={onChange} language={resolved} options={options} diagnostics={diagnostics} aria-label={ariaLabel} aria-placeholder={placeholder} lineNumbers={!wrap} highlightActiveLine={!wrap} style={{font:"12px/1.5 monospace",minHeight:script?160:48,maxHeight:script?"45vh":220,padding:8,overflow:"auto",whiteSpace:wrap?"pre-wrap":"pre",background:theme==="light"?"#fff":"#101217",color:theme==="light"?"#171717":"#e5e7eb"}}/>
      </>}
  </div>;
}
