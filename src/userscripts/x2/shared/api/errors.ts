/** Decode GraphQL errors without logging raw response bodies. */
export function graphqlError(data: unknown): string {
  if (!data || typeof data !== "object" || !("errors" in data) || !Array.isArray(data.errors)) {
    return "";
  }
  return data.errors
    .map((item: unknown) =>
      item && typeof item === "object" && "message" in item ? String(item.message) : "GraphQL error",
    )
    .join("; ");
}
