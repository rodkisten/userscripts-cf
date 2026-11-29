import { syntaxTree } from "@codemirror/language";
import { linter, lintGutter, type Diagnostic } from "@codemirror/lint";
import { autocompletion, completeAnyWord } from "@codemirror/autocomplete";
import { Prec, StateField } from "@codemirror/state";
import { Decoration, EditorView, keymap, WidgetType } from "@codemirror/view";

class SuggestionWidget extends WidgetType {
  constructor(readonly suffix: string) {
    super();
  }

  eq(other: SuggestionWidget) {
    return this.suffix === other.suffix;
  }

  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-rod-suggestion";
    span.textContent = this.suffix;
    span.setAttribute("aria-hidden", "true");
    return span;
  }
}

function suggestion(state: EditorView["state"]): string {
  const selection = state.selection.main;
  if (!selection.empty || state.selection.ranges.length !== 1) {
    return "";
  }
  const line = state.doc.lineAt(selection.head);
  if (selection.head !== line.to) {
    return "";
  }
  const prefix = line.text.match(/[A-Za-z_$][\w$]{2,}$/)?.[0];
  if (!prefix) {
    return "";
  }
  const before = state.sliceDoc(Math.max(0, selection.head - 20000), selection.head - prefix.length);
  const words = before.match(/[A-Za-z_$][\w$]*/g) ?? [];
  const match = words.reverse().find((word) => word.startsWith(prefix) && word.length > prefix.length);
  return match?.slice(prefix.length) ?? "";
}

const ghost = StateField.define<string>({
  create: suggestion,
  update(value, transaction) {
    return transaction.docChanged || transaction.selection ? suggestion(transaction.state) : value;
  },
});

export function editorIntelligence() {
  return [
    autocompletion({ activateOnTyping: true, defaultKeymap: true, override: [completeAnyWord] }),
    lintGutter(),
    linter((view) => {
      const diagnostics: Diagnostic[] = [];
      syntaxTree(view.state).iterate({
        enter(node) {
          if (!node.type.isError) {
            return;
          }
          diagnostics.push({
            from: node.from,
            to: Math.min(view.state.doc.length, Math.max(node.to, node.from + 1)),
            severity: "error",
            message: "Unexpected or incomplete syntax",
          });
        },
      });
      return diagnostics;
    }),
    ghost,
    EditorView.decorations.compute([ghost, "selection"], (state) => {
      const suffix = state.field(ghost);
      return suffix
        ? Decoration.set([
            Decoration.widget({ widget: new SuggestionWidget(suffix), side: 1 }).range(
              state.selection.main.head,
            ),
          ])
        : Decoration.none;
    }),
    Prec.high(
      keymap.of([
        {
          key: "Alt-ArrowRight",
          run(view) {
            const suffix = view.state.field(ghost);
            if (!suffix) {
              return false;
            }
            view.dispatch(view.state.replaceSelection(suffix));
            return true;
          },
        },
      ]),
    ),
    EditorView.theme({
      ".cm-rod-suggestion": { opacity: "0.45", pointerEvents: "none" },
      ".cm-tooltip-autocomplete": { borderRadius: "6px", overflow: "hidden" },
      ".cm-diagnostic": { fontSize: "12px" },
    }),
  ];
}
