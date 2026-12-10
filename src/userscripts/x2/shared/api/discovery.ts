import { operations } from "@/userscripts/x2/shared/api/operations/index.js";

export type XOperationName = keyof typeof operations | "ListsManagementPageTimeline" | "ListMemberships";

/** Only accept IDs for known operations. Never execute the inspected bundle. */
export function discoverOperationIds(bundle: string): Partial<Record<XOperationName, string>> {
  const result: Partial<Record<XOperationName, string>> = {};
  const known = new Set([...Object.keys(operations), "ListsManagementPageTimeline", "ListMemberships"]);
  const patterns = [
    /["']?queryId["']?\s*:\s*["']([\w-]{8,64})["']\s*,\s*["']?operationName["']?\s*:\s*["']([\w]+)["']/g,
    /["']?operationName["']?\s*:\s*["']([\w]+)["']\s*,\s*["']?queryId["']?\s*:\s*["']([\w-]{8,64})["']/g,
  ];
  for (const [index, pattern] of patterns.entries()) {
    for (const match of bundle.matchAll(pattern)) {
      const name = index === 0 ? match[2] : match[1];
      const id = index === 0 ? match[1] : match[2];
      if (known.has(name)) {
        result[name as XOperationName] = id;
      }
    }
  }
  return result;
}

export function isSafeOperationId(id: string): boolean {
  return /^[\w-]{8,64}$/.test(id);
}
