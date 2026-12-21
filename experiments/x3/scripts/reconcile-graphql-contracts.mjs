import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const IDENTIFIER = /^[A-Za-z_]\w{0,99}$/;
const QUERY_ID = /^[A-Za-z0-9_-]{8,64}$/;
const VALID_KEYS = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/;
const METHODS = new Set(['GET', 'POST']);
const HOSTS = new Set([
  'x.com',
  'www.x.com',
  'api.x.com',
  'twitter.com',
  'www.twitter.com',
  'api.twitter.com',
]);
const FIELD_NAMES = new Set([
  'data',
  'errors',
  'extensions',
  'result',
  'results',
  'user_result',
  'user_results',
  'user_result_by_screen_name',
  'tweet_results',
  'list_results',
  'timeline_response',
  'timeline_timeline',
  'timeline',
  'timeline_v2',
  'instructions',
  'entries',
  'entry',
  'content',
  'itemContent',
  'item',
  'items',
  'moduleItems',
  'entryId',
  'sortIndex',
  'rest_id',
  'media_results',
  'extended_entities',
  'cursor',
  'cursorType',
  'value',
  'type',
  '__typename',
  'user',
  'tweet',
  'list',
  'legacy',
  'core',
  'media',
  'entities',
  'count',
  'success',
  'status',
  'code',
  'message',
  'notification',
  'notifications',
  'badge_count',
  'badge_counts',
  'unread_count',
  'ntab_unread_count',
  'id',
  'text',
  'screen_name',
  'name',
  'views',
  'created_at',
  'full_text',
  'favorite_count',
  'retweet_count',
  'reply_count',
  'quote_count',
  'has_next_page',
  'page_info',
  'edges',
  'node',
  'displayType',
  'promotedMetadata',
]);
const SCALARS = new Set(['null', 'number', 'string', 'boolean', 'unknown']);
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function safeKeys(input) {
  if (!Array.isArray(input)) return [];
  return [...new Set(input.filter((v) => typeof v === 'string' && VALID_KEYS.test(v)))]
    .sort()
    .slice(0, 150);
}

function safeSchema(input, depth = 0, budget = { remaining: 512 }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  if (--budget.remaining < 0 || depth >= 12) return { type: 'unknown', truncated: true };
  if (SCALARS.has(input.type))
    return {
      type: input.type,
      ...(input.truncated === true ? { truncated: true } : {}),
    };
  if (input.type === 'object') {
    if (!input.fields || typeof input.fields !== 'object' || Array.isArray(input.fields))
      return null;
    const original = Object.keys(input.fields);
    const keys = original
      .filter((name) => FIELD_NAMES.has(name))
      .sort()
      .slice(0, 24);
    return {
      type: 'object',
      fields: Object.fromEntries(
        keys.map((name) => [
          name,
          safeSchema(input.fields[name], depth + 1, budget) ?? { type: 'unknown' },
        ]),
      ),
      truncated: input.truncated === true || keys.length !== original.length,
    };
  }
  if (input.type === 'array' && Array.isArray(input.items)) {
    const items = input.items
      .slice(0, 4)
      .map((item) => safeSchema(item, depth + 1, budget) ?? { type: 'unknown' });
    return {
      type: 'array',
      items: [...new Map(items.map((item) => [JSON.stringify(item), item])).values()],
      truncated: input.truncated === true || input.items.length > 4,
    };
  }
  return null;
}

function incomplete(schema) {
  if (!schema || schema.truncated === true || schema.type === 'unknown') return true;
  if (schema.type === 'object') return Object.values(schema.fields).some(incomplete);
  if (schema.type === 'array') return schema.items.length === 0 || schema.items.some(incomplete);
  return false;
}

function normalize(entry, now) {
  const c = entry?.contract ?? entry;
  if (!c || !IDENTIFIER.test(c.operation) || !QUERY_ID.test(c.queryId) || !METHODS.has(c.method))
    return null;
  if (!Number.isSafeInteger(entry?.observations) || entry.observations < 2) return null;
  if (
    !Number.isFinite(entry.lastSeen) ||
    entry.lastSeen > now + 60000 ||
    now - entry.lastSeen > MAX_AGE_MS
  )
    return null;
  let url;
  try {
    url = new URL(c.endpoint);
  } catch {
    return null;
  }
  if (
    url.protocol !== 'https:' ||
    !HOSTS.has(url.hostname) ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash ||
    ![
      `/graphql/${c.queryId}/${c.operation}`,
      `/i/api/graphql/${c.queryId}/${c.operation}`,
      `/api/graphql/${c.queryId}/${c.operation}`,
    ].includes(url.pathname)
  )
    return null;
  const schema = safeSchema(c.responseSchema);
  return {
    operation: c.operation,
    method: c.method,
    queryId: c.queryId,
    variables: safeKeys(c.variables),
    features: safeKeys(c.features),
    fieldToggles: safeKeys(c.fieldToggles),
    responseSchema: schema,
    observedAt: entry.lastSeen,
  };
}

function loadCatalogNames(source) {
  const start = source.indexOf('export const GRAPHQL_OPERATIONS = {');
  if (start < 0) throw new Error('GRAPHQL_OPERATIONS not found');
  const end = source.indexOf('} as const;', start);
  if (end < 0) throw new Error('GRAPHQL_OPERATIONS not terminated');
  const contents = source.slice(start, end);
  return new Set([...contents.matchAll(/^  ([A-Za-z_]\w*): /gm)].map((m) => m[1]));
}

function shapeDiff(before, after) {
  if (!before || !after || incomplete(before) || incomplete(after)) return 'uncertain';
  return JSON.stringify(before) === JSON.stringify(after) ? 'same' : 'changed';
}

export function reconcileContracts(existing, input, catalogSource, now = Date.now()) {
  const names = loadCatalogNames(catalogSource);
  const next = { ...existing };
  let changed = 0;
  let blocked = 0;
  let baseline = 0;
  const entries = Array.isArray(input) ? input : input?.entries;
  if (!Array.isArray(entries) || entries.length > 256) throw new Error('Invalid registry entries');

  for (const entry of entries) {
    const c = normalize(entry, now);
    if (!c || !names.has(c.operation)) continue;
    const key = `${c.method}:${c.operation}`;
    const old = next[key];
    if (old && old.observedAt >= c.observedAt) continue;
    if (!old) {
      next[key] = c;
      baseline++;
      continue;
    }
    // A sampled, truncated schema cannot establish a field removal or type change.
    // A query ID-only update is permitted when the normalized schema is identical.
    const compared = shapeDiff(old.responseSchema, c.responseSchema);
    if (
      compared === 'uncertain' &&
      JSON.stringify(old.responseSchema) !== JSON.stringify(c.responseSchema)
    ) {
      blocked++;
      continue;
    }
    if (JSON.stringify({ ...old, observedAt: 0 }) !== JSON.stringify({ ...c, observedAt: 0 })) {
      next[key] = c;
      changed++;
    }
  }
  const sorted = Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
  return { contracts: sorted, changed, blocked, baseline };
}

export function renderContracts(contracts) {
  return (
    '// Generated from sanitized Prisma GraphQL contracts. Do not edit manually.\n' +
    'export const OBSERVED_GRAPHQL_CONTRACTS = ' +
    JSON.stringify(contracts, null, 2) +
    ' as const;\n'
  );
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const payload = process.env.CONTRACTS_JSON;
  if (typeof payload !== 'string' || payload.length > 65000)
    throw new Error('Contracts input missing or excessive');
  const source = readFileSync('src/graphql-catalog.ts', 'utf8');
  const target = 'src/graphql-observed.generated.ts';
  const prefix = 'export const OBSERVED_GRAPHQL_CONTRACTS = ';
  const original = readFileSync(target, 'utf8');
  const start = original.indexOf(prefix);
  if (start < 0) throw new Error('Observed contract catalog is invalid');
  const previous = JSON.parse(original.slice(start + prefix.length).replace(/ as const;\s*$/, ''));
  const result = reconcileContracts(previous, JSON.parse(payload), source);
  const rendered = renderContracts(result.contracts);
  if (rendered !== original) writeFileSync(target, rendered);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `changed=${rendered !== original}\nrelease=${result.changed > 0}\nblocked=${result.blocked}\n`,
    );
  process.stdout.write(
    JSON.stringify({
      changed: result.changed,
      baseline: result.baseline,
      blocked: result.blocked,
      fileChanged: rendered !== original,
    }) + '\n',
  );
}
