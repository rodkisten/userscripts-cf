import assert from 'node:assert/strict';
import { build } from 'esbuild';

const calls = [];
let modern = false;

globalThis.GM_getValue = () => 'test-token';
globalThis.GM_xmlhttpRequest = (req) => {
  calls.push(req);
  const path = new URL(req.url).pathname;
  const body = path.endsWith('/claim')
    ? modern ? { lease_token: 'test-lease' } : { claimed: true }
    : path.endsWith('/members') ? [] : { accepted: true };

  req.onload({
    status: 200,
    responseText: JSON.stringify(body),
  });
};

const bundle = await build({
  entryPoints: ['src/mosaico-operation-protocol.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
});

const { claimOperation, isRecoverable } = await import(
  'data:text/javascript;base64,' +
  Buffer.from(bundle.outputFiles[0].text).toString('base64')
);

for (modern of [false, true]) {
  calls.length = 0;

  const op = await claimOperation('100', 'test-id', () => {});
  assert.equal(op.modern, modern);

  await op.members();
  await op.heartbeat();
  await op.completeMember('200');
  await op.finish(1, 1);

  assert.equal(calls.length, modern ? 5 : 2);

  for (const call of calls.slice(1)) {
    assert.equal(
      call.headers['X-Operation-Lease'],
      modern ? 'test-lease' : undefined,
    );
  }

  console.log('PASS', modern ? 'modern protocol' : 'legacy protocol');
}

assert(isRecoverable({
  status: 'running', attempts: 2, lease_until: 0,
}));

assert(!isRecoverable({
  status: 'running', attempts: 5, lease_until: 0,
}));

assert(!isRecoverable({
  status: 'running', attempts: 1,
  lease_until: Date.now() + 120000,
}));

console.log('PASS abandoned operation recovery');
console.log('PASS retry limit');
console.log('PASS active lease protection');
