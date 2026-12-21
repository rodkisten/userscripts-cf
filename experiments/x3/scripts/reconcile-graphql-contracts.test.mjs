import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileContracts, renderContracts } from './reconcile-graphql-contracts.mjs';

const catalog =
  'export const GRAPHQL_OPERATIONS = {\n  HomeTimeline: { enabled: false },\n} as const;';
const at = Date.parse('2026-12-21T15:00:00Z');
const response = {
  type: 'object',
  fields: {
    data: {
      type: 'object',
      fields: {
        result: { type: 'string' },
      },
      truncated: false,
    },
  },
  truncated: false,
};
const input = (id = 'QueryId123', schema = response) => ({
  entries: [
    {
      observations: 3,
      lastSeen: at,
      contract: {
        operation: 'HomeTimeline',
        queryId: id,
        method: 'POST',
        endpoint: `https://api.x.com/graphql/${id}/HomeTimeline`,
        variables: ['count'],
        features: ['feature_enabled'],
        responseSchema: schema,
      },
    },
  ],
});

test('initial trusted observation creates baseline without release', () => {
  const r = reconcileContracts({}, input(), catalog, at);
  assert.equal(r.baseline, 1);
  assert.equal(r.changed, 0);
  assert.equal(r.contracts['POST:HomeTimeline'].queryId, 'QueryId123');
});

test('new query ID triggers drift, and repeated observations are idempotent', () => {
  const first = reconcileContracts({}, input(), catalog, at).contracts;
  const second = reconcileContracts(
    first,
    {
      entries: input('QueryId456').entries.map((entry) => ({
        ...entry,
        lastSeen: at + 1000,
      })),
    },
    catalog,
    at + 1000,
  );
  assert.equal(second.changed, 1);
  assert.equal(second.contracts['POST:HomeTimeline'].queryId, 'QueryId456');
  assert.equal(
    reconcileContracts(second.contracts, input('QueryId456'), catalog, at + 1000).changed,
    0,
  );
});

test('blocks an incompletely captured schema mismatch', () => {
  const old = reconcileContracts({}, input(), catalog, at).contracts;
  const partial = {
    type: 'object',
    fields: { data: { type: 'object', fields: {}, truncated: true } },
    truncated: false,
  };
  const next = input('QueryId456', partial);
  next.entries[0].lastSeen = at + 1;
  const r = reconcileContracts(old, next, catalog, at + 1);
  assert.equal(r.blocked, 1);
  assert.equal(r.changed, 0);
});

test('complete field type drift updates definitions', () => {
  const old = reconcileContracts({}, input(), catalog, at).contracts;
  const next = input('QueryId123', {
    type: 'object',
    fields: {
      data: {
        type: 'object',
        fields: { result: { type: 'number' } },
        truncated: false,
      },
    },
    truncated: false,
  });
  next.entries[0].lastSeen = at + 1;
  const r = reconcileContracts(old, next, catalog, at + 1);
  assert.equal(r.changed, 1);
  assert.equal(
    r.contracts['POST:HomeTimeline'].responseSchema.fields.data.fields.result.type,
    'number',
  );
});

test('rejects unlisted operations, stale and unsafe payloads', () => {
  const unknown = input();
  unknown.entries[0].contract.operation = 'Unknown';
  assert.equal(reconcileContracts({}, unknown, catalog, at).baseline, 0);
  assert.equal(reconcileContracts({}, input(), catalog, at + 9 * 86400000).baseline, 0);
  const unsafe = input();
  unsafe.entries[0].contract.responseSchema.fields.data.fields.privateToken = { type: 'string' };
  const result = reconcileContracts({}, unsafe, catalog, at);
  assert.doesNotMatch(renderContracts(result.contracts), /privateToken|secret/);
});
