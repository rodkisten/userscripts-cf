import { memo, useMemo } from "react";
import { ALL_BUILTIN_EXTENSIONS } from "./rodmirror-languages";
import type { TokenKind } from "./rodmirror-types";

import { colors } from "./rodmirror-palette";

/** Read-only syntax preview. No editor engine, DOM mutation or global listeners. */
export const RodMirrorPreview = memo(function RodMirrorPreview({
  code,
  language = "typescript",
  maxCharacters = 20000,
}: {
  code: string;
  language?: string;
  maxCharacters?: number;
}) {
  const source = code.slice(0, Math.max(0, Math.min(100000, maxCharacters)));
  const parts = useMemo(() => {
    const id = language.toLowerCase();
    const extension = ALL_BUILTIN_EXTENSIONS.find(
      (ext) => ext.id === id || ext.aliases?.includes(id),
    );
    const tokens = extension?.tokenize(source) ?? [];
    const result: { text: string; kind?: TokenKind }[] = [];
    let cursor = 0;
    for (const token of tokens) {
      const start = Math.max(cursor, Math.min(source.length, token.start));
      const end = Math.min(source.length, token.end);
      if (end <= start) continue;
      if (start > cursor) result.push({ text: source.slice(cursor, start) });
      result.push({ text: source.slice(start, end), kind: token.kind });
      cursor = end;
    }
    if (cursor < source.length) result.push({ text: source.slice(cursor) });
    return result;
  }, [source, language]);
  return (
    <pre
      style={{
        margin: 0,
        overflow: "auto",
        whiteSpace: "pre",
        fontFamily: "monospace",
        fontSize: "inherit",
      }}
    >
      <code>
        {parts.map((part, index) => (
          <span
            key={index}
            style={part.kind ? { color: colors[part.kind] } : undefined}
          >
            {part.text}
          </span>
        ))}
      </code>
      {source.length < code.length && (
        <span aria-label="Preview truncated">{"\n…"}</span>
      )}
    </pre>
  );
});
