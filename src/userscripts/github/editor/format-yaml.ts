import type { Plugin } from "prettier";

// Version-pinned external ESM; never inline the formatter into a userscript.
const prettierBase = "https://cdn.jsdelivr.net/npm/prettier@3.10.1";
const loadExternal = (entry: string) => import(/* @vite-ignore */ `${prettierBase}/${entry}.mjs`);

const loaders = {
  babel: () => loadExternal("plugins/babel"),
  estree: () => loadExternal("plugins/estree"),
  yaml: () => loadExternal("plugins/yaml"),
  postcss: () => loadExternal("plugins/postcss"),
  html: () => loadExternal("plugins/html"),
  markdown: () => loadExternal("plugins/markdown"),
  graphql: () => loadExternal("plugins/graphql"),
};

type ParserPlugin = keyof typeof loaders;

const pendingPlugins = new Map<ParserPlugin, Promise<Plugin>>();

function loadPlugin(name: ParserPlugin): Promise<Plugin> {
  const existing = pendingPlugins.get(name);
  if (existing) {
    return existing;
  }
  const pending = loaders[name]()
    .then((plugin) => plugin as Plugin)
    .catch((error) => {
      pendingPlugins.delete(name);
      throw error;
    });
  pendingPlugins.set(name, pending);
  return pending;
}

export function formatterPlugins(path: string): ParserPlugin[] {
  if (/\.(?:ya?ml)$/i.test(path)) {
    return ["yaml"];
  }
  if (/\.(?:[cm]?ts|tsx)$/i.test(path)) {
    return ["babel", "estree"];
  }
  if (/\.(?:[cm]?js|jsx)$/i.test(path)) {
    return ["babel", "estree"];
  }
  if (/\.jsonc?$/i.test(path)) {
    return ["babel", "estree"];
  }
  if (/\.(?:css|scss|less)$/i.test(path)) {
    return ["postcss"];
  }
  // Embedded languages can require any of the supported parsers.
  if (/\.html$/i.test(path)) {
    return ["html", "babel", "estree", "postcss"];
  }
  if (/\.mdx?$/i.test(path)) {
    return ["markdown", "html", "babel", "estree"];
  }
  if (/\.(?:graphql|gql)$/i.test(path)) {
    return ["graphql"];
  }
  return [];
}

export function supportsFormatting(path: string): boolean {
  return formatterPlugins(path).length > 0;
}

export async function formatDocument(source: string, filepath: string): Promise<string> {
  const selected = formatterPlugins(filepath);
  if (!selected.length) {
    throw new Error("Unsupported formatter for this file.");
  }
  const [{ format }, plugins] = await Promise.all([
    loadExternal("standalone"),
    Promise.all(selected.map(loadPlugin)),
  ]);
  return format(source, {
    filepath,
    ...(/\.(?:[cm]?ts|tsx)$/i.test(filepath) ? { parser: "babel-ts" } : {}),
    plugins,
  });
}

export function formatYaml(source: string): Promise<string> {
  return formatDocument(source, "document.yaml");
}
