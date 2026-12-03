/** Read session state on demand. Never persist CSRF tokens or cookies. */
export function csrfToken(): string {
  const raw = document.cookie.match(/(?:^|;\s*)ct0=([^;]+)/)?.[1] || "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return "";
  }
}

export function xSessionHeaders(token: string): Record<string, string> {
  return {
    "x-csrf-token": token,
    "x-twitter-active-user": "yes",
    "x-twitter-auth-type": "OAuth2Session",
  };
}
