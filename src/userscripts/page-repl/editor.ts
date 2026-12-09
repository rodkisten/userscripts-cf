import { createHeadlessCodeEditor } from "../../editor/rodmirror-engine";
import { attachEditorChrome } from "../../editor/rodmirror-chrome";
import { pageCompletions } from "./completion";
import type { CompletionContext } from "@codemirror/autocomplete";

export function createEditor(
  parent: HTMLElement,
  options: {
    value: string;
    page: () => Window;
    names: () => Iterable<string>;
    validate: (source: string) => void;
    onChange: () => void;
    onValidation: (message: string) => void;
    execute: () => void;
    history: (direction: number) => void;
  },
) {
  const el = parent.ownerDocument.createElement("div");
  el.style.cssText = "font:12px/1.5 monospace;min-height:160px;max-height:45vh;padding:8px;overflow:auto;color:inherit";
  el.setAttribute("aria-label", "Código JavaScript");
  el.setAttribute("role", "textbox");
  el.setAttribute("aria-multiline", "true");
  parent.append(el);
  const engine = createHeadlessCodeEditor({language:"javascript"});
  engine.mount(el, options.value);
  const detach = attachEditorChrome(parent, el, engine, true, true);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let menu: HTMLSelectElement | undefined;
  const close = () => { menu?.remove(); menu = undefined; };
  const validate = () => {
    const source = engine.toString();
    try {
      options.validate(source);
      engine.setDiagnostics([]);
      options.onValidation("Sintaxe válida · Ctrl/Cmd+Enter executa · Alt+↑/↓ histórico");
    } catch (error) {
      const problem = error as Error & {pos?:number};
      const start = Math.min(source.length,Math.max(0,problem.pos || 0));
      engine.setDiagnostics([{start,end:Math.min(source.length,start+1),severity:"error",message:problem.message}]);
      options.onValidation(problem.message);
    }
  };
  const unsubscribe = engine.subscribe(() => {
    options.onChange();
    clearTimeout(timer);
    timer = setTimeout(validate,350);
  });
  const replace = (start:number,end:number,text:string) => {
    const source = engine.toString();
    engine.recordHistory();
    engine.updateCode(source.slice(0,start)+text+source.slice(end));
    el.focus();
    engine.restore({start:start+text.length,end:start+text.length});
    engine.recordHistory();
  };
  const complete = () => {
    close();
    const pos = engine.save().end;
    const match = engine.toString().slice(0,pos).match(/(?:[A-Za-z_$][\w$]*\.)*[\w$]*$/)?.[0] ?? "";
    const result = pageCompletions(options.page,options.names)({pos,explicit:true,matchBefore:()=>({from:pos-match.length,to:pos,text:match})} as unknown as CompletionContext);
    if (!result) return;
    const prefix = match.split(".").pop() ?? "";
    const select = parent.ownerDocument.createElement("select");
    menu = select;
    select.setAttribute("aria-label","Autocomplete");
    select.add(new Option("Complete…",""));
    for (const item of result.options.filter(item=>item.label.startsWith(prefix)).slice(0,200)) select.add(new Option(item.label,item.label));
    select.addEventListener("change",()=>{if(select.value) replace(result.from,pos,select.value);close();});
    parent.after(select);
    select.focus();
  };
  const key = (event:KeyboardEvent) => {
    if(event.isComposing) return;
    if((event.metaKey||event.ctrlKey)&&event.key==="Enter"){event.preventDefault();options.execute();}
    else if(event.altKey&&["ArrowUp","ArrowDown"].includes(event.key)){event.preventDefault();options.history(event.key==="ArrowUp"?-1:1);}
    else if(event.ctrlKey&&event.code==="Space"){event.preventDefault();complete();}
  };
  el.addEventListener("keydown",key,true);
  validate();
  return {
    get value(){return engine.toString();},
    set value(value:string){engine.updateCode(value);},
    focus:()=>el.focus(),
    complete,
    selectAll:()=>{el.focus();engine.restore({start:0,end:engine.toString().length});},
    selected:()=>{const p=engine.save();return engine.toString().slice(Math.min(p.start,p.end),Math.max(p.start,p.end))||engine.toString();},
    insert:(text:string)=>{const p=engine.save();replace(Math.min(p.start,p.end),Math.max(p.start,p.end),text);},
    validate,
    refresh:()=>engine.revealCursor(),
    destroy:()=>{clearTimeout(timer);close();unsubscribe();detach();el.removeEventListener("keydown",key,true);engine.destroy();el.remove();}
  };
}
