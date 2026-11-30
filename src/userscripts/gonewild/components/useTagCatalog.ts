import { useSyncExternalStore } from "react";
import type { TagCatalog } from "../tag-catalog.ts";

const subscribeEmpty = () => () => {};
const snapshotEmpty = () => 0;

export function useTagCatalog(catalog?: TagCatalog) {
  useSyncExternalStore(
    catalog?.subscribe ?? subscribeEmpty,
    catalog?.getSnapshot ?? snapshotEmpty,
    catalog?.getSnapshot ?? snapshotEmpty,
  );

  return catalog;
}
