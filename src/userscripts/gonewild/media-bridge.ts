const CHANNEL = "gonewild:media:v1";
const MAX_BYTES = 14 * 1024 * 1024;
const TIMEOUT = 15000;

export interface MediaPayload {
  url: string;
  mime: string;
  size: number;
  buffer?: ArrayBuffer;
}

function allowedOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);

    return (
      url.protocol === "https:" &&
      (/(^|\.)reddit\.com$/i.test(url.hostname) || /(^|\.)soundgasm\.net$/i.test(url.hostname))
    );
  } catch {
    return false;
  }
}

function safeRemoteURL(value: string): string | null {
  try {
    const url = new URL(value);

    return url.protocol === "https:" && /(^|\.)soundgasm\.net$/i.test(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}

function isAudio(mime: string): boolean {
  return /^audio\//i.test(mime);
}

async function extractBlob(value: string, signal: AbortSignal): Promise<MediaPayload> {
  const url = new URL(value);

  if (url.protocol !== "blob:" || url.origin !== location.origin) {
    throw new Error("Blob fora da origem atual");
  }

  const response = await fetch(url.href, { signal });

  if (!response.ok || !response.body) {
    throw new Error("Blob indisponível");
  }

  const mime = response.headers.get("content-type") || "";

  if (!isAudio(mime)) {
    throw new Error("Tipo de mídia não suportado");
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];

  let size = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();

      if (done) {
break;
}
      if (!value) {
continue;
}

      size += value.byteLength;

      if (size > MAX_BYTES) {
        throw new Error("Áudio excede o limite de 14 MiB");
      }

      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);

  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return {
    url: "",
    mime,
    size,
    buffer: bytes.buffer,
  };
}

export function createMediaBridge() {
  const localURLs = new Set<string>();
  const cleanups = new Set<() => void>();

  function serve(peer: Window, peerOrigin: string, resolveOrigin: (source: string) => string | null) {
    if (!allowedOrigin(peerOrigin)) {
      throw new Error("Origem não autorizada");
    }

    const active = new Map<string, AbortController>();

    const listener = async (event: MessageEvent) => {
      if (event.source !== peer || event.origin !== peerOrigin) {
return;
}

      const message = event.data;

      if (
        !message ||
        message.channel !== CHANNEL ||
        typeof message.id !== "string" ||
        message.id.length > 100
      )
        {
return;
}

      if (message.type === "cancel") {
        active.get(message.id)?.abort();
        return;
      }

      if (message.type !== "request" || active.has(message.id) || active.size >= 2) {
return;
}

      const abort = new AbortController();
      active.set(message.id, abort);

      const timer = setTimeout(() => abort.abort(), TIMEOUT);

      try {
        // Resolve apenas o áudio presente nesta página.
        // Não aceita URLs arbitrárias enviadas pelo peer.
        const audio = document.querySelector("audio");

        const source = audio?.currentSrc || audio?.src || audio?.querySelector("source")?.src || "";

        if (!source) {
          throw new Error("Nenhum áudio encontrado");
        }

        const remote = safeRemoteURL(resolveOrigin(source) || source);

        const payload: MediaPayload = remote
          ? { url: remote, mime: "", size: 0 }
          : await extractBlob(source, abort.signal);

        peer.postMessage(
          {
            channel: CHANNEL,
            type: "response",
            id: message.id,
            payload,
          },
          peerOrigin,
          payload.buffer ? [payload.buffer] : [],
        );
      } catch (error) {
        peer.postMessage(
          {
            channel: CHANNEL,
            type: "error",
            id: message.id,
            error: error instanceof Error ? error.message : "Falha ao extrair áudio",
          },
          peerOrigin,
        );
      } finally {
        clearTimeout(timer);
        active.delete(message.id);
      }
    };

    window.addEventListener("message", listener);

    const cleanup = () => {
      window.removeEventListener("message", listener);

      for (const abort of active.values()) {
        abort.abort();
      }

      active.clear();
      cleanups.delete(cleanup);
    };

    cleanups.add(cleanup);
    return cleanup;
  }

  function request(peer: Window, peerOrigin: string, signal?: AbortSignal): Promise<MediaPayload> {
    return new Promise((resolve, reject) => {
      if (!allowedOrigin(peerOrigin)) {
        reject(new Error("Origem não autorizada"));
        return;
      }

      if (signal?.aborted) {
        reject(new Error("Operação cancelada"));
        return;
      }

      const id = crypto.randomUUID();

      function cleanup() {
        clearTimeout(timer);
        window.removeEventListener("message", listener);
        signal?.removeEventListener("abort", cancel);
        cleanups.delete(cancel);
      }

      function cancel() {
        cleanup();

        peer.postMessage({ channel: CHANNEL, type: "cancel", id }, peerOrigin);

        reject(new Error("Transferência cancelada"));
      }

      function listener(event: MessageEvent) {
        if (event.origin !== peerOrigin || event.source !== peer) {
return;
}

        const message = event.data;

        if (message?.channel !== CHANNEL || message.id !== id) {
return;
}

        if (message.type === "error") {
          cleanup();
          reject(new Error(String(message.error)));
          return;
        }

        if (message.type !== "response") {
return;
}

        cleanup();

        const payload = message.payload;
        const remote = safeRemoteURL(payload?.url || "");

        if (remote) {
          resolve({
            url: remote,
            mime: "",
            size: 0,
          });
          return;
        }

        if (
          !(payload?.buffer instanceof ArrayBuffer) ||
          !isAudio(payload.mime || "") ||
          payload.buffer.byteLength > MAX_BYTES ||
          payload.buffer.byteLength === 0 ||
          payload.size !== payload.buffer.byteLength
        ) {
          reject(new Error("Payload de mídia inválido"));
          return;
        }

        // Cria um novo blob na origem de destino.
        // A URL blob original nunca é transportada.
        const blob = new Blob([payload.buffer], { type: payload.mime });

        const url = URL.createObjectURL(blob);

        localURLs.add(url);

        resolve({
          url,
          mime: blob.type,
          size: blob.size,
        });
      }

      const timer = setTimeout(cancel, TIMEOUT);

      window.addEventListener("message", listener);
      signal?.addEventListener("abort", cancel, { once: true });
      cleanups.add(cancel);

      try {
        peer.postMessage({ channel: CHANNEL, type: "request", id }, peerOrigin);
      } catch (error) {
        cleanup();
        reject(error);
      }
    });
  }

  function release(url: string) {
    if (!localURLs.delete(url)) {
return;
}

    URL.revokeObjectURL(url);
  }

  function dispose() {
    for (const cleanup of [...cleanups]) {
      cleanup();
    }

    for (const url of localURLs) {
      URL.revokeObjectURL(url);
    }

    localURLs.clear();
  }

  return {
    serve,
    request,
    release,
    dispose,
  };
}
