/** Extract the account hint without retaining session credentials. */
export function accountId(cookie = document.cookie): string | null {
  const raw = cookie.match(/(?:^|;\s*)twid=([^;]+)/)?.[1];
  if (!raw) {
    return null;
  }
  try {
    return /^u=(\d{1,24})$/.exec(decodeURIComponent(raw))?.[1] ?? null;
  } catch {
    return null;
  }
}

export function createAccountScope(read = accountId) {
  const initial = read();
  return {
    id: initial,
    changed: () => read() !== initial,
    assert() {
      if (!initial || read() !== initial) {
        throw new Error("Sessão do X alterada ou não identificada. Recarregue a página.");
      }
    },
  };
}
