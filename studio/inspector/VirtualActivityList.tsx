import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Key } from "react";
import { Virtualizer, observeElementRect, observeElementOffset, elementScroll } from "@tanstack/virtual-core";
const identities = new WeakMap<object, number>();
let nextIdentity = 0;
function keyFor(entry: unknown, index: number): string | number {
  if (!entry || typeof entry !== "object") return "primitive:" + index;
  let id = identities.get(entry);
  if (id === undefined) {
    id = ++nextIdentity;
    identities.set(entry, id);
  }
  return id;
}
export function VirtualActivityList<T>({
  entries,
  renderSummary,
  renderDetails,
}: {
  entries: T[];
  renderSummary: (entry: T) => ReactNode;
  renderDetails: (entry: T) => ReactNode;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const [, redraw] = useState(0);
  const following = useRef(true);
  const [isFollowing, setIsFollowing] = useState(true);
  const lastEntry = entries[entries.length - 1];
  const [expanded, setExpanded] = useState<Set<Key>>(() => new Set());
  const virtualizer = useMemo(
    () =>
      new Virtualizer<HTMLDivElement, HTMLDivElement>({
        count: 0,
        getScrollElement: () => scroll.current,
        estimateSize: () => 36,
        overscan: 8,
        observeElementRect,
        observeElementOffset,
        scrollToFn: elementScroll,
        onChange: () => redraw((n) => n + 1),
      }),
    [],
  );
  virtualizer.setOptions({
    ...virtualizer.options,
    count: entries.length,
    getItemKey: (index) => keyFor(entries[index], index),
  });
  useLayoutEffect(() => virtualizer._didMount(), [virtualizer]);
  useLayoutEffect(() => {
    virtualizer._willUpdate();
  });
  useLayoutEffect(() => {
    if (following.current && entries.length) virtualizer.scrollToIndex(entries.length - 1, { align: "end" });
  }, [lastEntry, entries.length, virtualizer]);
  const followLatest = () => {
    following.current = true;
    setIsFollowing(true);
    if (entries.length) virtualizer.scrollToIndex(entries.length - 1, { align: "end" });
  };
  return (
    <div className="activity-list">
      {!isFollowing && (
        <button type="button" onClick={followLatest}>
          Follow latest
        </button>
      )}
      <div
        ref={scroll}
        onScroll={(event) => {
          const node = event.currentTarget;
          const next = node.scrollHeight - node.scrollTop - node.clientHeight <= 72;
          following.current = next;
          setIsFollowing(next);
        }}
        className="activity-scroll"
        aria-label="Activity records"
      >
        <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
          {virtualizer.getVirtualItems().map((item) => {
            const entry = entries[item.index];
            const open = expanded.has(item.key);
            return (
              <div
                key={item.key}
                data-index={item.index}
                ref={virtualizer.measureElement}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  transform: `translateY(${item.start}px)`,
                }}
              >
                <details
                  className="activity-details"
                  open={open}
                  onToggle={(event) => {
                    const value = event.currentTarget.open;
                    setExpanded((previous) => {
                      if (previous.has(item.key) === value) return previous;
                      const next = new Set(previous);
                      if (value) next.add(item.key);
                      else next.delete(item.key);
                      return next;
                    });
                  }}
                >
                  <summary>{renderSummary(entry)}</summary>
                  {open && renderDetails(entry)}
                </details>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
