import { useEffect, useMemo, useRef, useState } from "react";
import { CodeEditor, type HeadlessCodeEditorInstance } from "./rodmirror";
const SAMPLE = '{\n  "$schema": "https://example.org/schema.json",\n  "emoji": "🪩",\n  "accent": "ação"\n}';
export function RodMirrorInputLab() {
  const host = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<HeadlessCodeEditorInstance | null>(null);
  const [events, setEvents] = useState<string[]>([]);
  const [pair, setPair] = useState(true);
  const [native, setNative] = useState(true);
  const options = useMemo(() => ({addClosing: pair, useCustomHighlights: native}), [pair, native]);
  const [selection, setSelection] = useState({start:0,end:0,line:1,column:1});
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const record = (event: Event) => {
      const input = event as InputEvent;
      const key = event as KeyboardEvent;
      const pos = editor?.save();
      const message = [event.type, input.inputType || key.key || "", input.isComposing ? "IME" : "", pos ? pos.start + ":" + pos.end : ""].filter(Boolean).join(" · ");
      setEvents(old => [...old.slice(-39), message]);
    };
    const inspect = () => {
      const sel = node.ownerDocument.getSelection();
      if (!editor || !sel?.anchorNode || !node.contains(sel.anchorNode)) return;
      const pos = editor.save();
      const prefix = editor.toString().slice(0,pos.end);
      setSelection({...pos,line:prefix.split("\n").length,column:prefix.length-prefix.lastIndexOf("\n")});
    };
    node.ownerDocument.addEventListener("selectionchange", inspect);
    const types = ["beforeinput", "input", "keydown", "compositionstart", "compositionend"];
    types.forEach(type => node.addEventListener(type, record));
    return () => { types.forEach(type => node.removeEventListener(type, record)); node.ownerDocument.removeEventListener("selectionchange", inspect); };
  }, [editor]);
  return <section className="rm-lab-panel">
    <h2>Input & caret regression</h2>
    <p>Delete the quotes around $schema, type them again, select backwards, paste multiline text and try the mobile keyboard. Inspect actual browser events below.</p>
    <div className="rm-lab-toolbar">
      <button aria-pressed={pair} onClick={() => setPair(v => !v)}>Auto close</button>
      <button aria-pressed={native} onClick={() => setNative(v => !v)}>CSS highlights</button>
      <button onClick={() => { editor?.updateCode(SAMPLE); setEvents([]); }}>Reset</button>
      <button onClick={() => setEvents([])}>Clear events</button>
    </div>
    <div ref={host}><CodeEditor editorRef={setEditor} language="json" defaultValue={SAMPLE} lineNumbers highlightActiveLine options={options} style={{fontFamily:"monospace",fontSize:12,lineHeight:1.5,padding:8,minHeight:140}} /></div>
    <p aria-live="polite">Ln {selection.line} · Col {selection.column} · Anchor {selection.start} · Focus {selection.end} · Selected {Math.abs(selection.end-selection.start)}</p>
    <pre style={{maxHeight:180,overflow:"auto",fontSize:11,whiteSpace:"pre-wrap"}}>{events.join("\n") || "Waiting for input…"}</pre>
  </section>;
}
