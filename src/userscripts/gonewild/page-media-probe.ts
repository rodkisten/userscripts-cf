const EVENT = "gonewild:media:origin";
const DISPOSE = "gonewild:media:dispose";

function pageMediaProbe(eventName: string, disposeName: string) {
  const origins = new WeakMap<Blob, string>();

  const originalBlob = Response.prototype.blob;
  const originalSend = XMLHttpRequest.prototype.send;
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;

  function emit(data: Record<string, unknown>) {
    document.dispatchEvent(
      new CustomEvent(eventName, {
        detail: JSON.stringify(data),
      }),
    );
  }

  function isRemoteAudio(url: string, mime: string) {
    try {
      const parsed = new URL(url);

      return (
        parsed.protocol === "https:" &&
        /(^|\.)soundgasm\.net$/i.test(parsed.hostname) &&
        (/^audio\//i.test(mime) || /\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i.test(parsed.pathname))
      );
    } catch {
      return false;
    }
  }

  const wrappedBlob = async function (this: Response) {
    const blob = await originalBlob.call(this);

    if (isRemoteAudio(this.url, blob.type)) {
      origins.set(blob, this.url);
    }

    return blob;
  };

  const wrappedSend = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    this.addEventListener(
      "load",
      () => {
        if (
          this.responseType === "blob" &&
          this.response instanceof Blob &&
          isRemoteAudio(this.responseURL, this.response.type)
        ) {
          origins.set(this.response, this.responseURL);
        }
      },
      { once: true },
    );

    return originalSend.call(this, body);
  };

  const wrappedCreate = function (object: Blob | MediaSource) {
    const url = originalCreate.call(URL, object);

    if (object instanceof Blob) {
      const origin = origins.get(object);

      if (origin) {
        emit({
          type: "created",
          blob: url,
          origin,
          mime: object.type,
          size: object.size,
        });
      }
    }

    return url;
  };

  const wrappedRevoke = function (url: string) {
    emit({ type: "revoked", blob: url });
    originalRevoke.call(URL, url);
  };

  Response.prototype.blob = wrappedBlob;
  XMLHttpRequest.prototype.send = wrappedSend;
  URL.createObjectURL = wrappedCreate;
  URL.revokeObjectURL = wrappedRevoke;

  document.addEventListener(
    disposeName,
    () => {
      if (Response.prototype.blob === wrappedBlob) {
        Response.prototype.blob = originalBlob;
      }

      if (XMLHttpRequest.prototype.send === wrappedSend) {
        XMLHttpRequest.prototype.send = originalSend;
      }

      if (URL.createObjectURL === wrappedCreate) {
        URL.createObjectURL = originalCreate;
      }

      if (URL.revokeObjectURL === wrappedRevoke) {
        URL.revokeObjectURL = originalRevoke;
      }
    },
    { once: true },
  );

  emit({ type: "ready" });
}

export function installPageMediaProbe() {
  const origins = new Map<
    string,
    {
      url: string;
      createdAt: number;
    }
  >();

  let ready = false;

  function listener(event: Event) {
    try {
      const data = JSON.parse((event as CustomEvent<string>).detail);

      if (data.type === "ready") {
        ready = true;
        return;
      }

      if (typeof data.blob !== "string") {
return;
}

      if (data.type === "revoked") {
        origins.delete(data.blob);
        return;
      }

      if (data.type !== "created") {
return;
}

      const blob = new URL(data.blob);
      const origin = new URL(data.origin);

      if (
        blob.protocol !== "blob:" ||
        blob.origin !== location.origin ||
        origin.protocol !== "https:" ||
        !/(^|\.)soundgasm\.net$/i.test(origin.hostname)
      )
        {
return;
}

      origins.set(blob.href, {
        url: origin.href,
        createdAt: Date.now(),
      });

      while (origins.size > 256) {
        const first = origins.keys().next().value;
        if (first === undefined) {
break;
}
        origins.delete(first);
      }
    } catch {
      // Eventos inválidos não interrompem o userscript.
    }
  }

  document.addEventListener(EVENT, listener);

  const script = document.createElement("script");

  script.textContent = `;(${pageMediaProbe.toString()})(${JSON.stringify(EVENT)},${JSON.stringify(DISPOSE)});`;

  (document.head || document.documentElement).append(script);
  script.remove();

  return {
    get ready() {
      return ready;
    },

    resolve(blob: string): string | null {
      const entry = origins.get(blob);

      if (!entry) {
return null;
}

      if (Date.now() - entry.createdAt > 30 * 60 * 1000) {
        origins.delete(blob);
        return null;
      }

      return entry.url;
    },

    dispose() {
      document.dispatchEvent(new Event(DISPOSE));
      document.removeEventListener(EVENT, listener);
      origins.clear();
    },
  };
}
