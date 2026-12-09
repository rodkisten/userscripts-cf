import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as Select from "@radix-ui/react-select";
import type { ScriptContext } from "../../../core/runtime.js";
import { attachEditorChrome } from "../../../editor/rodmirror-chrome";
import { createHeadlessCodeEditor } from "../../../editor/rodmirror-engine";
import { findCodeMirror, replaceCodeMirrorDocument } from "../../github-color-studio/index.js";

function language(path: string) {
  if (/\.tsx?$/i.test(path)) return "typescript";
  if (/\.[cm]?jsx?$/i.test(path)) return "javascript";
  if (/\.json$/i.test(path)) return "json";
  if (/\.rs$/i.test(path)) return "rust";
  if (/\.go$/i.test(path)) return "go";
  if (/\.(sh|zsh|bash)$/i.test(path)) return "shell";
  return "text";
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
      let detachChrome: (() => void) | undefined;
      let view: ReturnType<typeof createHeadlessCodeEditor> | undefined;
      try {
        native.before(host);
        const editable = document.createElement("div");
        editable.style.cssText = "font-family:monospace;font-size:calc(var(--rod-editor-font-size, 12) * 1px);line-height:1.5;min-height:320px;max-height:70dvh;padding:8px;color:CanvasText;background:Canvas;overflow:auto";
        editable.setAttribute("aria-label", "File editor");
        editable.setAttribute("role", "textbox");
        editable.setAttribute("aria-multiline", "true");
        editorHost.append(editable);
        view = createHeadlessCodeEditor({language:language(path)});
        const editor = view;
        editor.mount(editable, original.state.doc.toString());
        detachChrome = attachEditorChrome(editorHost, editable, editor, true, true);
        const unsubscribe = editor.subscribe(() => {
          try {
            const source = editor.toString();
            if (source !== original.state.doc.toString()) replaceCodeMirrorDocument(original, source);
          } catch {
            native.style.display = previousDisplay;
            host.hidden = true;
          }
        });
        setToolbar(controls);
        native.style.display = "none";
        active = native;
        document.documentElement.dataset.rodGithubEditorStatus = "mounted";
        synchronize = () => {
          const source = original.state.doc.toString();
          if (source !== editor.toString()) editor.updateCode(source, false);
        };
        cleanup = () => {
          setToolbar(null);
          detachChrome?.();
          unsubscribe();
          editor.destroy();
          host.remove();
          native.style.display = previousDisplay;
        };
      } catch (error) {
        document.documentElement.dataset.rodGithubEditorStatus = "mount-failed";
        console.warn("[GitHub editor] Replacement mount failed", error);
        detachChrome?.();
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
