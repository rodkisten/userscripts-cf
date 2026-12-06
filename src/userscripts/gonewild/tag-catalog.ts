import { normalize } from "./domain.ts";

export interface DiscoveredTag {
  id: string;
  label: string;
  favorite: boolean;
  excluded: boolean;
  count: number;
  firstSeenAt: number;
  lastSeenAt: number;
}

interface Storage {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<unknown>;
}

const KEY = "gonewild:tag-catalog:v1";
const MAX_TAGS = 5000;

export function createTagCatalog(storage: Storage) {
  const entries = new Map<string, DiscoveredTag>();
  const listeners = new Set<() => void>();
  const discoveredPosts = new Set<string>();

  let revision = 0;
  let pending = Promise.resolve();

  const notify = () => {
    revision++;
    listeners.forEach((listener) => listener());
  };

  const ready = (async () => {
    try {
      const saved = await storage.get(KEY);

      if (Array.isArray(saved)) {
        for (const entry of saved) {
          if (entry && typeof entry.id === "string" && typeof entry.label === "string") {
            entries.set(entry.id, entry);
          }
        }
      }

      notify();
    } catch (error) {
      console.warn("[GoneWild] Tag catalog load failed", error);
    }
  })();

  function persist() {
    const snapshot = Array.from(entries.values());

    pending = pending
      .then(async () => {
        await storage.set(KEY, snapshot);
      })
      .catch((error) => {
        console.warn("[GoneWild] Tag catalog save failed", error);
      });
  }

  function ensure(label: string): DiscoveredTag | undefined {
    const id = normalize(label);

    if (!id || id.length > 120) {
return undefined;
}

    const existing = entries.get(id);
    if (existing) {
return existing;
}

    const now = Date.now();

    const entry: DiscoveredTag = {
      id,
      label: label.trim(),
      favorite: false,
      excluded: false,
      count: 0,
      firstSeenAt: now,
      lastSeenAt: now,
    };

    entries.set(id, entry);
    return entry;
  }

  function prune() {
    if (entries.size <= MAX_TAGS) {
return;
}

    const removable = [...entries.values()]
      .filter((entry) => !entry.favorite && !entry.excluded)
      .sort((a, b) => a.lastSeenAt - b.lastSeenAt);

    while (entries.size > MAX_TAGS && removable.length) {
      const entry = removable.shift();
      if (entry) {
entries.delete(entry.id);
}
    }
  }

  async function discover(postId: string, tags: string[]) {
    await ready;

    if (discoveredPosts.has(postId)) {
return;
}

    discoveredPosts.add(postId);

    if (discoveredPosts.size > MAX_TAGS) {
      const first = discoveredPosts.values().next().value;
      if (first !== undefined) {
discoveredPosts.delete(first);
}
    }

    const unique = new Map(tags.map((tag) => [normalize(tag), tag]));

    for (const label of unique.values()) {
      const entry = ensure(label);
      if (!entry) {
continue;
}

      entry.count++;
      entry.lastSeenAt = Date.now();
    }

    prune();
    notify();
    persist();
  }

  async function toggleFavorite(label: string) {
    await ready;

    const entry = ensure(label);
    if (!entry) {
return;
}

    entry.favorite = !entry.favorite;

    if (entry.favorite) {
entry.excluded = false;
}

    notify();
    persist();
  }

  async function toggleExcluded(label: string) {
    await ready;

    const entry = ensure(label);
    if (!entry) {
return;
}

    entry.excluded = !entry.excluded;

    if (entry.excluded) {
entry.favorite = false;
}

    notify();
    persist();
  }

  function score(query: string, label: string): number {
    const q = normalize(query);
    const value = normalize(label);

    if (!q) {
return 1;
}
    if (value === q) {
return 100;
}
    if (value.startsWith(q)) {
return 80;
}
    if (value.includes(q)) {
return 60;
}

    let cursor = 0;

    for (const char of value) {
      if (char === q[cursor]) {
cursor++;
}
      if (cursor === q.length) {
return 20;
}
    }

    return 0;
  }

  function search(query = "", limit = 12) {
    return [...entries.values()]
      .filter((entry) => !entry.excluded)
      .map((entry) => ({
        entry,
        score: score(query, entry.label),
      }))
      .filter((item) => item.score > 0)
      .sort(
        (a, b) =>
          Number(b.entry.favorite) - Number(a.entry.favorite) ||
          b.score - a.score ||
          b.entry.count - a.entry.count ||
          a.entry.label.localeCompare(b.entry.label),
      )
      .slice(0, limit)
      .map((item) => item.entry);
  }

  return {
    ready,
    discover,
    search,
    toggleFavorite,
    toggleExcluded,

    get(label: string) {
      return entries.get(normalize(label));
    },

    all() {
      return [...entries.values()];
    },

    getSnapshot: () => revision,

    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    flush: () => pending,
  };
}

export type TagCatalog = ReturnType<typeof createTagCatalog>;
