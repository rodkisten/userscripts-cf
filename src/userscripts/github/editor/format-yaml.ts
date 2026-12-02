import type { Plugin } from "prettier";

const loaders = {
  babel: () => import("prettier/plugins/babel"),
  estree: () => import("prettier/plugins/estree"),
  yaml: () => import("prettier/plugins/yaml"),
  postcss: () => import("prettier/plugins/postcss"),
  html: () => import("prettier/plugins/html"),
  markdown: () => import("prettier/plugins/markdown"),
  graphql: () => import("prettier/plugins/graphql"),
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
    import("prettier/standalone"),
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
