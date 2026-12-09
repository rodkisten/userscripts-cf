export type TokenKind =
  | "comment"
  | "string"
  | "number"
  | "keyword"
  | "type"
  | "builtin"
  | "variable"
  | "operator"
  | "property";

export type LexerToken = {
  kind: TokenKind;
  start: number;
  end: number;
};

/**
 * Diagnóstico (erro, warning, info) para sublinhado ondulado via CSS Custom Highlight API
 * e exibição em painel/tooltip sem mutar o DOM do código.
 */
export type EditorDiagnostic = {
  id?: string;
  /** Offset inicial (0-based) no texto */
  start: number;
  /** Offset final (0-based) no texto */
  end: number;
  severity: "error" | "warning" | "info";
  message: string;
  /** Código ou regra opcional (ex: 'TS2322', 'E0308', 'SC2086') */
  code?: string;
};

/**
 * Decoration interativa (ex: referências de docs, imports clicáveis, definições de símbolos).
 * Pintada via `CSS.highlights` em zero-DOM-mutation e resolvida no clique via hit-testing.
 */
export type EditorLinkDecoration = {
  id?: string;
  start: number;
  end: number;
  href?: string;
  title?: string;
  /** Payload livre para navegação interna (ex: abrir doc lateral ou ir para símbolo) */
  meta?: Record<string, unknown>;
};

export type LanguageLexer = (code: string) => LexerToken[];

export type LanguageExtension = {
  id: string;
  label: string;
  aliases?: string[];
  /** Scanner O(n) baseado em `charCodeAt` (zero regex backtracking) */
  tokenize: LanguageLexer;
  /** Sobrescritas opcionais específicas da linguagem */
  options?: Partial<
    Pick<Options, "tab" | "indentOn" | "moveToNewLine" | "autoclose">
  >;
};

export type Options = {
  tab: string;
  indentOn: RegExp;
  moveToNewLine: RegExp;
  spellcheck: boolean;
  catchTab: boolean;
  preserveIdent: boolean;
  addClosing: boolean;
  history: boolean;
  window: typeof window;
  autoclose: {
    open: string;
    close: string;
  };
  /** ID ou alias da linguagem ativa (default: `'typescript'`) */
  language: string;
  /** Extensões registradas (default: `DEFAULT_LANGUAGE_EXTENSIONS` -> json, typescript, javascript) */
  extensions: LanguageExtension[];
  /**
   * Usa `CSS.highlights` (CSS Custom Highlight API) quando suportado pelo browser.
   * Mantém o DOM intacto durante a digitação: zero recriação de `<span>`, zero perda de cursor.
   */
  useCustomHighlights: boolean;
};

export type HistoryRecord = {
  code: string;
  pos: Position;
};

export type Position = {
  start: number;
  end: number;
  dir?: "->" | "<-";
};

export type HighlightFn = (editor: HTMLElement, pos?: Position) => void;
