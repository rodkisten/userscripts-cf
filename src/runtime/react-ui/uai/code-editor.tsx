import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  startCompletion,
} from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentLess,
  indentMore,
  indentWithTab,
  redo,
  toggleComment,
  undo,
} from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { yaml } from "@codemirror/lang-yaml";
import {
  bracketMatching,
  defaultHighlightStyle,
  foldAll,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
  unfoldAll,
} from "@codemirror/language";
import { linter, lintGutter, lintKeymap, type Diagnostic } from "@codemirror/lint";
import {
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
} from "@codemirror/search";
import {
  Annotation,
  Compartment,
  EditorState,
  Transaction,
  type Extension,
} from "@codemirror/state";
import { oneDark } from "@codemirror/theme-one-dark";
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  placeholder as hint,
  rectangularSelection,
} from "@codemirror/view";
import { basicSetup } from "codemirror";
import { useEffect, useRef, useState } from "react";
import { Button } from "./button";

// TODO(extract): Move mobile Safari CodeMirror theme & touch toolbar primitives into a shared
// `shared/codemirror/` helper so script editors, network payload editors, and inspectors
// share one consistent Shadow DOM styling and keymap setup (Rules 4, 6, 8 & Section 10).

const EMPTY_EXTENSIONS: readonly Extension[] = [];
const external = Annotation.define<boolean>();

export type CodeEditorLanguage =
  | "yaml"
  | "javascript"
  | "typescript"
  | "jsx"
  | "tsx"
  | "json"
  | "text";

export interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  script?: boolean;
  expression?: boolean;
  suggestions?: string[];
  ariaLabel?: string;
  completionDescription?: string;
  language?: CodeEditorLanguage;
  extensions?: readonly Extension[];
  theme?: "dark" | "light" | "material-darker";
  onViewReady?: (view: EditorView | null) => void;
  // ✨ Optional enhanced capabilities (default values preserve 100% of existing behavior):
  toolbar?: boolean;
  lineWrapping?: boolean;
  tabSize?: number;
  lintSource?: (view: EditorView) => readonly Diagnostic[] | Promise<readonly Diagnostic[]>;
}

// ✨ Lightweight built-in JSON syntax diagnostic so `language="json"` gets instant error markers
function builtInJsonLinter(view: EditorView): readonly Diagnostic[] {
  const doc = view.state.doc.toString();
  if (!doc.trim()) {
    return [];
  }
  try {
    JSON.parse(doc);
    return [];
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid JSON";
    const posMatch = message.match(/position\s+(\d+)/i);
    const pos = posMatch ? Math.min(Number(posMatch[1]), doc.length) : 0;
    return [
      {
        from: pos,
        to: Math.min(pos + 1, doc.length),
        severity: "error",
        message,
      },
    ];
  }
}

export function CodeEditor({
  value,
  onChange,
  disabled = false,
  placeholder = "",
  script = false,
  expression = false,
  suggestions = [],
  ariaLabel = "Code editor",
  completionDescription = "Context reference",
  language,
  extensions = EMPTY_EXTENSIONS,
  theme = "dark",
  onViewReady,
  // ✨ New optional props with safe backward-compatible defaults
  toolbar = false,
  lineWrapping = true,
  tabSize = 2,
  lintSource,
}: CodeEditorProps) {
  const options = useRef(suggestions);
  options.current = suggestions;
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const change = useRef(onChange);
  change.current = onChange;
  const ready = useRef(onViewReady);
  ready.current = onViewReady;

  // ✨ Track local wrap toggle when user clicks the toolbar button
  const [wrapEnabled, setWrapEnabled] = useState(lineWrapping);
  useEffect(() => {
    setWrapEnabled(lineWrapping);
  }, [lineWrapping]);

  // ✨ Dedicated Compartments so every feature reconfigures live without destroying EditorView
  const languageConfig = useRef(new Compartment());
  const extraConfig = useRef(new Compartment());
  const themeConfig = useRef(new Compartment());
  const access = useRef(new Compartment());
  const hints = useRef(new Compartment());
  const wrapConfig = useRef(new Compartment());
  const indentConfig = useRef(new Compartment());
  const lintConfig = useRef(new Compartment());

  const resolvedLanguage = language ?? (script || expression ? "text" : "yaml");

  // ✨ Expanded language support: yaml, js, ts, jsx, tsx, json, text
  const resolveLanguage = (): Extension => {
    switch (resolvedLanguage) {
      case "yaml":
        return yaml();
      case "javascript":
        return javascript();
      case "typescript":
        return javascript({ typescript: true });
      case "jsx":
        return javascript({ jsx: true });
      case "tsx":
        return javascript({ typescript: true, jsx: true });
      case "json":
        return javascript();
      default:
        return [];
    }
  };

  // ✨ Linter resolver (custom lintSource, built-in JSON linter, or disabled)
  const resolveLinter = (): Extension => {
    if (lintSource) {
      return [lintGutter(), linter(lintSource)];
    }
    if (resolvedLanguage === "json") {
      return [lintGutter(), linter(builtInJsonLinter)];
    }
    return [];
  };

  const resolveTheme = (): Extension => [
    theme !== "light" ? oneDark : syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    EditorView.theme(
      {
        "&": { backgroundColor: "var(--background)", color: "var(--foreground)" },
        ".cm-gutters": {
          backgroundColor: "var(--muted)",
          color: "var(--muted-foreground)",
          borderRight: "1px solid var(--border)",
        },
        ".cm-activeLine,.cm-activeLineGutter": { backgroundColor: "var(--accent)" },
        // ✨ Search panel styling inside Shadow DOM & iPhone Safari touch targets
        ".cm-panels": {
          backgroundColor: "var(--muted)",
          color: "var(--foreground)",
          borderBottom: "1px solid var(--border)",
        },
        ".cm-search input, .cm-search button": {
          fontSize: "16px",
          minHeight: "32px",
          borderRadius: "6px",
        },
        ".cm-tooltip": {
          backgroundColor: "var(--popover, var(--background))",
          color: "var(--popover-foreground, var(--foreground))",
          border: "1px solid var(--border)",
          borderRadius: "6px",
        },
      },
      { dark: theme !== "light" },
    ),
    ...(theme === "material-darker"
      ? [
          EditorView.theme(
            {
              "&": { backgroundColor: "#212121", color: "#eeffff" },
              ".cm-gutters": {
                backgroundColor: "#212121",
                color: "#616161",
                borderRight: "1px solid #303030",
              },
              ".cm-activeLine,.cm-activeLineGutter": { backgroundColor: "#303030" },
              ".cm-cursor": { borderLeftColor: "#ffcc00" },
              ".cm-selectionBackground": { backgroundColor: "#424242" },
            },
            { dark: true },
          ),
        ]
      : []),
  ];

  useEffect(() => {
    if (!host.current) {
      return;
    }

    const editor = new EditorView({
      parent: host.current,
      root: host.current.getRootNode() as Document | ShadowRoot,
      state: EditorState.create({
        doc: value,
        extensions: [
          // ✨ Core CodeMirror setup + full editing primitives
          basicSetup,
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          history(),
          foldGutter(),
          drawSelection(),
          dropCursor(),
          EditorState.allowMultipleSelections.of(true),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          rectangularSelection(),
          crosshairCursor(),
          highlightActiveLine(),
          highlightSelectionMatches(),

          // ✨ Top-docked Search & Replace panel (mobile-friendly inside Shadow DOM)
          search({ top: true }),

          // ✨ Complete keyboard shortcuts + Tab indentation
          keymap.of([
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...searchKeymap,
            ...historyKeymap,
            ...foldKeymap,
            ...completionKeymap,
            ...lintKeymap,
            indentWithTab,
          ]),

          // ✨ Reconfigurable Compartments
          languageConfig.current.of(resolveLanguage()),
          lintConfig.current.of(resolveLinter()),
          extraConfig.current.of(extensions),
          wrapConfig.current.of(wrapEnabled ? EditorView.lineWrapping : []),
          indentConfig.current.of([
            EditorState.tabSize.of(tabSize),
            indentUnit.of(" ".repeat(Math.max(1, tabSize))),
          ]),

          // ✨ Autocompletion (expression suggestions + general identifier completion)
          ...(expression
            ? [
                autocompletion({
                  override: [
                    (context) => {
                      if (context.state.readOnly) {
                        return null;
                      }
                      const token = context.matchBefore(/[\w.-]+/);
                      if (!token && !context.explicit) {
                        return null;
                      }
                      return {
                        from: token?.from ?? context.pos,
                        options: [...new Set(options.current)].map((label) => ({
                          label,
                          type: "variable",
                          detail: label.split(".")[0],
                          info: completionDescription,
                        })),
                      };
                    },
                  ],
                  activateOnTyping: true,
                }),
              ]
            : [autocompletion({ activateOnTyping: true })]),

          themeConfig.current.of(resolveTheme()),
          access.current.of([
            EditorState.readOnly.of(disabled),
            EditorView.editable.of(!disabled),
          ]),
          hints.current.of(hint(placeholder)),
          EditorView.contentAttributes.of({
            "aria-label": ariaLabel,
            autocapitalize: "off",
            spellcheck: "false",
            autocorrect: "off",
          }),
          EditorView.theme({
            "&": { fontSize: "16px", borderRadius: "8px", overflow: "hidden" },
            ".cm-scroller": {
              minHeight: script ? "160px" : "48px",
              maxHeight: script ? "45vh" : "220px",
              overflow: "auto",
              overscrollBehavior: "contain",
            },
            ".cm-content": { padding: "6px 0" },
          }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.transactions.some((t) => t.annotation(external))) {
              change.current(u.state.doc.toString());
            }
          }),
        ],
      }),
    });

    view.current = editor;
    ready.current?.(editor);
    return () => {
      view.current = null;
      ready.current?.(null);
      editor.destroy();
    };
  }, [script, expression, ariaLabel, completionDescription]);

  // Sync external `value` without polluting undo history
  useEffect(() => {
    const e = view.current;
    if (e && e.state.doc.toString() !== value) {
      e.dispatch({
        changes: { from: 0, to: e.state.doc.length, insert: value },
        annotations: [external.of(true), Transaction.addToHistory.of(false)],
      });
    }
  }, [value]);

  // Reconfigure language & built-in linter together
  useEffect(() => {
    view.current?.dispatch({
      effects: [
        languageConfig.current.reconfigure(resolveLanguage()),
        lintConfig.current.reconfigure(resolveLinter()),
      ],
    });
  }, [language, script, expression, lintSource]);

  useEffect(() => {
    view.current?.dispatch({ effects: extraConfig.current.reconfigure(extensions) });
  }, [extensions]);

  useEffect(() => {
    view.current?.dispatch({ effects: themeConfig.current.reconfigure(resolveTheme()) });
  }, [theme]);

  useEffect(() => {
    view.current?.dispatch({
      effects: access.current.reconfigure([
        EditorState.readOnly.of(disabled),
        EditorView.editable.of(!disabled),
      ]),
    });
  }, [disabled]);

  useEffect(() => {
    view.current?.dispatch({
      effects: hints.current.reconfigure(hint(placeholder)),
    });
  }, [placeholder]);

  // ✨ Live reconfigure line wrapping
  useEffect(() => {
    view.current?.dispatch({
      effects: wrapConfig.current.reconfigure(wrapEnabled ? EditorView.lineWrapping : []),
    });
  }, [wrapEnabled]);

  // ✨ Live reconfigure tab size & indent unit
  useEffect(() => {
    view.current?.dispatch({
      effects: indentConfig.current.reconfigure([
        EditorState.tabSize.of(tabSize),
        indentUnit.of(" ".repeat(Math.max(1, tabSize))),
      ]),
    });
  }, [tabSize]);

  // ✨ Helper to run any CodeMirror command from the touch toolbar
  const runCommand = (cmd: (target: EditorView) => boolean) => {
    const editor = view.current;
    if (!editor) {
      return;
    }
    editor.focus();
    cmd(editor);
  };

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {/* ✨ Optional iPhone-friendly CodeMirror action toolbar (hidden by default for existing callers) */}
      {toolbar && (
        <div
          className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/60 p-1"
          role="toolbar"
          aria-label="Editor actions"
        >
          <Button
            variant="ghost"
            size="sm"
            type="button"
            disabled={disabled}
            onClick={() => runCommand(undo)}
            title="Undo"
          >
            Undo
          </Button>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            disabled={disabled}
            onClick={() => runCommand(redo)}
            title="Redo"
          >
            Redo
          </Button>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            onClick={() => runCommand(openSearchPanel)}
            title="Find & Replace"
          >
            Find
          </Button>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            disabled={disabled}
            onClick={() => runCommand(toggleComment)}
            title="Toggle Comment"
          >
            Comment
          </Button>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            disabled={disabled}
            onClick={() => runCommand(indentMore)}
            title="Indent"
          >
            Indent
          </Button>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            disabled={disabled}
            onClick={() => runCommand(indentLess)}
            title="Outdent"
          >
            Outdent
          </Button>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            onClick={() => runCommand(foldAll)}
            title="Fold All"
          >
            Fold
          </Button>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            onClick={() => runCommand(unfoldAll)}
            title="Unfold All"
          >
            Unfold
          </Button>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            onClick={() => setWrapEnabled((prev) => !prev)}
            title="Toggle Line Wrap"
          >
            {wrapEnabled ? "No Wrap" : "Wrap"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            disabled={disabled}
            onClick={() => runCommand(startCompletion)}
            title="Autocomplete"
          >
            Complete
          </Button>
        </div>
      )}

      {/* Existing expression controls preserved untouched */}
      {expression && (
        <Button
          variant="outline"
          size="sm"
          type="button"
          disabled={disabled}
          onClick={() => {
            if (view.current) {
              view.current.focus();
              startCompletion(view.current);
            }
          }}
        >
          Autocomplete
        </Button>
      )}
      {expression && suggestions.length > 0 && (
        <select
          className="min-w-0 rounded-md border border-input bg-background px-2 py-1 text-base"
          aria-label="Complete expression"
          value=""
          onChange={(e) => {
            const editor = view.current;
            if (!editor || disabled || !e.target.value) {
              return;
            }
            const pos = editor.state.selection.main.head;
            const prefix = editor.state.sliceDoc(0, pos).match(/[\w.]+$/)?.[0] ?? "";
            const insert = e.target.value;
            editor.dispatch({
              changes: { from: pos - prefix.length, to: pos, insert },
              selection: { anchor: pos - prefix.length + insert.length },
            });
          }}
          disabled={disabled}
        >
          <option value="">Complete reference…</option>
          {suggestions.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      )}
      <div ref={host} className="min-w-0 overflow-hidden rounded-lg border border-border" />
    </div>
  );
}
