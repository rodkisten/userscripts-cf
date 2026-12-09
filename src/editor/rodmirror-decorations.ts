export function shiftRangesOnEdit<T extends { start: number; end: number }>(
  items: T[],
  prevCode: string,
  nextCode: string,
): T[] {
  if (items.length === 0 || prevCode === nextCode) return items;

  let prefix = 0;
  const minLen = Math.min(prevCode.length, nextCode.length);
  while (
    prefix < minLen &&
    prevCode.charCodeAt(prefix) === nextCode.charCodeAt(prefix)
  ) {
    prefix++;
  }

  let prevSuffix = prevCode.length;
  let nextSuffix = nextCode.length;
  while (
    prevSuffix > prefix &&
    nextSuffix > prefix &&
    prevCode.charCodeAt(prevSuffix - 1) === nextCode.charCodeAt(nextSuffix - 1)
  ) {
    prevSuffix--;
    nextSuffix--;
  }

  const editStart = prefix;
  const editOldEnd = prevSuffix;
  const delta = nextCode.length - prevCode.length;

  return items.map((item) => {
    // Totalmente antes da edição -> intacto
    if (item.end <= editStart) return item;

    // Totalmente depois da edição -> desloca pelo delta
    if (item.start >= editOldEnd) {
      return {
        ...item,
        start: Math.max(0, item.start + delta),
        end: Math.max(0, item.end + delta),
      };
    }

    // Edição aconteceu dentro ou atravessando a decoration
    const nextStart =
      item.start <= editStart
        ? item.start
        : Math.max(editStart, item.start + delta);
    const nextEnd = Math.max(nextStart, item.end + delta);
    return { ...item, start: nextStart, end: nextEnd };
  });
}
