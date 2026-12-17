export function startHeartbeat(
  renew: () => Promise<void>,
  parent: AbortSignal,
) {
  const controller = new AbortController();

  const signal = AbortSignal.any([
    parent,
    controller.signal,
  ]);

  let pending: Promise<void> | undefined;

  function tick() {
    if (signal.aborted || pending) return;

    pending = renew()
      .catch((error: unknown) => {
        controller.abort(error);
      })
      .finally(() => {
        pending = undefined;
      });
  }

  const timer = setInterval(tick, 20000);

  return {
    signal,

    async stop() {
      clearInterval(timer);
      await pending;
    },
  };
}
