import { createMediaBridge } from "./media-bridge.ts";
import type { MediaResolver } from "./media-resolver.ts";

export function mountMediaSession(ctx: any, media?: MediaResolver) {
  const params = new URLSearchParams(location.search);
  const session = params.get("gwsMediaSession");
  const origin = params.get("gwsMediaOrigin");
  const peer = window.opener;

  if (!session || !origin || !peer) {
return;
}

  try {
    const parsed = new URL(origin);

    if (
      parsed.protocol !== "https:" ||
      parsed.origin !== origin ||
      !/(^|\.)reddit\.com$/i.test(parsed.hostname)
    )
      {
return;
}
  } catch {
    return;
  }

  if (!/^[a-f0-9-]{36}$/i.test(session)) {
return;
}

  const bridge = createMediaBridge();

  // Shadow DOM impede que o CSS do site altere
  // os controles de autorização.
  const host = document.createElement("div");
  host.setAttribute("data-rod-userscript", "gonewild");

  Object.assign(host.style, {
    position: "fixed",
    bottom: "16px",
    left: "16px",
    right: "16px",
    zIndex: "2147483647",
  });

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");

  style.textContent = `
    :host {
      color-scheme: dark;
      font-family: system-ui, sans-serif;
    }

    section {
      background: #18181b;
      color: #fafafa;
      padding: 16px;
      border: 1px solid #3f3f46;
      border-radius: 14px;
      box-shadow: 0 8px 32px #0006;
    }

    p {
      font-size: 13px;
      line-height: 1.5;
      color: #a1a1aa;
    }

    footer {
      display: flex;
      gap: 8px;
    }

    button {
      border: 1px solid #52525b;
      border-radius: 8px;
      padding: 10px 14px;
      background: #27272a;
      color: inherit;
      cursor: pointer;
    }

    button.primary {
      background: #be185d;
      border-color: #be185d;
    }
  `;

  style.setAttribute("data-rod-userscript", "gonewild");

  const panel = document.createElement("section");
  const title = document.createElement("strong");
  const description = document.createElement("p");
  const footer = document.createElement("footer");

  const allow = document.createElement("button");
  const deny = document.createElement("button");

  title.textContent = "GoneWild · Media Bridge";

  description.textContent = `Permitir que ${origin} recupere o áudio desta página?`;

  allow.textContent = "Permitir áudio";
  allow.className = "primary";

  deny.textContent = "Cancelar";

  footer.append(allow, deny);
  panel.append(title, description, footer);
  shadow.append(style, panel);

  document.body.append(host);

  let stop: (() => void) | undefined;

  allow.addEventListener("click", () => {
    if (stop) {
return;
}

    stop = bridge.serve(peer, origin, (source) => media?.resolve(source) ?? null);

    allow.disabled = true;
    deny.disabled = true;

    description.textContent = "Transferindo áudio…";

    peer.postMessage(
      {
        type: "gonewild:media:ready",
        session,
      },
      origin,
    );
  });

  deny.addEventListener("click", () => {
    bridge.dispose();
    host.remove();
    window.close();
  });

  ctx.onDispose(() => {
    stop?.();
    bridge.dispose();
    host.remove();
  });
}
