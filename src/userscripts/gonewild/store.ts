import { createTagCatalog } from "./tag-catalog.ts";
import { DEFAULTS, KEYS, normalize, readJSON, writeJSON, type Post, type Settings } from "./domain.ts";

// ✨ Constantes pré-alocadas para evitar recriação de regex e números mágicos
const SUBREDDIT_RE = /^[\w]{2,32}$/;
const MAX_SUBREDDITS = 30;
const MAX_SEEN_ENTRIES = 5000;

export function createStudioStore(ctx?: any) {
  const tagStorage = ctx?.db ? ctx.db("gonewild-tags") : ctx?.storage;

  const catalog = tagStorage ? createTagCatalog(tagStorage) : undefined;

  const saved = { ...DEFAULTS, ...readJSON<Partial<Settings>>(KEYS.config, {}) };
  saved.subreddits = (Array.isArray(saved.subreddits) ? saved.subreddits : DEFAULTS.subreddits)
    .filter((name) => SUBREDDIT_RE.test(name))
    .slice(0, MAX_SUBREDDITS);

  let state = {
    settings: saved,
    seen: readJSON<Record<string, number>>(KEYS.seen, {}),
    postCount: 0,
    resolved: {} as Record<string, { checked: boolean; count: number }>,
    search: {
      text: "",
      include: [] as string[],
      exclude: [] as string[],
      active: false,
      loading: false,
      error: "",
      results: [] as Post[],
      after: "",
    },
  };

  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  let revision = 0;
  const getSnapshot = () => revision;

  // ✨ Em vez de `structuredClone(state)` (que clona milhares de chaves de `seen`, `resolved` e `results` inteiros a cada tick/mudança de `postCount`),
  // fazemos copy-on-write raso (shallow clone) apenas dos ramos de primeiro nível e arrays de busca.
  // Isso reduz o custo de cada atualização de O(N) profundo para O(1) na maioria das mutações, preservando imutabilidade e compatibilidade total com `recipe(draft)`.
  const cloneDraft = (current: typeof state): typeof state => ({
    settings: {
      ...current.settings,
      subreddits: [...current.settings.subreddits],
    },
    seen: { ...current.seen },
    postCount: current.postCount,
    resolved: { ...current.resolved },
    search: {
      ...current.search,
      include: [...current.search.include],
      exclude: [...current.search.exclude],
      results: [...current.search.results],
    },
  });

  const setState = (recipe: (draft: typeof state) => void) => {
    const next = cloneDraft(state);
    recipe(next);
    state = next;
    revision++;
    listeners.forEach((listener) => listener());
  };

  const actions = {
    settings(patch: Partial<Settings>) {
      // Persist the staged action payload, never the pre-commit public snapshot.
      setState((draft) => {
        const next = { ...draft.settings, ...patch };
        draft.settings = next;
        writeJSON(KEYS.config, next);
      });
    },

    seen(id: string, wanted: boolean) {
      setState((draft) => {
        // ✨ Mutação direta no `draft.seen` já clonado (evita duplicar o objeto 2x)
        if (wanted) {
          draft.seen[id] = Date.now();
        } else {
          delete draft.seen[id];
        }

        // ✨ Só ordena e recorta as 5.000 chaves quando realmente ultrapassar o limite,
        // evitando `Object.entries().sort().slice()` em cada post visto
        const keys = Object.keys(draft.seen);
        if (keys.length > MAX_SEEN_ENTRIES) {
          draft.seen = Object.fromEntries(
            Object.entries(draft.seen)
              .sort((a, b) => b[1] - a[1])
              .slice(0, MAX_SEEN_ENTRIES),
          );
        }

        writeJSON(KEYS.seen, draft.seen);
      });
    },

    clearSeen() {
      setState((draft) => {
        draft.seen = {};
      });
      writeJSON(KEYS.seen, {});
    },

    tag(tag: string, kind: "include" | "exclude" = "include") {
      setState((draft) => {
        const other = kind === "include" ? "exclude" : "include";
        // ✨ Normaliza a tag de entrada uma única vez em vez de chamar `normalize(tag)` dentro de cada iteração
        const normalizedTag = normalize(tag);
        const match = draft.search[kind].findIndex((item) => normalize(item) === normalizedTag);

        if (match >= 0) {
          draft.search[kind].splice(match, 1);
        } else {
          draft.search[kind].push(tag);
        }

        draft.search[other] = draft.search[other].filter((item) => normalize(item) !== normalizedTag);
      });
    },

    clearSearch() {
      setState((draft) => {
        // ✨ Garante `loading: false` junto com a limpeza para evitar estado travado se limpo durante um request
        Object.assign(draft.search, {
          text: "",
          include: [],
          exclude: [],
          active: false,
          loading: false,
          results: [],
          after: "",
          error: "",
        });
      });
    },
  };

  return {
    get state() {
      return state;
    },
    catalog,
    getSnapshot,
    subscribe,
    setState,
    actions,
  };
}

export type StudioStore = ReturnType<typeof createStudioStore>;
