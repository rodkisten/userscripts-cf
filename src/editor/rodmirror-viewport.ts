/** Index logical lines without allocating a string per line. Offsets are UTF-16. */
export function indexLines(source: string): number[] {
  const starts = [0];

  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 10) starts.push(i + 1);
  }

  return starts;
}

/** Fixed-height, unwrapped viewport with bounded overscan. End is exclusive. */
export function getVisibleLines(
  count: number,
  scrollTop: number,
  viewportHeight: number,
  lineHeight: number,
  overscan = 12,
) {
  if (!Number.isFinite(lineHeight) || lineHeight <= 0)
    throw new RangeError("Invalid line height");

  const total = Math.max(0, Math.floor(count));
  const extra = Math.max(0, Math.floor(overscan));
  const top = Math.max(0, scrollTop);
  const start = Math.min(
    total,
    Math.max(0, Math.floor(top / lineHeight) - extra),
  );
  const end = Math.min(
    total,
    Math.max(
      start,
      Math.ceil((top + Math.max(0, viewportHeight)) / lineHeight) + extra,
    ),
  );

  return {
    start,
    end,
    before: start * lineHeight,
    after: (total - end) * lineHeight,
  };
}

/** Binary search from a document offset to its zero-based logical line. */
export function lineAtOffset(
  starts: readonly number[],
  offset: number,
): number {
  let low = 0;
  let high = starts.length;

  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);

    if (starts[mid] <= offset) low = mid + 1;
    else high = mid;
  }

  return Math.max(0, low - 1);
}
