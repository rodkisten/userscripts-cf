import { QueryObserver, type QueryClient } from "@tanstack/query-core";
import type { ScriptContext } from "@/core/runtime.js";
import { createAccountScope } from "@/userscripts/x2/shared/api/account-scope.js";

/** Per-runtime cache partition. Never include session credentials in query keys. */
let nextScope = 0;

export function createX2Queries(ctx: ScriptContext) {
  const client = (ctx.query as { readonly client?: QueryClient } | undefined)?.client;
  if (!client) {
    throw new Error("X2 requires the Broto TanStack Query capability");
  }
  const account = createAccountScope();
  const prefix = ["x2", ctx.id, location.origin, account.id, ++nextScope] as const;
  const key = (operation: string, input: Record<string, unknown>) => [...prefix, operation, input];
  const options = <T>(
    operation: string,
    input: Record<string, unknown>,
    read: (signal: AbortSignal) => Promise<T>,
  ) => ({
    queryKey: key(operation, input),
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      account.assert();
      ctx.signal.throwIfAborted();
      const result = await read(AbortSignal.any([signal, ctx.signal]));
      account.assert();
      return result;
    },
    staleTime: 60_000,
    retry: false as const,
  });
  ctx.onDispose(() => {
    void client.cancelQueries({ queryKey: prefix });
    client.removeQueries({ queryKey: prefix });
  });
  return {
    account,
    clear() {
      void client.cancelQueries({ queryKey: prefix });
      client.removeQueries({ queryKey: prefix });
    },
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
