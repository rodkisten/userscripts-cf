import { installPageMediaProbe } from "./page-media-probe.ts";
export type MediaOrigin = {
  url: string;
  mime: string;
  size: number;
  createdAt: number;
};

const AUDIO_EXT = /\.(m4a|mp3|aac|ogg|opus|wav|flac|webm)$/i;

export function safeMediaURL(value: string, base = location.href): string | null {
  try {
    const url = new URL(value, base);

    if (!["https:", "http:"].includes(url.protocol)) {
      return null;
    }

    if (!/(^|\.)soundgasm\.net$/i.test(url.hostname)) {
      return null;
    }

    return url.href;
  } catch {
    return null;
  }
}

export function isAudioURL(value: string): boolean {
  const safe = safeMediaURL(value);
  return Boolean(safe && AUDIO_EXT.test(new URL(safe).pathname));
}

export function installMediaResolver() {
  const pageProbe = installPageMediaProbe();
  const origins = new WeakMap<Blob, MediaOrigin>();
  const objects = new Map<string, MediaOrigin>();

  const MAX_ENTRIES = 256;
  const TTL = 30 * 60 * 1000;

  const originalBlob = Response.prototype.blob;
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;

  const prune = () => {
    const now = Date.now();

    for (const [key, value] of objects) {
      if (now - value.createdAt > TTL) {
        objects.delete(key);
      }
    }

    while (objects.size > MAX_ENTRIES) {
      const first = objects.keys().next().value;
      if (first === undefined) {
break;
}
      objects.delete(first);
    }
  };

  const wrappedBlob = async function (this: Response) {
    const blob = await originalBlob.call(this);
    const url = safeMediaURL(this.url);

    if (url && (blob.type.startsWith("audio/") || isAudioURL(url))) {
      origins.set(blob, {
        url,
        mime: blob.type,
        size: blob.size,
        createdAt: Date.now(),
      });
    }

    return blob;
  };

  const wrappedCreate = function (object: Blob | MediaSource) {
    const url = originalCreate.call(URL, object);

    if (object instanceof Blob) {
      const origin = origins.get(object);

      if (origin) {
        objects.set(url, origin);
        prune();
      }
    }

    return url;
  };

  const wrappedRevoke = function (url: string) {
    objects.delete(url);
    originalRevoke.call(URL, url);
  };

  Response.prototype.blob = wrappedBlob;
  URL.createObjectURL = wrappedCreate;
  URL.revokeObjectURL = wrappedRevoke;

  function getOrigin(value: string): MediaOrigin | null {
    prune();
    return objects.get(value) ?? null;
  }

  function resolve(value: string): string | null {
    if (value.startsWith("blob:")) {
      return pageProbe.resolve(value) ?? getOrigin(value)?.url ?? null;
    }

    return isAudioURL(value) ? safeMediaURL(value) : null;
  }

  function getResourceCandidates(): string[] {
    const entries = performance.getEntriesByType("resource");

    return [...new Set(entries.map((entry) => entry.name).filter(isAudioURL))];
  }

  function readNative(): string | null {
    for (const audio of document.querySelectorAll("audio")) {
      if (audio.closest("#gws-sg-root, [data-react-mount]")) {
        continue;
      }

      const resolved = resolve(audio.currentSrc || audio.src);

      if (resolved) {
return resolved;
}

      for (const source of audio.querySelectorAll("source[src]")) {
        const url = resolve(source.getAttribute("src") || "");
        if (url) {
return url;
}
      }
    }

    // Resource Timing só é utilizado automaticamente
    // quando existe um único candidato distinto.
    const candidates = getResourceCandidates();

    return candidates.length === 1 ? candidates[0] : null;
  }

  async function getBlob(value: string, signal?: AbortSignal): Promise<Blob> {
    const url = new URL(value, location.href);

    if (url.protocol !== "blob:" || url.origin !== location.origin) {
      throw new Error("Blob não pertence à origem atual.");
    }

    const response = await fetch(url.href, { signal });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    return response.blob();
  }

  async function download(value: string, filename = "audio"): Promise<void> {
    const blob = await getBlob(value);
    const url = originalCreate.call(URL, blob);

    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;

    document.body.append(anchor);
    anchor.click();
    anchor.remove();

    setTimeout(() => originalRevoke.call(URL, url), 30000);
  }

  function dispose() {
    pageProbe.dispose();
    if (Response.prototype.blob === wrappedBlob) {
      Response.prototype.blob = originalBlob;
    }

    if (URL.createObjectURL === wrappedCreate) {
      URL.createObjectURL = originalCreate;
    }

    if (URL.revokeObjectURL === wrappedRevoke) {
      URL.revokeObjectURL = originalRevoke;
    }

    objects.clear();
  }

  return {
    resolve,
    getOrigin,
    getBlob,
    getResourceCandidates,
    readNative,
    download,
    dispose,
  };
}

export type MediaResolver = ReturnType<typeof installMediaResolver>;
