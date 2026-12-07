import { gmRequest } from "../../runtime/userscript-capabilities.ts";
import { readPost } from "./native.ts";
import {
  AUDIO_EXT,
  HOSTS,
  KEYS,
  extractLinks,
  parseTags,
  readJSON,
  safeURL,
  writeJSON,
  type AudioItem,
  type Post,
  type Recording,
} from "./domain.ts";

// ✨ Constantes pré-compiladas para evitar realocação de regex/valores a cada chamada
const MEDIA_URL_RE = /https?:\/\/[^\s'"<>\\]+\.(?:m4a|mp3|aac|ogg|opus|wav)(?:\?[^\s'"<>\\]*)?/gi;
const SOUNDGASM_HOST_RE = /^(?:www\.)?soundgasm\.net$/i;
const SOUNDGASM_TRACK_RE = /^\/u\/[^/]+\/[^/]+/;
const CACHE_TTL_MS = 7 * 86_400_000;
const MAX_CACHE_ENTRIES = 500;
const MAX_CONCURRENCY = 2;

export function requestText(url: string, signal: AbortSignal): Promise<string> {
  const request = gmRequest();
  if (!request) {
    return fetch(url, { credentials: "omit", signal }).then((response) => {
      if (!response.ok) {
        throw Error(`HTTP ${response.status}`);
      }
      return response.text();
    });
  }

  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    // ✨ Guarda de conclusão única para impedir resolução/rejeição dupla em race condition de abort
    let settled = false;
    let handle: any;

    const finish = (fn: () => void) => {
      if (settled) {
return;
}
      settled = true;
      signal.removeEventListener("abort", cancel);
      fn();
    };

    const cancel = () => {
      handle?.abort();
      finish(() => reject(signal.reason));
    };

    handle = request({
      method: "GET",
      url,
      responseType: "text",
      timeout: 12000,
      onload: (result: any) =>
        finish(() =>
          result.status >= 200 && result.status < 300
            ? resolve(String(result.responseText ?? result.response ?? ""))
            : reject(Error(`HTTP ${result.status}`)),
        ),
      onerror: () => finish(() => reject(Error("Falha de rede"))),
      ontimeout: () => finish(() => reject(Error("Tempo excedido"))),
      onabort: () => finish(() => reject(Error("Interrompido"))),
    });

    signal.addEventListener("abort", cancel, { once: true });
  });
}

export function mediaFromHTML(html: string, base: string) {
  if (!html) {
return "";
}

  // ✨ Fast-path via regex antes de instanciar DOMParser (evita parsear HTML inteiro quando a URL já está no texto)
  const decoded = html
    .replace(/\\\//g, "/")
    .replace(/\\u002f/gi, "/")
    .replace(/&amp;/g, "&");

  MEDIA_URL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MEDIA_URL_RE.exec(decoded)) !== null) {
    const url = safeURL(match[0], base);
    if (url && HOSTS.test(url.hostname) && AUDIO_EXT.test(url.href)) {
      return url.href;
    }
  }

  // ✨ Fallback para DOMParser apenas se a URL for relativa ou estiver oculta em atributos sem extensão explícita no texto bruto
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const node of doc.querySelectorAll(
    'audio[src], audio source[src], meta[property="og:audio"], meta[name="twitter:player:stream"], a[href]',
  )) {
    const raw = node.getAttribute("src") || node.getAttribute("content") || node.getAttribute("href") || "";
    if (!raw) {
continue;
}
    const url = safeURL(raw, base);
    if (url && HOSTS.test(url.hostname) && AUDIO_EXT.test(url.href)) {
      return url.href;
    }
  }

  return "";
}

export function readNativeMedia(doc: Document = document) {
  for (const node of doc.querySelectorAll<HTMLMediaElement | HTMLSourceElement>(
    "audio[src], audio source[src]",
  )) {
    if (node.closest("[data-react-mount], #gws-sg-root")) {
      continue;
    }
    const raw = (node as HTMLMediaElement).currentSrc || node.getAttribute("src") || "";
    const url = safeURL(raw);
    if (url && HOSTS.test(url.hostname) && AUDIO_EXT.test(url.href)) {
      return url.href;
    }
  }

  // ✨ Testa cada <script> inline individualmente em vez de concatenar todos em uma string gigante
  for (const script of doc.querySelectorAll("script:not([src])")) {
    const content = script.textContent;
    if (!content) {
continue;
}
    const found = mediaFromHTML(content, location.href);
    if (found) {
      return found;
    }
  }

  return "";
}

export function readRecordings(doc: Document = document): Recording[] {
  const seen = new Set<string>();
  const recordings: Recording[] = [];
  const blocks = doc.querySelectorAll(".sound-details");

  // ✨ Loop único sem alocar arrays intermediários (.flatMap / [...querySelectorAll])
  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index];
    let matchedLink: HTMLAnchorElement | null = null;

    for (const node of block.querySelectorAll<HTMLAnchorElement>("a[href]")) {
      const url = safeURL(node.href);
      if (url && SOUNDGASM_HOST_RE.test(url.hostname) && SOUNDGASM_TRACK_RE.test(url.pathname)) {
        matchedLink = node;
        break;
      }
    }

    if (!matchedLink || seen.has(matchedLink.pathname)) {
      continue;
    }
    seen.add(matchedLink.pathname);

    recordings.push({
      title: (
        block.querySelector(".sound-title, .jp-title, h2, h3")?.textContent ||
        matchedLink.textContent ||
        ""
      ).trim(),
      href: matchedLink.href,
      description: (
        block.querySelector(".sound-description, .jp-description, .sound-desc, .description")
          ?.textContent || ""
      ).trim(),
      plays: Number(
        (block.textContent?.match(/Play\s*Count:\s*([\d,.]+)/i)?.[1] || "0").replace(/[,.]/g, ""),
      ),
      index,
    });
  }

  return recordings;
}

let active = 0;
const waiting: Array<{ start: () => void; abort: () => void }> = [];

async function limited<T>(operation: () => Promise<T>, signal: AbortSignal) {
  signal.throwIfAborted();

  // ✨ Se a requisição já foi abortada enquanto estava na fila, remove da fila imediatamente sem ocupar slot
  if (active >= MAX_CONCURRENCY) {
    await new Promise<void>((resolve, reject) => {
      const entry = {
        start: () => {
          signal.removeEventListener("abort", entry.abort);
          resolve();
        },
        abort: () => {
          const idx = waiting.indexOf(entry);
          if (idx !== -1) {
waiting.splice(idx, 1);
}
          reject(signal.reason);
        },
      };
      waiting.push(entry);
      signal.addEventListener("abort", entry.abort, { once: true });
    });
  } else {
    active++;
  }

  try {
    signal.throwIfAborted();
    return await operation();
  } finally {
    const next = waiting.shift();
    if (next) {
      next.start();
    } else {
      active--;
    }
  }
}

// ✨ Cache em memória sincronizado com storage para evitar JSON.parse/stringify repetido do localStorage
let memoryCache: Record<string, { at: number; items: AudioItem[] }> | null = null;
const getCache = () => {
  if (!memoryCache) {
    memoryCache = readJSON<Record<string, { at: number; items: AudioItem[] }>>(KEYS.cache, {});
  }
  return memoryCache;
};

export async function resolvePostAudio(post: Post, bridge: any, signal: AbortSignal, force = false) {
  return limited(async () => {
    let body = post.body,
      author = post.author;
    const links = [...post.links];

    // ✨ Pula o fetch do .json do post se não for forçado e já temos links suficientes ou cache válido
    const cache = getCache();
    const cachedEntry = !force ? cache[post.id] : undefined;
    const hasFreshCache = Boolean(cachedEntry && Date.now() - cachedEntry.at < CACHE_TTL_MS);

    if (!hasFreshCache || !body) {
      try {
        const url = new URL(
          `/r/${encodeURIComponent(post.sub)}/comments/${post.id.replace(/^t3_/, "")}.json`,
          location.origin,
        );
        url.searchParams.set("raw_json", "1");
        url.searchParams.set("limit", "0");
        const response = await fetch(url, { credentials: "same-origin", signal });
        if (response.ok) {
          const json = await response.json();
          const data = json?.[0]?.data?.children?.[0]?.data;
          if (data) {
            body = data.selftext || body;
            author = data.author || author;
            links.push(...extractLinks([body, data.url_overridden_by_dest, data.url].join("\n")));
          }
        }
      } catch (error) {
        if (signal.aborted) {
          throw error;
        }
      }
    }

    let items = hasFreshCache ? cachedEntry!.items : null;

    if (!items) {
      const uniqueLinks = [...new Set(links)].slice(0, 5);
      // ✨ Resolve os links externos do mesmo post em paralelo em vez de sequencialmente
      items = await Promise.all(
        uniqueLinks.map(async (external): Promise<AudioItem> => {
          let playable = AUDIO_EXT.test(external) ? external : null;
          if (!playable) {
            try {
              playable = mediaFromHTML(await requestText(external, signal), external) || null;
            } catch (error) {
              if (signal.aborted) {
                throw error;
              }
            }
          }
          return { external, playable };
        }),
      );

      cache[post.id] = { at: Date.now(), items };
      const entries = Object.entries(cache);
      if (entries.length > MAX_CACHE_ENTRIES) {
        memoryCache = Object.fromEntries(
          entries.sort((a, b) => b[1].at - a[1].at).slice(0, MAX_CACHE_ENTRIES),
        );
      }
      writeJSON(KEYS.cache, memoryCache!);
    }

    const enriched = await Promise.all(
      items.map(async (item) => ({
        ...item,
        studioHref: await bridge.decorate(item.external, {
          subreddit: post.sub,
          permalink: post.href,
          title: post.title,
          description: body,
          author,
        }),
      })),
    );

    signal.throwIfAborted();
    return { items: enriched, body };
  }, signal);
}

export async function searchPosts(
  sub: string,
  query: string,
  after: string,
  signal: AbortSignal,
): Promise<{ posts: Post[]; after: string }> {
  const url = new URL(`/r/${encodeURIComponent(sub)}/search.json`, location.origin);
  url.searchParams.set("q", query);
  url.searchParams.set("restrict_sr", "1");
  url.searchParams.set("sort", "relevance");
  url.searchParams.set("type", "link");
  url.searchParams.set("limit", "25");
  url.searchParams.set("raw_json", "1");
  if (after) {
    url.searchParams.set("after", after);
  }

  const response = await fetch(url, { credentials: "same-origin", signal });
  if (!response.ok) {
    url.pathname = url.pathname.replace(/\.json$/, "/");
    const fallback = await fetch(url, { credentials: "same-origin", signal });
    if (!fallback.ok) {
      throw Error(`Reddit HTTP ${fallback.status}`);
    }
    const doc = new DOMParser().parseFromString(await fallback.text(), "text/html");
    const nextHref = doc.querySelector<HTMLAnchorElement>('a[rel="next"]')?.href;
    return {
      posts: [...doc.querySelectorAll(POST_SELECTOR)]
        .map((node) => readPost(node, sub))
        .filter((post): post is Post => !!post),
      after: nextHref ? new URL(nextHref).searchParams.get("after") || "" : "",
    };
  }

  const json = await response.json();
  const children = json.data?.children || [];
  const posts: Post[] = [];

  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.kind !== "t3") {
continue;
}
    const { data } = child;
    posts.push({
      id: data.name || `t3_${data.id}`,
      title: data.title,
      sub: data.subreddit,
      href: new URL(data.permalink, location.origin).href,
      author: data.author || "",
      body: data.selftext || "",
      links: extractLinks([data.selftext, data.url, data.url_overridden_by_dest].join("\n")),
      tags: parseTags(data.title),
    });
  }

  return {
    posts,
    after: json.data?.after || "",
  };
}

export const POST_SELECTOR =
  'shreddit-post, [data-testid="search-post-unit"], [data-testid="sdui-post-unit"], [data-testid="post-container"], .Post, .thing.link[data-fullname]';

export async function boundedAudio(
  url: string,
  signal: AbortSignal,
  limit = 14 * 1024 * 1024,
): Promise<ArrayBuffer> {
  const request = gmRequest();
  if (request) {
    return new Promise((resolve, reject) => {
      signal.throwIfAborted();
      let settled = false;
      let handle: any;

      const finish = (fn: () => void) => {
        if (settled) {
return;
}
        settled = true;
        signal.removeEventListener("abort", cancel);
        fn();
      };

      const cancel = () => {
        handle?.abort();
        finish(() => reject(signal.reason));
      };

      handle = request({
        method: "GET",
        url,
        responseType: "arraybuffer",
        timeout: 30000,
        onprogress: (event: any) => {
          if (event.loaded > limit) {
            handle?.abort();
            finish(() => reject(Error("Arquivo excede 14 MB")));
          }
        },
        onload: (response: any) =>
          finish(() =>
            response.status >= 200 && response.status < 300 && response.response?.byteLength <= limit
              ? resolve(response.response)
              : reject(Error("Arquivo indisponível ou muito grande")),
          ),
        onerror: () => finish(() => reject(Error("Falha ao carregar waveform"))),
        ontimeout: () => finish(() => reject(Error("Tempo esgotado"))),
        onabort: () => finish(() => reject(Error("Análise interrompida"))),
      });

      signal.addEventListener("abort", cancel, { once: true });
    });
  }

  const response = await fetch(url, { credentials: "omit", signal });
  if (!response.ok) {
    throw Error(`HTTP ${response.status}`);
  }
  const contentLength = Number(response.headers.get("content-length") || 0);
  if (contentLength > limit) {
    throw Error("Arquivo excede 14 MB");
  }
  const reader = response.body?.getReader();
  if (!reader) {
    throw Error("Stream indisponível");
  }

  // ✨ Se o Content-Length já é conhecido, pré-aloca um único buffer de tamanho exato sem array de chunks nem cópia final
  if (contentLength > 0) {
    const bytes = new Uint8Array(contentLength);
    let offset = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
break;
}
        if (offset + value.byteLength > limit) {
          throw Error("Arquivo excede 14 MB");
        }
        if (offset + value.byteLength <= bytes.byteLength) {
          bytes.set(value, offset);
          offset += value.byteLength;
        } else {
          // Fallback caso o servidor envie mais bytes do que o Content-Length declarado
          const expanded = new Uint8Array(offset + value.byteLength);
          expanded.set(bytes.subarray(0, offset));
          expanded.set(value, offset);
          return expanded.buffer;
        }
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    return offset === bytes.byteLength ? bytes.buffer : bytes.slice(0, offset).buffer;
  }

  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
break;
}
      size += value.byteLength;
      if (size > limit) {
        throw Error("Arquivo excede 14 MB");
      }
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes.buffer;
}
