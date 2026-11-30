/** Fixed-capacity FIFO that overwrites the oldest record under pressure. */
export class RingBuffer<T> {
  private slots: (T | undefined)[];
  private start = 0;
  private size = 0;
  dropped = 0;
  constructor(readonly capacity: number) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw new RangeError("Invalid capacity");
    this.slots = new Array(capacity);
  }
  get length() { return this.size; }
  push(value: T) {
    if (this.size === this.capacity) { this.slots[this.start] = value; this.start = (this.start + 1) % this.capacity; this.dropped++; }
    else { this.slots[(this.start + this.size) % this.capacity] = value; this.size++; }
  }
  values(): T[] { return Array.from({length: this.size}, (_, i) => this.slots[(this.start + i) % this.capacity] as T); }
  drain(max: number): T[] {
    const result: T[] = [];
    for (let i = 0; i < max && this.size; i++) {
      result.push(this.slots[this.start] as T);
      this.slots[this.start] = undefined;
      this.start = (this.start + 1) % this.capacity;
      this.size--;
    }
    return result;
  }
  clear() { this.slots.fill(undefined); this.start = 0; this.size = 0; }
}
