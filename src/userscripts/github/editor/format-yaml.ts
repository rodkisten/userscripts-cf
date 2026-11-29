export function supportsFormatting(path: string): boolean {
  return /\.(?:ya?ml|[cm]?js|jsx|[cm]?ts|tsx|jsonc?|css|scss|less|html|md|mdx|graphql|gql)$/i.test(path);
}

export async function formatDocument(source: string, filepath: string): Promise<string> {
  if (!supportsFormatting(filepath)) {
    throw new Error("Unsupported formatter for this file.");
  }

  const [{ format }, babel, estree, typescript, yaml, postcss, html, markdown, graphql] =
    await Promise.all([
      import("prettier/standalone"),
      import("prettier/plugins/babel"),
      import("prettier/plugins/estree"),
      import("prettier/plugins/typescript"),
      import("prettier/plugins/yaml"),
      import("prettier/plugins/postcss"),
      import("prettier/plugins/html"),
      import("prettier/plugins/markdown"),
      import("prettier/plugins/graphql"),
    ]);

  return format(source, {
    filepath,
    plugins: [babel, estree, typescript, yaml, postcss, html, markdown, graphql],
  });
}

export function formatYaml(source: string): Promise<string> {
  return formatDocument(source, "document.yaml");
}
