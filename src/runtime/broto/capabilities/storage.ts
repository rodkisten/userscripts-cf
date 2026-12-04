import { defineCapability } from "./core.js";

type Get = (key: string, fallback?: unknown) => unknown | Promise<unknown>;
type Set = (key: string, value: unknown) => void | Promise<void>;
type Remove = (key: string) => void | Promise<void>;
declare const GM: { getValue?: Get; setValue?: Set; deleteValue?: Remove } | undefined;
declare const GM_getValue: Get | undefined;
declare const GM_setValue: Set | undefined;
declare const GM_deleteValue: Remove | undefined;

// Manager-owned, script-scoped storage. Never silently downgrade to page storage.
export function storage() {
  return defineCapability({
    id: "storage",
    create(_context, signal) {
      const modern = typeof GM !== "undefined" ? GM : undefined;
      const get = modern?.getValue?.bind(modern) ?? (typeof GM_getValue === "function" ? GM_getValue : undefined);
      const set = modern?.setValue?.bind(modern) ?? (typeof GM_setValue === "function" ? GM_setValue : undefined);
      const remove = modern?.deleteValue?.bind(modern) ?? (typeof GM_deleteValue === "function" ? GM_deleteValue : undefined);
      if (!get || !set || !remove) throw new Error("BROTO: GM storage unavailable; check manager and grants");
      function check(key: string) {
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        if (typeof key !== "string" || !key.length) throw new TypeError("BROTO: Invalid storage key");
      }
      return { api: Object.freeze({
        async get<T = unknown>(key: string, fallback?: T): Promise<T | undefined> {
          check(key);
          return (await get(key, fallback)) as T | undefined;
        },
        async set(key: string, value: unknown): Promise<void> {
          check(key);
          await set(key, value);
        },
        async delete(key: string): Promise<void> {
          check(key);
          await remove(key);
        },
      }) };
    },
  });
}
