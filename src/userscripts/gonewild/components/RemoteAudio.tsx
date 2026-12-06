import { useEffect, useRef, useState } from "react";
import { createMediaBridge } from "../media-bridge.ts";

interface Props {
  external: string;
}

type Status = "idle" | "waiting" | "ready" | "error";

export function RemoteAudio({ external }: Props) {
  const [status, setStatus] = useState<Status>("idle");
  const [source, setSource] = useState("");
  const [error, setError] = useState("");

  const bridge = useRef<ReturnType<typeof createMediaBridge> | null>(null);
  const popup = useRef<Window | null>(null);
  const operation = useRef<AbortController | null>(null);

  useEffect(() => {
    bridge.current = createMediaBridge();

    return () => {
      operation.current?.abort();
      bridge.current?.dispose();
      popup.current?.close();
      bridge.current = null;
    };
  }, []);

  function cancel() {
    operation.current?.abort();
    operation.current = null;

    popup.current?.close();
    popup.current = null;

    setStatus("idle");
  }

  async function recover() {
    const client = bridge.current;

    if (!client || status === "waiting") {
return;
}

    let target: URL;

    try {
      target = new URL(external);

      if (target.protocol !== "https:" || !/(^|\.)soundgasm\.net$/i.test(target.hostname)) {
        throw new Error("Origem de mídia não suportada.");
      }
    } catch {
      setError("Endereço do Soundgasm inválido.");
      setStatus("error");
      return;
    }

    if (source) {
      client.release(source);
      setSource("");
    }

    const abort = new AbortController();
    operation.current = abort;

    const session = crypto.randomUUID();

    // Preserva o endereço original e acrescenta os
    // parâmetros necessários à negociação da bridge.
    target.searchParams.set("gwsMediaSession", session);
    target.searchParams.set("gwsMediaOrigin", location.origin);

    setError("");
    setStatus("waiting");

    // A referência entre janelas é necessária para postMessage.
    // A abertura acontece diretamente após o clique do usuário.
    const peer = window.open(target.href, "_blank", "popup,width=480,height=640");

    if (!peer) {
      setError("Permita pop-ups para recuperar o áudio.");
      setStatus("error");
      return;
    }

    popup.current = peer;

    try {
      // Aguarda a confirmação explícita da página de origem.
      await new Promise<void>((resolve, reject) => {
        function cleanup() {
          clearTimeout(timer);
          clearInterval(poll);
          window.removeEventListener("message", listener);
          abort.signal.removeEventListener("abort", cancelled);
        }

        function cancelled() {
          cleanup();
          reject(new Error("Operação cancelada."));
        }

        function listener(event: MessageEvent) {
          if (
            event.source !== peer ||
            event.origin !== target.origin ||
            event.data?.type !== "gonewild:media:ready" ||
            event.data?.session !== session
          )
            {
return;
}

          cleanup();
          resolve();
        }

        const timer = setTimeout(() => {
          cleanup();
          reject(new Error("Soundgasm não respondeu."));
        }, 60000);

        const poll = setInterval(() => {
          if (peer.closed) {
            cleanup();
            reject(new Error("A página de origem foi fechada."));
          }
        }, 500);

        window.addEventListener("message", listener);
        abort.signal.addEventListener("abort", cancelled, {
          once: true,
        });
      });

      const result = await client.request(peer, target.origin, abort.signal);

      if (abort.signal.aborted) {
        client.release(result.url);
        return;
      }

      setSource(result.url);
      setStatus("ready");
    } catch (cause) {
      if (abort.signal.aborted) {
return;
}

      setError(cause instanceof Error ? cause.message : "Não foi possível recuperar o áudio.");

      setStatus("error");
    } finally {
      peer.close();

      if (popup.current === peer) {
        popup.current = null;
      }

      if (operation.current === abort) {
        operation.current = null;
      }
    }
  }

  if (status === "ready" && source) {
    return (
      <div className="gws-remote-audio">
        <audio
          src={source}
          controls
          preload="metadata"
          onError={() => {
            bridge.current?.release(source);
            setSource("");
            setError("O navegador não conseguiu reproduzir o áudio.");
            setStatus("error");
          }}
        />

        <button
          type="button"
          onClick={() => {
            bridge.current?.release(source);
            setSource("");
            setStatus("idle");
          }}
        >
          Liberar áudio
        </button>
      </div>
    );
  }

  return (
    <div className="gws-remote-audio">
      {status === "waiting" ? (
        <>
          <span role="status">Aguardando autorização no Soundgasm…</span>

          <button type="button" onClick={cancel}>
            Cancelar
          </button>
        </>
      ) : (
        <button type="button" onClick={() => void recover()}>
          {status === "error" ? "Tentar novamente" : "Recuperar áudio do Soundgasm"}
        </button>
      )}

      {error && <small role="alert">{error}</small>}
    </div>
  );
}
