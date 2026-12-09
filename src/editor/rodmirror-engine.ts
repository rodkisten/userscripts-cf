import type { TokenKind, LexerToken, EditorDiagnostic, EditorLinkDecoration, LanguageExtension, Options, HistoryRecord, Position, HighlightFn } from './rodmirror-types'
import { DEFAULT_LANGUAGE_EXTENSIONS } from './rodmirror-languages'
import { shiftRangesOnEdit } from './rodmirror-decorations'
import { ensureCustomHighlightStyles, supportsCustomHighlightAPI, renderTokensWithSpans } from './rodmirror-renderer'
import { createDOMSelectionManager } from './rodmirror-selection'
import { createHitTestDecorationResolver } from './rodmirror-hit-test'

export type HeadlessCodeEditorInstance = ReturnType<typeof createHeadlessCodeEditor>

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

  // --- Navegação e Seleção DOM ---

  const { getSelection, visit, textOffset, save, restore, beforeCursor, afterCursor } = createDOMSelectionManager(() => editor, getDoc, toString)

  const { getOffsetFromPoint, findLinkAtOffset, findDiagnosticAtOffset } = createHitTestDecorationResolver(() => editor, getDoc, textOffset, () => links, () => diagnostics)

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

