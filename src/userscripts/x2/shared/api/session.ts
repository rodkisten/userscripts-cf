/** Read session state on demand. Never persist CSRF tokens or cookies. */
let clientBearer = "";
// Credentials are ephemeral and refreshed from the page client bundle only.
export function setClientBearer(value: string) {
  clientBearer = value;
}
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
    ...(clientBearer ? { authorization: "Bearer " + clientBearer } : {}),
    "x-csrf-token": token,
    "x-twitter-active-user": "yes",
    "x-twitter-auth-type": "OAuth2Session",
  };
}
