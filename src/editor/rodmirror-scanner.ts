import type { LanguageLexer, LexerToken } from "./rodmirror-types";

// ============================================================================
// 2. SCANNER LEXICAL O(n) POR CHARCODE (ZERO REGEX BACKTRACKING)
// ============================================================================

const isWhitespace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13;
const isDigit = (c: number) => c >= 48 && c <= 57;
const isHexDigit = (c: number) =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
const isBinDigit = (c: number) => c === 48 || c === 49;
const isOctDigit = (c: number) => c >= 48 && c <= 55;
const isAlpha = (c: number) =>
  (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36; // A-Z, a-z, _, $
const isAlphaNum = (c: number) => isAlpha(c) || isDigit(c);

// Caracteres que podem preceder um literal Regex `/.../` em JS/TS
const canPrecedeRegex = (c: number) =>
  c === 0 ||
  c === 40 || // (
  c === 44 || // ,
  c === 58 || // :
  c === 59 || // ;
  c === 61 || // =
  c === 91 || // [
  c === 123 || // {
  c === 125 || // }
  c === 33 || // !
  c === 38 || // &
  c === 124 || // |
  c === 63; // ?

export interface CStyleScannerConfig {
  keywords: Set<string>;
  types?: Set<string>;
  builtins?: Set<string>;
  hashComments?: boolean;
  slashComments?: boolean;
  blockComments?: boolean;
  dashComments?: boolean;
  backtickStrings?: boolean;
  singleQuoteStrings?: boolean;
  tripleQuoteStrings?: boolean;
  rustMacros?: boolean;
  jsonKeys?: boolean;
  shellVars?: boolean;
  decorators?: boolean;
  regexLiterals?: boolean;
  caseInsensitive?: boolean;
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
    let lastNonSpaceChar = 0;

    while (i < len) {
      const ch = code.charCodeAt(i);

      // 1. Espaços em branco (fast-path)
      if (isWhitespace(ch)) {
        i++;
        continue;
      }

      // 2. Comentários `#` (Shell, Bash, Zsh, Python, YAML, Dockerfile)
      if (cfg.hashComments && ch === 35 /* # */) {
        const start = i;
        while (i < len && code.charCodeAt(i) !== 10 /* \n */) i++;
        tokens.push({ kind: "comment", start, end: i });
        continue;
      }

      // 3. Comentários `--` (SQL, Lua, Haskell)
      if (
        cfg.dashComments &&
        ch === 45 /* - */ &&
        code.charCodeAt(i + 1) === 45 /* - */
      ) {
        const start = i;
        i += 2;
        while (i < len && code.charCodeAt(i) !== 10 /* \n */) i++;
        tokens.push({ kind: "comment", start, end: i });
        continue;
      }

      // 4. Comentários `//`, `/* ... */` e Regex Literals `/.../flags`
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
        if (
          cfg.regexLiterals &&
          next !== 47 &&
          next !== 42 &&
          next !== 61 /* = */ &&
          canPrecedeRegex(lastNonSpaceChar)
        ) {
          const start = i;
          let scan = i + 1;
          let inCharClass = false;
          let closed = false;

          while (scan < len) {
            const cur = code.charCodeAt(scan);
            if (cur === 10 || cur === 13) break; // Regex literal não cruza linha
            if (cur === 92 /* \ */) {
              scan += 2;
              continue;
            }
            if (cur === 91 /* [ */) inCharClass = true;
            else if (cur === 93 /* ] */) inCharClass = false;
            else if (cur === 47 /* / */ && !inCharClass) {
              scan++;
              while (scan < len && isAlpha(code.charCodeAt(scan))) scan++; // flags (gimsuy)
              closed = true;
              break;
            }
            scan++;
          }

          if (closed) {
            tokens.push({ kind: "string", start, end: scan });
            i = scan;
            lastNonSpaceChar = 47;
            continue;
          }
        }
      }

      // 5. Decorators & Atributos (`@decorator` ou `#[attribute]`)
      if (cfg.decorators) {
        if (ch === 64 /* @ */ && isAlpha(code.charCodeAt(i + 1))) {
          const start = i;
          i += 2;
          while (
            i < len &&
            (isAlphaNum(code.charCodeAt(i)) || code.charCodeAt(i) === 46)
          ) {
            i++;
          }
          tokens.push({ kind: "builtin", start, end: i });
          lastNonSpaceChar = 64;
          continue;
        }
        if (
          ch === 35 /* # */ &&
          (code.charCodeAt(i + 1) === 91 /* [ */ ||
            (code.charCodeAt(i + 1) === 33 /* ! */ &&
              code.charCodeAt(i + 2) === 91))
        ) {
          const start = i;
          i += code.charCodeAt(i + 1) === 33 ? 3 : 2;
          let depth = 1;
          while (i < len && depth > 0) {
            const cur = code.charCodeAt(i);
            if (cur === 91) depth++;
            else if (cur === 93) depth--;
            i++;
          }
          tokens.push({ kind: "builtin", start, end: i });
          lastNonSpaceChar = 93;
          continue;
        }
      }

      // 6. Strings: `"""..."""`, `'''...'''`, `"..."`, `'...'`, `` `...` ``
      if (
        ch === 34 /* " */ ||
        (cfg.singleQuoteStrings && ch === 39) /* ' */ ||
        (cfg.backtickStrings && ch === 96) /* ` */
      ) {
        const quote = ch;
        const start = i;

        // Triple-quoted multiline strings (Python)
        if (
          cfg.tripleQuoteStrings &&
          (quote === 34 || quote === 39) &&
          code.charCodeAt(i + 1) === quote &&
          code.charCodeAt(i + 2) === quote
        ) {
          i += 3;
          while (i < len) {
            const cur = code.charCodeAt(i);
            if (cur === 92 /* \ */) {
              i = Math.min(len, i + 2);
              continue;
            }
            if (
              cur === quote &&
              code.charCodeAt(i + 1) === quote &&
              code.charCodeAt(i + 2) === quote
            ) {
              i += 3;
              break;
            }
            i++;
          }
          tokens.push({ kind: "string", start, end: i });
          lastNonSpaceChar = quote;
          continue;
        }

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

        // Em JSON/YAML, identifica se a string é uma chave seguida de `:`
        if (cfg.jsonKeys && quote === 34) {
          let lookahead = i;
          while (lookahead < len && isWhitespace(code.charCodeAt(lookahead))) {
            lookahead++;
          }
          if (code.charCodeAt(lookahead) === 58 /* : */) {
            tokens.push({ kind: "property", start, end: i });
            lastNonSpaceChar = quote;
            continue;
          }
        }

        tokens.push({ kind: "string", start, end: i });
        lastNonSpaceChar = quote;
        continue;
      }

      // 7. Variáveis Shell (`$VAR`, `${VAR}`, `$1`, `$?`, `$@`)
      if (cfg.shellVars && ch === 36 /* $ */) {
        const start = i;
        i++;
        const next = code.charCodeAt(i);
        if (next === 123 /* { */) {
          i++;
          while (i < len && code.charCodeAt(i) !== 125 /* } */) i++;
          if (i < len) i++;
          tokens.push({ kind: "variable", start, end: i });
          lastNonSpaceChar = 125;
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
          lastNonSpaceChar = 65;
          continue;
        }
      }

      // 8. Números (inteiros, floats, hex `0x`, bin `0b`, oct `0o`, científica `1e-5`, underscores)
      if (
        isDigit(ch) ||
        (ch === 45 /* - */ && isDigit(code.charCodeAt(i + 1)))
      ) {
        const start = i;
        if (ch === 45) i++;
        const first = code.charCodeAt(i);
        const second = code.charCodeAt(i + 1);

        if (first === 48 /* 0 */ && (second === 120 || second === 88) /* x/X */) {
          i += 2;
          while (
            i < len &&
            (isHexDigit(code.charCodeAt(i)) || code.charCodeAt(i) === 95)
          ) {
            i++;
          }
        } else if (
          first === 48 /* 0 */ &&
          (second === 98 || second === 66) /* b/B */
        ) {
          i += 2;
          while (
            i < len &&
            (isBinDigit(code.charCodeAt(i)) || code.charCodeAt(i) === 95)
          ) {
            i++;
          }
        } else if (
          first === 48 /* 0 */ &&
          (second === 111 || second === 79) /* o/O */
        ) {
          i += 2;
          while (
            i < len &&
            (isOctDigit(code.charCodeAt(i)) || code.charCodeAt(i) === 95)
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
          // Notação científica (`1e10`, `2.5E-4`)
          const exp = code.charCodeAt(i);
          if (exp === 101 /* e */ || exp === 69 /* E */) {
            let expScan = i + 1;
            const sign = code.charCodeAt(expScan);
            if (sign === 43 /* + */ || sign === 45 /* - */) expScan++;
            if (isDigit(code.charCodeAt(expScan))) {
              i = expScan + 1;
              while (
                i < len &&
                (isDigit(code.charCodeAt(i)) || code.charCodeAt(i) === 95)
              ) {
                i++;
              }
            }
          }
        }
        tokens.push({ kind: "number", start, end: i });
        lastNonSpaceChar = 48;
        continue;
      }

      // 9. Identificadores, Keywords, Types, Builtins & Macros Rust (`println!`)
      if (isAlpha(ch)) {
        const start = i;
        i++;
        while (i < len && isAlphaNum(code.charCodeAt(i))) i++;
        const rawWord = code.slice(start, i);
        const word = cfg.caseInsensitive ? rawWord.toLowerCase() : rawWord;

        if (cfg.rustMacros && code.charCodeAt(i) === 33 /* ! */) {
          i++;
          tokens.push({ kind: "builtin", start, end: i });
          lastNonSpaceChar = 33;
          continue;
        }

        if (cfg.keywords.has(word)) {
          tokens.push({ kind: "keyword", start, end: i });
          // `return /regex/` ou `typeof /regex/` permitem regex logo em seguida
          lastNonSpaceChar =
            word === "return" ||
            word === "typeof" ||
            word === "yield" ||
            word === "await" ||
            word === "throw" ||
            word === "case"
              ? 40
              : 65;
        } else if (cfg.types?.has(word)) {
          tokens.push({ kind: "type", start, end: i });
          lastNonSpaceChar = 65;
        } else if (cfg.builtins?.has(word)) {
          tokens.push({ kind: "builtin", start, end: i });
          lastNonSpaceChar = 65;
        } else {
          lastNonSpaceChar = 65;
        }
        continue;
      }

      lastNonSpaceChar = ch;
      i++;
    }

    return tokens;
  };
}
