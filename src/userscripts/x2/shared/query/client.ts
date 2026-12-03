import { QueryObserver, type QueryClient } from "@tanstack/query-core";
import type { ScriptContext } from "@/core/runtime.js";

/** Per-runtime cache partition. Never include session credentials in query keys. */
let nextScope = 0;

export function createX2Queries(ctx: ScriptContext) {
  const client = (ctx.query as { readonly client?: QueryClient } | undefined)?.client;
  if (!client) {
    throw new Error("X2 requires the Broto TanStack Query capability");
  }
  const prefix = ["x2", ctx.id, location.origin, ++nextScope] as const;
  const key = (operation: string, input: Record<string, unknown>) => [...prefix, operation, input];
  const options = <T,>(
    operation: string,
    input: Record<string, unknown>,
    read: (signal: AbortSignal) => Promise<T>,
  ) => ({
    queryKey: key(operation, input),
    queryFn: ({ signal }: { signal: AbortSignal }) => {
      ctx.signal.throwIfAborted();
      return read(AbortSignal.any([signal, ctx.signal]));
    },
    staleTime: 60_000,
    retry: false as const,
  });
  ctx.onDispose(() => {
    void client.cancelQueries({ queryKey: prefix });
    client.removeQueries({ queryKey: prefix });
  });
  return {
    observe<T>(operation: string, input: Record<string, unknown>, read: (signal: AbortSignal) => Promise<T>) {
      return new QueryObserver<T>(client, options(operation, input, read));
    },
    fetch<T>(operation: string, input: Record<string, unknown>, read: (signal: AbortSignal) => Promise<T>) {
      return client.fetchQuery(options(operation, input, read));
    },
    invalidate(operation: string) {
      return client.invalidateQueries({ queryKey: [...prefix, operation] });
    },
  };
}
export type X2Queries = ReturnType<typeof createX2Queries>;
