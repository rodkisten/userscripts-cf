// Existing versioned context transport; no UI or DOM mutation.
export function createBridge() {
  const SOUNDGASM = /^(?:www\.)?soundgasm\.net$/i;
  const AUDIOCHAN = /^(?:www\.)?audiochan\.(?:com|net)$/i;
  const REDDIT = /^(?:[a-z0-9-]+\.)?reddit\.com$/i;
  const MAX_TOKEN_LEN = 500_000;
  const MAX_PAYLOAD_LEN = 250_000;

  const encodeBase64 = (buffer) => {
    const bytes = new Uint8Array(buffer);
    if (typeof bytes.toBase64 === "function") {
      return bytes.toBase64({ alphabet: "base64url", omitPadding: true });
    }
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  };

  const decodeBase64 = (value) => {
    if (typeof Uint8Array.fromBase64 === "function") {
      return Uint8Array.fromBase64(value, { alphabet: "base64url" });
    }
    const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
    return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
  };

  const normalizeSub = (name) => String(name || "").trim().replace(/^\/?r\//i, "");
  const validSub = (name) => /^[a-z0-9_]{2,32}$/i.test(normalizeSub(name));

  const safeReddit = (raw) => {
    try {
      const url = new URL(String(raw || ""), "https://www.reddit.com");
      const isValid =
        /^https?:$/.test(url.protocol) &&
        REDDIT.test(url.hostname) &&
        /\/comments\//.test(url.pathname);
      return isValid ? url.href : "";
    } catch {
      return "";
    }
  };

  function sanitize(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return null;
    }

    const subreddit = normalizeSub(input.subreddit ?? input.sub);
    const permalink = safeReddit(input.permalink ?? input.post);

    if (!validSub(subreddit) && !permalink) {
      return null;
    }

    const resolvedSub = validSub(subreddit)
      ? subreddit
      : permalink.match(/\/r\/([^/]+)/i)?.[1] || "";

    return {
      v: 2,
      subreddit: resolvedSub,
      permalink,
      title: String(input.title || ""),
      description: String(input.description || ""),
      author: String(input.author || ""),
    };
  }

  async function pack(input) {
    const data = sanitize(input);
    if (!data) {
return "";
}

    const bytes = new TextEncoder().encode(JSON.stringify(data));
    if (typeof CompressionStream === "function") {
      try {
        const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
        return `z.${encodeBase64(await new Response(stream).arrayBuffer())}`;
      } catch (error) {
        console.debug("[GoneWildStudio] compression fallback", error);
      }
    }
    return `b.${encodeBase64(bytes)}`;
  }

  async function unpack(value) {
    if (typeof value !== "string" || !value || value.length > MAX_TOKEN_LEN) {
      return null;
    }

    try {
      const mode = value.slice(0, 2);
      const data = value.slice(2);
      if (!data || !/^[A-Za-z0-9_-]+$/.test(data)) {
        return null;
      }

      const bytes = decodeBase64(data);
      let contents = "";

      if (mode === "z." && typeof DecompressionStream === "function") {
        const output = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
        contents = await new Response(output).text();
      } else if (mode === "b.") {
        contents = new TextDecoder().decode(bytes);
      } else {
        return null;
      }

      if (!contents || contents.length > MAX_PAYLOAD_LEN) {
        return null;
      }

      return sanitize(JSON.parse(contents));
    } catch (error) {
      console.debug("[GoneWildStudio] Invalid audio context", error);
      return null;
    }
  }

  async function decorate(raw, input) {
    try {
      const url = new URL(raw);
      const context = sanitize(input);
      if (!context) {
return raw;
}

      if (AUDIOCHAN.test(url.hostname)) {
        // No UI replacement on Audiochan: only transport the original Reddit URL.
        if (context.permalink) {
          url.searchParams.set("gws_post", context.permalink);
        }
        return url.href;
      }

      if (!SOUNDGASM.test(url.hostname) || !/^\/u\/[^/]+\/[^/]+/.test(url.pathname)) {
        return raw;
      }

      if (context.subreddit) {
        url.searchParams.set("subreddit", context.subreddit);
      }
      if (context.permalink) {
        url.searchParams.set("permalink", context.permalink);
      }

      const fragment = await pack(context);
      if (fragment) {
        url.hash = `gws=${fragment}`;
      }

      return url.href;
    } catch {
      return raw;
    }
  }

  /**
   * Constrói ou atualiza uma URL de busca do Reddit.
   * @param {string} rawSub - Nome do subreddit (ex: "gonewildaudio" ou "r/gonewildaudio").
   * @param {string} tag - Termo/tag a ser buscado.
   * @param {Object} [options]
   * @param {boolean} [options.append=false] - Se true e já houver `q`, anexa a cláusula com AND em vez de sobrescrever.
   * @param {string} [options.baseUrl] - URL base opcional para reaproveitar query params existentes (padrão: location.href se no Reddit ou nova URL).
   * @param {"AND"|"OR"} [options.operator="AND"] - Operador booleano ao anexar em uma query existente.
   */
  function searchURL(rawSub, tag, { append = false, baseUrl = "", operator = "AND" } = {}) {
    const subreddit = normalizeSub(rawSub);
    const cleanedTag = String(tag || "")
      .replace(/["\\()]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!cleanedTag) {
return "";
}

    const scoped = validSub(subreddit);
    const defaultEndpoint = scoped
      ? `https://www.reddit.com/r/${encodeURIComponent(subreddit)}/search/`
      : "https://www.reddit.com/search/";

    let url;
    try {
      const candidate = baseUrl || (typeof location !== "undefined" ? location.href : "");
      const parsed = candidate ? new URL(candidate) : null;
      // Só reutiliza a URL atual se estivermos anexando e já estivermos em uma página de busca do Reddit
      if (append && parsed && REDDIT.test(parsed.hostname) && /\/search\/?$/i.test(parsed.pathname)) {
        url = new URL(parsed.href);
      } else {
        url = new URL(defaultEndpoint);
      }
    } catch {
      url = new URL(defaultEndpoint);
    }

    // Parênteses garantem precedência booleana correta no parser Lucene/CloudSearch do Reddit
    const clause = `(title:"${cleanedTag}" OR selftext:"${cleanedTag}")`;
    const existingQ = append ? (url.searchParams.get("q") || "").trim() : "";

    if (existingQ) {
      // Evita duplicar exatamente a mesma cláusula se o usuário clicar na mesma tag duas vezes
      if (!existingQ.includes(clause)) {
        const joiner = operator === "OR" ? "OR" : "AND";
        url.searchParams.set("q", `${existingQ} ${joiner} ${clause}`);
      }
    } else {
      url.searchParams.set("q", clause);
    }

    if (scoped) {
      url.searchParams.set("restrict_sr", "1");
    } else if (!append) {
      url.searchParams.delete("restrict_sr");
    }

    if (!url.searchParams.has("sort")) {
      url.searchParams.set("sort", "relevance");
    }
    if (!url.searchParams.has("type")) {
      url.searchParams.set("type", "link");
    }

    // Let the Reddit userscript rehydrate the clicked tag(s) on arrival.
    if (scoped || url.searchParams.get("gws") === "1") {
      url.searchParams.set("gws", "1");
      if (!append) {
        url.searchParams.delete("gwsTag");
      }
      const existingTags = url.searchParams.getAll("gwsTag");
      if (!existingTags.includes(cleanedTag)) {
        url.searchParams.append("gwsTag", cleanedTag);
      }
    }

    return url.href;
  }

  async function readLocation() {
    if (typeof location === "undefined") {
return null;
}

    const currentUrl = new URL(location.href);
    const params = currentUrl.searchParams;
    const token = currentUrl.hash.match(/(?:^#|&)gws=([^&]+)/)?.[1];
    const fromHash = token ? await unpack(decodeURIComponent(token)) : null;

    const subreddit = normalizeSub(params.get("subreddit"));
    const permalink = safeReddit(params.get("permalink"));

    if (fromHash) {
      return {
        ...fromHash,
        subreddit: fromHash.subreddit || (validSub(subreddit) ? subreddit : ""),
        permalink: fromHash.permalink || permalink,
      };
    }

    return sanitize({ subreddit, permalink, title: "", description: "" });
  }

  return { decorate, unpack, pack, readLocation, searchURL, safeReddit, validSub };
}
