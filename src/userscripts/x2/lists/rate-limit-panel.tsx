import { useEffect, useState } from "react";
import type { WriteBudget } from "@/userscripts/x2/shared/mutations/rate-limit.js";
import styles from "@/userscripts/x2/lists/styles.module.css";
import { Button } from "@/userscripts/x2/lists/primitives.js";

type BudgetStatus = Awaited<ReturnType<WriteBudget["status"]>>;

export function RateLimitPanel({
  budget,
  open,
  busy,
  paused,
  progress,
  signal,
  revision,
}: {
  budget: WriteBudget;
  open: boolean;
  busy: boolean;
  paused: boolean;
  progress: string;
  signal: AbortSignal;
  revision: number;
}) {
  const [status, setStatus] = useState<BudgetStatus | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!open || signal.aborted) {
      return;
    }
    let active = true;
    void budget
      .status()
      .then((value) => {
        if (active && !signal.aborted) {
          setStatus(value);
          setError("");
        }
      })
      .catch((reason: unknown) => {
        if (active && !signal.aborted) {
          setError(String(reason));
          setStatus(null);
        }
      });
    return () => {
      active = false;
    };
  }, [budget, open, signal, revision, refresh]);
  const now = Date.now();
  const blocked = Boolean(status && status.availableAt > now);
  const formatTime = (time: number) =>
    new Date(time).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  return (
    <section className={styles.budgetPanel} aria-label="Limites de operações do X">
      <div className={styles.itemRow}>
        <strong>Limites de operações</strong>
        <Button
          type="button"
          variant="ghost"
          onClick={() => setRefresh((value) => value + 1)}
          disabled={!open}
        >
          Atualizar
        </Button>
      </div>
      {!status && !error && (
        <p role="status" className={styles.muted}>
          Consultando reservas locais…
        </p>
      )}
      {error && (
        <p role="alert" className={styles.error}>
          Limites indisponíveis: {error}. Verifique antes de escrever.
        </p>
      )}
      {status && (
        <>
          <div className={styles.budgetStats}>
            <div>
              <div className={styles.itemRow}>
                <span>Última hora</span>
                <strong>
                  {status.hour} / {status.hourLimit}
                </strong>
              </div>
              <progress aria-label="Reservas na última hora" max={status.hourLimit} value={status.hour} />
            </div>
            <div>
              <div className={styles.itemRow}>
                <span>Últimas 24 horas</span>
                <strong>
                  {status.day} / {status.dayLimit}
                </strong>
              </div>
              <progress aria-label="Reservas nas últimas 24 horas" max={status.dayLimit} value={status.day} />
            </div>
          </div>
          <p className={styles.muted} role="status">
            {status.cooldownUntil > now
              ? "Cooldown da API do X até " + formatTime(status.cooldownUntil)
              : blocked
                ? "Próxima operação disponível em " + formatTime(status.availableAt)
                : "Reservas disponíveis: " +
                  Math.min(status.hourLimit - status.hour, status.dayLimit - status.day)}
          </p>
          {status.hourReset > now && (
            <p className={styles.muted}>Janela horária libera em {formatTime(status.hourReset)}.</p>
          )}
          {status.dayReset > now && (
            <p className={styles.muted}>Janela diária libera em {formatTime(status.dayReset)}.</p>
          )}
        </>
      )}
      <p className={styles.budgetState} role="status">
        {busy
          ? paused
            ? "Fila pausada"
            : "Fila em execução"
          : blocked
            ? "Escritas temporariamente bloqueadas"
            : "Fila parada"}
        {progress ? " · " + progress : ""}
      </p>
      <small className={styles.muted}>
        Contabiliza tentativas locais por conta. Não representa a cota oficial do X.
      </small>
    </section>
  );
}
