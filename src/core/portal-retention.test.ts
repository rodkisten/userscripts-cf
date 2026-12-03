import { describe, expect, it } from "vitest";
import { createPortalRegistry, createPortalId, type PortalTarget } from "@/core/portal-registry.js";

describe("SDK portal retention", () => {
  it("retains managed detached targets until explicit disposal", () => {
    const registry = createPortalRegistry();
    const target = { isConnected: true };
    const managed = createPortalId(1);
    const legacy = createPortalId(2);
    registry.add({ id: managed, target: target as PortalTarget, node: null, retainOnDetach: true });
    registry.add({ id: legacy, target: target as PortalTarget, node: null });
    target.isConnected = false;
    expect(registry.pruneDisconnected()).toEqual([legacy]);
    expect(registry.getSnapshot().map((entry) => entry.id)).toEqual([managed]);
    target.isConnected = true;
    expect(registry.pruneDisconnected()).toEqual([]);
    expect(registry.remove(managed)).toBe(true);
    expect(registry.getSnapshot()).toEqual([]);
  });
});
