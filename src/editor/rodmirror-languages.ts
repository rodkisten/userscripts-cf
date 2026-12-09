import type { LanguageExtension } from './rodmirror-types'
import { createCStyleScanner } from './rodmirror-scanner'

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

