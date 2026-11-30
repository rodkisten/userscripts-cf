import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as Select from "@radix-ui/react-select";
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
  if (/\.tsx?$/i.test(path)) {
    return javascript({ typescript: true, jsx: /\.tsx$/i.test(path) });
  }
  if (/\.[cm]?jsx?$/i.test(path)) {
    return javascript({ jsx: true });
  }
  if (/\.json$/i.test(path)) {
    return json();
  }
  if (/\.css$/i.test(path)) {
    return css();
  }
  if (/\.html?$/i.test(path)) {
    return html();
  }
  if (/\.md$/i.test(path)) {
    return markdown();
  }
  if (/\.ya?ml$/i.test(path)) {
    return yaml();
  }
  return [];
}

export function GitHubEditorReplacement({ ctx }: { ctx: ScriptContext }) {
  const anchor = useRef<HTMLDivElement>(null);
  const [toolbar, setToolbar] = useState<HTMLElement | null>(null);
  const [fontSize, setFontSize] = useState(12);
  const currentSize = useRef(fontSize);
  currentSize.current = fontSize;

  useEffect(() => {
    if (!toolbar) {
      return;
    }
    const root = toolbar.getRootNode();
    if (root instanceof ShadowRoot && root.host instanceof HTMLElement) {
      root.host.style.setProperty("--rod-editor-font-size", String(fontSize));
    }
  }, [toolbar, fontSize]);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let active: HTMLElement | undefined;
    let route = "";
    let synchronize: (() => void) | undefined;

    const refresh = () => {
      const path = location.pathname;
      const native = /^\/[^/]+\/[^/]+\/(?:edit|new)\/.+/.test(path)
        ? Array.from(document.querySelectorAll<HTMLElement>(".cm-editor")).find((element) => {
            const content = element.querySelector<HTMLElement>(".cm-content");
            return Boolean(content && (content.isContentEditable || content.getAttribute("contenteditable") === "true"));
          }) ?? null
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
      if (!native || !anchor.current || !native.parentElement) {
        document.documentElement.dataset.rodGithubEditorStatus = native ? "waiting-anchor" : "waiting-native";
        return;
      }
      const original = findCodeMirror(native);
      if (!original) {
        document.documentElement.dataset.rodGithubEditorStatus = "native-view-unavailable";
        return;
      }

      const host = document.createElement("div");
      host.dataset.rodGithubEditor = "true";
      host.style.setProperty("--rod-editor-font-size", String(currentSize.current));
      const shadow = host.attachShadow({ mode: "open" });
      const controls = document.createElement("div");
      controls.style.cssText = "display:flex;justify-content:flex-end;padding:4px 8px";
      const editorHost = document.createElement("div");
      shadow.append(controls, editorHost);
      const previousDisplay = native.style.display;
      const dark = getComputedStyle(native).colorScheme.includes("dark");
      let view: EditorView | undefined;
      try {
        native.before(host);
        view = new EditorView({
          parent: editorHost,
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
                "&": { fontSize: "calc(var(--rod-editor-font-size, 12) * 1px)", minHeight: "320px" },
                ".cm-scroller": { overflow: "auto", maxHeight: "70dvh" },
                ".cm-content": { minHeight: "320px" },
                "@supports (-webkit-touch-callout: none)": {
                  "@media (pointer: coarse)": {
                    ".cm-content": { fontSize: "16px" },
                    ".cm-line": { fontSize: "calc(var(--rod-editor-font-size, 12) * 1px)" },
                  },
                },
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
        setToolbar(controls);
        native.style.display = "none";
        active = native;
        document.documentElement.dataset.rodGithubEditorStatus = "mounted";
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
          setToolbar(null);
          editor.destroy();
          host.remove();
          native.style.display = previousDisplay;
        };
      } catch (error) {
        document.documentElement.dataset.rodGithubEditorStatus = "mount-failed";
        console.warn("[GitHub editor] Replacement mount failed", error);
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

  return (
    <>
      <div ref={anchor} hidden />
      {toolbar &&
        createPortal(
          <Select.Root value={String(fontSize)} onValueChange={(value) => setFontSize(Number(value))}>
            <Select.Trigger aria-label="Editor font size" style={{ fontSize: 12 }}>
              <Select.Value /> px <Select.Icon>▾</Select.Icon>
            </Select.Trigger>
            <Select.Content position="popper" style={{ background: "Canvas", color: "CanvasText", zIndex: 10 }}>
              <Select.Viewport>
                {[10, 11, 12, 13, 14, 15, 16, 18, 20].map((size) => (
                  <Select.Item key={size} value={String(size)} style={{ padding: "6px 12px" }}>
                    <Select.ItemText>{size}</Select.ItemText>
                    <Select.ItemIndicator> ✓</Select.ItemIndicator>
                  </Select.Item>
                ))}
              </Select.Viewport>
            </Select.Content>
          </Select.Root>,
          toolbar,
        )}
    </>
  );
}
