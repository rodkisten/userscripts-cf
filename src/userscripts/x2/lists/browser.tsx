import { useMemo, useCallback, useSyncExternalStore, useEffect, useRef, useState } from "react";
import type { createOperationQueries } from "@/userscripts/x2/shared/query/operations.js";
import { Button, Input } from "@/userscripts/x2/lists/primitives.js";
import { EntityCard } from "@/userscripts/x2/lists/entity-card.js";
import { entityDisplay } from "@/userscripts/x2/shared/api/entity-display.js";
import { memberCSV } from "@/userscripts/x2/lists/csv.js";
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
  const [autoPage, setAutoPage] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!autoPage || !result.hasNextPage || result.isFetching || result.error || !sentinel.current) {
      return;
    }

    const observerControl = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        void observer.fetchNextPage({ cancelRefetch: false });
      }
    });
    observerControl.observe(sentinel.current);
    return () => observerControl.disconnect();
  }, [autoPage, observer, result.hasNextPage, result.isFetching, result.error]);
  const rows = [
    ...new Map(
      (result.data?.pages.flatMap((page) => page.items) ?? []).map((item) => [item.id, item]),
    ).values(),
  ];
  const visible = rows.filter((item) => {
    const view = entityDisplay(item);
    if (
      ![view.name, view.handle, view.body, item.id].join(" ").toLowerCase().includes(filter.toLowerCase())
    ) {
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
  function exportMembers() {
    const csv = memberCSV(
      rows
        .filter((item) => item.handle)
        .map((item) => ({ listId, username: item.handle ?? "", name: entityDisplay(item).name })),
    );
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "x-list-" + listId + "-loaded-members.csv";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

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
            <EntityCard item={item} />
          </li>
        ))}
      </ul>
      {!result.isPending && !result.error && !visible.length && <p>Nenhum resultado neste filtro.</p>}
      <Button type="button" onClick={() => void observer.refetch()}>
        Atualizar
      </Button>
      {mode === "members" && (
        <Button type="button" disabled={!rows.some((item) => item.handle)} onClick={exportMembers}>
          Exportar membros carregados (CSV)
        </Button>
      )}
      {result.hasNextPage && (
        <label className={styles.muted}>
          <input type="checkbox" checked={autoPage} onChange={(event) => setAutoPage(event.target.checked)} />{" "}
          Carregar mais ao rolar
        </label>
      )}
      <div ref={sentinel} aria-hidden="true" />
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
