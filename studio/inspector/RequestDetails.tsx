import * as Tabs from "@radix-ui/react-tabs";
import { ObjectInspector } from "../../src/runtime/react-ui/uai/object-inspector";

type RequestRecord = {
  method?: string;
  url?: string;
  status?: number;
  ms?: number;
  time?: string;
  requestBody?: unknown;
  responseBody?: unknown;
  requestContentType?: string;
  responseContentType?: string;
  requestHeaders?: Record<string, string>;
  responseHeaders?: Record<string, string>;
  requestTruncated?: boolean;
  truncated?: boolean;
  error?: unknown;
};

function Body({ value, truncated }: { value: unknown; truncated?: boolean }) {
  if (value === undefined || value === null || value === "") {
    return <p className="request-empty">Nenhum conteúdo capturado.</p>;
  }
  let parsed = value;
  if (typeof value === "string") {
    try { parsed = JSON.parse(value); } catch { /* Preserve non-JSON text. */ }
  }
  return (
    <>
      {truncated && <p className="request-warning">Conteúdo truncado na captura.</p>}
      {typeof parsed === "string" ? <pre className="request-body">{parsed}</pre> : <ObjectInspector data={parsed} options={{ expandDepth: 1 }}/>}
    </>
  );
}

export function RequestDetails({ entry }: { entry: RequestRecord }) {
  return (
    <Tabs.Root defaultValue="general" className="request-details">
      <Tabs.List className="request-tabs" aria-label="Detalhes da requisição">
        <Tabs.Trigger value="general">General</Tabs.Trigger>
        <Tabs.Trigger value="headers">Headers</Tabs.Trigger>
        <Tabs.Trigger value="payload">Payload</Tabs.Trigger>
        <Tabs.Trigger value="response">Response</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="general">
        <dl className="request-fields">
          {Object.entries({ URL: entry.url, Method: entry.method, Status: entry.status, Duration: entry.ms == null ? undefined : entry.ms + " ms", Time: entry.time }).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value ?? "—"}</dd></div>)}
        </dl>
        {entry.error != null && <ObjectInspector data={entry.error} options={{ expandDepth: 1 }}/>}
      </Tabs.Content>
      <Tabs.Content value="headers">
        <strong>Request Headers</strong>
        <dl className="request-fields">{Object.entries(entry.requestHeaders ?? {}).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
        {!Object.keys(entry.requestHeaders ?? {}).length && <p className="request-empty">Nenhum request header disponível.</p>}
        <strong>Response Headers</strong>
        <dl className="request-fields">{Object.entries(entry.responseHeaders ?? {}).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
        {!Object.keys(entry.responseHeaders ?? {}).length && <p className="request-empty">Nenhum response header disponível.</p>}
      </Tabs.Content>
      <Tabs.Content value="payload"><Body value={entry.requestBody} truncated={entry.requestTruncated}/></Tabs.Content>
      <Tabs.Content value="response"><Body value={entry.responseBody} truncated={entry.truncated}/></Tabs.Content>
    </Tabs.Root>
  );
}
