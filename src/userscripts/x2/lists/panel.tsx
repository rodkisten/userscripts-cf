import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRuntime } from "@/core/runtime-context-react.js";
import type { QueryObserver } from "@tanstack/query-core";
import { useX2Query } from "@/userscripts/x2/shared/query/react.js";
import type { X2Queries } from "@/userscripts/x2/shared/query/client.js";
import type { X2List } from "@/userscripts/x2/lists/store.js";
import { type ListJournal, type JournalEntry } from "@/userscripts/x2/lists/journal.js";
import { ListPlus, X, ExternalLink, CheckCircle2 } from "lucide-react";
import type { X2State } from "@/userscripts/x2/lists/store.js";
import type { X2Http } from "@/userscripts/x2/lists/api.js";
import { readProfileMemberships } from "@/userscripts/x2/shared/api/operations/list-memberships.js";
import type { WriteBudget } from "@/userscripts/x2/shared/mutations/rate-limit.js";
import { socialWrite, type SocialAction } from "@/userscripts/x2/shared/api/operations/social-write.js";
import { guardedMutation, withMutationLease } from "@/userscripts/x2/shared/mutations/engine.js";
import { listScore } from "@/userscripts/x2/lists/preferences.js";
import { ListBrowser } from "@/userscripts/x2/lists/browser.js";
import { RateLimitPanel } from "@/userscripts/x2/lists/rate-limit-panel.js";
import type { createListPreferences, ListPreferences } from "@/userscripts/x2/lists/preferences.js";
import type { createOperationQueries } from "@/userscripts/x2/shared/query/operations.js";
import { HANDLE, searchHref } from "@/userscripts/x2/lists/api.js";
import { runListQueue } from "@/userscripts/x2/lists/queue.js";
import styles from "@/userscripts/x2/lists/styles.module.css";
import { Button, Input } from "@/userscripts/x2/lists/primitives.js";

interface Props {
  state: X2State;
  http: X2Http;
  bootstrapHttp: X2Http;
  budget: WriteBudget;
  journal: ListJournal;
  signal: AbortSignal;
  listsObserver: QueryObserver<X2List[]>;
  queries: X2Queries;
  operations: ReturnType<typeof createOperationQueries>;
  preferences: ReturnType<typeof createListPreferences>;
  fallbackLists(): X2List[];
  subscribeFallback(listener: () => void): () => void;
  getFallbackSnapshot(): number;
  onNativeLists(): void;
  onRefresh(): Promise<void>;
}

export function X2Panel({
  state,
  http,
  bootstrapHttp,
  budget,
  journal,
  signal,
  listsObserver,
  queries,
  operations,
  preferences,
  fallbackLists,
  subscribeFallback,
  getFallbackSnapshot,
  onNativeLists,
  onRefresh,
}: Props) {
  // RuntimeProvider owns subscription and disposal. No X2-specific store subscriber bridge.
  useRuntime("x2");
  const current = state.get();
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (current.open && !dialog.open) {
      try {
        dialog.show();
      } catch (error) {
        state.patch({ open: false, error: "Falha ao abrir o painel: " + String(error) });
      }
    } else if (!current.open && dialog.open) {
      dialog.close();
    }
  }, [current.open, state]);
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
  const [budgetRevision, setBudgetRevision] = useState(0);
  const [budgetExpanded, setBudgetExpanded] = useState(false);
  const [followAfterAdd, setFollowAfterAdd] = useState(false);
  const [disableRepostsAfterAdd, setDisableRepostsAfterAdd] = useState(false);
  const [paused, setPaused] = useState(false);
  const pauseRef = useRef(false);
  const resumeRef = useRef<(() => void) | null>(null);
  function togglePause(value: boolean) {
    pauseRef.current = value;
    setPaused(value);
    if (!value) {
      resumeRef.current?.();
    }
  }

  async function waitUntilReady(batchSignal: AbortSignal) {
    batchSignal.throwIfAborted();
    if (!pauseRef.current) {
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        batchSignal.removeEventListener("abort", abort);
        resumeRef.current = null;
      };
      const abort = () => {
        cleanup();
        reject(batchSignal.reason);
      };
      resumeRef.current = () => {
        cleanup();
        resolve();
      };
      batchSignal.addEventListener("abort", abort, { once: true });
    });
  }
  const controller = useRef<AbortController | null>(null);
  const [history, setHistory] = useState<JournalEntry[]>([]);
  const [journalError, setJournalError] = useState("");
  const [journalReady, setJournalReady] = useState(false);
  const journalLoading = useRef<Promise<void> | null>(null);
  const readJournal = () => setHistory(journal.entries().slice().reverse());
  useEffect(() => {
    if (!current.open || journalLoading.current) {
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
  }, [journal, signal, current.open]);

  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const [prefs, setPrefs] = useState<ListPreferences>({});
  const [prefsReady, setPrefsReady] = useState(false);
  const prefsRef = useRef<ListPreferences>({});
  const preferenceWrites = useRef(Promise.resolve());

  useEffect(() => {
    if (!current.open || prefsReady) return;
    let active = true;
    void preferencesRef.current
      .load()
      .then((value) => {
        if (active && !signal.aborted) {
          prefsRef.current = value;
          setPrefs(value);
          setPrefsReady(true);
        }
      })
      .catch((error: unknown) => {
        if (active && !signal.aborted) {
          state.patch({ error: String(error) });
        }
      });
    return () => {
      active = false;
    };
  }, [signal, state, current.open, prefsReady]);

  function recordListUse(id: string, preset?: { media: typeof media; reposts: boolean }) {
    if (!prefsReady || signal.aborted) {
      return;
    }

    const current = prefsRef.current[id] ?? { uses: 0 };
    const next = {
      ...prefsRef.current,
      [id]: {
        ...current,
        uses: current.uses + (preset ? 0 : 1),
        ...(preset ? { preset } : { lastUsed: Date.now() }),
      },
    };
    prefsRef.current = next;
    setPrefs(next);
    preferenceWrites.current = preferenceWrites.current
      .then(async () => {
        queries.account.assert();
        await preferences.save(next);
      })
      .catch((error: unknown) => {
        if (!signal.aborted) {
          state.patch({ error: String(error) });
        }
      });
  }

  const [memberList, setMemberList] = useState("");
  const [mode, setMode] = useState<"members" | "timeline">("members");
  const handle = (current.activeUser || manualHandle).replace(/^@/, "").trim();
  const membershipObserver = useMemo(
    () =>
      queries.observe("ListMemberships", { handle: handle.toLowerCase() }, (requestSignal) =>
        readProfileMemberships(http, bootstrapHttp, handle, requestSignal),
      ),
    [queries, http, bootstrapHttp, handle],
  );
  const subscribeMembership = useMemo(
    () => (notify: () => void) =>
      current.open && HANDLE.test(handle) ? membershipObserver.subscribe(notify) : () => {},
    [membershipObserver, current.open, handle],
  );
  const membershipResult = useSyncExternalStore(
    subscribeMembership,
    () => membershipObserver.getCurrentResult(),
    () => membershipObserver.getCurrentResult(),
  );
  const membershipIds = new Set(membershipResult.data?.items.map((item) => item.id) ?? []);
  const rankTime = Date.now();
  const lists = accountLists
    .filter((item) => (item.name + " " + item.id).toLowerCase().includes(filter.toLowerCase()))
    .sort(
      (a, b) =>
        listScore(prefs[b.id], rankTime) - listScore(prefs[a.id], rankTime) ||
        (prefs[b.id]?.lastUsed ?? 0) - (prefs[a.id]?.lastUsed ?? 0) ||
        a.name.localeCompare(b.name),
    );

  const [pendingAction, setPendingAction] = useState<{
    action: SocialAction;
    handle: string;
    listId: string;
    label: string;
  } | null>(null);
  async function confirmSocialAction() {
    if (!pendingAction || state.get().busy || !journalReady || pendingAction.handle !== handle) {
      return;
    }
    const task = pendingAction;
    setPendingAction(null);
    state.patch({ busy: true, error: "", message: "" });
    try {
      await withMutationLease("x2-list-mutations-v1", signal, async () => {
        queries.account.assert();
        await budget.reserve();
        const batch = await journal.begin(task.handle, [task.listId], task.action);
        const key = batch.entries[0].key;
        await journal.update(key, "inflight");
        try {
          await guardedMutation(queries.account.assert, signal, () =>
            socialWrite(http, task.action, task.handle, signal, task.listId),
          );
          await journal.update(key, "confirmed");
        } catch (error) {
          await budget.block(error);
          await journal.update(key, "uncertain", String(error));
          throw error;
        }
      });
      void queries.invalidate("ListMemberships");
      void queries.invalidate("ListMembers");
      state.patch({ message: "Solicitação concluída: " + task.label });
    } catch (error) {
      state.patch({ error: String(error) + " Confira no X antes de repetir." });
    } finally {
      setBudgetRevision((value) => value + 1);
      readJournal();
      state.patch({ busy: false });
    }
  }

  async function add(...ids: string[]) {
    if (!HANDLE.test(handle)) {
      state.patch({ error: "Informe um @handle válido.", message: "" });
      return;
    }
    ids = ids.filter((id) => !membershipIds.has(id));
    if (state.get().busy || !ids.length || !journalReady) {
      return;
    }

    togglePause(false);
    state.patch({ busy: true, error: "", message: "" });
    const batch = new AbortController();
    controller.current = batch;
    const abort = () => batch.abort();
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) {
      abort();
    }
    try {
      const completed = await runListQueue(
        http,
        handle,
        ids,
        batch.signal,
        (entry) => {
          if (signal.aborted) {
            return;
          }
          readJournal();
          if (entry.status === "confirmed") {
            void queries.invalidate("ListMembers");
            void queries.invalidate("ListMemberships");
            void queries.invalidate("account-lists");
            recordListUse(entry.id);
            setSelected((previous) => previous.filter((value) => value !== entry.id));
          }
        },
        (done, total) => setProgress(`${done}/${total} · @${handle}`),
        {
          journal,
          budget,
          assertAccount: queries.account.assert,
          waitUntilReady,
          follow: followAfterAdd,
          disableReposts: disableRepostsAfterAdd,
        },
      );
      state.patch({ message: `${completed} solicitações confirmadas pelo X para @${handle}.`, busy: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      state.patch({ error: message, busy: false });
    } finally {
      signal.removeEventListener("abort", abort);
      controller.current = null;
      if (!signal.aborted) {
        togglePause(false);
        setProgress("");
        readJournal();
        setBudgetRevision((value) => value + 1);
        state.patch({ busy: false });
      }
    }
  }
  return (
    <dialog
      ref={dialogRef}
      className={styles.panel}
      aria-labelledby="x2-title"
      aria-describedby="x2-help"
      onClose={() => state.patch({ open: false, error: "", message: "" })}
      onCancel={(event) => {
        event.preventDefault();
        state.patch({ open: false, error: "", message: "" });
      }}
      onPointerDown={(event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.target === event.currentTarget &&
          (event.clientY < bounds.top ||
            event.clientY > bounds.bottom ||
            event.clientX < bounds.left ||
            event.clientX > bounds.right)
        ) {
          state.patch({ open: false, error: "", message: "" });
        }
      }}
    >
      <div className={styles.sheetHandle} aria-hidden="true" />
      <div className={styles.head}>
        <h2 id="x2-title" className={styles.title}>
          Listas
        </h2>
        <Button
          type="button"
          variant="ghost"
          aria-label="Fechar"
          onClick={() => state.patch({ open: false, error: "", message: "" })}
        >
          <X size={18} />
        </Button>
      </div>
      <p id="x2-help" className={styles.muted}>
            {query.isPending
              ? "Carregando listas da sua conta…"
              : `${accountLists.length} listas · ${listsSource === "api" ? "API do X" : "Fallback DOM (parcial)"}`}
      </p>
          {query.error && (
            <p role="alert" className={styles.error}>
              {String(query.error)}
            </p>
          )}
          <details className={styles.budgetDisclosure} onToggle={(event) => setBudgetExpanded(event.currentTarget.open)}>
            <summary>Limites de operações e fila {current.busy ? "· " + (progress || "em andamento") : ""}</summary>
            <RateLimitPanel
              budget={budget}
              open={current.open && budgetExpanded}
              busy={current.busy}
              paused={paused}
              progress={progress}
              signal={signal}
              revision={budgetRevision}
            />
          </details>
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

          {HANDLE.test(handle) && (
            <div className={styles.actions}>
              <Button asChild variant="ghost">
                <a href={"/" + handle + "/lists/memberships"}>Listas públicas de @{handle} no X</a>
              </Button>
              <Button asChild variant="ghost">
                <a href={"/" + handle}>Abrir perfil</a>
              </Button>
            </div>
          )}
          {HANDLE.test(handle) && (
            <div className={styles.actions}>
              <Button
                type="button"
                disabled={current.busy}
                onClick={() =>
                  setPendingAction({ action: "follow", handle, listId: "", label: "Seguir @" + handle })
                }
              >
                Seguir usuário
              </Button>
              <Button
                type="button"
                disabled={current.busy}
                onClick={() =>
                  setPendingAction({
                    action: "disableReposts",
                    handle,
                    listId: "",
                    label: "Desativar reposts de @" + handle,
                  })
                }
              >
                Desativar reposts
              </Button>
            </div>
          )}
          {pendingAction && pendingAction.handle === handle && (
            <div role="group" aria-label="Confirmar alteração" className={styles.item}>
              <strong>{pendingAction.label}?</strong>
              <div className={styles.actions}>
                <Button type="button" disabled={current.busy} onClick={() => void confirmSocialAction()}>
                  Confirmar
                </Button>
                <Button type="button" onClick={() => setPendingAction(null)}>
                  Cancelar
                </Button>
              </div>
            </div>
          )}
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
          <fieldset disabled={current.busy}>
            <legend>Após adicionar às listas</legend>
            <label>
              <input
                type="checkbox"
                checked={followAfterAdd}
                onChange={(event) => setFollowAfterAdd(event.target.checked)}
              />{" "}
              Seguir @{handle || "usuário"}
            </label>
            <label>
              <input
                type="checkbox"
                checked={disableRepostsAfterAdd}
                onChange={(event) => setDisableRepostsAfterAdd(event.target.checked)}
              />{" "}
              Desativar reposts
            </label>
          </fieldset>
          {progress && <p role="status">{progress}</p>}
          {current.busy && (
            <div className={styles.actions}>
              <Button type="button" onClick={() => togglePause(!paused)}>
                {paused ? "Retomar fila" : "Pausar após operação atual"}
              </Button>
              <Button type="button" variant="ghost" onClick={() => controller.current?.abort()}>
                Cancelar fila
              </Button>
            </div>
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
                      @{entry.handle} · {entry.action ?? "add"} {entry.listId} ·{" "}
                      {entry.status === "confirmed"
                        ? "Confirmada"
                        : entry.status === "cancelled"
                          ? "Cancelada"
                          : "Verificar no X"}
                    </span>
                    {entry.status !== "confirmed" && entry.listId && (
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
                    disabled={current.busy || membershipIds.has(item.id)}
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
                  <small className={styles.muted}>
                    {membershipIds.has(item.id) ? "Já pertence" : "#" + item.id}
                  </small>
                </div>
                <div className={styles.actions}>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setMode("members");
                      setMemberList(item.id);
                      recordListUse(item.id);
                    }}
                  >
                    Membros
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      setMode("timeline");
                      setMemberList(item.id);
                      recordListUse(item.id);
                      const preset = prefs[item.id]?.preset;
                      if (preset) {
                        setMedia(preset.media);
                        setReposts(preset.reposts);
                      }
                    }}
                  >
                    Timeline integrada
                  </Button>
                  <Button asChild>
                    <a href={searchHref(item.id, media, reposts)}>
                      <ExternalLink size={13} /> Ver timeline
                    </a>
                  </Button>
                  <Button
                    variant="default"
                    type="button"
                    disabled={
                      current.busy || !journalReady || !HANDLE.test(handle) || membershipIds.has(item.id)
                    }
                    onClick={() => void add(item.id)}
                  >
                    <ListPlus size={14} /> {current.busy ? "Enviando…" : "Adicionar usuário"}
                  </Button>
                  {membershipIds.has(item.id) && (
                    <Button
                      type="button"
                      disabled={current.busy}
                      onClick={() =>
                        setPendingAction({
                          action: "remove",
                          handle,
                          listId: item.id,
                          label: "Remover @" + handle + " de " + item.name,
                        })
                      }
                    >
                      Remover usuário
                    </Button>
                  )}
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
            <Button
              type="button"
              variant="ghost"
              disabled={!prefsReady}
              onClick={() => recordListUse(memberList, { media, reposts })}
            >
              Salvar filtros desta lista
            </Button>
          )}
          {memberList && (
            <ListBrowser
              key={memberList + mode}
              api={operations}
              listId={memberList}
              mode={mode}
              media={media}
              reposts={reposts}
            />
          )}
    </dialog>
  );
}
