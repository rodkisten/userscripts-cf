import type { DiagnosticRecord } from "@/runtime/diagnostics.js";
import type { RuntimeDiagnosticDetail } from "@/runtime/diagnostic-events.js";

export type DiagnosticEntry = {
  id: string;
  kind: string;
  script: string;
  source: string;
  message: string;
  stack?: string;
  operation?: RuntimeDiagnosticDetail["operation"];
  selector?: string;
  url?: string;
  time: string;
  count: number;
  request?: unknown;
  response?: unknown;
  session: boolean;
};

export type DiagnosticHealthState = "ok" | "pending" | "error";

export type DiagnosticHealthItem = {
  id: "page-world" | "react" | "rodx" | "capture";
  label: string;
  state: DiagnosticHealthState;
  detail: string;
};

function identity(entry: Omit<DiagnosticEntry, "id">): string {
  return [
    entry.kind,
    entry.script,
    entry.source,
    entry.operation ?? "",
    entry.selector ?? "",
    entry.message,
    entry.stack ?? "",
  ].join("\u001f");
}

function merge(entries: Array<Omit<DiagnosticEntry, "id">>): DiagnosticEntry[] {
  const grouped = new Map<string, DiagnosticEntry>();
  for (const entry of entries) {
    const key = identity(entry);
    const previous = grouped.get(key);
    if (!previous) {
      grouped.set(key, { ...entry, id: key });
      continue;
    }

    if (entry.time > previous.time) {
      previous.time = entry.time;
      previous.url = entry.url ?? previous.url;
    }
    previous.count = Math.max(previous.count, entry.count);
    previous.request ??= entry.request;
    previous.response ??= entry.response;
    previous.session ||= entry.session;
  }
  return [...grouped.values()].sort((a, b) => b.time.localeCompare(a.time)).slice(0, 250);
}

export function buildDiagnosticEntries(
  records: readonly DiagnosticRecord[],
  live: readonly RuntimeDiagnosticDetail[],
): DiagnosticEntry[] {
  const persisted = records.map<Omit<DiagnosticEntry, "id">>((item) => ({
    kind: "error",
    script: item.script,
    source: item.source,
    message: item.message,
    stack: item.stack,
    url: item.url,
    time: item.lastSeen,
    count: item.count,
    request: item.request,
    response: item.response,
    session: false,
  }));
  const current = live.map<Omit<DiagnosticEntry, "id">>((item) => ({
    kind: item.kind,
    script: item.script,
    source: item.source,
    message:
      item.message ??
      (item.kind === "dom-miss"
        ? `${item.operation ?? "DOM"} · ${item.selector ?? item.source}`
        : item.source),
    stack: item.stack,
    operation: item.operation,
    selector: item.selector,
    url: item.url,
    time: item.time,
    count: item.count ?? 1,
    session: true,
  }));
  return merge([...current, ...persisted]);
}

function newest(
  live: readonly RuntimeDiagnosticDetail[],
  predicate: (item: RuntimeDiagnosticDetail) => boolean,
): RuntimeDiagnosticDetail | undefined {
  for (let index = live.length - 1; index >= 0; index -= 1) {
    const item = live[index];
    if (predicate(item)) return item;
  }
  return undefined;
}

function health(
  id: DiagnosticHealthItem["id"],
  label: string,
  state: DiagnosticHealthState,
  detail: string,
): DiagnosticHealthItem {
  return { id, label, state, detail };
}

export function buildDiagnosticHealth(live: readonly RuntimeDiagnosticDetail[]): DiagnosticHealthItem[] {
  const pageFailure = newest(
    live,
    (item) => item.source === "page.error" || item.source === "page.unconfirmed",
  );
  const pageReady = newest(live, (item) => item.source === "page.boot" || item.source === "page.existing");
  const pageEntered = newest(live, (item) => item.source === "page.enter" || item.source === "page.inject");

  const reactFailure = newest(
    live,
    (item) =>
      item.kind === "error" &&
      (item.source.startsWith("react.") || Boolean(item.message?.includes("React mount adapter"))),
  );
  const reactCommit = newest(live, (item) => item.source === "react.commit");
  const reactStarted = newest(
    live,
    (item) => item.source === "react.host" || item.source === "react.root" || item.source === "react.portal",
  );

  const rodxFailure = newest(
    live,
    (item) =>
      item.kind === "error" &&
      item.script === "rodx-studio" &&
      (item.source.startsWith("rodx.bootstrap") || Boolean(item.message?.includes("React mount adapter"))),
  );
  const rodxReady = newest(live, (item) => item.script === "rodx-studio" && item.source === "rodx.ready");
  const rodxSkipped = newest(
    live,
    (item) => item.script === "rodx-studio" && item.source === "module.skip",
  );
  const rodxStarted = newest(
    live,
    (item) => item.script === "rodx-studio" && item.source !== "module.skip",
  );

  const captureFailure = newest(
    live,
    (item) => item.source === "diagnostics.remote" && item.kind === "warning",
  );
  const captureSent = newest(
    live,
    (item) => item.source === "diagnostics.remote" && item.kind === "lifecycle",
  );

  return [
    pageFailure
      ? health("page-world", "Page world", "error", pageFailure.message || pageFailure.source)
      : pageReady
        ? health("page-world", "Page world", "ok", pageReady.message || "Runtime confirmado")
        : pageEntered
          ? health("page-world", "Page world", "pending", "Payload entrou; aguardando confirmação")
          : health("page-world", "Page world", "ok", "Não utilizado nesta sessão"),
    reactFailure
      ? health("react", "React", "error", reactFailure.message || reactFailure.source)
      : reactCommit
        ? health("react", "React", "ok", "Portal React commitado")
        : reactStarted
          ? health("react", "React", "pending", "Root criado; aguardando commit")
          : health("react", "React", "pending", "Sem mount nesta sessão"),
    rodxFailure
      ? health("rodx", "RodX", "error", rodxFailure.message || rodxFailure.source)
      : rodxReady
        ? health("rodx", "RodX", "ok", rodxReady.message || "Bootstrap concluído")
        : rodxSkipped
          ? health("rodx", "RodX", "pending", rodxSkipped.message || "Módulo não iniciado")
          : rodxStarted
            ? health("rodx", "RodX", "pending", "Inicialização em andamento")
            : health("rodx", "RodX", "pending", "Sem evento RodX nesta sessão"),
    captureFailure
      ? health("capture", "Capture", "error", captureFailure.message || "Falha no envio")
      : captureSent
        ? health("capture", "Capture", "ok", captureSent.message || "Diagnóstico entregue")
        : health("capture", "Capture", "pending", "Nenhum envio nesta sessão"),
  ];
}
