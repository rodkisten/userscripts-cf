/** Fenwick index for measured row heights. Updates and offset lookup are logarithmic. */
export class RowHeights {
  private readonly tree: Float64Array;
  private readonly heights: Float64Array;

  constructor(
    readonly count: number,
    estimate: number,
  ) {
    if (
      !Number.isSafeInteger(count) ||
      count < 0 ||
      !Number.isFinite(estimate) ||
      estimate <= 0
    )
      throw new RangeError("Invalid row geometry");

    this.tree = new Float64Array(count + 1);
    this.heights = new Float64Array(count).fill(estimate);

    for (let i = 1; i <= count; i++) this.tree[i] = (i & -i) * estimate;
  }

  update(row: number, height: number): boolean {
    if (
      !Number.isInteger(row) ||
      row < 0 ||
      row >= this.count ||
      !Number.isFinite(height) ||
      height <= 0
    )
      return false;

    const delta = height - this.heights[row];

    if (Math.abs(delta) < 0.01) return false;

    this.heights[row] = height;

    for (let i = row + 1; i <= this.count; i += i & -i) this.tree[i] += delta;

    return true;
  }

  offset(row: number): number {
    let total = 0;

    for (
      let i = Math.max(0, Math.min(this.count, Math.floor(row)));
      i > 0;
      i -= i & -i
    )
      total += this.tree[i];

    return total;
  }

  rowAt(offset: number): number {
    let row = 0;
    let sum = 0;
    let bit = 1;

    while (bit * 2 <= this.count) bit *= 2;

    for (; bit >= 1; bit = Math.floor(bit / 2)) {
      const next = row + bit;

      if (next <= this.count && sum + this.tree[next] <= offset) {
        row = next;
        sum += this.tree[next];
      }
    }

    return Math.min(row, Math.max(0, this.count - 1));
  }

  viewport(top: number, height: number, overscan = 12) {
    const start = Math.max(0, this.rowAt(Math.max(0, top)) - overscan);
    const end = Math.min(
      this.count,
      this.rowAt(Math.max(0, top) + Math.max(0, height)) + 1 + overscan,
    );

    return {
      start,
      end,
      before: this.offset(start),
      after: this.offset(this.count) - this.offset(end),
    };
  }
}
