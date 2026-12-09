import { attachEditorChrome } from "./rodmirror-chrome";
import { useLatest } from "./rodmirror-use-latest";
import React, {
  useEffect,
  useImperativeHandle,
  useRef,
  useSyncExternalStore,
  type ComponentPropsWithoutRef,
} from "react";

import {
  createHeadlessCodeEditor,
  type HeadlessCodeEditorInstance,
} from "./rodmirror-engine";
import type {
  EditorDiagnostic,
  EditorLinkDecoration,
  LanguageExtension,
  Options,
  HighlightFn,
} from "./rodmirror-types";

// ============================================================================
// 6. VERSÃO REACT ULTRA PERFORMÁTICA
// ============================================================================

export interface CodeEditorProps extends Omit<
  ComponentPropsWithoutRef<"div">,
  "onChange" | "defaultValue"
> {
  lineNumbers?: boolean;
  highlightActiveLine?: boolean;
  value?: string;
  defaultValue?: string;
  onChange?: (code: string) => void;
  /** Linguagem ativa (default: `'typescript'`). Built-in defaults: `'json'`, `'typescript'`, `'javascript'`. */
  language?: string;
  /** Extensões de linguagem (default: `DEFAULT_LANGUAGE_EXTENSIONS`). */
  extensions?: LanguageExtension[];
  /** Marcadores de diagnóstico (erro, warning, info) renderizados via CSS.highlights. */
  diagnostics?: EditorDiagnostic[];
  /** Decorations clicáveis (ex: links para documentação de APIs/tipos). */
  links?: EditorLinkDecoration[];
  /** Callback acionado ao clicar em uma `EditorLinkDecoration`. */
  onLinkClick?: (link: EditorLinkDecoration, event: MouseEvent) => void;
  /** Callback acionado ao passar o cursor sobre um diagnóstico. */
  onDiagnosticHover?: (
    diag: EditorDiagnostic | null,
    rect: DOMRect | null,
  ) => void;
  highlight?: HighlightFn;
  options?: Partial<Options>;
  editorRef?: React.Ref<HeadlessCodeEditorInstance | null>;
}

export const CodeEditor = React.memo(function CodeEditor({
  lineNumbers = false,
  highlightActiveLine = false,
  value,
  defaultValue = "",
  onChange,
  language,
  extensions,
  diagnostics,
  links,
  onLinkClick,
  onDiagnosticHover,
  highlight,
  options,
  editorRef,
  ...divProps
}: CodeEditorProps) {
  const latestOnChange = useLatest(onChange);
  const latestOnLinkClick = useLatest(onLinkClick);
  const latestOnDiagnosticHover = useLatest(onDiagnosticHover);

  const engineRef = useRef<HeadlessCodeEditorInstance | null>(null);
  if (!engineRef.current) {
    engineRef.current = createHeadlessCodeEditor({
      ...options,
      ...(language !== undefined ? { language } : {}),
      ...(extensions !== undefined ? { extensions } : {}),
    });
    if (highlight) engineRef.current.setHighlight(highlight);
    if (diagnostics) engineRef.current.setDiagnostics(diagnostics);
    if (links) engineRef.current.setLinks(links);
  }

  useImperativeHandle(editorRef, () => engineRef.current!, []);

  useEffect(() => {
    const engine = engineRef.current!;
    engine.onLinkClick((link, ev) => latestOnLinkClick.current?.(link, ev));
    engine.onDiagnosticHover((diag, rect) =>
      latestOnDiagnosticHover.current?.(diag, rect),
    );
    const unsubscribe = engine.subscribe(() => {
      latestOnChange.current?.(engine.getSnapshot());
    });
    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (extensions) engineRef.current?.updateOptions({ extensions });
  }, [extensions]);

  useEffect(() => {
    if (language !== undefined) engineRef.current?.setLanguage(language);
  }, [language]);

  useEffect(() => {
    engineRef.current?.setDiagnostics(diagnostics ?? []);
  }, [diagnostics]);

  useEffect(() => {
    engineRef.current?.setLinks(links ?? []);
  }, [links]);

  useEffect(() => {
    engineRef.current?.setHighlight(highlight ?? null);
  }, [highlight]);

  useEffect(() => {
    if (options) engineRef.current?.updateOptions(options);
  }, [options]);

  useEffect(() => {
    const engine = engineRef.current!;
    if (value !== undefined && value !== engine.getSnapshot()) {
      engine.updateCode(value, false);
    }
  }, [value]);

  useEffect(() => {
    return () => {
      engineRef.current?.destroy();
    };
  }, []);

  const chromeRef = useRef<HTMLDivElement>(null);
  const handleNodeRef = useRef((node: HTMLDivElement | null) => {
    const engine = engineRef.current!;
    if (node) {
      const initial = value !== undefined ? value : defaultValue;
      engine.mount(node, initial);
    } else {
      engine.unmount();
    }
  }).current;

  useEffect(() => {
    if (!lineNumbers && !highlightActiveLine) return;
    const root = chromeRef.current;
    const node = root?.querySelector<HTMLElement>('[role="textbox"]');
    if (!root || !node) return;
    return attachEditorChrome(
      root,
      node,
      engineRef.current!,
      lineNumbers,
      highlightActiveLine,
    );
  }, [lineNumbers, highlightActiveLine]);

  const editable = (
    <div
      ref={handleNodeRef}
      role="textbox"
      aria-multiline="true"
      tabIndex={0}
      {...divProps}
      className={["rm-editable", divProps.className].filter(Boolean).join(" ")}
      style={{ ...divProps.style, "--rm-requested-font-size": typeof divProps.style?.fontSize === "number" ? `${divProps.style.fontSize}px` : divProps.style?.fontSize ?? "16px" } as React.CSSProperties}
    />
  );
  return (
    <div ref={chromeRef} style={{ position: "relative", minWidth: 0, overflow: "hidden" }}>
      <style>{`@supports (-webkit-touch-callout: none) { @media (pointer: coarse) { .rm-editable[contenteditable] { font-size: max(16px, var(--rm-requested-font-size, 16px)) !important; -webkit-text-size-adjust: 100%; } } }`}</style>
      {editable}
    </div>
  );
});

export function useCodeEditorValue(
  editor: HeadlessCodeEditorInstance | null,
): string {
  return useSyncExternalStore(
    (onStoreChange) => (editor ? editor.subscribe(onStoreChange) : () => {}),
    () => (editor ? editor.getSnapshot() : ""),
    () => "",
  );
}
