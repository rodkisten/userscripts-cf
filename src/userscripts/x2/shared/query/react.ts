import { useCallback, useSyncExternalStore } from "react";
import type { QueryObserver } from "@tanstack/query-core";

/** React adapter for runtime-owned observers; no additional QueryClient. */
export function useX2Query<T>(observer: QueryObserver<T>) {
  const subscribe = useCallback((notify: () => void) => observer.subscribe(notify), [observer]);
  const snapshot = useCallback(() => observer.getCurrentResult(), [observer]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
