import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { yaml } from "@codemirror/lang-yaml";
import {
  bracketMatching,
  defaultHighlightStyle,
  foldAll,
  foldGutter,
  foldKeymap,
  syntaxHighlighting,
  unfoldAll,
} from "@codemirror/language";
import {
  SearchCursor,
  SearchQuery,
  findNext,
  findPrevious,
  getSearchQuery,
  highlightSelectionMatches,
  search,
  searchKeymap,
  setSearchQuery,
} from "@codemirror/search";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { oneDark } from "@codemirror/theme-one-dark";
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { RodMirrorVirtualPreview } from "../../editor/rodmirror-virtual-preview.js";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
// VERIFY_EXPORT: Confirm shadcn/ui primitive path and central runtime exports in `origin/main`
import { Button } from "@/runtime/react-ui/uai/button.js";
import type { ScriptContext } from "@/core/runtime.js";
import { captureDiagnostic } from "@/runtime/diagnostics.js";

// TODO(extract): Move pure language detection and source formatters (`detectSourceLanguage`,
// `formatSourceCode`, `shouldAutoPretty`, `trimLocationUrl`) to `lib/source-format.ts` with
// Vitest unit tests (Section 4 & Rule 10).

// TODO(extract): Replace local `ScriptContext` and Shadow DOM stylesheet helper with the
// repository's shared runtime exports (`useRuntime`, `mountShadowRoot`) once verified on `main`
// (Rules 2, 3, 4 & Section 7).

export type DetectedLanguage = "json" | "css" | "html" | "typescript" | "javascript" | "yaml" | "text";

export interface SourceDetection {
  language: DetectedLanguage;
  label: string;
}

export const SCRIPT_METADATA = {
  id: "rod-ultra-pretty-viewer",
  name: "🥵 000 / Ultra Virtual Pretty Viewer",
  namespace: "https://rod.migos.club/",
  version: "3.0.0-preview",
  description:
    "Mobile-safe virtualized source viewer powered by CodeMirror 6, auto-pretty formatting, and Shadow DOM isolation.",
  matches: ["*://*/*"],
  excludes: ["https://*.migos.club/*"],
  runAt: "document-start" as const,
  grants: [] as const,
  noFrames: true,
  weight: 999,
} as const;

const SHADOW_HOST_ID = "rod-pretty-viewer-shadow-host";
const AUTO_PRETTY_MAX_BYTES = 180 * 1024;
const AUTO_PRETTY_MAX_LINES = 2_500;
const MAX_SEARCH_MATCHES = 5_000;

// ✨ Fallback base CSS inside Shadow DOM so layout & safe areas work even before external Tailwind v4 sheet injection
const SHADOW_BASE_CSS = `
  :host {
    all: initial;
    color-scheme: dark;
    font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
  }
  *, *::before, *::after {
    box-sizing: border-box;
  }
  .rpv-shell {
    position: fixed;
    inset: 0;
    z-index: 999;
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr);
    width: 100vw;
    max-width: 100vw;
    height: 100dvh;
    overflow: hidden;
    background: #070b14;
    color: #dce6ff;
    user-select: text;
    -webkit-user-select: text;
  }
  .rpv-header {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    padding: calc(env(safe-area-inset-top) + 8px) 10px 8px;
    border-bottom: 1px solid rgba(124, 140, 180, 0.2);
    background: rgba(7, 11, 20, 0.96);
    backdrop-filter: blur(16px);
    -webkit-backdrop-filter: blur(16px);
  }
  .rpv-meta-wrap {
    min-width: 0;
  }
  .rpv-title {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    font-weight: 600;
    color: #eef4ff;
  }
  .rpv-subtitle {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    color: rgba(220, 230, 255, 0.58);
  }
  .rpv-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
  }
  .rpv-searchbar {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto auto auto;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border-bottom: 1px solid rgba(124, 140, 180, 0.2);
    background: #0b1120;
  }
  .rpv-search-input {
    min-width: 0;
    height: 36px;
    padding: 0 10px;
    border-radius: 6px;
    border: 1px solid rgba(124, 140, 180, 0.32);
    background: #0f172a;
    color: #f1f5f9;
    font-size: 16px;
    outline: none;
  }
  .rpv-search-count {
    min-width: 48px;
    text-align: center;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px;
    color: rgba(220, 230, 255, 0.68);
  }
  .rpv-editor-host {
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }
`;

export function detectSourceLanguage(source: string, pathname: string): SourceDetection {
  const path = pathname.toLowerCase();
  const trimmed = source.trimStart();

  if (path.endsWith(".json") || trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      JSON.parse(source);
      return { language: "json", label: "JSON" };
    } catch {
      if (path.endsWith(".json")) {
        return { language: "json", label: "JSON" };
      }
    }
  }

  if (path.endsWith(".yaml") || path.endsWith(".yml")) {
    return { language: "yaml", label: "YAML" };
  }
  if (path.endsWith(".css")) {
    return { language: "css", label: "CSS" };
  }
  if (path.endsWith(".html") || path.endsWith(".xml") || path.endsWith(".svg") || trimmed.startsWith("<")) {
    return { language: "html", label: "HTML/XML" };
  }
  if (path.endsWith(".ts") || path.endsWith(".tsx")) {
    return { language: "typescript", label: "TypeScript" };
  }
  if (path.endsWith(".js") || path.endsWith(".mjs") || path.endsWith(".cjs") || path.endsWith(".jsx")) {
    return { language: "javascript", label: "JavaScript" };
  }

  return { language: "javascript", label: "Source" };
}

export function shouldAutoPretty(source: string): boolean {
  if (source.length > AUTO_PRETTY_MAX_BYTES) {
    return false;
  }
  let lineCount = 1;
  for (let i = 0; i < source.length; i += 1) {
    if (source.charCodeAt(i) === 10) {
      lineCount += 1;
      if (lineCount > AUTO_PRETTY_MAX_LINES) {
        return false;
      }
    }
  }
  return true;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function trimMiddle(value: string, maxLength = 14): string {
  if (value.length <= maxLength) {
    return value;
  }
  const side = Math.floor((maxLength - 1) / 2);
  return `${value.slice(0, side)}…${value.slice(-side)}`;
}

export function trimLocationUrl(href: string): string {
  try {
    const url = new URL(href);
    const host = url.hostname
      .split(".")
      .map((part) => trimMiddle(part, 12))
      .join(".");

    const path = url.pathname
      .split("/")
      .filter(Boolean)
      .map((part, index, parts) => (index === parts.length - 1 ? trimMiddle(part, 36) : trimMiddle(part, 10)))
      .join("/");

    return `${host}${path ? `/${path}` : ""}${url.search}${url.hash}`;
  } catch {
    return trimMiddle(href, 64);
  }
}

function formatJson(source: string): string {
  try {
    return JSON.stringify(JSON.parse(source), null, 2);
  } catch {
    return source;
  }
}

function formatBraceCode(source: string): string {
  let output = "";
  let indent = 0;
  let quote = "";
  let escaped = false;

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quote) {
      output += char;
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === quote) {
        quote = "";
      }
      continue;
    }

    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      output += char;
      continue;
    }

    if (char === "{" || char === "[" || char === "(") {
      output += `${char}\n${"  ".repeat(indent + 1)}`;
      indent += 1;
      continue;
    }

    if (char === "}" || char === "]" || char === ")") {
      indent = Math.max(0, indent - 1);
      output = output.trimEnd();
      output += `\n${"  ".repeat(indent)}${char}`;
      continue;
    }

    if (char === ";" || char === ",") {
      output += `${char}\n${"  ".repeat(indent)}`;
      continue;
    }

    if (/\s/.test(char)) {
      if (!/\s/.test(output.at(-1) || "")) {
        output += " ";
      }
      continue;
    }

    output += char;
  }

  return output
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function formatCss(source: string): string {
  return source
    .replace(/\s*{\s*/g, " {\n  ")
    .replace(/;\s*/g, ";\n  ")
    .replace(/\s*}\s*/g, "\n}\n\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function formatHtml(source: string): string {
  const voidTags = new Set(["br", "hr", "img", "input", "meta", "link", "source", "area", "base"]);
  const tokens = source
    .replace(/>\s+</g, "><")
    .split(/(<[^>]+>)/g)
    .filter(Boolean);
  const lines: string[] = [];
  let indent = 0;

  for (const token of tokens) {
    const value = token.trim();
    if (!value) {
      continue;
    }
    const isClose = /^<\//.test(value);
    const isOpen = /^<[a-zA-Z]/.test(value);
    const tag = value.match(/^<\/?([a-zA-Z0-9:-]+)/)?.[1]?.toLowerCase() || "";
    const isSelfClosing = /\/>$/.test(value) || voidTags.has(tag) || /^<!/.test(value);

    if (isClose) {
      indent = Math.max(0, indent - 1);
    }
    lines.push(`${"  ".repeat(indent)}${value}`);
    if (isOpen && !isClose && !isSelfClosing) {
      indent += 1;
    }
  }

  return lines.join("\n");
}

export function formatSourceCode(source: string, language: DetectedLanguage): string {
  if (language === "json") {
    return formatJson(source);
  }
  if (language === "css") {
    return formatCss(source);
  }
  if (language === "html") {
    return formatHtml(source);
  }
  if (language === "yaml" || language === "text") {
    return source;
  }
  return formatBraceCode(source);
}

function resolveLanguageExtension(lang: DetectedLanguage): Extension {
  switch (lang) {
    case "json":
    case "javascript":
      return javascript({ jsx: true });
    case "typescript":
      return javascript({ typescript: true, jsx: true });
    case "yaml":
      return yaml();
    default:
      return [];
  }
}

export interface PrettyViewerAppProps {
  rawSource: string;
  initialLanguage: DetectedLanguage;
  languageLabel: string;
  pageHref: string;
  onCopyText: (value: string) => Promise<boolean>;
}

function LegacyPrettyViewerApp({
  rawSource,
  initialLanguage,
  languageLabel,
  pageHref,
  onCopyText,
}: PrettyViewerAppProps) {
  const autoFormatted = useMemo(() => shouldAutoPretty(rawSource), [rawSource]);
  const initialDoc = useMemo(
    () => (autoFormatted ? formatSourceCode(rawSource, initialLanguage) : rawSource),
    [autoFormatted, rawSource, initialLanguage],
  );

  const [mode, setMode] = useState<"raw" | "pretty">(autoFormatted ? "pretty" : "raw");
  const [softWrap, setSoftWrap] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [matchStats, setMatchStats] = useState({ current: 0, total: 0 });
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">("idle");
  const [docMeta, setDocMeta] = useState(() => ({
    lines: initialDoc.split("\n").length,
    bytes: initialDoc.length,
  }));

  const editorHostRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const wrapCompartment = useRef(new Compartment());

  const syncSearchMetrics = useCallback((view: EditorView, searchText: string) => {
    if (!searchText) {
      setMatchStats({ current: 0, total: 0 });
      return;
    }
    const cursor = new SearchCursor(view.state.doc, searchText, 0, view.state.doc.length, (s) =>
      s.toLowerCase(),
    );
    const selFrom = view.state.selection.main.from;
    let total = 0;
    let current = 0;

    while (!cursor.next().done) {
      total += 1;
      if (cursor.value.from <= selFrom) {
        current = total;
      }
      if (total >= MAX_SEARCH_MATCHES) {
        break;
      }
    }

    setMatchStats({
      current: total > 0 ? Math.max(1, current) : 0,
      total,
    });
  }, []);

  useEffect(() => {
    const container = editorHostRef.current;
    if (!container) {
      return;
    }

    const view = new EditorView({
      parent: container,
      root: container.getRootNode() as Document | ShadowRoot,
      state: EditorState.create({
        doc: initialDoc,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          history(),
          foldGutter(),
          drawSelection(),
          bracketMatching(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          search({ top: true }),
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          resolveLanguageExtension(initialLanguage),
          wrapCompartment.current.of(EditorView.lineWrapping),
          oneDark,
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          keymap.of([...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, indentWithTab]),
          EditorView.contentAttributes.of({
            "aria-label": "Formatted source code viewer",
            autocapitalize: "off",
            spellcheck: "false",
            autocorrect: "off",
          }),
          EditorView.theme(
            {
              "&": {
                height: "100%",
                fontSize: "16px",
                backgroundColor: "#070b14",
                color: "#dce6ff",
              },
              ".cm-scroller": {
                overflow: "auto",
                overscrollBehavior: "contain",
                WebkitOverflowScrolling: "touch",
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
                fontSize: "13px",
                lineHeight: "1.6",
                paddingBottom: "env(safe-area-inset-bottom)",
              },
              ".cm-gutters": {
                backgroundColor: "#0b1120",
                color: "rgba(220, 230, 255, 0.35)",
                borderRight: "1px solid rgba(124, 140, 180, 0.16)",
              },
              ".cm-activeLine, .cm-activeLineGutter": {
                backgroundColor: "rgba(130, 170, 255, 0.10)",
              },
              ".cm-searchMatch": {
                backgroundColor: "rgba(255, 203, 107, 0.32)",
                borderRadius: "2px",
              },
              ".cm-searchMatch-selected": {
                backgroundColor: "rgba(255, 120, 148, 0.72)",
                color: "#ffffff",
              },
            },
            { dark: true },
          ),
        ],
      }),
    });

    viewRef.current = view;
    return () => {
      viewRef.current = null;
      view.destroy();
    };
  }, [initialDoc, initialLanguage]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: wrapCompartment.current.reconfigure(softWrap ? EditorView.lineWrapping : []),
    });
  }, [softWrap]);

  const applySearchQuery = useCallback(
    (nextQuery: string, jumpFirst = true) => {
      setQuery(nextQuery);
      const view = viewRef.current;
      if (!view) {
        return;
      }
      const sq = new SearchQuery({
        search: nextQuery,
        caseSensitive: false,
        literal: true,
      });
      view.dispatch({ effects: setSearchQuery.of(sq) });

      if (nextQuery && jumpFirst) {
        findNext(view);
        const head = view.state.selection.main.head;
        view.dispatch({
          effects: EditorView.scrollIntoView(head, { y: "center" }),
        });
      }
      syncSearchMetrics(view, nextQuery);
    },
    [syncSearchMetrics],
  );

  const stepSearch = useCallback(
    (direction: "next" | "prev") => {
      const view = viewRef.current;
      if (!view) {
        return;
      }
      if (!query) {
        setSearchOpen(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }
      const moved = direction === "next" ? findNext(view) : findPrevious(view);
      if (moved) {
        const head = view.state.selection.main.head;
        view.dispatch({
          effects: EditorView.scrollIntoView(head, { y: "center" }),
        });
      }
      syncSearchMetrics(view, getSearchQuery(view.state).search);
    },
    [query, syncSearchMetrics],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const switchMode = (targetMode: "raw" | "pretty") => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    const nextContent = targetMode === "pretty" ? formatSourceCode(rawSource, initialLanguage) : rawSource;

    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: nextContent },
    });
    setMode(targetMode);
    setDocMeta({
      lines: nextContent.split("\n").length,
      bytes: nextContent.length,
    });
    if (query) {
      syncSearchMetrics(view, query);
    }
  };

  const handleCopy = async () => {
    const currentText = viewRef.current?.state.doc.toString() ?? rawSource;
    const ok = await onCopyText(currentText);
    setCopyStatus(ok ? "copied" : "error");
    window.setTimeout(() => setCopyStatus("idle"), 1200);
  };

  return (
    <div className="rpv-shell fixed inset-0 z-[999] grid grid-rows-[auto_auto_minmax(0,1fr)] overflow-hidden bg-[#070b14] text-[#dce6ff] select-text">
      <header className="rpv-header">
        <div className="rpv-meta-wrap">
          <strong className="rpv-title">{trimLocationUrl(pageHref)}</strong>
          <span className="rpv-subtitle">
            {languageLabel} · {docMeta.lines} lines · {formatBytes(docMeta.bytes)} · {mode}
          </span>
        </div>

        <div className="rpv-actions">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-8 px-2 text-xs"
            onClick={() => {
              setSearchOpen((prev) => !prev);
              requestAnimationFrame(() => searchInputRef.current?.focus());
            }}
            aria-label="Toggle search"
          >
            Find
          </Button>
          <Button
            type="button"
            variant={mode === "raw" ? "secondary" : "outline"}
            size="sm"
            className="min-h-8 px-2 text-xs"
            onClick={() => switchMode("raw")}
          >
            Raw
          </Button>
          <Button
            type="button"
            variant={mode === "pretty" ? "secondary" : "outline"}
            size="sm"
            className="min-h-8 px-2 text-xs"
            onClick={() => switchMode("pretty")}
          >
            Pretty
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-8 px-2 text-xs"
            onClick={() => setSoftWrap((w) => !w)}
          >
            {softWrap ? "Wrap" : "NoWrap"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-8 px-2 text-xs"
            onClick={() => viewRef.current && foldAll(viewRef.current)}
            title="Fold all blocks"
          >
            Fold
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-8 px-2 text-xs"
            onClick={() => viewRef.current && unfoldAll(viewRef.current)}
            title="Unfold all blocks"
          >
            Unfold
          </Button>
          <Button
            type="button"
            variant="default"
            size="sm"
            className="min-h-8 px-2.5 text-xs"
            onClick={() => void handleCopy()}
          >
            {copyStatus === "copied" ? "Copied" : copyStatus === "error" ? "Failed" : "Copy"}
          </Button>
        </div>
      </header>

      {searchOpen && (
        <section className="rpv-searchbar" aria-label="Source search">
          <input
            ref={searchInputRef}
            type="search"
            value={query}
            onChange={(e) => applySearchQuery(e.target.value, true)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                stepSearch(e.shiftKey ? "prev" : "next");
              } else if (e.key === "Escape") {
                e.preventDefault();
                applySearchQuery("", false);
                setSearchOpen(false);
              }
            }}
            placeholder="Find in source…"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="rpv-search-input"
          />
          <span className="rpv-search-count">
            {matchStats.total > 0 ? `${matchStats.current}/${matchStats.total}` : "0/0"}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 w-9 p-0"
            onClick={() => stepSearch("prev")}
            aria-label="Previous match"
          >
            ↑
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 w-9 p-0"
            onClick={() => stepSearch("next")}
            aria-label="Next match"
          >
            ↓
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9 w-9 p-0"
            onClick={() => {
              applySearchQuery("", false);
              setSearchOpen(false);
            }}
            aria-label="Close search"
          >
            ×
          </Button>
        </section>
      )}

      <div ref={editorHostRef} className="rpv-editor-host" />
    </div>
  );
}

/** Opt-in renderer during parity testing. RodMirror is the default; legacy remains available for parity testing. */
export function PrettyViewerApp(props: PrettyViewerAppProps) {
  const [experimental, setExperimental] = useState(true);
  return <div style={{ position: "fixed", inset: 0, display: "flex", flexDirection: "column", background: "#070b14", color: "#dce6ff" }}>
    <div style={{ position: "relative", zIndex: 1000, padding: "4px 10px", alignSelf: "flex-end" }}>
      <Button type="button" size="sm" variant="outline" onClick={() => setExperimental(value => !value)}>{experimental ? "Use CodeMirror" : "Try RodMirror"}</Button>
    </div>
    {experimental ? <ExperimentalPrettyViewer {...props} /> : <LegacyPrettyViewerApp {...props} />}
  </div>;
}

function ExperimentalPrettyViewer({ rawSource, initialLanguage, languageLabel, pageHref, onCopyText }: PrettyViewerAppProps) {
  const [pretty, setPretty] = useState(() => shouldAutoPretty(rawSource));
  const source = useMemo(() => pretty ? formatSourceCode(rawSource, initialLanguage) : rawSource, [pretty, rawSource, initialLanguage]);
  return <section style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
    <header className="rpv-header">
      <div className="rpv-meta-wrap"><strong className="rpv-title">{trimLocationUrl(pageHref)}</strong><span className="rpv-subtitle">{languageLabel} · RodMirror preview</span></div>
      <div className="rpv-actions">
        <Button size="sm" onClick={() => setPretty(value => !value)}>{pretty ? "Raw" : "Pretty"}</Button>
        <Button size="sm" onClick={() => void onCopyText(source)}>Copy</Button>
      </div>
    </header>
    <div style={{ flex: 1, minHeight: 0 }}><RodMirrorVirtualPreview code={source} language={initialLanguage} /></div>
  </section>;
}

async function waitForDocumentBody(signal: AbortSignal): Promise<HTMLElement | null> {
  if (document.body) {
    return document.body;
  }
  return new Promise((resolve) => {
    const onReady = () => {
      if (document.body) {
        cleanup();
        resolve(document.body);
      }
    };
    const onAbort = () => {
      cleanup();
      resolve(null);
    };
    const cleanup = () => {
      document.removeEventListener("DOMContentLoaded", onReady);
      signal.removeEventListener("abort", onAbort);
    };
    document.addEventListener("DOMContentLoaded", onReady);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function fallbackCopyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fallback to execCommand below for restricted iOS Safari contexts
  }
  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.setAttribute("readonly", "");
  textarea.style.cssText = "position:fixed;inset:0;opacity:0;pointer-events:none;";
  (document.body || document.documentElement).appendChild(textarea);
  textarea.select();
  const ok = document.execCommand("copy");
  textarea.remove();
  return ok;
}

export async function bootstrapPrettyViewer(ctx: ScriptContext): Promise<() => void> {
  let unmountReact: (() => void) | null = null;
  let shadowHost: HTMLElement | null = null;
  let originalPre: HTMLPreElement | null = null;

  const dispose = (): void => {
    unmountReact?.();
    unmountReact = null;
    if (shadowHost) {
      shadowHost.remove();
      shadowHost = null;
    }
    if (originalPre && document.body && !originalPre.isConnected) {
      document.body.appendChild(originalPre);
    }
  };

  ctx.onDispose(dispose);

  try {
    const body = await waitForDocumentBody(ctx.signal);
    if (!body || ctx.signal.aborted) {
      return dispose;
    }

    // Activate only on raw source pages rendered by the browser as `body > pre`
    const firstChild = body.firstElementChild;
    if (!(firstChild instanceof HTMLPreElement) || body.children.length !== 1) {
      return dispose;
    }

    const rawSource = firstChild.textContent ?? "";
    const detected = detectSourceLanguage(rawSource, window.location.pathname);

    originalPre = firstChild;
    firstChild.remove();

    // Isolate UI inside an owned Shadow DOM root (Rule 4)
    shadowHost = document.createElement("div");
    shadowHost.id = SHADOW_HOST_ID;
    shadowHost.setAttribute("data-rod-runtime", "pretty-viewer");
    const shadowRoot = shadowHost.attachShadow({ mode: "open" });

    const baseStyle = document.createElement("style");
    baseStyle.textContent = SHADOW_BASE_CSS;
    shadowRoot.appendChild(baseStyle);

    const mountContainer = document.createElement("div");
    shadowRoot.appendChild(mountContainer);
    body.appendChild(shadowHost);

    if (!ctx.ui) {
      throw new Error("Pretty Source requires the runtime UI feature");
    }
    unmountReact = ctx.ui.mountReact(
      <React.StrictMode>
        <PrettyViewerApp
          rawSource={rawSource}
          initialLanguage={detected.language}
          languageLabel={detected.label}
          pageHref={window.location.href}
          onCopyText={fallbackCopyText}
        />
      </React.StrictMode>,
      mountContainer,
    );

    ctx.dock.register([
      {
        id: SCRIPT_METADATA.id,
        label: "Pretty Viewer",
        run: () => shadowHost?.scrollIntoView({ block: "nearest" }),
      },
    ]);
  } catch (error) {
    captureDiagnostic(error, "source-code.bootstrap", ctx.id);
  }

  return dispose;
}

export default {
  metadata: SCRIPT_METADATA,
  init: bootstrapPrettyViewer,
};
