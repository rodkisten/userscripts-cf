/** Shared mutation coordination. Ambiguous writes are never retried automatically. */
export async function withMutationLease<T>(
  name: string,
  signal: AbortSignal,
  execute: () => Promise<T>,
): Promise<T> {
  signal.throwIfAborted();
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (!locks) {
    return execute();
  }
  return locks.request(name, { ifAvailable: true }, async (lock) => {
    if (!lock) {
      throw new Error("Outra aba está executando uma operação.");
    }
    signal.throwIfAborted();
    return execute();
  });
}

export async function guardedMutation<T>(
  assertAccount: () => void,
  signal: AbortSignal,
  execute: () => Promise<T>,
): Promise<T> {
  assertAccount();
  signal.throwIfAborted();
  const result = await execute();
  assertAccount();
  return result;
}
