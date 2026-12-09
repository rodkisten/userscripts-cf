import React, {
  useEffect,
  useImperativeHandle,
  useRef,
  useSyncExternalStore,
  type ComponentPropsWithoutRef,
} from 'react'

// ============================================================================
// 1. TIPOS, TOKENS, DECORATIONS (DIAGNOSTICS & LINKS) & EXTENSÕES DE LINGUAGEM
// ============================================================================

export type TokenKind =
  | 'comment'
  | 'string'
  | 'number'
  | 'keyword'
  | 'type'
  | 'builtin'
  | 'variable'
  | 'operator'
  | 'property'

export type LexerToken = {
  kind: TokenKind
  start: number
  end: number
}

/**
 * Diagnóstico (erro, warning, info) para sublinhado ondulado via CSS Custom Highlight API
 * e exibição em painel/tooltip sem mutar o DOM do código.
 */
export type EditorDiagnostic = {
  id?: string
  /** Offset inicial (0-based) no texto */
  start: number
  /** Offset final (0-based) no texto */
  end: number
  severity: 'error' | 'warning' | 'info'
  message: string
  /** Código ou regra opcional (ex: 'TS2322', 'E0308', 'SC2086') */
  code?: string
}

/**
 * Decoration interativa (ex: referências de docs, imports clicáveis, definições de símbolos).
 * Pintada via `CSS.highlights` em zero-DOM-mutation e resolvida no clique via hit-testing.
 */
export type EditorLinkDecoration = {
  id?: string
  start: number
  end: number
  href?: string
  title?: string
  /** Payload livre para navegação interna (ex: abrir doc lateral ou ir para símbolo) */
  meta?: Record<string, unknown>
}

export type LanguageLexer = (code: string) => LexerToken[]

export type LanguageExtension = {
  id: string
  label: string
  aliases?: string[]
  /** Scanner O(n) baseado em `charCodeAt` (zero regex backtracking) */
  tokenize: LanguageLexer
  /** Sobrescritas opcionais específicas da linguagem */
  options?: Partial<
    Pick<Options, 'tab' | 'indentOn' | 'moveToNewLine' | 'autoclose'>
  >
}

export type Options = {
  tab: string
  indentOn: RegExp
  moveToNewLine: RegExp
  spellcheck: boolean
  catchTab: boolean
  preserveIdent: boolean
  addClosing: boolean
  history: boolean
  window: typeof window
  autoclose: {
    open: string
    close: string
  }
  /** ID ou alias da linguagem ativa (default: `'typescript'`) */
  language: string
  /** Extensões registradas (default: `DEFAULT_LANGUAGE_EXTENSIONS` -> json, typescript, javascript) */
  extensions: LanguageExtension[]
  /**
   * Usa `CSS.highlights` (CSS Custom Highlight API) quando suportado pelo browser.
   * Mantém o DOM intacto durante a digitação: zero recriação de `<span>`, zero perda de cursor.
   */
  useCustomHighlights: boolean
}

type HistoryRecord = {
  code: string
  pos: Position
}

export type Position = {
  start: number
  end: number
  dir?: '->' | '<-'
}

export type HighlightFn = (editor: HTMLElement, pos?: Position) => void

export type HeadlessCodeEditorInstance = ReturnType<typeof createHeadlessCodeEditor>

// ============================================================================
// 2. SCANNER LEXICAL O(n) POR CHARCODE (ZERO REGEX BACKTRACKING)
// ============================================================================

// FIXME extract AsciiScanner — mover helpers de charCode e leitores de string/número para um módulo dedicado `scanner.ts`

const isWhitespace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13
const isDigit = (c: number) => c >= 48 && c <= 57
const isHexDigit = (c: number) =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102)
const isAlpha = (c: number) =>
  (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36 // A-Z, a-z, _, $
const isAlphaNum = (c: number) => isAlpha(c) || isDigit(c)

interface CStyleScannerConfig {
  keywords: Set<string>
  types?: Set<string>
  builtins?: Set<string>
  hashComments?: boolean
  slashComments?: boolean
  blockComments?: boolean
  backtickStrings?: boolean
  singleQuoteStrings?: boolean
  rustMacros?: boolean
  jsonKeys?: boolean
  shellVars?: boolean
}

/**
 * Cria um lexer determinístico em passagem única (`O(n)` estrito) usando `charCodeAt`.
 * Evita alocação de substrings intermediárias e elimina qualquer risco de catastrophic backtracking.
 */
function createCStyleScanner(cfg: CStyleScannerConfig): LanguageLexer {
  return (code: string): LexerToken[] => {
    const tokens: LexerToken[] = []
    const len = code.length
    let i = 0

    while (i < len) {
      const ch = code.charCodeAt(i)

      // 1. Espaços em branco (fast-path)
      if (isWhitespace(ch)) {
        i++
        continue
      }

      // 2. Comentários `#` (Shell, Bash, Zsh)
      if (cfg.hashComments && ch === 35 /* # */) {
        const start = i
        while (i < len && code.charCodeAt(i) !== 10 /* \n */) i++
        tokens.push({ kind: 'comment', start, end: i })
        continue
      }

      // 3. Comentários `//` e `/* ... */`
      if (ch === 47 /* / */) {
        const next = code.charCodeAt(i + 1)
        if (cfg.slashComments && next === 47 /* / */) {
          const start = i
          i += 2
          while (i < len && code.charCodeAt(i) !== 10) i++
          tokens.push({ kind: 'comment', start, end: i })
          continue
        }
        if (cfg.blockComments && next === 42 /* * */) {
          const start = i
          i += 2
          while (i < len) {
            if (code.charCodeAt(i) === 42 && code.charCodeAt(i + 1) === 47) {
              i += 2
              break
            }
            i++
          }
          tokens.push({ kind: 'comment', start, end: i })
          continue
        }
      }

      // 4. Strings: `"..."`, `'...'`, `` `...` ``
      if (
        ch === 34 /* " */ ||
        (cfg.singleQuoteStrings && ch === 39 /* ' */) ||
        (cfg.backtickStrings && ch === 96 /* ` */)
      ) {
        const quote = ch
        const start = i
        i++
        while (i < len) {
          const cur = code.charCodeAt(i)
          if (
            cur === 92 /* \ */ &&
            quote !== 96 &&
            !(cfg.hashComments && quote === 39)
          ) {
            i += 2
            continue
          }
          if (cur === quote) {
            i++
            break
          }
          i++
        }

        // Em JSON, identifica se a string é uma chave seguida de `:`
        if (cfg.jsonKeys && quote === 34) {
          let lookahead = i
          while (lookahead < len && isWhitespace(code.charCodeAt(lookahead))) {
            lookahead++
          }
          if (code.charCodeAt(lookahead) === 58 /* : */) {
            tokens.push({ kind: 'property', start, end: i })
            continue
          }
        }

        tokens.push({ kind: 'string', start, end: i })
        continue
      }

      // 5. Variáveis Shell (`$VAR`, `${VAR}`, `$1`, `$?`, `$@`)
      if (cfg.shellVars && ch === 36 /* $ */) {
        const start = i
        i++
        const next = code.charCodeAt(i)
        if (next === 123 /* { */) {
          i++
          while (i < len && code.charCodeAt(i) !== 125 /* } */) i++
          if (i < len) i++
          tokens.push({ kind: 'variable', start, end: i })
          continue
        }
        if (
          isAlpha(next) ||
          isDigit(next) ||
          next === 64 ||
          next === 63 ||
          next === 35 ||
          next === 42
        ) {
          i++
          while (i < len && isAlphaNum(code.charCodeAt(i))) i++
          tokens.push({ kind: 'variable', start, end: i })
          continue
        }
      }

      // 6. Números (inteiros, floats, hex `0x...`, underscores `1_000`)
      if (
        isDigit(ch) ||
        (ch === 45 /* - */ && isDigit(code.charCodeAt(i + 1)))
      ) {
        const start = i
        if (ch === 45) i++
        if (
          code.charCodeAt(i) === 48 /* 0 */ &&
          (code.charCodeAt(i + 1) === 120 /* x */ ||
            code.charCodeAt(i + 1) === 88 /* X */)
        ) {
          i += 2
          while (
            i < len &&
            (isHexDigit(code.charCodeAt(i)) || code.charCodeAt(i) === 95)
          ) {
            i++
          }
        } else {
          while (
            i < len &&
            (isDigit(code.charCodeAt(i)) || code.charCodeAt(i) === 95)
          ) {
            i++
          }
          if (
            code.charCodeAt(i) === 46 /* . */ &&
            isDigit(code.charCodeAt(i + 1))
          ) {
            i++
            while (
              i < len &&
              (isDigit(code.charCodeAt(i)) || code.charCodeAt(i) === 95)
            ) {
              i++
            }
          }
        }
        tokens.push({ kind: 'number', start, end: i })
        continue
      }

      // 7. Identificadores, Keywords, Types, Builtins & Macros Rust (`println!`)
      if (isAlpha(ch)) {
        const start = i
        i++
        while (i < len && isAlphaNum(code.charCodeAt(i))) i++
        const word = code.slice(start, i)

        if (cfg.rustMacros && code.charCodeAt(i) === 33 /* ! */) {
          i++
          tokens.push({ kind: 'builtin', start, end: i })
          continue
        }

        if (cfg.keywords.has(word)) {
          tokens.push({ kind: 'keyword', start, end: i })
        } else if (cfg.types?.has(word)) {
          tokens.push({ kind: 'type', start, end: i })
        } else if (cfg.builtins?.has(word)) {
          tokens.push({ kind: 'builtin', start, end: i })
        }
        continue
      }

      i++
    }

    return tokens
  }
}

// ============================================================================
// 3. EXTENSÕES DE LINGUAGEM (DEFAULTS: JSON, TS, JS + GO, RUST, SHELL, BASH, SH, ZSH)
// ============================================================================

export const jsonExtension: LanguageExtension = {
  id: 'json',
  label: 'JSON',
  aliases: ['jsonc'],
  options: {
    tab: '  ',
    indentOn: /[{[]$/,
    moveToNewLine: /^[}\]]/,
    autoclose: { open: `{["`, close: `}]"` },
  },
  tokenize: createCStyleScanner({
    keywords: new Set(['true', 'false', 'null']),
    slashComments: true,
    blockComments: true,
    jsonKeys: true,
  }),
}

export const javascriptExtension: LanguageExtension = {
  id: 'javascript',
  label: 'JavaScript',
  aliases: ['js', 'jsx', 'mjs', 'cjs'],
  tokenize: createCStyleScanner({
    slashComments: true,
    blockComments: true,
    singleQuoteStrings: true,
    backtickStrings: true,
    keywords: new Set([
      'export', 'default', 'import', 'from', 'function', 'const', 'let', 'var',
      'return', 'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break',
      'continue', 'async', 'await', 'try', 'catch', 'finally', 'throw', 'new',
      'class', 'extends', 'super', 'this', 'typeof', 'instanceof', 'in', 'of',
      'true', 'false', 'null', 'undefined', 'yield', 'delete', 'void',
    ]),
  }),
}

export const typescriptExtension: LanguageExtension = {
  id: 'typescript',
  label: 'TypeScript',
  aliases: ['ts', 'tsx', 'mts', 'cts'],
  tokenize: createCStyleScanner({
    slashComments: true,
    blockComments: true,
    singleQuoteStrings: true,
    backtickStrings: true,
    keywords: new Set([
      'export', 'default', 'import', 'from', 'function', 'interface', 'type',
      'enum', 'namespace', 'declare', 'abstract', 'implements', 'readonly',
      'private', 'protected', 'public', 'as', 'satisfies', 'keyof', 'infer',
      'const', 'let', 'var', 'return', 'if', 'else', 'for', 'while', 'do',
      'switch', 'case', 'break', 'continue', 'async', 'await', 'try', 'catch',
      'finally', 'throw', 'new', 'class', 'extends', 'super', 'this', 'typeof',
      'instanceof', 'in', 'of', 'true', 'false', 'null', 'undefined', 'is',
    ]),
    types: new Set([
      'string', 'number', 'boolean', 'any', 'unknown', 'never', 'void',
      'object', 'bigint', 'symbol', 'Record', 'Partial', 'Required', 'Pick',
      'Omit', 'Promise', 'Array', 'Map', 'Set',
    ]),
  }),
}

export const goExtension: LanguageExtension = {
  id: 'go',
  label: 'Go',
  aliases: ['golang'],
  options: { tab: '\t' },
  tokenize: createCStyleScanner({
    slashComments: true,
    blockComments: true,
    singleQuoteStrings: true,
    backtickStrings: true,
    keywords: new Set([
      'package', 'import', 'func', 'return', 'var', 'const', 'type', 'struct',
      'interface', 'map', 'chan', 'go', 'defer', 'select', 'case', 'default',
      'if', 'else', 'for', 'range', 'switch', 'break', 'continue', 'fallthrough',
      'goto', 'true', 'false', 'nil', 'iota',
    ]),
    types: new Set([
      'string', 'bool', 'int', 'int8', 'int16', 'int32', 'int64', 'uint',
      'uint8', 'uint16', 'uint32', 'uint64', 'uintptr', 'byte', 'rune',
      'float32', 'float64', 'complex64', 'complex128', 'error', 'any',
    ]),
    builtins: new Set([
      'make', 'new', 'len', 'cap', 'append', 'copy', 'delete', 'close',
      'panic', 'recover', 'print', 'println',
    ]),
  }),
}

export const rustExtension: LanguageExtension = {
  id: 'rust',
  label: 'Rust',
  aliases: ['rs'],
  options: { tab: '    ' },
  tokenize: createCStyleScanner({
    slashComments: true,
    blockComments: true,
    singleQuoteStrings: true,
    rustMacros: true,
    keywords: new Set([
      'fn', 'let', 'mut', 'const', 'static', 'pub', 'mod', 'use', 'crate',
      'super', 'self', 'Self', 'struct', 'enum', 'trait', 'impl', 'for', 'in',
      'while', 'loop', 'if', 'else', 'match', 'return', 'break', 'continue',
      'async', 'await', 'move', 'ref', 'where', 'type', 'unsafe', 'extern',
      'dyn', 'as', 'true', 'false',
    ]),
    types: new Set([
      'i8', 'i16', 'i32', 'i64', 'i128', 'isize', 'u8', 'u16', 'u32', 'u64',
      'u128', 'usize', 'f32', 'f64', 'bool', 'char', 'str', 'String', 'Vec',
      'Option', 'Result', 'Box', 'Rc', 'Arc', 'HashMap', 'HashSet',
    ]),
    builtins: new Set(['Some', 'None', 'Ok', 'Err']),
  }),
}

const POSIX_SHELL_KEYWORDS = [
  'if', 'then', 'else', 'elif', 'fi', 'for', 'while', 'until', 'do', 'done',
  'case', 'esac', 'in', 'function', 'select', 'time', 'coproc', 'return',
  'exit', 'break', 'continue', 'export', 'local', 'readonly', 'declare',
  'typeset', 'unset', 'shift', 'source', 'eval', 'exec', 'trap', 'true', 'false',
]

const POSIX_SHELL_BUILTINS = [
  'echo', 'printf', 'cd', 'pwd', 'test', 'mkdir', 'rm', 'cp', 'mv', 'chmod',
  'chown', 'grep', 'sed', 'awk', 'curl', 'git', 'docker', 'kill', 'read',
]

export const shellExtension: LanguageExtension = {
  id: 'shell',
  label: 'Shell',
  aliases: ['shellscript', 'console'],
  options: { tab: '  ' },
  tokenize: createCStyleScanner({
    hashComments: true,
    singleQuoteStrings: true,
    shellVars: true,
    keywords: new Set(POSIX_SHELL_KEYWORDS),
    builtins: new Set(POSIX_SHELL_BUILTINS),
  }),
}

export const bashExtension: LanguageExtension = {
  id: 'bash',
  label: 'Bash',
  aliases: ['bashrc', 'bash_profile'],
  options: { tab: '  ' },
  tokenize: createCStyleScanner({
    hashComments: true,
    singleQuoteStrings: true,
    shellVars: true,
    keywords: new Set([...POSIX_SHELL_KEYWORDS, 'shopt', 'mapfile', 'readarray']),
    builtins: new Set(POSIX_SHELL_BUILTINS),
  }),
}

export const shExtension: LanguageExtension = {
  id: 'sh',
  label: 'POSIX sh',
  aliases: ['posix'],
  options: { tab: '  ' },
  tokenize: createCStyleScanner({
    hashComments: true,
    singleQuoteStrings: true,
    shellVars: true,
    keywords: new Set(POSIX_SHELL_KEYWORDS),
    builtins: new Set(POSIX_SHELL_BUILTINS),
  }),
}

export const zshExtension: LanguageExtension = {
  id: 'zsh',
  label: 'Zsh',
  aliases: ['zshrc', 'zinit'],
  options: { tab: '  ' },
  tokenize: createCStyleScanner({
    hashComments: true,
    singleQuoteStrings: true,
    shellVars: true,
    keywords: new Set([...POSIX_SHELL_KEYWORDS, 'foreach', 'repeat', 'always']),
    builtins: new Set([
      ...POSIX_SHELL_BUILTINS,
      'autoload', 'zstyle', 'compdef', 'compinit', 'zmodload', 'emulate',
      'setopt', 'unsetopt', 'bindkey', 'zle', 'zparseopts', 'print', 'vared', 'zinit',
    ]),
  }),
}

/** Linguagens ativas por padrão: `json`, `typescript`, `javascript`. */
export const DEFAULT_LANGUAGE_EXTENSIONS: LanguageExtension[] = [
  jsonExtension,
  typescriptExtension,
  javascriptExtension,
]

/** Pacote completo incluindo `go`, `rust`, `shell`, `bash`, `sh`, `zsh`. */
export const ALL_BUILTIN_EXTENSIONS: LanguageExtension[] = [
  ...DEFAULT_LANGUAGE_EXTENSIONS,
  goExtension,
  rustExtension,
  shellExtension,
  bashExtension,
  shExtension,
  zshExtension,
]

// ============================================================================
// 4. RASTREAMENTO DE OFFSETS DE DECORATIONS + RENDERER `CSS.highlights`
// ============================================================================

/**
 * Desloca automaticamente os offsets `[start, end]` de diagnostics e links
 * calculando o prefixo e sufixo comum entre `prevCode` e `nextCode`.
 * Mantém sublinhados e links ancorados aos seus tokens durante a digitação.
 */
export function shiftRangesOnEdit<T extends { start: number; end: number }>(
  items: T[],
  prevCode: string,
  nextCode: string,
): T[] {
  if (items.length === 0 || prevCode === nextCode) return items

  let prefix = 0
  const minLen = Math.min(prevCode.length, nextCode.length)
  while (
    prefix < minLen &&
    prevCode.charCodeAt(prefix) === nextCode.charCodeAt(prefix)
  ) {
    prefix++
  }

  let prevSuffix = prevCode.length
  let nextSuffix = nextCode.length
  while (
    prevSuffix > prefix &&
    nextSuffix > prefix &&
    prevCode.charCodeAt(prevSuffix - 1) === nextCode.charCodeAt(nextSuffix - 1)
  ) {
    prevSuffix--
    nextSuffix--
  }

  const editStart = prefix
  const editOldEnd = prevSuffix
  const delta = nextCode.length - prevCode.length

  return items.map((item) => {
    // Totalmente antes da edição -> intacto
    if (item.end <= editStart) return item

    // Totalmente depois da edição -> desloca pelo delta
    if (item.start >= editOldEnd) {
      return {
        ...item,
        start: Math.max(0, item.start + delta),
        end: Math.max(0, item.end + delta),
      }
    }

    // Edição aconteceu dentro ou atravessando a decoration
    const nextStart =
      item.start <= editStart
        ? item.start
        : Math.max(editStart, item.start + delta)
    const nextEnd = Math.max(nextStart, item.end + delta)
    return { ...item, start: nextStart, end: nextEnd }
  })
}

const TOKEN_CSS_STYLES: Record<TokenKind, string> = {
  comment: 'color:#6b7280;font-style:italic',
  string: 'color:#a3e635',
  number: 'color:#fbbf24',
  keyword: 'color:#c084fc;font-weight:500',
  type: 'color:#38bdf8',
  builtin: 'color:#f472b6',
  variable: 'color:#38bdf8',
  operator: 'color:#94a3b8',
  property: 'color:#38bdf8',
}

let customHighlightStylesInjected = false

function ensureCustomHighlightStyles(doc: Document) {
  if (customHighlightStylesInjected || !doc?.head) return
  customHighlightStylesInjected = true

  const style = doc.createElement('style')
  style.setAttribute('data-headless-editor-highlights', 'true')
  style.textContent = `
    ::highlight(hce-comment)  { color: #6b7280; font-style: italic; }
    ::highlight(hce-string)   { color: #a3e635; }
    ::highlight(hce-number)   { color: #fbbf24; }
    ::highlight(hce-keyword)  { color: #c084fc; }
    ::highlight(hce-type)     { color: #38bdf8; }
    ::highlight(hce-builtin)  { color: #f472b6; }
    ::highlight(hce-variable) { color: #38bdf8; }
    ::highlight(hce-operator) { color: #94a3b8; }
    ::highlight(hce-property) { color: #38bdf8; }

    /* Diagnostics (Erros, Warnings, Info) */
    ::highlight(hce-diag-error)   { text-decoration: wavy underline #ef4444 1.5px; background-color: rgba(239, 68, 68, 0.14); }
    ::highlight(hce-diag-warning) { text-decoration: wavy underline #f59e0b 1.5px; background-color: rgba(245, 158, 11, 0.12); }
    ::highlight(hce-diag-info)    { text-decoration: dotted underline #38bdf8 1.5px; }

    /* Link Decorations (Docs / Referências Clicáveis) */
    ::highlight(hce-link) {
      color: #60a5fa;
      text-decoration: underline solid rgba(96, 165, 250, 0.75) 1px;
      background-color: rgba(56, 189, 248, 0.10);
    }
  `
  doc.head.appendChild(style)
}

function supportsCustomHighlightAPI(win: typeof window): boolean {
  return (
    typeof win !== 'undefined' &&
    'CSS' in win &&
    'highlights' in (win as any).CSS &&
    typeof (win as any).Highlight === 'function'
  )
}

function renderTokensWithSpans(
  el: HTMLElement,
  code: string,
  tokens: LexerToken[],
  diagnostics: EditorDiagnostic[],
  links: EditorLinkDecoration[],
) {
  const escapeHtml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

  const boundaries = new Set<number>([0, code.length])
  for (const t of tokens) {
    boundaries.add(Math.max(0, Math.min(code.length, t.start)))
    boundaries.add(Math.max(0, Math.min(code.length, t.end)))
  }
  for (const d of diagnostics) {
    boundaries.add(Math.max(0, Math.min(code.length, d.start)))
    boundaries.add(Math.max(0, Math.min(code.length, d.end)))
  }
  for (const l of links) {
    boundaries.add(Math.max(0, Math.min(code.length, l.start)))
    boundaries.add(Math.max(0, Math.min(code.length, l.end)))
  }

  const sorted = Array.from(boundaries).sort((a, b) => a - b)
  let html = ''

  for (let i = 0; i < sorted.length - 1; i++) {
    const start = sorted[i]
    const end = sorted[i + 1]
    if (start === end) continue

    const slice = escapeHtml(code.slice(start, end))
    const tok = tokens.find((t) => t.start <= start && t.end >= end)
    const diag = diagnostics.find((d) => d.start <= start && d.end >= end)
    const link = links.find((l) => l.start <= start && l.end >= end)

    if (!tok && !diag && !link) {
      html += slice
      continue
    }

    const styles: string[] = []
    if (tok) styles.push(TOKEN_CSS_STYLES[tok.kind])
    if (link) {
      styles.push(
        'text-decoration:underline;text-decoration-color:rgba(96,165,250,0.75);background:rgba(56,189,248,0.10);cursor:pointer',
      )
    }
    if (diag) {
      const color =
        diag.severity === 'error'
          ? '#ef4444'
          : diag.severity === 'warning'
            ? '#f59e0b'
            : '#38bdf8'
      styles.push(`text-decoration:wavy underline ${color}`)
    }

    const dataAttrs = [
      link?.id ? `data-link-id="${escapeHtml(link.id)}"` : '',
      diag?.id ? `data-diag-id="${escapeHtml(diag.id)}"` : '',
    ]
      .filter(Boolean)
      .join(' ')

    html += `<span ${dataAttrs} style="${styles.join(';')}">${slice}</span>`
  }

  el.innerHTML = html
}

// ============================================================================
// 5. VERSÃO HEADLESS (CORE ENGINE COM CSS.HIGHLIGHTS + DIAGNOSTICS + LINKS)
// ============================================================================

export function createHeadlessCodeEditor(
  optOrHighlight: Partial<Options> | HighlightFn = {},
  maybeOpt: Partial<Options> = {},
) {
  const isCustomFn = typeof optOrHighlight === 'function'
  const rawOpt = isCustomFn ? maybeOpt : optOrHighlight

  const defaultWindow =
    typeof globalThis !== 'undefined' ? globalThis.window : ({} as typeof window)

  const initialExtensions =
    rawOpt.extensions && rawOpt.extensions.length > 0
      ? [...rawOpt.extensions]
      : [...DEFAULT_LANGUAGE_EXTENSIONS]

  const options: Options = {
    tab: '\t',
    indentOn: /[({[]$/,
    moveToNewLine: /^[)}\]]/,
    spellcheck: false,
    catchTab: true,
    preserveIdent: true,
    addClosing: true,
    history: true,
    window: defaultWindow,
    autoclose: {
      open: `([{'"`,
      close: `)]}'"`,
    },
    language: 'typescript',
    useCustomHighlights: true,
    ...rawOpt,
    extensions: initialExtensions,
  }

  // FIXME extract CustomHighlightPainter — isolar registro e limpeza de `CSS.highlights` em um módulo separado
  // FIXME extract HitTestDecorationResolver — extrair `getOffsetFromPoint` e resolução de hover/click de links e diagnostics
  // FIXME extract DOMSelectionManager — extrair `save`, `restore`, `textOffset`, `beforeCursor`, `afterCursor` e `visit`
  // FIXME extract HistoryStack — isolar `history`, `at`, `recordHistory` e `handleUndoRedo`

  const extensionMap = new Map<string, LanguageExtension>()
  const indexExtension = (ext: LanguageExtension) => {
    extensionMap.set(ext.id.toLowerCase(), ext)
    if (ext.aliases) {
      for (const alias of ext.aliases) {
        extensionMap.set(alias.toLowerCase(), ext)
      }
    }
  }
  for (const ext of options.extensions) indexExtension(ext)

  const resolveExtension = (lang: string): LanguageExtension | undefined =>
    extensionMap.get(lang.toLowerCase())

  const initialExt = resolveExtension(options.language)
  if (initialExt?.options?.tab && rawOpt.tab === undefined) {
    options.tab = initialExt.options.tab
  }

  let customHighlight: HighlightFn | null = isCustomFn ? optOrHighlight : null
  let editor: HTMLElement | null = null
  let currentCode = ''

  // Estado de Decorations (Diagnostics + Links clicáveis)
  let diagnostics: EditorDiagnostic[] = []
  let links: EditorLinkDecoration[] = []
  let onLinkClickHandler:
    | ((link: EditorLinkDecoration, event: MouseEvent) => void)
    | null = null
  let onDiagnosticHoverHandler:
    | ((diag: EditorDiagnostic | null, rect: DOMRect | null) => void)
    | null = null

  const ownedRanges: { name: string; range: AbstractRange }[] = []

  const listeners: [string, EventListener][] = []
  const timeouts = new Set<number>()
  const subscribers = new Set<() => void>()

  const history: HistoryRecord[] = []
  let at = -1
  let focus = false
  let prev = ''
  let sentinel = false
  let recording = false
  let isLegacy = false

  const notify = () => {
    for (const listener of subscribers) listener()
  }

  const getWin = () => options.window
  const getDoc = () => options.window.document

  const canUseCustomHighlights = () =>
    Boolean(
      options.useCustomHighlights &&
        !customHighlight &&
        supportsCustomHighlightAPI(getWin()),
    )

  const clearOwnedCustomHighlights = () => {
    const win = getWin() as any
    if (!win?.CSS?.highlights || ownedRanges.length === 0) return
    for (const { name, range } of ownedRanges) {
      const highlightObj = win.CSS.highlights.get(name)
      if (highlightObj) {
        highlightObj.delete(range)
        if (highlightObj.size === 0) {
          win.CSS.highlights.delete(name)
        }
      }
    }
    ownedRanges.length = 0
  }

  /**
   * Mapeia offsets globais `[start, end]` através de múltiplos `Text` nodes e `<br>`
   * que o Safari/WebKit cria em `contenteditable="plaintext-only"` após quebras de linha.
   */
  const createRangeFromOffsets = (
    root: HTMLElement,
    start: number,
    end: number,
  ): Range | null => {
    const doc = getDoc()
    let current = 0
    let startNode: Node | null = null
    let startOffset = 0
    let endNode: Node | null = null
    let endOffset = 0

    visit(root, (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const len = (node.nodeValue || '').length
        if (!startNode && current + len >= start) {
          startNode = node
          startOffset = Math.max(0, start - current)
        }
        if (!endNode && current + len >= end) {
          endNode = node
          endOffset = Math.max(0, end - current)
          return 'stop'
        }
        current += len
      } else if (node.nodeName === 'BR') {
        if (!startNode && current + 1 >= start) {
          startNode = node.parentNode
          startOffset = Array.prototype.indexOf.call(
            node.parentNode!.childNodes,
            node,
          )
        }
        if (!endNode && current + 1 >= end) {
          endNode = node.parentNode
          endOffset =
            Array.prototype.indexOf.call(node.parentNode!.childNodes, node) + 1
          return 'stop'
        }
        current += 1
      }
    })

    if (!startNode || !endNode) return null
    const range = doc.createRange()
    range.setStart(startNode, startOffset)
    range.setEnd(endNode, endOffset)
    return range
  }

  const pushCustomRange = (
    name: string,
    root: HTMLElement,
    start: number,
    end: number,
  ) => {
    if (start >= end) return
    const range = createRangeFromOffsets(root, start, end)
    if (!range) return

    const win = getWin() as any
    let highlightObj = win.CSS.highlights.get(name)
    if (!highlightObj) {
      highlightObj = new win.Highlight()
      win.CSS.highlights.set(name, highlightObj)
    }
    highlightObj.add(range)
    ownedRanges.push({ name, range })
  }

  /**
   * Pinta tokens léxicos + diagnostics + links.
   * Quando `CSS.highlights` está ativo, NÃO muta `innerHTML` nem `textContent` durante a digitação,
   * preservando o cursor nativo do browser (inclusive Safari iOS) intacto.
   */
  const paint = (el: HTMLElement, pos?: Position) => {
    if (customHighlight) {
      customHighlight(el, pos)
      return
    }

    const code = toString()
    const ext = resolveExtension(options.language)
    const tokens = ext ? ext.tokenize(code) : []

    if (canUseCustomHighlights()) {
      ensureCustomHighlightStyles(getDoc())
      clearOwnedCustomHighlights()

      for (const tok of tokens) {
        pushCustomRange(`hce-${tok.kind}`, el, tok.start, tok.end)
      }
      for (const diag of diagnostics) {
        pushCustomRange(`hce-diag-${diag.severity}`, el, diag.start, diag.end)
      }
      for (const link of links) {
        pushCustomRange('hce-link', el, link.start, link.end)
      }
      return
    }

    const saved = pos ?? (focus ? save() : undefined)
    renderTokensWithSpans(el, code, tokens, diagnostics, links)
    if (saved) restore(saved)
  }

  const debounce = <T extends (...args: any[]) => void>(cb: T, wait: number) => {
    let timeout = 0
    return (...args: Parameters<T>) => {
      getWin().clearTimeout(timeout)
      timeouts.delete(timeout)
      timeout = getWin().setTimeout(() => {
        timeouts.delete(timeout)
        cb(...args)
      }, wait)
      timeouts.add(timeout)
    }
  }

  const debounceHighlight = debounce(() => {
    if (!editor) return
    if (canUseCustomHighlights()) {
      paint(editor)
    } else {
      const pos = save()
      paint(editor, pos)
    }
  }, 16)

  const shouldRecord = (event: KeyboardEvent): boolean => {
    return (
      !isUndo(event) &&
      !isRedo(event) &&
      event.key !== 'Meta' &&
      event.key !== 'Control' &&
      event.key !== 'Alt' &&
      !event.key.startsWith('Arrow')
    )
  }

  const debounceRecordHistory = debounce((event?: KeyboardEvent) => {
    if (!event || shouldRecord(event)) {
      recordHistory()
      recording = false
    }
  }, 300)

  // --- Hit-Testing de Coordenadas -> Offset de Texto (para Links Clicáveis & Hover) ---

  function getOffsetFromPoint(clientX: number, clientY: number): number | null {
    if (!editor) return null
    const doc = getDoc() as any

    if (typeof doc.caretPositionFromPoint === 'function') {
      const pos = doc.caretPositionFromPoint(clientX, clientY)
      if (pos?.offsetNode && editor.contains(pos.offsetNode)) {
        return textOffset(pos.offsetNode, pos.offset)
      }
    } else if (typeof doc.caretRangeFromPoint === 'function') {
      const range = doc.caretRangeFromPoint(clientX, clientY)
      if (range?.startContainer && editor.contains(range.startContainer)) {
        return textOffset(range.startContainer, range.startOffset)
      }
    }
    return null
  }

  function findLinkAtOffset(offset: number): EditorLinkDecoration | undefined {
    return links.find((l) => offset >= l.start && offset < l.end)
  }

  function findDiagnosticAtOffset(offset: number): EditorDiagnostic | undefined {
    return diagnostics.find((d) => offset >= d.start && offset < d.end)
  }

  // --- Navegação e Seleção DOM ---

  function getSelection(): Selection {
    if (!editor) throw new Error('Editor is not mounted')
    // @ts-ignore
    return (editor.getRootNode() as Document).getSelection() as Selection
  }

  function visit(
    root: HTMLElement,
    visitor: (el: Node) => 'stop' | undefined,
  ) {
    const queue: Node[] = []
    if (root.firstChild) queue.push(root.firstChild)
    let el = queue.pop()
    while (el) {
      if (visitor(el) === 'stop') break
      if (el.nextSibling) queue.push(el.nextSibling)
      if (el.firstChild) queue.push(el.firstChild)
      el = queue.pop()
    }
  }

  function textOffset(node: Node, offset: number): number {
    if (!editor) return 0
    if (!editor.contains(node)) {
      const after =
        editor.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING
      return after ? toString().length : 0
    }
    const range = getDoc().createRange()
    range.selectNodeContents(editor)
    range.setEnd(node, offset)
    return range.toString().length
  }

  function save(): Position {
    const s = getSelection()
    const { anchorNode, anchorOffset, focusNode, focusOffset } = s
    if (!anchorNode || !focusNode) return { start: 0, end: 0, dir: '->' }

    const start = textOffset(anchorNode, anchorOffset)
    const end = textOffset(focusNode, focusOffset)
    return { start, end, dir: start <= end ? '->' : '<-' }
  }

  function uneditable(node: Node): Element | undefined {
    while (node && node !== editor) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as Element
        if (el.getAttribute('contenteditable') === 'false') {
          return el
        }
      }
      node = node.parentNode!
    }
  }

  function restore(position: Position) {
    if (!editor) return
    const pos = { ...position }
    const s = getSelection()
    let startNode: Node | undefined,
      startOffset = 0
    let endNode: Node | undefined,
      endOffset = 0

    if (!pos.dir) pos.dir = '->'
    if (pos.start < 0) pos.start = 0
    if (pos.end < 0) pos.end = 0

    if (pos.dir === '<-') {
      const { start, end } = pos
      pos.start = end
      pos.end = start
    }

    let current = 0

    visit(editor, (el) => {
      if (el.nodeType === Node.TEXT_NODE) {
        const len = (el.nodeValue || '').length
        if (current + len >= pos.start) {
          if (!startNode) {
            startNode = el
            startOffset = pos.start - current
          }
          if (current + len >= pos.end) {
            endNode = el
            endOffset = pos.end - current
            return 'stop'
          }
        }
        current += len
      } else if (el.nodeName === 'BR') {
        current += 1
      }
    })

    if (!startNode) {
      startNode = editor
      startOffset = editor.childNodes.length
    }
    if (!endNode) {
      endNode = editor
      endOffset = editor.childNodes.length
    }

    if (pos.dir === '<-') {
      ;[startNode, startOffset, endNode, endOffset] = [
        endNode,
        endOffset,
        startNode,
        startOffset,
      ]
    }

    const startEl = uneditable(startNode)
    if (startEl) {
      const node = getDoc().createTextNode('')
      startEl.parentNode?.insertBefore(node, startEl)
      startNode = node
      startOffset = 0
    }
    const endEl = uneditable(endNode)
    if (endEl) {
      const node = getDoc().createTextNode('')
      endEl.parentNode?.insertBefore(node, endEl)
      endNode = node
      endOffset = 0
    }

    s.setBaseAndExtent(startNode, startOffset, endNode, endOffset)
    editor.normalize()
  }

  function beforeCursor() {
    if (!editor) return ''
    const s = getSelection()
    if (s.rangeCount === 0) return ''
    const r0 = s.getRangeAt(0)
    const r = getDoc().createRange()
    r.selectNodeContents(editor)
    r.setEnd(r0.startContainer, r0.startOffset)
    return r.toString()
  }

  function afterCursor() {
    if (!editor) return ''
    const s = getSelection()
    if (s.rangeCount === 0) return ''
    const r0 = s.getRangeAt(0)
    const r = getDoc().createRange()
    r.selectNodeContents(editor)
    r.setStart(r0.endContainer, r0.endOffset)
    return r.toString()
  }

  // --- Manipulação de Texto & Atalhos ---

  function findPadding(text: string): [string, number, number] {
    let i = text.length - 1
    while (i >= 0 && text[i] !== '\n') i--
    i++
    let j = i
    while (j < text.length && /[ \t]/.test(text[j])) j++
    return [text.substring(i, j) || '', i, j]
  }

  function insert(text: string) {
    // FIXME replace deprecated execCommand — migrar para Range.deleteContents() + Range.insertNode()
    const escaped = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;')
    getDoc().execCommand('insertHTML', false, escaped)
  }

  function handleNewLine(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      const before = beforeCursor()
      const after = afterCursor()

      const [padding] = findPadding(before)
      let newLinePadding = padding

      if (options.indentOn.test(before)) {
        newLinePadding += options.tab
      }

      if (newLinePadding.length > 0) {
        event.preventDefault()
        event.stopPropagation()
        insert('\n' + newLinePadding)
      } else {
        legacyNewLineFix(event)
      }

      if (newLinePadding !== padding && options.moveToNewLine.test(after)) {
        const pos = save()
        insert('\n' + padding)
        restore(pos)
      }
    }
  }

  function legacyNewLineFix(event: KeyboardEvent) {
    if (isLegacy && event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      if (afterCursor() === '') {
        insert('\n\n')
        const pos = save()
        pos.start = --pos.end
        restore(pos)
        sentinel = true
      } else {
        insert('\n')
      }
    }
  }

  function removeSentinel() {
    const code = toString()
    if (!code.endsWith('\n')) {
      sentinel = false
      return
    }
    if (!getSelection().isCollapsed) return
    const pos = save()
    if (pos.start !== code.length - 1 || code[code.length - 2] === '\n') return
    restore({ start: code.length - 1, end: code.length })
    getDoc().execCommand('delete')
    restore(pos)
    sentinel = false
  }

  function handleSelfClosingCharacters(event: KeyboardEvent) {
    const open = options.autoclose.open
    const close = options.autoclose.close
    if (event.metaKey || (event.ctrlKey && !event.altKey)) return
    if (event.key.length === 1 && open.includes(event.key)) {
      event.preventDefault()
      const pos = save()
      const wrapText = pos.start === pos.end ? '' : getSelection().toString()
      const text = event.key + wrapText + (close[open.indexOf(event.key)] ?? '')
      insert(text)
      pos.start++
      pos.end++
      restore(pos)
    }
  }

  function handleTabCharacters(event: KeyboardEvent) {
    if (event.key !== 'Tab') return
    event.preventDefault()
    if (event.shiftKey) {
      indentLines(false)
    } else if (getSelection().toString().includes('\n')) {
      indentLines(true)
    } else {
      insert(options.tab)
    }
  }

  function indentLines(indent: boolean) {
    const code = toString()
    const pos = save()
    const from = Math.min(pos.start, pos.end)
    let to = Math.max(pos.start, pos.end)
    if (to > from && code[to - 1] === '\n') to--

    const blockStart = code.lastIndexOf('\n', from - 1) + 1
    let blockEnd = code.indexOf('\n', to)
    if (blockEnd < 0) blockEnd = code.length

    const lines = code.slice(blockStart, blockEnd).split('\n')
    const deltas = lines.map((line) =>
      indent
        ? options.tab.length
        : -Math.min(options.tab.length, /^[ \t]*/.exec(line)![0].length),
    )
    if (deltas.every((d) => d === 0)) return

    const block = lines
      .map((line, i) => (indent ? options.tab + line : line.slice(-deltas[i])))
      .join('\n')

    const move = (p: number) => {
      let lineStart = blockStart
      let shift = 0
      for (let i = 0; i < lines.length; i++) {
        const lineEnd = lineStart + lines[i].length
        if (p <= lineEnd) {
          const column = p - lineStart
          if (indent) return p + shift + (column > 0 ? deltas[i] : 0)
          return p + shift - Math.min(column, -deltas[i])
        }
        shift += deltas[i]
        lineStart = lineEnd + 1
      }
      return p + shift
    }

    restore({ start: blockStart, end: blockEnd })
    insert(block)
    restore({ start: move(pos.start), end: move(pos.end), dir: pos.dir })
  }

  function isCtrl(event: KeyboardEvent) {
    return event.metaKey || event.ctrlKey
  }

  function getKeyCode(event: KeyboardEvent): string | undefined {
    const key = event.key || event.keyCode || event.which
    if (!key) return undefined
    return (typeof key === 'string' ? key : String.fromCharCode(key)).toUpperCase()
  }

  function isUndo(event: KeyboardEvent) {
    return isCtrl(event) && !event.shiftKey && getKeyCode(event) === 'Z'
  }

  function isRedo(event: KeyboardEvent) {
    return isCtrl(event) && event.shiftKey && getKeyCode(event) === 'Z'
  }

  function isCopy(event: KeyboardEvent) {
    return isCtrl(event) && getKeyCode(event) === 'C'
  }

  function handleUndoRedo(event: KeyboardEvent) {
    if (!editor) return
    if (isUndo(event)) {
      event.preventDefault()
      if (recording) {
        recordHistory()
        recording = false
      }
      at--
      const record = history[at]
      if (record) {
        editor.textContent = record.code
        syncCodeAndNotify()
        paint(editor, record.pos)
        restore(record.pos)
      }
      if (at < 0) at = 0
    }
    if (isRedo(event)) {
      event.preventDefault()
      at++
      const record = history[at]
      if (record) {
        editor.textContent = record.code
        syncCodeAndNotify()
        paint(editor, record.pos)
        restore(record.pos)
      }
      if (at >= history.length) at--
    }
  }

  function recordHistory() {
    if (!editor || !focus) return

    const code = toString()
    const pos = save()

    const lastRecord = history[at]
    if (
      lastRecord &&
      lastRecord.code === code &&
      lastRecord.pos.start === pos.start &&
      lastRecord.pos.end === pos.end
    ) {
      return
    }

    at++
    history[at] = { code, pos }
    history.splice(at + 1)

    const maxHistory = 300
    if (at > maxHistory) {
      at = maxHistory
      history.splice(0, 1)
    }
  }

  function handlePaste(event: ClipboardEvent) {
    if (!editor || event.defaultPrevented) return
    event.preventDefault()
    const originalEvent = (event as any).originalEvent ?? event
    const text = originalEvent.clipboardData
      .getData('text/plain')
      .replace(/\r\n?/g, '\n')
    const pos = save()
    insert(text)
    const targetPos: Position = {
      start: Math.min(pos.start, pos.end) + text.length,
      end: Math.min(pos.start, pos.end) + text.length,
      dir: '<-',
    }
    syncCodeAndNotify()
    paint(editor, targetPos)
    restore(targetPos)
  }

  function handleCut(event: ClipboardEvent) {
    if (!editor || event.defaultPrevented) return
    const selection = getSelection()
    if (selection.isCollapsed) return
    const pos = save()
    const originalEvent = (event as any).originalEvent ?? event
    originalEvent.clipboardData.setData('text/plain', selection.toString())
    getDoc().execCommand('delete')
    const targetPos: Position = {
      start: Math.min(pos.start, pos.end),
      end: Math.min(pos.start, pos.end),
      dir: '<-',
    }
    syncCodeAndNotify()
    paint(editor, targetPos)
    restore(targetPos)
    event.preventDefault()
  }

  function toString() {
    if (!editor) return currentCode
    // Normaliza eventuais `\r\n` ou quebras internas para manter offsets 1:1 com o scanner
    return (editor.textContent || '').replace(/\r\n?/g, '\n')
  }

  function syncCodeAndNotify() {
    const nextCode = toString()
    if (nextCode !== currentCode) {
      // Desloca automaticamente os ranges de diagnostics e links ao digitar/apagar
      diagnostics = shiftRangesOnEdit(diagnostics, currentCode, nextCode)
      links = shiftRangesOnEdit(links, currentCode, nextCode)
      currentCode = nextCode
      notify()
    }
  }

  // --- Lifecycle: Mount / Unmount ---

  function mount(el: HTMLElement, initialCode?: string) {
    if (editor === el) return () => unmount()
    if (editor) unmount()

    editor = el
    focus = (editor.getRootNode() as Document | ShadowRoot).activeElement === editor

    editor.setAttribute('contenteditable', 'plaintext-only')
    editor.setAttribute('spellcheck', options.spellcheck ? 'true' : 'false')
    editor.setAttribute('autocorrect', 'off')
    editor.setAttribute('autocapitalize', 'off')
    editor.setAttribute('autocomplete', 'off')
    editor.setAttribute('data-language', options.language)
    editor.style.outline = 'none'
    editor.style.overflowWrap = 'break-word'
    editor.style.overflowY = 'auto'
    editor.style.whiteSpace = 'pre-wrap'

    const matchFirefoxVersion =
      getWin().navigator?.userAgent.match(/Firefox\/([0-9]+)\./)
    const firefoxVersion = matchFirefoxVersion
      ? parseInt(matchFirefoxVersion[1], 10)
      : 0
    isLegacy = editor.contentEditable !== 'plaintext-only' || firefoxVersion >= 136
    if (isLegacy) editor.setAttribute('contenteditable', 'true')

    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      fn: (event: HTMLElementEventMap[K]) => void,
    ) => {
      const handler = fn as EventListener
      listeners.push([type, handler])
      editor!.addEventListener(type, handler)
    }

    on('keydown', (event) => {
      if (event.defaultPrevented) return
      prev = toString()
      if (options.preserveIdent) handleNewLine(event)
      else legacyNewLineFix(event)
      if (options.catchTab) handleTabCharacters(event)
      if (options.addClosing) handleSelfClosingCharacters(event)
      if (options.history) {
        handleUndoRedo(event)
        if (shouldRecord(event) && !recording) {
          recordHistory()
          recording = true
        }
      }
      if (isLegacy && !isCopy(event)) restore(save())
    })

    on('input', (event) => {
      if ((event as InputEvent).isComposing) return
      if (sentinel) removeSentinel()
      if (prev !== toString()) {
        syncCodeAndNotify()
        debounceHighlight()
        prev = toString()
      }
      debounceRecordHistory()
    })

    on('keyup', (event) => {
      if (event.defaultPrevented || event.isComposing) return
      if (sentinel) removeSentinel()
      if (prev !== toString()) {
        syncCodeAndNotify()
        debounceHighlight()
        prev = toString()
      }
      debounceRecordHistory(event)
    })

    // Interatividade de Links & Diagnostics (Hover + Click usando createRangeFromOffsets)
    on('mousemove', (event) => {
      if (!editor) return
      const offset = getOffsetFromPoint(event.clientX, event.clientY)
      const hoveredLink = offset !== null ? findLinkAtOffset(offset) : undefined
      editor.style.cursor = hoveredLink ? 'pointer' : 'text'

      if (onDiagnosticHoverHandler) {
        const diag = offset !== null ? findDiagnosticAtOffset(offset) : undefined
        if (diag) {
          const r = createRangeFromOffsets(editor, diag.start, diag.end)
          onDiagnosticHoverHandler(diag, r ? r.getBoundingClientRect() : null)
        } else {
          onDiagnosticHoverHandler(null, null)
        }
      }
    })

    on('mouseleave', () => {
      if (editor) editor.style.cursor = 'text'
      onDiagnosticHoverHandler?.(null, null)
    })

    on('click', (event) => {
      const offset = getOffsetFromPoint(event.clientX, event.clientY)
      if (offset === null) return
      const clickedLink = findLinkAtOffset(offset)
      if (clickedLink) {
        onLinkClickHandler?.(clickedLink, event)
      }
    })

    on('focus', () => {
      focus = true
    })

    on('blur', () => {
      focus = false
    })

    on('paste', (event) => {
      recordHistory()
      handlePaste(event)
      recordHistory()
    })

    on('cut', (event) => {
      recordHistory()
      handleCut(event)
      recordHistory()
    })

    const codeToRender = initialCode !== undefined ? initialCode : currentCode
    if (codeToRender !== undefined) {
      editor.textContent = codeToRender
      currentCode = codeToRender
      paint(editor)
    }

    return () => unmount()
  }

  function unmount() {
    if (!editor) return
    clearOwnedCustomHighlights()
    for (const [type, fn] of listeners) {
      editor.removeEventListener(type, fn)
    }
    listeners.length = 0
    for (const timeout of timeouts) getWin().clearTimeout(timeout)
    timeouts.clear()
    editor = null
    focus = false
  }

  function setLanguage(language: string) {
    options.language = language
    const ext = resolveExtension(language)
    if (ext?.options) {
      Object.assign(options, ext.options)
    }
    if (editor) {
      editor.setAttribute('data-language', language)
      paint(editor)
    }
  }

  function registerExtension(ext: LanguageExtension) {
    const existingIdx = options.extensions.findIndex((e) => e.id === ext.id)
    if (existingIdx >= 0) {
      options.extensions[existingIdx] = ext
    } else {
      options.extensions.push(ext)
    }
    indexExtension(ext)
    if (
      options.language.toLowerCase() === ext.id.toLowerCase() ||
      ext.aliases?.some((a) => a.toLowerCase() === options.language.toLowerCase())
    ) {
      setLanguage(options.language)
    }
  }

  function setDiagnostics(nextDiagnostics: EditorDiagnostic[]) {
    diagnostics = nextDiagnostics.map((d) => ({ ...d }))
    if (editor) paint(editor)
  }

  function setLinks(nextLinks: EditorLinkDecoration[]) {
    links = nextLinks.map((l) => ({ ...l }))
    if (editor) paint(editor)
  }

  return {
    mount,
    unmount,
    setLanguage,
    registerExtension,
    getRegisteredExtensions() {
      return [...options.extensions]
    },
    setDiagnostics,
    getDiagnostics() {
      return [...diagnostics]
    },
    setLinks,
    getLinks() {
      return [...links]
    },
    onLinkClick(
      cb: ((link: EditorLinkDecoration, event: MouseEvent) => void) | null,
    ) {
      onLinkClickHandler = cb
    },
    onDiagnosticHover(
      cb: ((diag: EditorDiagnostic | null, rect: DOMRect | null) => void) | null,
    ) {
      onDiagnosticHoverHandler = cb
    },
    isUsingCustomHighlights() {
      return canUseCustomHighlights()
    },
    updateOptions(newOptions: Partial<Options>) {
      const prevLang = options.language
      if (newOptions.extensions) {
        extensionMap.clear()
        for (const ext of newOptions.extensions) indexExtension(ext)
      }
      Object.assign(options, newOptions)
      if (editor) {
        editor.setAttribute('spellcheck', options.spellcheck ? 'true' : 'false')
      }
      if (newOptions.language && newOptions.language !== prevLang) {
        setLanguage(newOptions.language)
      } else if (editor) {
        paint(editor)
      }
    },
    setHighlight(nextHighlight: HighlightFn | null) {
      customHighlight = nextHighlight
      if (editor) {
        clearOwnedCustomHighlights()
        paint(editor)
      }
    },
    updateCode(code: string, emit: boolean = true) {
      if (code === currentCode && editor?.textContent === code) return

      currentCode = code
      if (editor) {
        const wasFocused = focus
        const pos = wasFocused ? save() : undefined
        editor.textContent = code
        paint(editor, pos)
        if (wasFocused && pos) restore(pos)
      }
      if (emit) notify()
    },
    subscribe(listener: () => void) {
      subscribers.add(listener)
      return () => subscribers.delete(listener)
    },
    getSnapshot() {
      return currentCode
    },
    toString,
    save,
    restore,
    recordHistory,
    destroy() {
      unmount()
      subscribers.clear()
      history.length = 0
      diagnostics = []
      links = []
      at = -1
    },
  }
}

// ============================================================================
// 6. VERSÃO REACT ULTRA PERFORMÁTICA
// ============================================================================

export interface CodeEditorProps
  extends Omit<ComponentPropsWithoutRef<'div'>, 'onChange' | 'defaultValue'> {
  value?: string
  defaultValue?: string
  onChange?: (code: string) => void
  /** Linguagem ativa (default: `'typescript'`). Built-in defaults: `'json'`, `'typescript'`, `'javascript'`. */
  language?: string
  /** Extensões de linguagem (default: `DEFAULT_LANGUAGE_EXTENSIONS`). */
  extensions?: LanguageExtension[]
  /** Marcadores de diagnóstico (erro, warning, info) renderizados via CSS.highlights. */
  diagnostics?: EditorDiagnostic[]
  /** Decorations clicáveis (ex: links para documentação de APIs/tipos). */
  links?: EditorLinkDecoration[]
  /** Callback acionado ao clicar em uma `EditorLinkDecoration`. */
  onLinkClick?: (link: EditorLinkDecoration, event: MouseEvent) => void
  /** Callback acionado ao passar o cursor sobre um diagnóstico. */
  onDiagnosticHover?: (
    diag: EditorDiagnostic | null,
    rect: DOMRect | null,
  ) => void
  highlight?: HighlightFn
  options?: Partial<Options>
  editorRef?: React.Ref<HeadlessCodeEditorInstance | null>
}

export const CodeEditor = React.memo(function CodeEditor({
  value,
  defaultValue = '',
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
  // FIXME extract useLatestCallback — extrair padrão de ref estável para um hook `useLatest`
  const latestOnChange = useRef(onChange)
  latestOnChange.current = onChange

  const latestOnLinkClick = useRef(onLinkClick)
  latestOnLinkClick.current = onLinkClick

  const latestOnDiagnosticHover = useRef(onDiagnosticHover)
  latestOnDiagnosticHover.current = onDiagnosticHover

  const engineRef = useRef<HeadlessCodeEditorInstance | null>(null)
  if (!engineRef.current) {
    engineRef.current = createHeadlessCodeEditor({
      ...options,
      ...(language !== undefined ? { language } : {}),
      ...(extensions !== undefined ? { extensions } : {}),
    })
    if (highlight) engineRef.current.setHighlight(highlight)
    if (diagnostics) engineRef.current.setDiagnostics(diagnostics)
    if (links) engineRef.current.setLinks(links)
  }

  useImperativeHandle(editorRef, () => engineRef.current!, [])

  useEffect(() => {
    const engine = engineRef.current!
    engine.onLinkClick((link, ev) => latestOnLinkClick.current?.(link, ev))
    engine.onDiagnosticHover((diag, rect) =>
      latestOnDiagnosticHover.current?.(diag, rect),
    )
    const unsubscribe = engine.subscribe(() => {
      latestOnChange.current?.(engine.getSnapshot())
    })
    return () => {
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (extensions) engineRef.current?.updateOptions({ extensions })
  }, [extensions])

  useEffect(() => {
    if (language !== undefined) engineRef.current?.setLanguage(language)
  }, [language])

  useEffect(() => {
    engineRef.current?.setDiagnostics(diagnostics ?? [])
  }, [diagnostics])

  useEffect(() => {
    engineRef.current?.setLinks(links ?? [])
  }, [links])

  useEffect(() => {
    engineRef.current?.setHighlight(highlight ?? null)
  }, [highlight])

  useEffect(() => {
    if (options) engineRef.current?.updateOptions(options)
  }, [options])

  useEffect(() => {
    const engine = engineRef.current!
    if (value !== undefined && value !== engine.getSnapshot()) {
      engine.updateCode(value, false)
    }
  }, [value])

  useEffect(() => {
    return () => {
      engineRef.current?.destroy()
    }
  }, [])

  const handleNodeRef = useRef((node: HTMLDivElement | null) => {
    const engine = engineRef.current!
    if (node) {
      const initial = value !== undefined ? value : defaultValue
      engine.mount(node, initial)
    } else {
      engine.unmount()
    }
  }).current

  return (
    <div
      ref={handleNodeRef}
      role="textbox"
      aria-multiline="true"
      tabIndex={0}
      {...divProps}
    />
  )
})

export function useCodeEditorValue(
  editor: HeadlessCodeEditorInstance | null,
): string {
  return useSyncExternalStore(
    (onStoreChange) => (editor ? editor.subscribe(onStoreChange) : () => {}),
    () => (editor ? editor.getSnapshot() : ''),
    () => '',
  )
}

// ============================================================================
// 7. KITCHEN SINK EXAMPLE (LINGUAGENS, DIAGNOSTICS & LINKS CLICÁVEIS)
// ============================================================================

type LangShowcase = {
  code: string
  diagnostics: EditorDiagnostic[]
  links: EditorLinkDecoration[]
}

/** Helper para calcular offsets exatos de substrings no snippet de demonstração */
function spanOf(code: string, needle: string, occurrence = 0): [number, number] {
  let idx = -1
  let from = 0
  for (let i = 0; i <= occurrence; i++) {
    idx = code.indexOf(needle, from)
    if (idx < 0) return [0, 0]
    from = idx + needle.length
  }
  return [idx, idx + needle.length]
}

function buildShowcase(): Record<string, LangShowcase> {
  const tsCode = `// TypeScript • Clique nos símbolos sublinhados ou passe o mouse nos erros
import { createClient } from '@acme/sdk'

interface ClusterConfig {
  region: string
  retries: number
}

export async function bootCluster(cfg: ClusterConfig) {
  const client = createClient(cfg.region)
  const timeout: number = "3000ms"
  const deprecatedFlag = true
  return client.connect({ timeout })
}`

  const jsCode = `// JavaScript • Links para MDN & Diagnostics de runtime
export async function syncWorkers(endpoints) {
  const results = await Promise.all(
    endpoints.map((url) => fetch(url))
  )
  const total = undeclaredCounter + results.length
  return total
}`

  const jsonCode = `{
  "$schema": "https://orb.dev/schemas/worker.json",
  "name": "edge-router",
  "runtime": "cloudflare-workers",
  "maxRetries": "invalid-number",
  "experimentalFlags": true
}`

  const goCode = `// Go • Tab em \\t + Links pkg.go.dev + Erros de compilação
package main

import (
	"context"
	"fmt"
)

func StartWorker(ctx context.Context) error {
	unusedPort := 8080
	fmt.Println("Listening on", ctx)
	return nil
}`

  const rustCode = `// Rust • Tab em 4 espaços + Links doc.rust-lang.org + Borrow/Type errors
use std::collections::HashMap;

fn compute_weights(items: Vec<&str>) -> HashMap<String, usize> {
    let mut map = HashMap::new();
    let count: usize = "not_a_number";
    map.insert(String::from("total"), count);
    map
}`

  const zshCode = `#!/usr/bin/env zsh
# Zsh • Builtins (zstyle, autoload, setopt) + ShellCheck diagnostics & docs
setopt EXTENDED_GLOB AUTO_CD
autoload -Uz compinit && compinit

zstyle ':completion:*' menu select

deploy_node() {
  local target=$1
  rm -rf $UNQUOTED_PATH/cache
  print -P "%F{green}Deployed to \${target}%f"
}`

  const bashCode = `#!/usr/bin/env bash
# Bash • set -euo pipefail + Diagnostics
set -euo pipefail

declare -a NODES=("us-east" "sa-east")
for node in "\${NODES[@]}"; do
  echo "Probing $node"
  cd /var/nonexistent_dir
done`

  const shellCode = `#!/bin/sh
# POSIX sh • Portabilidade & Avisos
APP_ENV="\${APP_ENV:-production}"
if [ "$APP_ENV" == "production" ]; then
  echo "Running in prod"
fi`

  const build = (
    code: string,
    diags: Array<[string, EditorDiagnostic['severity'], string, string, number?]>,
    linkDefs: Array<[string, string, string, number?]>,
  ): LangShowcase => ({
    code,
    diagnostics: diags.map(([needle, severity, codeId, message, occ], idx) => {
      const [start, end] = spanOf(code, needle, occ ?? 0)
      return { id: `diag-${idx}`, start, end, severity, code: codeId, message }
    }),
    links: linkDefs.map(([needle, href, title, occ], idx) => {
      const [start, end] = spanOf(code, needle, occ ?? 0)
      return { id: `link-${idx}`, start, end, href, title }
    }),
  })

  return {
    typescript: build(
      tsCode,
      [
        ['"3000ms"', 'error', 'TS2322', "Type 'string' is not assignable to type 'number'."],
        ['deprecatedFlag', 'warning', 'TS6133', "'deprecatedFlag' is declared but its value is never read."],
      ],
      [
        ['createClient', 'https://docs.example.dev/sdk/create-client', 'Docs: createClient(region: string)'],
        ['ClusterConfig', 'https://docs.example.dev/types/cluster-config', 'Interface: ClusterConfig', 1],
      ],
    ),
    javascript: build(
      jsCode,
      [
        ['undeclaredCounter', 'error', 'ReferenceError', "'undeclaredCounter' is not defined in current scope."],
      ],
      [
        ['Promise.all', 'https://developer.mozilla.org/docs/Web/JavaScript/Reference/Global_Objects/Promise/all', 'MDN: Promise.all()'],
        ['fetch', 'https://developer.mozilla.org/docs/Web/API/Window/fetch', 'MDN: fetch()'],
      ],
    ),
    json: build(
      jsonCode,
      [
        ['"invalid-number"', 'error', 'SCHEMA_TYPE', 'Expected type "integer" for property "maxRetries".'],
        ['"experimentalFlags"', 'warning', 'DEPRECATED', 'Property "experimentalFlags" is deprecated in v2.'],
      ],
      [
        ['"https://orb.dev/schemas/worker.json"', 'https://orb.dev/schemas/worker.json', 'Abrir JSON Schema oficial'],
      ],
    ),
    go: build(
      goCode,
      [
        ['unusedPort', 'error', 'CompilerError', 'unusedPort declared and not used'],
      ],
      [
        ['context.Context', 'https://pkg.go.dev/context#Context', 'Go pkg: context.Context'],
        ['fmt.Println', 'https://pkg.go.dev/fmt#Println', 'Go pkg: fmt.Println'],
      ],
    ),
    rust: build(
      rustCode,
      [
        ['"not_a_number"', 'error', 'E0308', 'mismatched types: expected `usize`, found `&str`'],
      ],
      [
        ['HashMap', 'https://doc.rust-lang.org/std/collections/struct.HashMap.html', 'std::collections::HashMap', 1],
        ['Vec', 'https://doc.rust-lang.org/std/vec/struct.Vec.html', 'std::vec::Vec'],
      ],
    ),
    zsh: build(
      zshCode,
      [
        ['$UNQUOTED_PATH/cache', 'error', 'SC2115', 'Use "${UNQUOTED_PATH:?}" to ensure this never expands to /cache.'],
        ['AUTO_CD', 'info', 'ZSH_OPT', 'Allows changing directory without typing cd.'],
      ],
      [
        ['compinit', 'https://zsh.sourceforge.io/Doc/Release/Completion-System.html', 'Zsh Manual: Completion System', 1],
        ['zstyle', 'https://zsh.sourceforge.io/Doc/Release/Zsh-Modules.html#The-zsh_002fzutil-Module', 'Zsh Manual: zstyle'],
      ],
    ),
    bash: build(
      bashCode,
      [
        ['cd /var/nonexistent_dir', 'warning', 'SC2164', "Use 'cd ... || exit' in case cd fails."],
      ],
      [
        ['pipefail', 'https://www.gnu.org/software/bash/manual/html_node/The-Set-Builtin.html', 'GNU Bash Manual: set -o pipefail'],
      ],
    ),
    sh: build(
      shellCode,
      [
        ['==', 'error', 'SC3014', "In POSIX sh, '==' in place of '=' is undefined."],
      ],
      [
        ['[ "$APP_ENV" == "production" ]', 'https://pubs.opengroup.org/onlinepubs/9699919799/utilities/test.html', 'POSIX.1-2017: test utility'],
      ],
    ),
  }
}

const SHOWCASE_DATA = buildShowcase()

function EditorStatusBar({
  editor,
  language,
  diagnostics,
}: {
  editor: HeadlessCodeEditorInstance | null
  language: string
  diagnostics: EditorDiagnostic[]
}) {
  const code = useCodeEditorValue(editor)
  const lines = code ? code.split('\n').length : 0
  const errors = diagnostics.filter((d) => d.severity === 'error').length
  const warnings = diagnostics.filter((d) => d.severity !== 'error').length
  const usingCustomApi = editor?.isUsingCustomHighlights() ?? false

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '12px',
        justifyContent: 'space-between',
        padding: '7px 12px',
        fontSize: '12px',
        color: '#9ca3af',
        background: '#111318',
        borderTop: '1px solid #262932',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      }}
    >
      <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
        <span style={{ color: '#e5e7eb', fontWeight: 600 }}>
          {language.toUpperCase()}
        </span>
        <span style={{ color: errors > 0 ? '#f87171' : '#6b7280' }}>
          ● {errors} {errors === 1 ? 'erro' : 'erros'}
        </span>
        <span style={{ color: warnings > 0 ? '#fbbf24' : '#6b7280' }}>
          ▲ {warnings} {warnings === 1 ? 'aviso' : 'avisos'}
        </span>
      </div>
      <div style={{ display: 'flex', gap: '12px' }}>
        <span style={{ color: usingCustomApi ? '#34d399' : '#fbbf24' }}>
          {usingCustomApi ? 'CSS.highlights (0-DOM)' : 'Span Fallback'}
        </span>
        <span>
          {lines}L · {code.length}C
        </span>
      </div>
    </div>
  )
}

export default function App() {
  const [editorInstance, setEditorInstance] =
    React.useState<HeadlessCodeEditorInstance | null>(null)

  const [language, setLanguage] = React.useState<string>('typescript')
  const [showDiagnostics, setShowDiagnostics] = React.useState(true)
  const [showLinks, setShowLinks] = React.useState(true)
  const [lastClickedLink, setLastClickedLink] =
    React.useState<EditorLinkDecoration | null>(null)
  const [hoveredDiag, setHoveredDiag] = React.useState<{
    diag: EditorDiagnostic
    rect: DOMRect
  } | null>(null)

  const currentShowcase = SHOWCASE_DATA[language] ?? SHOWCASE_DATA.typescript
  const activeDiagnostics = showDiagnostics ? currentShowcase.diagnostics : []
  const activeLinks = showLinks ? currentShowcase.links : []

  const handleLanguageChange = (nextLang: string) => {
    setLanguage(nextLang)
    setLastClickedLink(null)
    setHoveredDiag(null)
    const next = SHOWCASE_DATA[nextLang]
    if (next && editorInstance) {
      editorInstance.updateCode(next.code)
    }
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        background: '#0b0d11',
        color: '#e5e7eb',
        padding: '24px',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      <div
        style={{
          maxWidth: '880px',
          margin: '0 auto',
          display: 'grid',
          gap: '16px',
        }}
      >
        <header>
          <h1 style={{ fontSize: '18px', fontWeight: 600, margin: 0 }}>
            Scanner O(n) + CSS Custom Highlight API + Decorations
          </h1>
          <p style={{ fontSize: '13px', color: '#9ca3af', margin: '4px 0 0' }}>
            Zero mutação de <code>innerHTML</code> durante a digitação. Passe o
            mouse nos sublinhados ondulados (erros) ou clique nos símbolos
            sublinhados (links de documentação).
          </p>
        </header>

        {/* Controles */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '12px',
            alignItems: 'center',
            padding: '12px',
            background: '#13161d',
            border: '1px solid #262932',
            borderRadius: '8px',
            fontSize: '13px',
          }}
        >
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            Linguagem:
            <select
              value={language}
              onChange={(e) => handleLanguageChange(e.target.value)}
              style={{
                background: '#1c202b',
                color: '#e5e7eb',
                border: '1px solid #323746',
                borderRadius: '4px',
                padding: '4px 8px',
              }}
            >
              <optgroup label="Default Extensions">
                <option value="typescript">TypeScript</option>
                <option value="javascript">JavaScript</option>
                <option value="json">JSON</option>
              </optgroup>
              <optgroup label="Systems & Shell Extensions">
                <option value="go">Go</option>
                <option value="rust">Rust</option>
                <option value="zsh">Zsh</option>
                <option value="bash">Bash</option>
                <option value="sh">POSIX sh</option>
              </optgroup>
            </select>
          </label>

          <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <input
              type="checkbox"
              checked={showDiagnostics}
              onChange={(e) => setShowDiagnostics(e.target.checked)}
            />
            Diagnostics (Erros/Avisos)
          </label>

          <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <input
              type="checkbox"
              checked={showLinks}
              onChange={(e) => setShowLinks(e.target.checked)}
            />
            Links Clicáveis (Docs)
          </label>
        </div>

        {/* Banner de feedback quando um link decoration é clicado */}
        {lastClickedLink && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '10px 14px',
              borderRadius: '8px',
              background: 'rgba(56, 189, 248, 0.10)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              fontSize: '13px',
            }}
          >
            <div>
              <strong>Link Decoration acionado:</strong>{' '}
              <span style={{ color: '#38bdf8' }}>{lastClickedLink.title}</span>{' '}
              {lastClickedLink.href && (
                <a
                  href={lastClickedLink.href}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: '#93c5fd', marginLeft: '8px' }}
                >
                  Abrir documentação ↗
                </a>
              )}
            </div>
            <button
              type="button"
              onClick={() => setLastClickedLink(null)}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#9ca3af',
                cursor: 'pointer',
              }}
            >
              ✕
            </button>
          </div>
        )}

        {/* Editor Principal */}
        <div
          style={{
            position: 'relative',
            border: '1px solid #262932',
            borderRadius: '8px',
            overflow: 'hidden',
            background: '#0f1117',
          }}
        >
          <CodeEditor
            editorRef={setEditorInstance}
            language={language}
            extensions={ALL_BUILTIN_EXTENSIONS}
            defaultValue={currentShowcase.code}
            diagnostics={activeDiagnostics}
            links={activeLinks}
            onLinkClick={(link) => setLastClickedLink(link)}
            onDiagnosticHover={(diag, rect) =>
              setHoveredDiag(diag && rect ? { diag, rect } : null)
            }
            style={{
              minHeight: '250px',
              padding: '16px',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: '16px',
              lineHeight: 1.6,
              caretColor: '#38bdf8',
              tabSize: 2,
            }}
          />
          <EditorStatusBar
            editor={editorInstance}
            language={language}
            diagnostics={activeDiagnostics}
          />
        </div>

        {/* Lista de Diagnostics da linguagem atual */}
        {activeDiagnostics.length > 0 && (
          <div
            style={{
              display: 'grid',
              gap: '6px',
              padding: '12px',
              borderRadius: '8px',
              background: '#13161d',
              border: '1px solid #262932',
              fontSize: '12px',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            }}
          >
            <div style={{ color: '#9ca3af', fontWeight: 600 }}>
              PROBLEMAS DETECTADOS ({activeDiagnostics.length})
            </div>
            {activeDiagnostics.map((d) => (
              <div
                key={d.id}
                style={{
                  display: 'flex',
                  gap: '8px',
                  alignItems: 'baseline',
                  color:
                    d.severity === 'error'
                      ? '#fca5a5'
                      : d.severity === 'warning'
                        ? '#fcd34d'
                        : '#7dd3fc',
                }}
              >
                <span>
                  {d.severity === 'error'
                    ? '✖'
                    : d.severity === 'warning'
                      ? '⚠'
                      : 'ℹ'}
                </span>
                {d.code && (
                  <span style={{ opacity: 0.75 }}>[{d.code}]</span>
                )}
                <span>{d.message}</span>
              </div>
            ))}
          </div>
        )}

        {/* Tooltip flutuante ao passar o cursor sobre um diagnóstico */}
        {hoveredDiag && (
          <div
            style={{
              position: 'fixed',
              left: Math.max(12, hoveredDiag.rect.left),
              top: Math.max(12, hoveredDiag.rect.top - 42),
              zIndex: 50,
              padding: '6px 10px',
              borderRadius: '6px',
              background: '#1e222d',
              border: `1px solid ${
                hoveredDiag.diag.severity === 'error' ? '#ef4444' : '#f59e0b'
              }`,
              color: '#f3f4f6',
              fontSize: '12px',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
              pointerEvents: 'none',
            }}
          >
            {hoveredDiag.diag.code ? `[${hoveredDiag.diag.code}] ` : ''}
            {hoveredDiag.diag.message}
          </div>
        )}
      </div>
    </div>
  )
}
