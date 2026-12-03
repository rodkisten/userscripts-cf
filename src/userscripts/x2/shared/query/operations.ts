import { operations } from "@/userscripts/x2/shared/api/operations/index.js";
import { queryX, type XQueryOperation } from "@/userscripts/x2/shared/api/client.js";
import { getX2Bootstrap } from "@/userscripts/x2/shared/api/bootstrap.js";
import { extractEntries, findCursor } from "@/userscripts/x2/shared/api/pagination.js";
import { normalizeEntries } from "@/userscripts/x2/shared/api/normalize.js";
import type { X2Http, XEntity, XOperation } from "@/userscripts/x2/shared/api/types.js";
import type { X2Queries } from "@/userscripts/x2/shared/query/client.js";

type Name = keyof typeof operations;
type Input<N extends Name> = Parameters<(typeof operations)[N]["variables"]>[0];

export function createOperationQueries(queries: X2Queries, http: X2Http, bootstrapHttp: X2Http) {
  async function request<N extends Name>(
    name: N,
    input: Input<N>,
    cursor: string | null,
    signal: AbortSignal,
  ) {
    const operation = operations[name] as XOperation<Input<N>>;
    const { ids } = await getX2Bootstrap(bootstrapHttp, signal);
    const variables = operation.variables(input);
    if (cursor) {
      variables.cursor = cursor;
    }
    return queryX(http, name as XQueryOperation, variables, signal, {
      operationId: ids[name],
      features: { ...operation.features },
      fieldToggles: { ...operation.fieldToggles },
    });
  }
  return {
    observe<N extends Name>(name: N, input: Input<N>) {
      return queries.observe(name, { input }, (signal) => request(name, input, null, signal));
    },
    infinite<N extends Name>(name: N, input: Input<N>, kind: XEntity["kind"]) {
      return queries.infinite(name, { input, kind }, async (cursor, signal) => {
        const raw = await request(name, input, cursor, signal);
        return { items: normalizeEntries(extractEntries(raw), kind), cursor: findCursor(raw) };
      });
    },
  };
}
