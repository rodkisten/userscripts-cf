import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRuntime } from "@/core/runtime-context-react.js";
import type { QueryObserver } from "@tanstack/query-core";
import { useX2Query } from "@/userscripts/x2/shared/query/react.js";
import type { X2Queries } from "@/userscripts/x2/shared/query/client.js";
import type { X2List } from "@/userscripts/x2/lists/store.js";
import { type ListJournal, type JournalEntry } from "@/userscripts/x2/lists/journal.js";
import * as Dialog from "@radix-ui/react-dialog";
import { ListPlus, X, ExternalLink, CheckCircle2 } from "lucide-react";
import type { X2State } from "@/userscripts/x2/lists/store.js";
import type { X2Http } from "@/userscripts/x2/lists/api.js";
import { HANDLE, readMembers, searchHref } from "@/userscripts/x2/lists/api.js";
import { runListQueue } from "@/userscripts/x2/lists/queue.js";
import styles from "@/userscripts/x2/lists/styles.module.css";
import { Button, Input } from "@/userscripts/x2/lists/primitives.js";

interface Props {
  state: X2State;
  http: X2Http;
  journal: ListJournal;
  signal: AbortSignal;
  portal: ShadowRoot;
  listsObserver: QueryObserver<X2List[]>;
  queries: X2Queries;
  fallbackLists(): X2List[];
  subscribeFallback(listener: () => void): () => void;
  getFallbackSnapshot(): number;
  onNativeLists(): void;
  onRefresh(): Promise<void>;
}

export function X2Panel({
  state,
  http,
  journal,
  signal,
  portal,
  listsObserver,
  queries,
  fallbackLists,
  subscribeFallback,
  getFallbackSnapshot,
  onNativeLists,
  onRefresh,
}: Props) {
  // RuntimeProvider owns subscription and disposal. No X2-specific store subscriber bridge.
  useRuntime("x2");
  const current = state.get();
  const query = useX2Query(listsObserver);
  useSyncExternalStore(subscribeFallback, getFallbackSnapshot, getFallbackSnapshot);
  const listsSource = query.isError ? "dom" : "api";
  const accountLists = query.isError ? fallbackLists() : (query.data ?? []);
  const [filter, setFilter] = useState("");
  const [media, setMedia] = useState<"all" | "video" | "media">("all");
  const [reposts, setReposts] = useState(true);
  const [manualHandle, setManualHandle] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [progress, setProgress] = useState("");
  const controller = useRef<AbortController | null>(null);
  const [history, setHistory] = useState<JournalEntry[]>([]);
  const [journalError, setJournalError] = useState("");
  const [journalReady, setJournalReady] = useState(false);
  const journalLoading = useRef<Promise<void> | null>(null);
  const readJournal = () => setHistory(journal.entries().slice().reverse());
  useEffect(() => {
    if (journalLoading.current) {
      return;
    }
    journalLoading.current = journal
      .load()
      .then(() => {
        if (!signal.aborted) {
          setJournalReady(true);
          readJournal();
        }
      })
      .catch((error: unknown) => {
        if (!signal.aborted) {
          setJournalError(String(error));
        }
      });
  }, [journal, signal]);

  const [memberList, setMemberList] = useState("");
  const [members, setMembers] = useState<{ id: string; handle?: string }[]>([]);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState("");

  async function browseMembers(id: string) {
    if (reading) return;
    setMemberList(id);
    setMembers([]);
    setReadError("");
    setReading(true);
    try {
      const result = await queries.fetch("list-members", { listId: id }, async (requestSignal) => {
        const items: { id: string; handle?: string }[] = [];
        for await (const member of readMembers(http, id, requestSignal)) {
          items.push({ id: member.id, handle: member.handle });
        }
        return items;
      });
      if (!signal.aborted) {
        setMembers(result);
      }
    } catch (error) {
      if (!signal.aborted) setReadError(String(error));
    } finally {
      if (!signal.aborted) setReading(false);
    }
  }
  const handle = (current.activeUser || manualHandle).replace(/^@/, "").trim();
  const lists = accountLists.filter((item) =>
    (item.name + " " + item.id).toLowerCase().includes(filter.toLowerCase()),
  );

  async function add(...ids: string[]) {
    if (!HANDLE.test(handle)) {
      state.patch({ error: "Informe um @handle válido.", message: "" });
      return;
    }
    if (state.get().busy || !ids.length || !journalReady) {
      return;
    }

    state.patch({ busy: true, error: "", message: "" });
    const batch = new AbortController();
    controller.current = batch;
    const abort = () => batch.abort();
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    try {
      const completed = await runListQueue(
        http,
        handle,
        ids,
        batch.signal,
        (entry) => {
          if (signal.aborted) return;
          readJournal();
          if (entry.status === "confirmed") {
            void queries.invalidate("list-members");
            void queries.invalidate("account-lists");
            setSelected((previous) => previous.filter((value) => value !== entry.id));
          }
        },
        (done, total) => setProgress(`${done}/${total} · @${handle}`),
        { journal, assertAccount: queries.account.assert },
      );
      state.patch({ message: `${completed} solicitações confirmadas pelo X para @${handle}.`, busy: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      state.patch({ error: message, busy: false });
    } finally {
      signal.removeEventListener("abort", abort);
      controller.current = null;
      if (!signal.aborted) {
        setProgress("");
        readJournal();
        state.patch({ busy: false });
      }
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
            {query.isPending
              ? "Carregando listas da sua conta…"
              : `${accountLists.length} listas · ${listsSource === "api" ? "API do X" : "Fallback DOM (parcial)"}`}
          </Dialog.Description>
          {query.error && (
            <p role="alert" className={styles.error}>
              {String(query.error)}
            </p>
          )}
          <div className={styles.actions}>
            <Button type="button" disabled={query.isFetching} onClick={() => void onRefresh()}>
              Atualizar listas
            </Button>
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
          <div className={styles.actions}>
            <Button
              type="button"
              variant="ghost"
              disabled={current.busy || !lists.length}
              onClick={() =>
                setSelected((previous) => [...new Set([...previous, ...lists.map((item) => item.id)])])
              }
            >
              Selecionar visíveis
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={current.busy || !selected.length}
              onClick={() => setSelected([])}
            >
              Limpar seleção
            </Button>
            <Button
              type="button"
              disabled={current.busy || !journalReady || !selected.length || !HANDLE.test(handle)}
              onClick={() => void add(...selected)}
            >
              Adicionar @{handle || "usuário"} a {selected.length} listas
            </Button>
          </div>
          {progress && <p role="status">{progress}</p>}
          {current.busy && (
            <Button type="button" variant="ghost" onClick={() => controller.current?.abort()}>
              Cancelar fila
            </Button>
          )}
          {journalError && (
            <p role="alert" className={styles.error}>
              Journal indisponível: {journalError}. Escritas bloqueadas.
            </p>
          )}
          {!journalReady && !journalError && <p role="status">Carregando histórico local…</p>}
          {history.length > 0 && (
            <details>
              <summary>Histórico local ({history.length})</summary>
              <p className={styles.muted}>Nenhuma operação é repetida automaticamente após recarregar.</p>
              <Button
                type="button"
                variant="ghost"
                disabled={current.busy}
                onClick={() =>
                  void journal
                    .clearResolved()
                    .then(readJournal)
                    .catch((error: unknown) => setJournalError(String(error)))
                }
              >
                Limpar confirmadas
              </Button>
              <ul className={styles.list}>
                {history.map((entry) => (
                  <li className={styles.item} key={entry.key}>
                    <span>
                      @{entry.handle} · Lista {entry.listId} ·{" "}
                      {entry.status === "confirmed"
                        ? "Confirmada"
                        : entry.status === "cancelled"
                          ? "Cancelada"
                          : "Verificar no X"}
                    </span>
                    {entry.status !== "confirmed" && (
                      <Button asChild variant="ghost">
                        <a href={"/i/lists/" + entry.listId + "/members"}>Conferir membros</a>
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <ul className={styles.list}>
            {lists.map((item) => (
              <li className={styles.item} key={item.id}>
                <div className={styles.itemRow}>
                  <input
                    type="checkbox"
                    aria-label={"Selecionar " + item.name}
                    checked={selected.includes(item.id)}
                    disabled={current.busy}
                    onChange={(event) =>
                      setSelected((previous) =>
                        event.target.checked
                          ? [...new Set([...previous, item.id])]
                          : previous.filter((id) => id !== item.id),
                      )
                    }
                  />
                  <a className={styles.listName} href={"/i/lists/" + item.id}>
                    {item.name}
                  </a>
                  <small className={styles.muted}>#{item.id}</small>
                </div>
                <div className={styles.actions}>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={reading}
                    onClick={() => void browseMembers(item.id)}
                  >
                    Membros
                  </Button>
                  <Button asChild>
                    <a href={searchHref(item.id, media, reposts)}>
                      <ExternalLink size={13} /> Ver timeline
                    </a>
                  </Button>
                  <Button
                    variant="default"
                    type="button"
                    disabled={current.busy || !journalReady || !HANDLE.test(handle)}
                    onClick={() => void add(item.id)}
                  >
                    <ListPlus size={14} /> {current.busy ? "Enviando…" : "Adicionar usuário"}
                  </Button>
                </div>
              </li>
            ))}
            {!lists.length && (
              <li className={styles.muted}>
                {query.isError
                  ? "A API falhou. Abra a página de listas do X para tentar o fallback DOM parcial."
                  : "A API do X não retornou listas para esta conta."}
              </li>
            )}
          </ul>
          {memberList && (
            <section aria-label="Membros da lista">
              <div className={styles.head}>
                <h2 className={styles.title}>Membros ({members.length})</h2>
                <Button asChild variant="ghost">
                  <a href={"/i/lists/" + memberList + "/members"}>Ver no X</a>
                </Button>
              </div>
              <p className={styles.muted}>Prévia de até 100 membros.</p>
              {reading && <p role="status">Carregando…</p>}
              {readError && (
                <p role="alert" className={styles.error}>
                  {readError}
                </p>
              )}
              {!reading && !readError && !members.length && <p>Nenhum membro retornado.</p>}
              <ul className={styles.list}>
                {members.map((member) => (
                  <li key={member.id} className={styles.item}>
                    {member.handle && HANDLE.test(member.handle) ? (
                      <a className={styles.listName} href={"/" + member.handle}>
                        @{member.handle}
                      </a>
                    ) : (
                      <span>{member.id}</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
