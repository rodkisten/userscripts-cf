import { describe, it, expect } from "vitest";
import { RingBuffer } from "../../src/shared/inspector/ring-buffer";
describe("RingBuffer", () => {
  it("overwrites oldest and drains in FIFO order", () => {
    const buffer = new RingBuffer<number>(3);
    [1,2,3,4].forEach(n => buffer.push(n));
    expect(buffer.values()).toEqual([2,3,4]);
    expect(buffer.dropped).toBe(1);
    expect(buffer.drain(2)).toEqual([2,3]);
    buffer.push(5);
    expect(buffer.values()).toEqual([4,5]);
    buffer.clear();
    expect(buffer.length).toBe(0);
  });
});
