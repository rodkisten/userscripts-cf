import { HANDLE, LIST_ID } from "@/userscripts/x2/shared/api/validators.js";

export interface MemberCSVRow {
  listId: string;
  username: string;
  name?: string;
}

function quote(value: string): string {
  return '"' + value.replace(/"/g, '""') + '"';
}

/** Only exported rows that were actually loaded from the API. No partial export is mislabelled complete. */
export function memberCSV(rows: readonly MemberCSVRow[]): string {
  const lines = ["list_id,username,name"];
  for (const item of rows) {
    if (!LIST_ID.test(item.listId) || !HANDLE.test(item.username)) {
      continue;
    }

    lines.push([item.listId, item.username, item.name ?? ""].map((value) => quote(value)).join(","));
  }

  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
