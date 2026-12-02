import { describe, expect, it, vi } from "vitest";
import { FeatureRegistry } from "@/runtime/broto/lifecycle.js";

describe("FeatureRegistry", () => {
  it("registers lazily and activates only once", async () => {
    const registry = new FeatureRegistry();
    const cleanup = vi.fn();
    const setup = vi.fn(() => cleanup);
    registry.register({ id: "test", scope: "interaction", setup });
    expect(setup).not.toHaveBeenCalled();
    await Promise.all([registry.activate("test"), registry.activate("test")]);
    expect(setup).toHaveBeenCalledTimes(1);
    registry.deactivate("test");
    registry.deactivate("test");
    expect(cleanup).toHaveBeenCalledTimes(1);
    registry.dispose();
  });

  it("cleans stale asynchronous completions without touching the next activation", async () => {
    const registry = new FeatureRegistry();
    let finish!: (cleanup: () => void) => void;
    const late = vi.fn();
    const current = vi.fn();
    const setup = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void | (() => void)>((resolve) => {
            finish = resolve;
          }),
      )
      .mockImplementationOnce(() => current);
    registry.register({ id: "test", scope: "route", setup });
    const first = registry.activate("test");
    await Promise.resolve();
    registry.deactivate("test");
    await registry.activate("test");
    finish(late);
    await first;
    expect(late).toHaveBeenCalledTimes(1);
    expect(current).not.toHaveBeenCalled();
    expect(registry.state("test")).toBe("active");
    registry.dispose();
    expect(current).toHaveBeenCalledTimes(1);
  });
});
