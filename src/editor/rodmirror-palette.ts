import type { TokenKind } from "./rodmirror-types";

export const colors: Record<TokenKind, string> = {
  comment: "#6b7280",
  string: "#a3e635",
  number: "#fbbf24",
  keyword: "#c084fc",
  type: "#38bdf8",
  builtin: "#f472b6",
  variable: "#38bdf8",
  operator: "#94a3b8",
  property: "#38bdf8",
};
