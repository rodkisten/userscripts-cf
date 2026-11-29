import React, { useState, useMemo, useRef, useLayoutEffect, createContext, useContext } from "react";
import { Virtualizer, observeElementRect, observeElementOffset, elementScroll } from "@tanstack/virtual-core";
const recordExpansions = new WeakMap<object, Map<string, boolean>>();
function previewColor(data: unknown, enabled: boolean) {
  if (!enabled) return undefined;
  const token = data === null || data === undefined || typeof data === "boolean" ? "keyword" : typeof data === "string" ? "string" : typeof data === "number" || typeof data === "bigint" ? "number" : typeof data === "function" ? "function" : "comment";
  return { color: "var(--inspector-syntax-" + token + ", var(--muted-foreground))" };
}
const ExpansionContext = createContext<Map<string, boolean> | null>(null);
import { normalizeOptions, createEntrySource, getObjectPreview, safeKeyText } from "./object-inspector-core";
import type {
  ObjectInspectorProps,
  NormalizedInspectorOptions,
  InspectorEntry,
} from "./object-inspector-types";
const styles = {
  inspector: "min-w-0 font-mono text-xs text-foreground",
  row: "flex min-w-0 items-baseline gap-1 rounded px-1 py-0.5 hover:bg-muted",
  key: "font-medium text-foreground",
  preview: "break-all text-muted-foreground",
  arrow: "w-3 shrink-0 text-muted-foreground",
  children: "flex flex-col border-l border-border pl-4",
  more: "italic text-muted-foreground",
};

export function ObjectInspector(props: ObjectInspectorProps) {
  const local = useRef(new Map<string, boolean>());
  const root = props.data;
  let expansion = local.current;
  if (root !== null && typeof root === "object") {
    const existing = recordExpansions.get(root);
    if (existing) expansion = existing;
    else { expansion = new Map(); recordExpansions.set(root, expansion); }
  }
  return <ExpansionContext.Provider value={expansion}><InspectorNode {...props} ancestors={[]} path="root" /></ExpansionContext.Provider>;
}

function InspectorNode({
  data,
  name,
  depth = 0,
  options,
  ancestors,
  path,
}: ObjectInspectorProps & { ancestors: readonly object[]; path: string }) {
  const normalizedOptions = useMemo(() => normalizeOptions(options), [options]);
  const expansion = useContext(ExpansionContext);
  const [expanded, updateExpanded] = useState(() => expansion?.get(path) ?? depth < normalizedOptions.expandDepth);
  const setExpanded = (value: boolean | ((previous: boolean) => boolean)) => { const next = typeof value === "function" ? value(expanded) : value; expansion?.set(path, next); updateExpanded(next); };

  const circular = data !== null && typeof data === "object" && ancestors.includes(data);
  const isExpandable = useMemo(() => {
    if (circular || depth >= normalizedOptions.inspectDepth || data === null || typeof data !== "object")
      return false;
    try {
      const source = createEntrySource(data, normalizedOptions);
      return source.count > 0;
    } catch {
      return false;
    }
  }, [data, normalizedOptions, depth, circular]);

  if (data === null || typeof data !== "object") {
    return (
      <div className={styles.row}>
        {name !== undefined && <span className={styles.key} style={normalizedOptions.syntaxHighlighting ? {color: "var(--inspector-syntax-property, var(--foreground))"} : undefined}>{name}: </span>}
        <span className={styles.preview} style={previewColor(data, normalizedOptions.syntaxHighlighting)}>
          {circular ? "[Circular]" : getObjectPreview(data, normalizedOptions)}
        </span>
      </div>
    );
  }

  return (
    <div className={styles.inspector}>
      <div
        className={styles.row}
        role={isExpandable ? "button" : undefined}
        tabIndex={isExpandable ? 0 : undefined}
        aria-expanded={isExpandable ? expanded : undefined}
        onKeyDown={(event) => {
          if (isExpandable && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            setExpanded((v) => !v);
          }
        }}
        onClick={() => isExpandable && setExpanded(!expanded)}
        style={{ cursor: isExpandable ? "pointer" : "default" }}
      >
        {isExpandable && <span className={styles.arrow}>{expanded ? "▼" : "▶"}</span>}
        {name !== undefined && <span className={styles.key} style={normalizedOptions.syntaxHighlighting ? {color: "var(--inspector-syntax-property, var(--foreground))"} : undefined}>{name}: </span>}
        <span className={styles.preview} style={previewColor(data, normalizedOptions.syntaxHighlighting)}>
          {circular ? "[Circular]" : getObjectPreview(data, normalizedOptions)}
        </span>
      </div>
      {expanded && isExpandable && (
        <ObjectInspectorList
          data={data}
          options={normalizedOptions}
          depth={depth + 1}
          ancestors={[...ancestors, data]}
          path={path}
        />
      )}
    </div>
  );
}

function ObjectInspectorList({
  data,
  options,
  depth,
  ancestors,
  path,
}: {
  path: string;
  data: object;
  options: NormalizedInspectorOptions;
  depth: number;
  ancestors: readonly object[];
}) {
  const source = useMemo(() => createEntrySource(data, options), [data, options]);
  const scroll = useRef<HTMLDivElement>(null);
  const [, redraw] = useState(0);
  const virtual = options.virtualize && source.count > options.virtualizeAfter;
  const virtualizer = useMemo(() => new Virtualizer<HTMLDivElement, HTMLDivElement>({
    count: 0, getScrollElement: () => scroll.current, estimateSize: () => options.virtualRowHeight,
    overscan: options.virtualOverscan, observeElementRect, observeElementOffset, scrollToFn: elementScroll,
    onChange: () => redraw(n => n + 1),
  }), []);
  virtualizer.setOptions({...virtualizer.options, count: virtual ? source.count : 0, estimateSize: () => options.virtualRowHeight, overscan: options.virtualOverscan});
  useLayoutEffect(() => virtualizer._didMount(), [virtualizer]);
  useLayoutEffect(() => { virtualizer._willUpdate(); });
  const renderEntry = (index: number) => {
    const entry = source.get(index);
    if (!entry) return null;
    const entryPath = path + "/" + index + ":" + safeKeyText(entry.key);
    return <InspectorEntryRow key={entryPath} entry={entry} options={options} depth={depth} ancestors={ancestors} path={entryPath} />;
  };
  return <div className={styles.children}>
    {virtual ? <div ref={scroll} style={{height: Math.min(source.count * options.virtualRowHeight, options.virtualMaxHeight), overflow: "auto"}}>
      <div style={{height: virtualizer.getTotalSize(), position: "relative"}}>
        {virtualizer.getVirtualItems().map(item => <div key={item.key} data-index={item.index} ref={virtualizer.measureElement} style={{position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${item.start}px)`}}>{renderEntry(item.index)}</div>)}
      </div>
    </div> : Array.from({length: source.count}, (_, index) => renderEntry(index))}
    {source.hasMore && <div className={styles.more}>…</div>}
  </div>;
}

function InspectorEntryRow({
  entry,
  options,
  depth,
  ancestors,
  path,
}: {
  path: string;
  entry: InspectorEntry;
  options: NormalizedInspectorOptions;
  depth: number;
  ancestors: readonly object[];
}) {
  if (entry.kind === "data" || entry.kind === "prototype") {
    const keyText = safeKeyText(entry.key);
    return (
      <InspectorNode
        ancestors={ancestors}
        path={path}
        data={entry.value}
        name={keyText}
        depth={depth}
        options={options}
      />
    );
  }
  if (entry.kind === "empty")
    return (
      <div className={styles.row}>
        <span className={styles.key}>{safeKeyText(entry.key)}:</span>
        <span className={styles.preview}>empty</span>
      </div>
    );
  if (entry.kind === "accessor") {
    return (
      <div className={styles.row}>
        <span className={styles.key}>{safeKeyText(entry.key)}: </span>
        <span className={styles.preview}>(…)</span>
      </div>
    );
  }
  if (entry.kind === "map-entry") {
    return (
      <InspectorNode
        ancestors={ancestors}
        path={path}
        data={entry.value}
        name={getObjectPreview(entry.mapKey, options)}
        depth={depth}
        options={options}
      />
    );
  }
  if (entry.kind === "set-entry") {
    return (
      <InspectorNode
        ancestors={ancestors}
        path={path}
        data={entry.value}
        name={String(entry.key)}
        depth={depth}
        options={options}
      />
    );
  }
  return null;
}
