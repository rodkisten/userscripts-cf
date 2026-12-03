import type { JournalStorage } from "@/userscripts/x2/lists/journal.js";
import { LIST_ID } from "@/userscripts/x2/shared/api/validators.js";

export type ListPreset = { media: "all" | "video" | "media"; reposts: boolean };
export type ListPreferences = Record<string, { preset?: ListPreset; uses: number; lastUsed?: number }>;

function validate(raw: unknown): ListPreferences {
  const result: ListPreferences = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return result;
  }

  for (const [id, input] of Object.entries(raw).slice(0, 2000)) {
    if (!LIST_ID.test(id) || !input || typeof input !== "object" || Array.isArray(input)) {
      continue;
    }

    const entry = input as Partial<ListPreferences[string]>;
    const preset = entry.preset;
    const uses =
      typeof entry.uses === "number" && Number.isSafeInteger(entry.uses) && entry.uses >= 0 ? entry.uses : 0;
    const lastUsed =
      typeof entry.lastUsed === "number" && Number.isFinite(entry.lastUsed) && entry.lastUsed > 0
        ? entry.lastUsed
        : undefined;
    result[id] = {
      uses,
      ...(lastUsed === undefined ? {} : { lastUsed }),
      ...(preset && ["all", "video", "media"].includes(preset.media) && typeof preset.reposts === "boolean"
        ? { preset: { media: preset.media, reposts: preset.reposts } }
        : {}),
    };
  }

  return result;
}

/** Recent usage outweighs older usage; 14-day half-life. */
export function listScore(entry: ListPreferences[string] | undefined, now = Date.now()): number {
  if (!entry?.lastUsed) {
    return 0;
  }
  return entry.uses * Math.pow(0.5, Math.max(0, now - entry.lastUsed) / (14 * 86400000));
}

export function createListPreferences(storage: JournalStorage, account: string | null) {
  const key = account ? "x2.lists.preferences.v1." + account : "";
  const assertAccount = () => {
    if (!key) {
      throw new Error("Conta do X não identificada; preferências não serão persistidas.");
    }
  };

  return {
    async load(): Promise<ListPreferences> {
      assertAccount();
      return validate(await storage.get(key, {}));
    },
    async save(preferences: ListPreferences) {
      assertAccount();
      await storage.set(key, validate(preferences));
    },
  };
}
