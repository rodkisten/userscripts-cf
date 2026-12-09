import { useMemo, useState } from "react";
import { CodeEditor } from "./rodmirror";
const style = {fontFamily:"monospace",fontSize:12,lineHeight:1.5,padding:8,minHeight:100};
export function RodMirrorInstancesLab() {
  const [show, setShow] = useState(true);
  const [native, setNative] = useState(true);
  const options = useMemo(() => ({useCustomHighlights:native}),[native]);
  return <section className="rm-lab-panel">
    <h2>Instance isolation</h2>
    <p>Edit either document, toggle highlighting or unmount the second editor. The first document and its highlights should remain intact.</p>
    <div className="rm-lab-toolbar">
      <button aria-pressed={show} onClick={()=>setShow(v=>!v)}>Second editor</button>
      <button aria-pressed={native} onClick={()=>setNative(v=>!v)}>CSS highlights</button>
    </div>
    <h3>TypeScript</h3>
    <CodeEditor language="typescript" defaultValue={'const answer: number = 42;\nconsole.log(answer);'} lineNumbers options={options} style={style}/>
    {show && <><h3>JSON</h3><CodeEditor language="json" defaultValue={'{\n  "independent": true\n}'} lineNumbers options={options} style={style}/></>}
  </section>;
}
