import { useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useRuntime } from "@/core/runtime-context-react.js";
import type { X2State } from "@/userscripts/x2/lists/store.js";
import type { X2Queries } from "@/userscripts/x2/shared/query/client.js";
import type { X2Http } from "@/userscripts/x2/shared/api/types.js";
import { useX2Query } from "@/userscripts/x2/shared/query/react.js";
import { readProfileMemberships } from "@/userscripts/x2/shared/api/operations/list-memberships.js";
import { profileFromPath } from "@/userscripts/x2/lists/api.js";
import { Button } from "@/userscripts/x2/lists/primitives.js";
import styles from "@/userscripts/x2/lists/styles.module.css";

export function ProfileStrip({
  state,
  queries,
  http,
  bootstrapHttp,
}: {
  state: X2State;
  queries: X2Queries;
  http: X2Http;
  bootstrapHttp: X2Http;
}) {
  useRuntime("x2");
  const handle = profileFromPath(location.pathname);
  return handle ? (
    <Memberships
      key={handle.toLowerCase()}
      handle={handle}
      state={state}
      queries={queries}
      http={http}
      bootstrapHttp={bootstrapHttp}
    />
  ) : null;
}

function Memberships({
  handle,
  state,
  queries,
  http,
  bootstrapHttp,
}: {
  handle: string;
  state: X2State;
  queries: X2Queries;
  http: X2Http;
  bootstrapHttp: X2Http;
}) {
  const observer = useMemo(
    () =>
      queries.observe("ListMemberships", { handle: handle.toLowerCase() }, (signal) =>
        readProfileMemberships(http, bootstrapHttp, handle, signal),
      ),
    [queries, http, bootstrapHttp, handle],
  );
  const result = useX2Query(observer);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const items = result.data?.items ?? [];
  const visible = items.filter((item) => item.name.toLowerCase().includes(filter.toLowerCase()));
  // No empty/error card injected into the X profile; the global picker remains available.
  if (!items.length) {
    return null;
  }
  return (
    <section aria-label={"Listas de @" + handle} className={styles.profileStrip}>
      <div className={styles.itemRow}>
        <strong>
          Listas {result.data ? "· " + result.data.items.length + (result.data.partial ? "+" : "") : ""}
        </strong>
        <Button type="button" onClick={() => state.patch({ activeUser: handle, open: true })}>
          Adicionar à lista
        </Button>
      </div>
      {result.isPending && <span role="status">Consultando listas…</span>}
      {result.error && (
        <div role="alert">
          Listas indisponíveis.{" "}
          <Button type="button" onClick={() => void observer.refetch()}>
            Tentar novamente
          </Button>
        </div>
      )}
      {result.data && (
        <div className={styles.membershipRail}>
          {result.data.items.map((item) => (
            <a key={item.id} href={"/i/lists/" + item.id}>
              {item.name}
            </a>
          ))}
          {!result.data.items.length && <span>Nenhuma lista encontrada.</span>}
        </div>
      )}
      {result.data?.partial && <small>Resultados parciais</small>}
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Trigger asChild>
          <Button type="button" variant="ghost">
            Ver todas ({items.length})
          </Button>
        </Dialog.Trigger>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.panel}>
          <Dialog.Title>Listas de @{handle}</Dialog.Title>
          <Dialog.Description>
            {result.data?.partial ? "Resultados parciais" : "Associações retornadas pelo X"}
          </Dialog.Description>
          <input
            className={styles.input}
            aria-label="Filtrar listas"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Buscar lista"
          />
          <ul className={styles.list}>
            {visible.map((item) => (
              <li key={item.id} className={styles.item}>
                <a href={"/i/lists/" + item.id}>{item.name}</a>
              </li>
            ))}
          </ul>
          <Dialog.Close asChild>
            <Button type="button">Fechar</Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Root>
      <a className={styles.muted} href={"/" + handle + "/lists/memberships"}>
        Ver todas no X
      </a>
    </section>
  );
}
