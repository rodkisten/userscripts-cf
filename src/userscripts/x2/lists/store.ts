import { getRuntimeStore, createStoreSlice } from "@/runtime/broto/runtime-store.js";
type StoreContext = { readonly id: string; readonly signal: AbortSignal };

export interface X2List {
  id: string;
  name: string;
}

/** Shared presentation state only. Remote data and errors belong to TanStack Query. */
interface State extends Record<string, unknown> {
  activeUser: string;
  open: boolean;
  busy: boolean;
  message: string;
  error: string;
}

export function createX2State(ctx: StoreContext) {
  const runtime = getRuntimeStore(ctx, "x2");
  const data = createStoreSlice<State>(runtime, "lists", {
    activeUser: "",
    open: false,
    busy: false,
    message: "",
    error: "",
  });
  return {
    data,
    get: () => data.snapshot(),
    patch: data.patch,
  };
}

export type X2State = ReturnType<typeof createX2State>;
