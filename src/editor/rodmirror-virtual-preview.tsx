import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ALL_BUILTIN_EXTENSIONS } from './rodmirror-languages'
import { colors } from './rodmirror-palette'
import { sliceHighlightedRange } from './rodmirror-token-index'
import { indexLines, getVisibleLines } from './rodmirror-viewport'

/** Fixed-height source viewport. Full source remains available to the caller for copy/search. */
export function RodMirrorVirtualPreview({ code, lineHeight = 22, language = 'text' }: { code: string; lineHeight?: number; language?: string }) {
  const host = useRef<HTMLDivElement>(null)
  const starts = useMemo(() => indexLines(code), [code])
  // Scan once per source/language, not per scroll or per line.
  // Large documents remain readable without blocking on unbounded tokenization.
  const tokens = useMemo(() => {
    if (code.length > 500000) return []
    const id = language.toLowerCase()
    return ALL_BUILTIN_EXTENSIONS.find(ext => ext.id === id || ext.aliases?.includes(id))?.tokenize(code) ?? []
  }, [code, language])
  const [viewport, setViewport] = useState({ top: 0, height: 400 })
  useLayoutEffect(() => {
    const node = host.current
    if (!node) return
    const win = node.ownerDocument.defaultView
    if (!win) return
    let frame = 0
    const update = () => {
      frame = 0
      const top = node.scrollTop
      const height = node.clientHeight
      setViewport(old => old.top === top && old.height === height ? old : { top, height })
    }
    const schedule = () => { if (!frame) frame = win.requestAnimationFrame(update) }
    const observer = new ResizeObserver(schedule)
    observer.observe(node)
    node.addEventListener('scroll', schedule, { passive: true })
    update()
    return () => {
      observer.disconnect()
      node.removeEventListener('scroll', schedule)
      win.cancelAnimationFrame(frame)
    }
  }, [])
  const range = getVisibleLines(starts.length, viewport.top, viewport.height, lineHeight)
  const rows = []
  for (let i = range.start; i < range.end; i++) {
    const end = i + 1 < starts.length ? starts[i + 1] - 1 : code.length
    rows.push(<div key={i} style={{ display: 'flex', height: lineHeight, lineHeight: lineHeight + 'px', whiteSpace: 'pre' }}><span aria-hidden="true" style={{ flex: '0 0 ' + (String(starts.length).length + 2) + 'ch', textAlign: 'right', paddingRight: '1ch', color: '#64748b', userSelect: 'none' }}>{i + 1}</span><code>{sliceHighlightedRange(code, tokens, starts[i], end > starts[i] && code.charCodeAt(end - 1) === 13 ? end - 1 : end).map((part, j) => <span key={j} style={part.kind ? { color: colors[part.kind] } : undefined}>{part.text}</span>)}</code></div>)
  }
  return <div ref={host} role="region" aria-label="Virtual source viewer" tabIndex={0} style={{ overflow: 'auto', height: '100%', minHeight: 0, fontFamily: 'monospace' }}><div style={{ height: range.before }} />{rows}<div style={{ height: range.after }} /></div>
}
