import type { LanguageLexer, LexerToken } from "./rodmirror-types";

// ============================================================================
// 2. SCANNER LEXICAL O(n) POR CHARCODE (ZERO REGEX BACKTRACKING)
// ============================================================================

const isWhitespace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13;
const isDigit = (c: number) => c >= 48 && c <= 57;
const isHexDigit = (c: number) =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
const isAlpha = (c: number) =>
  (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36; // A-Z, a-z, _, $
const isAlphaNum = (c: number) => isAlpha(c) || isDigit(c);

interface CStyleScannerConfig {
  keywords: Set<string>;
  types?: Set<string>;
  builtins?: Set<string>;
  hashComments?: boolean;
  slashComments?: boolean;
  blockComments?: boolean;
  backtickStrings?: boolean;
  singleQuoteStrings?: boolean;
  rustMacros?: boolean;
  jsonKeys?: boolean;
  shellVars?: boolean;
}

/**
 * Cria um lexer determinístico em passagem única (`O(n)` estrito) usando `charCodeAt`.
 * Evita alocação de substrings intermediárias e elimina qualquer risco de catastrophic backtracking.
 */
export function createCStyleScanner(cfg: CStyleScannerConfig): LanguageLexer {
  return (code: string): LexerToken[] => {
    const tokens: LexerToken[] = [];
    const len = code.length;
    let i = 0;

    while (i < len) {
      const ch = code.charCodeAt(i);

      // 1. Espaços em branco (fast-path)
      if (isWhitespace(ch)) {
        i++;
        continue;
      }

      // 2. Comentários `#` (Shell, Bash, Zsh)
      if (cfg.hashComments && ch === 35 /* # */) {
        const start = i;
        while (i < len && code.charCodeAt(i) !== 10 /* \n */) i++;
        tokens.push({ kind: "comment", start, end: i });
        continue;
      }

      // 3. Comentários `//` e `/* ... */`
      if (ch === 47 /* / */) {
        const next = code.charCodeAt(i + 1);
        if (cfg.slashComments && next === 47 /* / */) {
          const start = i;
          i += 2;
          while (i < len && code.charCodeAt(i) !== 10) i++;
          tokens.push({ kind: "comment", start, end: i });
          continue;
        }
        if (cfg.blockComments && next === 42 /* * */) {
          const start = i;
          i += 2;
          while (i < len) {
            if (code.charCodeAt(i) === 42 && code.charCodeAt(i + 1) === 47) {
              i += 2;
              break;
            }
            i++;
          }
          tokens.push({ kind: "comment", start, end: i });
          continue;
        }
      }

      // 4. Strings: `"..."`, `'...'`, `` `...` ``
      if (
        ch === 34 /* " */ ||
        (cfg.singleQuoteStrings && ch === 39) /* ' */ ||
        (cfg.backtickStrings && ch === 96) /* ` */
      ) {
        const quote = ch;
        const start = i;
        i++;
        while (i < len) {
          const cur = code.charCodeAt(i);
          if (cur === 92 /* \ */ && !(cfg.hashComments && quote === 39)) {
            i = Math.min(len, i + 2);
            continue;
          }
          if (cur === quote) {
            i++;
            break;
          }
          i++;
        }

        // Em JSON, identifica se a string é uma chave seguida de `:`
        if (cfg.jsonKeys && quote === 34) {
          let lookahead = i;
          while (lookahead < len && isWhitespace(code.charCodeAt(lookahead))) {
            lookahead++;
          }
          if (code.charCodeAt(lookahead) === 58 /* : */) {
            tokens.push({ kind: "property", start, end: i });
            continue;
          }
        }

        tokens.push({ kind: "string", start, end: i });
        continue;
      }

      // 5. Variáveis Shell (`$VAR`, `${VAR}`, `$1`, `$?`, `$@`)
      if (cfg.shellVars && ch === 36 /* $ */) {
        const start = i;
        i++;
        const next = code.charCodeAt(i);
        if (next === 123 /* { */) {
          i++;
          while (i < len && code.charCodeAt(i) !== 125 /* } */) i++;
          if (i < len) i++;
          tokens.push({ kind: "variable", start, end: i });
          continue;
        }
        if (
          isAlpha(next) ||
          isDigit(next) ||
          next === 64 ||
          next === 63 ||
          next === 35 ||
          next === 42
        ) {
          i++;
          while (i < len && isAlphaNum(code.charCodeAt(i))) i++;
          tokens.push({ kind: "variable", start, end: i });
          continue;
        }
      }

      // 6. Números (inteiros, floats, hex `0x...`, underscores `1_000`)
      if (
        isDigit(ch) ||
        (ch === 45 /* - */ && isDigit(code.charCodeAt(i + 1)))
      ) {
        const start = i;
        if (ch === 45) i++;
        if (
          code.charCodeAt(i) === 48 /* 0 */ &&
          (code.charCodeAt(i + 1) === 120 /* x */ ||
            code.charCodeAt(i + 1) === 88) /* X */
        ) {
          i += 2;
          while (
            i < len &&
            (isHexDigit(code.charCodeAt(i)) || code.charCodeAt(i) === 95)
          ) {
            i++;
          }
        } else {
          while (
            i < len &&
            (isDigit(code.charCodeAt(i)) || code.charCodeAt(i) === 95)
          ) {
            i++;
          }
          if (
            code.charCodeAt(i) === 46 /* . */ &&
            isDigit(code.charCodeAt(i + 1))
          ) {
            i++;
            while (
              i < len &&
              (isDigit(code.charCodeAt(i)) || code.charCodeAt(i) === 95)
            ) {
              i++;
            }
          }
        }
        tokens.push({ kind: "number", start, end: i });
        continue;
      }

      // 7. Identificadores, Keywords, Types, Builtins & Macros Rust (`println!`)
      if (isAlpha(ch)) {
        const start = i;
        i++;
        while (i < len && isAlphaNum(code.charCodeAt(i))) i++;
        const word = code.slice(start, i);

        if (cfg.rustMacros && code.charCodeAt(i) === 33 /* ! */) {
          i++;
          tokens.push({ kind: "builtin", start, end: i });
          continue;
        }

        if (cfg.keywords.has(word)) {
          tokens.push({ kind: "keyword", start, end: i });
        } else if (cfg.types?.has(word)) {
          tokens.push({ kind: "type", start, end: i });
        } else if (cfg.builtins?.has(word)) {
          tokens.push({ kind: "builtin", start, end: i });
        }
        continue;
      }

      i++;
    }

    return tokens;
  };
}
