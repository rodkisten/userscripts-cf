import { useEffect, useRef } from "react";
import type { ScriptContext } from "../../../core/runtime.js";
import { Annotation, EditorState, Transaction } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { basicSetup } from "codemirror";
import { editorIntelligence } from "./intelligence.js";
import { javascript } from "@codemirror/lang-javascript";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { yaml } from "@codemirror/lang-yaml";
import { oneDark } from "@codemirror/theme-one-dark";
import { findCodeMirror, replaceCodeMirrorDocument } from "../../github-color-studio/index.js";

const external = Annotation.define<boolean>();

function language(path: string) {
  if (/\.tsx?$/i.test(path)) return javascript({ typescript: true, jsx: /\.tsx$/i.test(path) });
  if (/\.[cm]?jsx?$/i.test(path)) return javascript({ jsx: true });
  if (/\.json$/i.test(path)) return json();
  if (/\.css$/i.test(path)) return css();
  if (/\.html?$/i.test(path)) return html();
  if (/\.md$/i.test(path)) return markdown();
  if (/\.ya?ml$/i.test(path)) return yaml();
  return [];
}

export function GitHubEditorReplacement({ ctx }: { ctx: ScriptContext }) {
  const anchor = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let active: HTMLElement | undefined;
    let route = "";
    let synchronize: (() => void) | undefined;

    const refresh = () => {
      const path = location.pathname;
      const native = /^\/[^/]+\/[^/]+\/edit\/.+/.test(path)
        ? document.querySelector<HTMLElement>('.cm-editor:has(.cm-content[contenteditable="true"])')
        : null;
      if (native === active && route === path) {
        synchronize?.();
        return;
      }
      cleanup?.();
      cleanup = undefined;
      synchronize = undefined;
      active = undefined;
      route = path;
      if (!native || !anchor.current || !native.parentElement) return;
      const original = findCodeMirror();
      if (!original) return;

      const host = document.createElement("div");
      host.dataset.rodGithubEditor = "true";
      const shadow = host.attachShadow({ mode: "open" });
      const previousDisplay = native.style.display;
      const dark = getComputedStyle(native).colorScheme.includes("dark");
      let view: EditorView | undefined;
      try {
        view = new EditorView({
          parent: shadow,
          root: shadow,
          state: EditorState.create({
            doc: original.state.doc.toString(),
            extensions: [
              basicSetup,
              editorIntelligence(),
              language(path),
              keymap.of([indentWithTab]),
              dark ? oneDark : [],
              EditorView.contentAttributes.of({
                "aria-label": "File editor",
                autocapitalize: "off",
                autocorrect: "off",
                spellcheck: "false",
              }),
              EditorView.theme({
                "&": { fontSize: "16px", minHeight: "320px" },
                ".cm-scroller": { overflow: "auto", maxHeight: "70dvh" },
                ".cm-content": { minHeight: "320px" },
              }),
              EditorView.updateListener.of((update) => {
                if (!update.docChanged || update.transactions.some((tr) => tr.annotation(external))) {
                  return;
                }
                try {
                  replaceCodeMirrorDocument(original, update.state.doc.toString());
                } catch {
                  native.style.display = previousDisplay;
                  host.hidden = true;
                }
              }),
            ],
          }),
        });
        const editor = view;
        native.before(host);
        native.style.display = "none";
        active = native;
        synchronize = () => {
          const source = original.state.doc.toString();
          if (source !== editor.state.doc.toString()) {
            editor.dispatch({
              changes: { from: 0, to: editor.state.doc.length, insert: source },
              annotations: [external.of(true), Transaction.addToHistory.of(false)],
            });
          }
        };
        cleanup = () => {
          editor.destroy();
          host.remove();
          native.style.display = previousDisplay;
        };
      } catch {
        view?.destroy();
        host.remove();
        native.style.display = previousDisplay;
      }
    };

    refresh();
    const observer = ctx.observe(document.body, refresh, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    const timer = window.setInterval(refresh, 500);
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
      cleanup?.();
    };
  }, [ctx]);

  return <div ref={anchor} hidden />;
}
