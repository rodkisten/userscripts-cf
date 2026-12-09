import React, {
  useEffect,
  useImperativeHandle,
  useRef,
  useSyncExternalStore,
  type ComponentPropsWithoutRef,
} from 'react'

import { createHeadlessCodeEditor, type HeadlessCodeEditorInstance } from './rodmirror-engine'
import type { EditorDiagnostic, EditorLinkDecoration, LanguageExtension, Options, HighlightFn } from './rodmirror-types'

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
