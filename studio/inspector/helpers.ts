export function decodeBase64Utf8(value) {
  const cleaned = value.replace(/ /g, "+").replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/");
  if (!cleaned || cleaned.length % 4 === 1) throw new Error("Base64 inválido");
  const binary = atob(cleaned.padEnd(Math.ceil(cleaned.length / 4) * 4, "="));
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Uint8Array.from(binary, (char) => char.charCodeAt(0)),
  );
}

export function encodeBase64UrlUtf8(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function parseHash() {
  const raw = window.location.hash.slice(1);
  if (!raw || raw === "dom-inspector") return null;
  const isParams =
    /^(?:code|b64|base64|url|lang|base|name)=/i.test(raw) || /&(?:code|b64|base64|url)=/i.test(raw);
  const params = isParams ? new URLSearchParams(raw) : null;
  const value = params
    ? (params.get("code") ?? params.get("b64") ?? params.get("base64"))
    : decodeURIComponent(raw);
  const url = params?.get("url") || "";
  return {
    code: value ? decodeBase64Utf8(value) : null,
    inspector: params?.get('inspector') === '1',
    url,
    lang: params?.get("lang") || "auto",
    name: params?.get("name") || "",
    base: params?.get("base") || new URL(window.location.href).searchParams.get("base") || "",
  };
}

export function detectLanguage(code) {
  const trimmed = code.trim();
  if (!trimmed) return "text";
  if (
    /^(?:<!doctype|<html\b|<(?:head|body|script|style|div|section|main|svg|button|p|span)\b)/i.test(trimmed)
  )
    return "html";
  if (/^\s*[\[{]/.test(trimmed)) {
    try {
      JSON.parse(trimmed);
      return "json";
    } catch {}
  }
  if (/^(?:#{1,6}\s|```|>\s|\*\s|-\s\[.)/m.test(trimmed)) return "markdown";
  if (/^\s*(?:@media\b|:root\b|[.#]?[\w-]+\s*\{)/.test(trimmed) && /:\s*[^;]+;/.test(trimmed)) return "css";
  if (/\b(?:interface\s+\w+|type\s+\w+\s*=)/.test(trimmed)) return "typescript";
  return "javascript";
}

export function langFromName(name, fallback = "auto") {
  const path = name.toLowerCase().split(/[?#]/)[0];
  if (/\.html?$/.test(path)) return "html";
  if (/\.tsx?$/.test(path)) return "typescript";
  if (/\.(js|mjs|cjs|jsx)$/.test(path)) return "javascript";
  if (/\.css$/.test(path)) return "css";
  if (/\.json$/.test(path)) return "json";
  if (/\.(md|markdown)$/.test(path)) return "markdown";
  return fallback;
}

export function resolveLanguage(file, overrideLang) {
  if (overrideLang && overrideLang !== "auto") return overrideLang;
  if (file.lang && file.lang !== "auto") return file.lang;
  return langFromName(file.name, detectLanguage(file.content));
}

export function safeHttpUrl(value, base) {
  try {
    const url = new URL(value, base);
    if (!/^https?:$/.test(url.protocol)) return null;
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

export function filenameFromUrl(value) {
  try {
    const url = new URL(value);
    return decodeURIComponent(url.pathname.split("/").filter(Boolean).at(-1) || url.hostname);
  } catch {
    return value;
  }
}

export function shortOrigin(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}${parsed.pathname.substring(0, 42)}`;
  } catch {
    return url;
  }
}

export function htmlBase(code, fallback) {
  const match = code.match(/<base\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  return (match && safeHttpUrl(match[1] || match[2] || match[3], fallback)) || fallback;
}

export function referencesFor(file, explicitBase, defaultBaseUrl) {
  const text = file.content;
  const language = resolveLanguage(file, file.lang);
  const result = [];
  const base = file.url || htmlBase(text, explicitBase || defaultBaseUrl);
  const seen = new Set();

  function add(raw, from, to, kind) {
    if (!raw || from < 0 || to <= from || /^(?:data:|blob:|javascript:|#)/i.test(raw)) return;
    if (kind === "js" && !/^(?:[./]|https?:\/\/|\/)/.test(raw)) return;
    const url = safeHttpUrl(raw.replace(/&amp;/gi, "&"), base);
    if (!url || seen.has(`${from}:${to}:${url}`)) return;
    seen.add(`${from}:${to}:${url}`);
    result.push({ raw, from, to, url, kind });
  }

  if (language === "html") {
    const tagPattern = /<(script|link)\b[^>]*>/gi;
    let tag;
    while ((tag = tagPattern.exec(text)) && result.length < 300) {
      const tagText = tag[0];
      const isScript = tag[1].toLowerCase() === "script";
      const attr = tagText.match(
        isScript
          ? /\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i
          : /\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i,
      );
      if (!attr) continue;
      const value = attr[1] || attr[2] || attr[3] || "";
      const rel = tagText.match(/\brel\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
      const relationship = (rel?.[1] || rel?.[2] || rel?.[3] || "").toLowerCase();
      const asMatch = tagText.match(/\bas\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
      const asValue = (asMatch?.[1] || asMatch?.[2] || asMatch?.[3] || "").toLowerCase();
      const linkIsCode =
        relationship.includes("stylesheet") ||
        relationship.includes("modulepreload") ||
        (relationship.includes("preload") && ["script", "style"].includes(asValue)) ||
        /\.(?:css|m?js|cjs|ts)(?:[?#]|$)/i.test(value);
      if (!isScript && !linkIsCode) continue;
      const offset = tagText.indexOf(value, attr.index);
      add(
        value,
        tag.index + offset,
        tag.index + offset + value.length,
        isScript ||
          relationship.includes("modulepreload") ||
          asValue === "script" ||
          /\.(?:m?js|cjs|ts)(?:[?#]|$)/i.test(value)
          ? "js"
          : "css",
      );
    }
  }

  if (language === "javascript" || language === "typescript") {
    const patterns = [
      /\b(?:import|export)\s+(?:[\s\S]{0,160}?\s+from\s*)?["']([^"'\r\n]+)["']/g,
      /\b(?:import|require)\s*\(\s*["']([^"'\r\n]+)["']\s*\)/g,
      /\bnew\s+URL\s*\(\s*["']([^"'\r\n]+)["']\s*,\s*import\.meta\.url\s*\)/g,
    ];
    for (const regex of patterns) {
      let match;
      while ((match = regex.exec(text)) && result.length < 300) {
        const raw = match[1];
        const from = match.index + match[0].indexOf(raw);
        if (
          /\.(?:m?js|cjs|jsx|tsx?|css)(?:[?#]|$)/i.test(raw) ||
          raw.startsWith("./") ||
          raw.startsWith("../")
        ) {
          add(raw, from, from + raw.length, /\.css(?:[?#]|$)/i.test(raw) ? "css" : "js");
        }
      }
    }
  }

  if (language === "css") {
    const regex = /@import\s+(?:url\(\s*)?["']?([^"'\s);]+)["']?\s*\)?/gi;
    let match;
    while ((match = regex.exec(text)) && result.length < 300) {
      const raw = match[1];
      const from = match.index + match[0].indexOf(raw);
      add(raw, from, from + raw.length, "css");
    }
  }

  return result.sort((a, b) => a.from - b.from || a.to - b.to);
}

export function domCssPath(node) {
  if (!node || node.nodeType !== 1) return node?.nodeName || "";
  const parts = [];
  let current = node;
  while (current && current.nodeType === 1 && parts.length < 12) {
    let part = current.localName;
    if (current.id) {
      part += "#" + CSS.escape(current.id);
      parts.unshift(part);
      break;
    }
    const siblings = current.parentElement
      ? Array.from<Element>(current.parentElement.children).filter((n) => n.localName === current.localName)
      : [];
    if (siblings.length > 1) part += ":nth-of-type(" + (siblings.indexOf(current) + 1) + ")";
    parts.unshift(part);
    current = current.parentElement;
  }
  return parts.join(" > ");
}

export function domPath(node, rootElement) {
  const indices = [];
  let n = node;
  while (n && n !== rootElement && indices.length < 128) {
    const p = n.parentNode;
    if (!p) return null;
    indices.unshift(Array.prototype.indexOf.call(p.childNodes, n));
    n = p;
  }
  return n === rootElement ? indices : null;
}

export function domByPath(indices, rootElement) {
  let n = rootElement;
  for (const i of indices || []) {
    n = n?.childNodes?.[i];
    if (!n) return null;
  }
  return n;
}
