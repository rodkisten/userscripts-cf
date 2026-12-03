import { useMemo, useCallback, useSyncExternalStore } from "react";
import type { createOperationQueries } from "@/userscripts/x2/shared/query/operations.js";
import { Button, Input } from "@/userscripts/x2/lists/primitives.js";
import { useState } from "react";
import styles from "@/userscripts/x2/lists/styles.module.css";

export function ListBrowser({
  api,
  listId,
  mode,
  media,
  reposts,
}: {
  api: ReturnType<typeof createOperationQueries>;
  listId: string;
  mode: "members" | "timeline";
  media: "all" | "video" | "media";
  reposts: boolean;
}) {
  const observer = useMemo(
    () =>
      mode === "members"
        ? api.infinite("ListMembers", { listId }, "user")
        : api.infinite("ListLatestTweetsTimeline", { listId }, "tweet"),
    [api, listId, mode],
  );
  const subscribe = useCallback((notify: () => void) => observer.subscribe(notify), [observer]);
  const snapshot = useCallback(() => observer.getCurrentResult(), [observer]);
  const result = useSyncExternalStore(subscribe, snapshot, snapshot);
  const [filter, setFilter] = useState("");
  const rows = [
    ...new Map(
      (result.data?.pages.flatMap((page) => page.items) ?? []).map((item) => [item.id, item]),
    ).values(),
  ];
  const visible = rows.filter((item) => {
    if (!(item.handle ?? item.text ?? item.id).toLowerCase().includes(filter.toLowerCase())) {
      return false;
    }
    if (mode === "members") {
      return true;
    }
    const legacy = item.raw.legacy as
      { retweeted_status_result?: unknown; extended_entities?: { media?: { type?: string }[] } } | undefined;
    if (!reposts && legacy?.retweeted_status_result) {
      return false;
    }
    const attachments = legacy?.extended_entities?.media ?? [];
    return (
      media === "all" ||
      (media === "media"
        ? attachments.length > 0
        : attachments.some((m) => m.type === "video" || m.type === "animated_gif"))
    );
  });
  return (
    <section aria-label={mode === "members" ? "Membros" : "Timeline"}>
      <h2 className={styles.title}>
        {mode === "members" ? "Membros" : "Timeline"} ({visible.length})
      </h2>
      <Input
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
        placeholder="Filtrar resultados carregados"
      />
      {result.isPending && <p role="status">Carregando…</p>}
      {result.error && <p role="alert">{String(result.error)}</p>}
      <ul className={styles.list}>
        {visible.map((item) => (
          <li className={styles.item} key={item.id}>
            <a href={mode === "members" ? "/i/user/" + item.id : "/i/web/status/" + item.id}>
              {item.handle ? "@" + item.handle : item.text || item.id}
            </a>
          </li>
        ))}
      </ul>
      {!result.isPending && !result.error && !visible.length && <p>Nenhum resultado neste filtro.</p>}
      <Button type="button" onClick={() => void observer.refetch()}>
        Atualizar
      </Button>
      {result.hasNextPage && (
        <Button
          type="button"
          disabled={result.isFetchingNextPage}
          onClick={() => void observer.fetchNextPage()}
        >
          Carregar mais
        </Button>
      )}
    </section>
  );
}
