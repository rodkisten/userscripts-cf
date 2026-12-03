import { useState, useSyncExternalStore } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ListPlus, X, ExternalLink, CheckCircle2 } from "lucide-react";
import type { X2State } from "@/userscripts/x2/lists/store.js";
import type { X2Http } from "@/userscripts/x2/lists/api.js";
import { HANDLE, postAddMember, searchHref } from "@/userscripts/x2/lists/api.js";
import styles from "@/userscripts/x2/lists/styles.module.css";
import { Button, Input } from "@/userscripts/x2/lists/primitives.js";

interface Props {
  state: X2State;
  http: X2Http;
  signal: AbortSignal;
  portal: ShadowRoot;
  onNativeLists(): void;
}

export function X2Panel({ state, http, signal, portal, onNativeLists }: Props) {
  useSyncExternalStore(state.subscribe, state.snapshot);
  const current = state.get();
  const [filter, setFilter] = useState("");
  const [media, setMedia] = useState<"all" | "video" | "media">("all");
  const [reposts, setReposts] = useState(true);
  const [manualHandle, setManualHandle] = useState("");
  const [userId, setUserId] = useState("");
  const handle = (current.activeUser || manualHandle).replace(/^@/, "").trim();
  const lists = current.lists.filter((item) =>
    (item.name + " " + item.id).toLowerCase().includes(filter.toLowerCase()),
  );

  async function add(id: string) {
    if (!HANDLE.test(handle)) {
      state.patch({ error: "Informe um @handle válido.", message: "" });
      return;
    }
    if (current.busy) {
      return;
    }

    state.patch({ busy: true, error: "", message: "" });
    try {
      await postAddMember(http, id, handle, signal, userId.trim());
      state.patch({ message: `Solicitação confirmada pelo X para @${handle}.`, busy: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      state.patch({ error: message, busy: false });
    }
  }
  return (
    <Dialog.Root open={current.open} onOpenChange={(open) => state.patch({ open, error: "", message: "" })}>
      <Dialog.Portal container={portal}>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.panel} aria-describedby="x2-help">
          <div className={styles.head}>
            <Dialog.Title className={styles.title}>Listas</Dialog.Title>
            <Dialog.Close className={styles.button} aria-label="Fechar">
              <X size={16} />
            </Dialog.Close>
          </div>
          <Dialog.Description id="x2-help" className={styles.muted}>
            {current.lists.length} listas encontradas no DOM
          </Dialog.Description>
          <div className={styles.actions}>
            <Button type="button" onClick={onNativeLists}>
              Abrir listas do X
            </Button>
            <Button type="button" variant="ghost" onClick={() => state.patch({ error: "", message: "" })}>
              Limpar status
            </Button>
          </div>
          <label className={styles.muted} htmlFor="x2-filter">
            Buscar lista
          </label>
          <Input
            id="x2-filter"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Nome ou ID"
            type="search"
          />
          <label className={styles.muted} htmlFor="x2-user">
            Usuário para adicionar
          </label>
          <Input
            id="x2-user"
            value={current.activeUser || manualHandle}
            onChange={(event) => {
              const value = event.target.value.replace(/^@/, "");
              state.patch({ activeUser: value });
              setManualHandle(value);
            }}
            placeholder="@usuario"
            autoCapitalize="none"
          />
          <label className={styles.muted} htmlFor="x2-user-id">
            User ID numérico (opcional, ativa GraphQL)
          </label>
          <Input
            id="x2-user-id"
            value={userId}
            onChange={(event) => setUserId(event.target.value)}
            placeholder="Caso conhecido"
            inputMode="numeric"
          />
          {current.error && (
            <p role="alert" className={styles.error}>
              {current.error}
            </p>
          )}
          {current.message && (
            <p role="status" className={styles.success}>
              <CheckCircle2 size={14} /> {current.message}
            </p>
          )}
          <div className={styles.actions} role="group" aria-label="Filtrar timeline">
            {(["all", "video", "media"] as const).map((value) => (
              <Button
                key={value}
                type="button"
                variant={media === value ? "default" : "ghost"}
                aria-pressed={media === value}
                onClick={() => setMedia(value)}
              >
                {{ all: "Tudo", video: "Vídeos", media: "Mídia" }[value]}
              </Button>
            ))}
            <label>
              <input
                type="checkbox"
                checked={reposts}
                onChange={(event) => setReposts(event.target.checked)}
              />{" "}
              Reposts
            </label>
          </div>
          <ul className={styles.list}>
            {lists.map((item) => (
              <li className={styles.item} key={item.id}>
                <div className={styles.itemRow}>
                  <a className={styles.listName} href={"/i/lists/" + item.id}>
                    {item.name}
                  </a>
                  <small className={styles.muted}>#{item.id}</small>
                </div>
                <div className={styles.actions}>
                  <Button asChild>
                    <a href={searchHref(item.id, media, reposts)}>
                      <ExternalLink size={13} /> Ver timeline
                    </a>
                  </Button>
                  <Button
                    variant="default"
                    type="button"
                    disabled={current.busy || !HANDLE.test(handle)}
                    onClick={() => void add(item.id)}
                  >
                    <ListPlus size={14} /> {current.busy ? "Enviando…" : "Adicionar usuário"}
                  </Button>
                </div>
              </li>
            ))}
            {!lists.length && (
              <li className={styles.muted}>
                Abra a página de listas do X. O X2 registra as listas visíveis automaticamente.
              </li>
            )}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
