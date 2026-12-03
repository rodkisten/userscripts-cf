import type { JournalStorage } from "@/userscripts/x2/lists/journal.js";

const HOUR = 3600000;
const DAY = 24 * HOUR;
export const MAX_WRITES_HOUR = 10;
export const MAX_WRITES_DAY = 40;

export function retryDeadline(headers: Headers, now = Date.now()): number {
  const retry = headers.get("retry-after");
  const reset = Number(headers.get("x-rate-limit-reset")) * 1000;
  const delay = retry === null ? 0 : /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry);
  return Math.max(now + 60000, Number.isFinite(delay) ? delay : 0, Number.isFinite(reset) ? reset : 0);
}

export class NativeRateLimitError extends Error {
  constructor(readonly until: number) {
    super(
      "Limite do X atingido. Aguarde até " +
        new Date(until).toLocaleString() +
        " e confira a operação antes de repetir.",
    );
  }
}

export function createWriteBudget(storage: JournalStorage, account: string | null) {
  const key = "x2.writes.v1." + account;
  async function read() {
    if (!account) {
      throw new Error("Conta não identificada.");
    }
    const raw = (await storage.get(key, {})) as { attempts?: unknown; until?: unknown } | null;
    const now = Date.now();
    const attempts = Array.isArray(raw?.attempts)
      ? raw.attempts
          .filter(
            (value): value is number =>
              typeof value === "number" && Number.isFinite(value) && value > now - DAY && value <= now,
          )
          .sort((a, b) => a - b)
      : [];
    const until = typeof raw?.until === "number" && Number.isFinite(raw.until) ? raw.until : 0;
    return { attempts, until };
  }
  return {
    async status(now = Date.now()) {
      const ledger = await read();
      const hourly = ledger.attempts.filter((value) => value > now - HOUR);
      const daily = ledger.attempts.filter((value) => value > now - DAY);
      const hourlyUntil =
        hourly.length >= MAX_WRITES_HOUR ? hourly[hourly.length - MAX_WRITES_HOUR] + HOUR : 0;
      const dailyUntil = daily.length >= MAX_WRITES_DAY ? daily[daily.length - MAX_WRITES_DAY] + DAY : 0;
      return {
        hour: hourly.length,
        day: daily.length,
        hourLimit: MAX_WRITES_HOUR,
        dayLimit: MAX_WRITES_DAY,
        hourReset: hourlyUntil,
        dayReset: dailyUntil,
        cooldownUntil: ledger.until > now ? ledger.until : 0,
        availableAt: Math.max(hourlyUntil, dailyUntil, ledger.until > now ? ledger.until : 0),
      };
    },
    async reserve() {
      const ledger = await read();
      const now = Date.now();
      const hourly = ledger.attempts.filter((value) => value > now - HOUR);
      const until = Math.max(
        ledger.until,
        hourly.length >= MAX_WRITES_HOUR ? hourly[hourly.length - MAX_WRITES_HOUR] + HOUR : 0,
        ledger.attempts.length >= MAX_WRITES_DAY
          ? ledger.attempts[ledger.attempts.length - MAX_WRITES_DAY] + DAY
          : 0,
      );
      if (until > now) {
        throw new NativeRateLimitError(until);
      }
      await storage.set(key, { attempts: [...ledger.attempts, now], until: ledger.until });
    },
    async block(error: unknown) {
      if (error instanceof NativeRateLimitError) {
        const ledger = await read();
        await storage.set(key, { ...ledger, until: Math.max(ledger.until, error.until) });
      }
    },
  };
}

export type WriteBudget = ReturnType<typeof createWriteBudget>;
