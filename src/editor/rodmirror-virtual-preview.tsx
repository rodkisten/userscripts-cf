import { RowHeights } from "./rodmirror-row-heights";
import { findFoldRanges, visibleLineMap } from "./rodmirror-folding";
import { overlaySearch } from "./rodmirror-search-highlight";
import { searchSource, nextMatchIndex } from "./rodmirror-search";
import type { Ref } from "react";
import {
  useLayoutEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { ALL_BUILTIN_EXTENSIONS } from "./rodmirror-languages";
import { colors } from "./rodmirror-palette";
import { sliceHighlightedRange } from "./rodmirror-token-index";
import {
  indexLines,
  getVisibleLines,
  lineAtOffset,
} from "./rodmirror-viewport";

/** Fixed-height source viewport. Full source remains available to the caller for copy/search. */
export type VirtualPreviewHandle = { scrollToLine: (line: number) => void };

export function RodMirrorVirtualPreview({
  code,
  lineHeight: baseLineHeight = 22,
  language = "text",
  ref,
  defaultWrap = false,
  onCopyText,
}: {
  code: string;
  lineHeight?: number;
  language?: string;
  ref?: Ref<VirtualPreviewHandle>;
  defaultWrap?: boolean;
  onCopyText?: (value: string) => Promise<boolean>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const starts = useMemo(() => indexLines(code), [code]);
  // Scan once per source/language, not per scroll or per line.
  // Large documents remain readable without blocking on unbounded tokenization.
  const tokens = useMemo(() => {
    if (code.length > 500000) return [];
    const id = language.toLowerCase();
    return (
      ALL_BUILTIN_EXTENSIONS.find(
        (ext) => ext.id === id || ext.aliases?.includes(id),
      )?.tokenize(code) ?? []
    );
  }, [code, language]);
  const folds = useMemo(
    () => (tokens.length ? findFoldRanges(code, starts, tokens) : []),
    [code, starts, tokens],
  );
  const foldByLine = useMemo(
    () =>
      new Map(
        folds
          .slice()
          .reverse()
          .map((fold) => [fold.start, fold]),
      ),
    [folds],
  );
  const [foldState, setFoldState] = useState<{
    source: string;
    lines: number[];
  }>({ source: code, lines: [] });
  const collapsed = useMemo(
    () =>
      foldState.source === code
        ? foldState.lines.flatMap((line) => {
            const fold = foldByLine.get(line);
            return fold ? [fold] : [];
          })
        : [],
    [foldState, code, foldByLine],
  );
  const visible = useMemo(
    () => visibleLineMap(starts.length, collapsed),
    [starts, collapsed],
  );
  const [wrap, setWrap] = useState(defaultWrap);
  const [fontSize, setFontSize] = useState(12);
  const lineHeight = Math.max(baseLineHeight, Math.ceil(fontSize * 1.6));
  const [width, setWidth] = useState(0);
  const [measurementVersion, setMeasurementVersion] = useState(0);
  const geometry = useMemo(
    () => (wrap ? new RowHeights(visible.length, lineHeight) : null),
    [wrap, visible, lineHeight, width],
  );
  const rowOffset = (row: number) =>
    geometry ? geometry.offset(row) : row * lineHeight;
  const toggleFold = (line: number) =>
    setFoldState((old) => {
      const lines = old.source === code ? old.lines : [];
      return {
        source: code,
        lines: lines.includes(line)
          ? lines.filter((value) => value !== line)
          : [...lines, line],
      };
    });
  const collapsedStarts = useMemo(
    () => new Set(collapsed.map((fold) => fold.start)),
    [collapsed],
  );
  const pendingLine = useRef<number | null>(null);
  const [focusedLine, setFocusedLine] = useState(0);
  const [lineInput, setLineInput] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const lineField = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [showTools, setShowTools] = useState(false);
  const [selected, setSelected] = useState(0);
  const matches = useMemo(() => searchSource(code, query), [code, query]);
  const activeIndex = Math.min(selected, Math.max(0, matches.length - 1));
  const current = matches[activeIndex];
  const activeLine = current ? lineAtOffset(starts, current.start) : -1;
  const scrollToLine = (line: number) => {
    const node = host.current;
    if (!node || !Number.isFinite(line)) return;
    const target = Math.max(
      0,
      Math.min(starts.length - 1, Math.floor(line) - 1),
    );
    setFocusedLine(target);
    const hidden = collapsed.filter(
      (fold) => fold.start < target && fold.end >= target,
    );
    if (hidden.length) {
      setFoldState((old) => ({
        source: code,
        lines: old.lines.filter(
          (value) => !hidden.some((fold) => fold.start === value),
        ),
      }));
      pendingLine.current = target;
    } else node.scrollTop = rowOffset(visible.indexOf(target));
  };
  useImperativeHandle(ref, () => ({ scrollToLine }), [
    starts,
    lineHeight,
    visible,
    collapsed,
    code,
    geometry,
  ]);
  useLayoutEffect(() => {
    if (activeLine >= 0) scrollToLine(activeLine + 1);
  }, [activeLine, selected, query]);
  useLayoutEffect(() => {
    const target = pendingLine.current;
    if (target === null) return;
    const row = visible.indexOf(target);
    if (row >= 0 && host.current) {
      host.current.scrollTop = rowOffset(row);
      pendingLine.current = null;
    }
  }, [visible, lineHeight, geometry]);
  const [viewport, setViewport] = useState({ top: 0, height: 400 });
  useLayoutEffect(() => {
    const node = host.current;
    if (!node) return;
    const win = node.ownerDocument.defaultView;
    if (!win) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const top = node.scrollTop;
      const height = node.clientHeight;
      setWidth(node.clientWidth);
      setViewport((old) =>
        old.top === top && old.height === height ? old : { top, height },
      );
    };
    const schedule = () => {
      if (!frame) frame = win.requestAnimationFrame(update);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(node);
    node.addEventListener("scroll", schedule, { passive: true });
    update();
    return () => {
      observer.disconnect();
      node.removeEventListener("scroll", schedule);
      win.cancelAnimationFrame(frame);
    };
  }, []);
  const range = geometry
    ? geometry.viewport(viewport.top, viewport.height)
    : getVisibleLines(
        visible.length,
        viewport.top,
        viewport.height,
        lineHeight,
      );
  useLayoutEffect(() => {
    const node = host.current;
    if (!node || !geometry) return;
    const measure = () => {
      const anchor = geometry.rowAt(node.scrollTop);
      const before = geometry.offset(anchor);
      let changed = false;
      for (const element of node.querySelectorAll<HTMLElement>(
        "[data-rm-row]",
      )) {
        changed =
          geometry.update(
            Number(element.dataset.rmRow),
            element.getBoundingClientRect().height,
          ) || changed;
      }
      if (changed) {
        node.scrollTop += geometry.offset(anchor) - before;
        setMeasurementVersion((value) => value + 1);
      }
    };
    const observer = new ResizeObserver(measure);
    for (const element of node.querySelectorAll("[data-rm-row]"))
      observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [geometry, range.start, range.end, measurementVersion]);
  const rows = [];
  for (let row = range.start; row < range.end; row++) {
    const i = visible[row];
    const end = i + 1 < starts.length ? starts[i + 1] - 1 : code.length;
    let offset = starts[i];
    rows.push(
      <div
        key={i}
        data-rm-row={row}
        onClick={() => setFocusedLine(i)}
        style={{
          display: "flex",
          alignItems: "flex-start",
          height: wrap ? undefined : lineHeight,
          minHeight: lineHeight,
          lineHeight: lineHeight + "px",
          whiteSpace: wrap ? "pre-wrap" : "pre",
          background: i === (activeLine >= 0 ? activeLine : focusedLine) ? "rgba(148,163,184,.15)" : undefined,
        }}
      >
        <span
          aria-hidden="true"
          style={{
            flex: "0 0 " + (String(starts.length).length + 2) + "ch",
            position: "sticky", left: 0, zIndex: 2, background: "var(--rm-gutter-bg, #0f1117)", boxSizing: "content-box", paddingLeft: 4,
            textAlign: "right",
            paddingRight: "calc(1ch + 4px)",
            color: "#64748b",
            userSelect: "none",
          }}
        >
          {i + 1}
        </span>
        {foldByLine.has(i) ? (
          <button
            type="button"
            aria-expanded={!collapsedStarts.has(i)}
            style={{ position: "sticky", left: `calc(${String(starts.length).length + 3}ch + 8px)`, zIndex: 2, flex: "0 0 20px", width: 20, height: lineHeight, minHeight: 0, padding: 0, margin: 0, border: 0, borderRadius: 3, background: "var(--rm-gutter-bg, #0f1117)", boxShadow: "5px 0 6px -3px var(--rm-gutter-bg, #0f1117)", color: "#94a3b8", fontSize: 12, lineHeight: `${lineHeight}px` }}
            aria-label={
              collapsedStarts.has(i) ? "Expand block" : "Collapse block"
            }
            onClick={(event) => { event.stopPropagation(); toggleFold(i); }}
          >
            {collapsedStarts.has(i) ? "▸" : "▾"}
          </button>
        ) : (
          <span style={{ position: "sticky", left: `calc(${String(starts.length).length + 3}ch + 8px)`, zIndex: 2, width: 20, flex: "0 0 20px", alignSelf: "stretch", background: "var(--rm-gutter-bg, #0f1117)", boxShadow: "5px 0 6px -3px var(--rm-gutter-bg, #0f1117)" }} />
        )}
        <code
          style={
            wrap
              ? { minWidth: 0, flex: 1, overflowWrap: "anywhere" }
              : undefined
          }
        >
          {sliceHighlightedRange(
            code,
            tokens,
            starts[i],
            end > starts[i] && code.charCodeAt(end - 1) === 13 ? end - 1 : end,
          )
            .flatMap((part) => {
              const segments = overlaySearch(
                part.text,
                offset,
                part.kind,
                matches,
                activeIndex,
              );
              offset += part.text.length;
              return segments;
            })
            .map((part, j) => (
              <span
                key={j}
                style={{
                  color: part.kind ? colors[part.kind] : undefined,
                  backgroundColor:
                    part.match === "active"
                      ? "rgba(249,115,22,.45)"
                      : part.match === "other"
                        ? "rgba(234,179,8,.25)"
                        : undefined,
                }}
              >
                {part.text}
              </span>
            ))}
          {collapsedStarts.has(i) && <span style={{ color: "#94a3b8", marginLeft: 8 }}>… {foldByLine.get(i)!.end - i} lines</span>}
        </code>
      </div>,
    );
  }
  return (
    <div
      onKeyDown={(event) => {
        if (
          (event.ctrlKey || event.metaKey) &&
          event.key.toLowerCase() === "f"
        ) {
          event.preventDefault();
          setShowTools(true);
          requestAnimationFrame(()=>searchInput.current?.focus());
        } else if (
          (event.ctrlKey || event.metaKey) &&
          event.key.toLowerCase() === "g"
        ) {
          event.preventDefault();
          setShowTools(true);
          requestAnimationFrame(()=>lineField.current?.focus());
        }
      }}
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0,
      }}
    >
      <style>{`.rm-sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap} .rm-preview-toolbar button{display:inline-flex;align-items:center;justify-content:center} `}</style>
      <div style={{display:"flex",alignItems:"center",gap:6,minHeight:32,flexShrink:0}}>
        <span style={{fontSize:11,color:"var(--rm-muted, #94a3b8)",flex:1}}>{language.toUpperCase()} · {starts.length.toLocaleString()} lines</span>
        <button type="button" aria-label="Toggle source tools" aria-expanded={showTools} onClick={()=>setShowTools(v=>!v)} style={{padding:"4px 8px",fontSize:12}}>⌕ ···</button>
      </div>
      <div hidden={!showTools} style={{display:showTools?"block":"none",flexShrink:0}}>
      <div
        className="rm-preview-toolbar"
        role="search"
        style={{
          display: "flex",
          gap: 8,
          alignItems: "center",
          flexWrap: "wrap",
        }}
      >
        <input
          placeholder="Find…"
          style={{ fontSize: 16, flex: "1 1 120px", minWidth: 0 }}
          ref={searchInput}
          aria-label="Find in source"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              setSelected((index) =>
                nextMatchIndex(
                  Math.min(index, matches.length - 1),
                  matches.length,
                  event.shiftKey ? -1 : 1,
                ),
              );
            }
          }}
        />
        <button
          type="button"
          aria-label="Previous match"
          disabled={!matches.length}
          onClick={() =>
            setSelected((index) => nextMatchIndex(Math.min(index, matches.length - 1), matches.length, -1))
          }
        >
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5 M6 11l6-6 6 6" /></svg>

        </button>
        <button
          type="button"
          aria-label="Next match"
          disabled={!matches.length}
          onClick={() =>
            setSelected((index) => nextMatchIndex(Math.min(index, matches.length - 1), matches.length, 1))
          }
        >
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14 M6 13l6 6 6-6" /></svg>

        </button>
        <span aria-live="polite">
          {matches.length ? activeIndex + 1 : 0}/{matches.length}
          {matches.length === 5000 ? "+" : ""}
        </span>
      </div>
      <div
        style={{
          display: "flex",
          gap: 8,
          alignItems: "center",
          flexWrap: "wrap",
        }}
      >
        <form
          style={{ display: "flex", gap: 4 }}
          onSubmit={(event) => {
            event.preventDefault();
            const line = Number(lineInput);
            if (Number.isInteger(line) && line >= 1 && line <= starts.length) {
              scrollToLine(line);
              host.current?.focus();
            }
          }}
        >
          <input
            placeholder="Line"
            style={{ fontSize: 16, width: 76 }}
            ref={lineField}
            aria-label="Go to line"
            type="number"
            min={1}
            max={starts.length}
            required
            value={lineInput}
            onChange={(event) => setLineInput(event.target.value)}
          />
          <button type="submit">Go</button>
        </form>
        <button
          type="button"
          onClick={async () => {
            try {
              if (onCopyText) {
                setCopyStatus(await onCopyText(code) ? "Copied" : "Copy failed");
                return;
              }
              const clipboard =
                host.current?.ownerDocument.defaultView?.navigator.clipboard;
              if (!clipboard) throw new Error("Clipboard unavailable");
              await clipboard.writeText(code);
              setCopyStatus("Copied");
            } catch {
              setCopyStatus("Copy failed");
            }
          }}
        >
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M8 8h12v12H8z M4 16V4h12" /></svg>
          <span className="rm-sr-only">Copy</span>
        </button>
        <button
          type="button"
          disabled={!foldByLine.size}
          onClick={() =>
            setFoldState({ source: code, lines: [...foldByLine.keys()] })
          }
        >
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h16 M4 16h16 M9 3l3 3 3-3 M9 21l3-3 3 3" /></svg>
          <span className="rm-sr-only">Fold all</span>
        </button>
        <button
          type="button"
          disabled={!collapsed.length}
          onClick={() => setFoldState({ source: code, lines: [] })}
        >
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h16 M4 16h16 M9 6l3-3 3 3 M9 18l3 3 3-3" /></svg>
          <span className="rm-sr-only">Unfold all</span>
        </button>
        <button
          type="button"
          aria-pressed={wrap}
          onClick={() => {
            const node = host.current;
            if (node)
              pendingLine.current =
                visible[
                  geometry
                    ? geometry.rowAt(node.scrollTop)
                    : Math.floor(node.scrollTop / lineHeight)
                ] ?? 0;
            setWrap((value) => !value);
          }}
        >
          {wrap ? "NoWrap" : "Wrap"}
        </button>
        <button type="button" aria-label="Decrease code font size" disabled={fontSize <= 10} onClick={() => { pendingLine.current = visible[geometry ? geometry.rowAt(viewport.top) : Math.floor(viewport.top / lineHeight)] ?? 0; setFontSize(n => n - 1); }}>A−</button>
        <button type="button" aria-label="Increase code font size" disabled={fontSize >= 18} onClick={() => { pendingLine.current = visible[geometry ? geometry.rowAt(viewport.top) : Math.floor(viewport.top / lineHeight)] ?? 0; setFontSize(n => n + 1); }}>A+</button>
        <span role="status">{copyStatus}</span>
      </div>
      </div>
      <div
        ref={host}
        role="region"
        aria-label="Virtual source viewer"
        tabIndex={0}
        style={{
          overflow: "auto",
          flex: 1,
          minHeight: 0,
          fontFamily: "monospace",
          fontSize,
          minWidth: 0,
          overflowAnchor: "none",
        }}
      >
        <div style={{ height: range.before }} />
        {rows}
        <div style={{ height: range.after }} />
      </div>
    </div>
  );
}
