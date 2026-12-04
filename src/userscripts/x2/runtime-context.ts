import type { JournalStorage } from "./lists/journal.js";
import type { X2Http } from "./shared/api/types.js";

/** Structural contract consumed by X2; independent of either runtime generation. */
export interface X2RuntimeContext {
  readonly id: string;
  readonly signal: AbortSignal;
  readonly query?: unknown;
  readonly http: X2Http;
  readonly storage: JournalStorage;
  onDispose(callback: () => void): void;
}
