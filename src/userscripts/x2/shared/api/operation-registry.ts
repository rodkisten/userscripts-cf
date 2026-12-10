import { describeOperation, type ObservedOperation } from "./observed-operation.js";

type Input = Parameters<typeof describeOperation>[0];

/** Bounded, local metadata registry. Failed requests remain inspectable but are not preferred contracts. */
export function createOperationRegistry(origin: string, limit = 100) {
  const history: ObservedOperation[] = [];
  const successful = new Map<string, ObservedOperation>();
  return {
    record(event: Input) {
      const operation = describeOperation(event, origin);
      if (!operation) return;
      history.push(operation);
      if (history.length > limit) history.shift();
      if (operation.status !== undefined && operation.status >= 200 && operation.status < 300) {
        successful.delete(operation.name);
        successful.set(operation.name, operation);
        if (successful.size > limit) {
          const oldest = successful.keys().next().value;
          if (oldest !== undefined) successful.delete(oldest);
        }
      }
    },
    snapshot() { return history.map(item => ({ ...item, variableNames: [...item.variableNames], featureNames: [...item.featureNames] })); },
    lookup(name: string) {
      const item = successful.get(name);
      return item ? { ...item, variableNames: [...item.variableNames], featureNames: [...item.featureNames] } : undefined;
    },
    clear() { history.length = 0; successful.clear(); },
  };
}
