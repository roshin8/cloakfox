import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLabServer } from './server.mjs';

async function lab(t, options = {}) {
  const reportsDir = options.reportsDir || await mkdtemp(join(tmpdir(), 'castle-lab-'));
  const server = createLabServer({ reportsDir, ...options });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(reportsDir, { recursive: true, force: true });
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = (body, headers = {}) => fetch(`${url}/api/evaluate`, {
    method: 'POST', headers: { origin: url, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return { url, post, reportsDir, server };
}

// These catch leaked credentials and false readiness when configuration is absent.
test('configuration reports missing keys without exposing the API secret', async t => {
  const { url, post } = await lab(t, { apiSecret: 'secret-sentinel' });
  const config = await (await fetch(`${url}/api/config`)).json();
  assert.equal(config.ready, false);
  assert.deepEqual(config.missing, ['CASTLE_PUBLISHABLE_KEY']);
  assert.ok(!JSON.stringify(config).includes('secret-sentinel'));
  assert.equal((await post({ requestToken: 'opaque-token', label: 'Firefox' })).status, 503);
});

test('evaluation sends real telemetry context and saves results without tokens or cookies', async t => {
  let sent;
  const { url, post, reportsDir } = await lab(t, {
    publishableKey: 'pk-test', apiSecret: 'secret-sentinel', clientIp: '8.8.8.8',
    fetchImpl: async (url, options) => {
      sent = { url, options, body: JSON.parse(options.body) };
      return Response.json({ id: 'event-1', policy: { action: 'allow' },
        scores: { bot: { score: 0.42 } }, signals: { spoofed_device: {} } });
    },
  });
  const response = await post({ requestToken: 'opaque-token', label: 'Cloakfox', email: 'test@example.com' }, {
    'user-agent': 'Firefox fixture', 'accept-language': 'en-US,en;q=0.9',
    cookie: 'session=private', authorization: 'Bearer private', 'x-forwarded-for': '1.1.1.1',
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.response.signals.spoofed_device instanceof Object, true);
  assert.equal(sent.url, 'https://api.castle.io/v1/filter');
  assert.equal(sent.options.headers.Authorization, `Basic ${Buffer.from(':secret-sentinel').toString('base64')}`);
  assert.equal(sent.body.request_token, 'opaque-token');
  assert.equal(sent.body.type, '$registration');
  assert.equal(sent.body.status, '$attempted');
  assert.equal(sent.body.params.email, 'test@example.com');
  assert.equal(sent.body.context.ip, '8.8.8.8');
  assert.equal(sent.body.context.headers['user-agent'], 'Firefox fixture');
  assert.equal(sent.body.context.headers['accept-language'], 'en-US,en;q=0.9');
  assert.equal(sent.body.context.headers.cookie, true);
  assert.equal(sent.body.context.headers.authorization, true);
  assert.equal(sent.body.context.headers.origin, url);
  assert.equal(sent.body.context.headers.host, new URL(url).host);
  assert.equal(sent.body.context.headers['content-type'], 'application/json');
  assert.equal(sent.body.context.headers['x-forwarded-for'], undefined);
  const files = (await readdir(reportsDir)).filter(name => name.endsWith('.json'));
  assert.equal(files.length, 1);
  const saved = await readFile(join(reportsDir, files[0]), 'utf8');
  for (const value of ['opaque-token', 'secret-sentinel', 'session=private', 'Bearer private', 'test@example.com']) {
    assert.ok(!saved.includes(value));
  }
  const history = await (await fetch(`${url}/api/results`)).json();
  assert.equal(history[0].label, 'Cloakfox');
});

test('rejects cross-origin requests before spending Castle quota', async t => {
  const { post } = await lab(t, { publishableKey: 'pk-test', apiSecret: 'secret',
    fetchImpl: () => assert.fail('must not call Castle') });
  assert.equal((await post({ requestToken: 'opaque-token' }, { origin: 'https://elsewhere.example' })).status, 403);
});

test('rejects empty and mock tokens instead of presenting simulated browser measurements', async t => {
  const { post } = await lab(t, { publishableKey: 'pk-test', apiSecret: 'secret',
    fetchImpl: () => assert.fail('must not call Castle') });
  for (const requestToken of ['', 'test|device:firefox_on_mac', null]) {
    assert.equal((await post({ requestToken, label: 'Firefox' })).status, 400);
  }
});

test('Castle errors and transport failures never become an allow verdict', async t => {
  for (const fetchImpl of [async () => Response.json({ type: 'invalid_request_token' }, { status: 422 }),
    async () => { throw new Error('network failure'); }]) {
    const { post, reportsDir } = await lab(t, { publishableKey: 'pk-test', apiSecret: 'secret', fetchImpl });
    const response = await post({ requestToken: 'opaque-token', label: 'Firefox' });
    assert.equal(response.status, 502);
    assert.equal((await response.json()).response, undefined);
    assert.deepEqual((await readdir(reportsDir)).filter(name => name.endsWith('.json')), []);
  }
});

test('concurrent evaluations reserve a durable attempt before fetch and stop at the configured limit', async t => {
  let calls = 0;
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  t.after(release);
  const { post, reportsDir } = await lab(t, {
    publishableKey: 'pk-test', apiSecret: 'secret', maxAttempts: 2,
    fetchImpl: async () => {
      const call = ++calls;
      const files = await readdir(join(reportsDir, '.castle-attempts'));
      assert.ok(files.length >= call, 'attempt must be stored before contacting Castle');
      await pending;
      return Response.json({ scores: { bot: { score: 0.42 } } });
    },
  });
  const responses = Array.from({ length: 6 }, () => post({ requestToken: 'opaque-token', label: 'Firefox' }));
  // Rejected requests finish even while the two reserved upstream calls are pending.
  const first = await Promise.race(responses);
  release();
  assert.equal(first.status, 429);
  const statuses = (await Promise.all(responses)).map(response => response.status).sort();
  assert.deepEqual(statuses, [200, 200, 429, 429, 429, 429]);
  assert.equal(calls, 2);
});

test('a restarted server retains the attempt budget, including failed upstream calls', async t => {
  let calls = 0;
  const options = { publishableKey: 'pk-test', apiSecret: 'secret', maxAttempts: 1,
    fetchImpl: async () => { calls++; throw new Error('transport failed'); } };
  const first = await lab(t, options);
  assert.equal((await first.post({ requestToken: 'opaque-token', label: 'Firefox' })).status, 502);
  await new Promise(resolve => first.server.close(resolve));
  const second = await lab(t, { ...options, reportsDir: first.reportsDir });
  assert.equal((await second.post({ requestToken: 'opaque-token', label: 'Firefox' })).status, 429);
  assert.equal(calls, 1);
});

test('malformed or inaccessible attempt ledgers fail closed before fetch', async t => {
  for (const contents of ['not json', '{"version":1,"attempt":1}', '[]']) {
    let calls = 0;
    const { post, reportsDir } = await lab(t, {
      publishableKey: 'pk-test', apiSecret: 'secret',
      fetchImpl: async () => { calls++; return Response.json({ scores: {} }); },
    });
    await mkdir(join(reportsDir, '.castle-attempts'));
    await writeFile(join(reportsDir, '.castle-attempts', '1.json'), contents);
    assert.equal((await post({ requestToken: 'opaque-token', label: 'Firefox' })).status, 503);
    assert.equal(calls, 0);
  }
  const { post, reportsDir } = await lab(t, {
    publishableKey: 'pk-test', apiSecret: 'secret',
    fetchImpl: () => assert.fail('must not call Castle'),
  });
  await writeFile(join(reportsDir, '.castle-attempts'), 'not a directory');
  assert.equal((await post({ requestToken: 'opaque-token', label: 'Firefox' })).status, 503);
});

test('the default cap permits at most ten attempts and higher caps are rejected', async t => {
  let calls = 0;
  const { post } = await lab(t, { publishableKey: 'pk-test', apiSecret: 'secret',
    fetchImpl: async () => { calls++; return Response.json({ type: 'rejected' }, { status: 422 }); } });
  for (let i = 0; i < 10; i++) {
    assert.equal((await post({ requestToken: 'opaque-token', label: 'Firefox' })).status, 502);
  }
  assert.equal((await post({ requestToken: 'opaque-token', label: 'Firefox' })).status, 429);
  assert.equal(calls, 10);
  for (const maxAttempts of [11, -1, 1.5, NaN]) {
    assert.throws(() => createLabServer({ maxAttempts }), /MAX_ATTEMPTS/);
  }
});

test('loopback context is clearly identified and forged proxy headers are ignored', async t => {
  const { url } = await lab(t);
  const config = await (await fetch(`${url}/api/config`, { headers: { 'x-forwarded-for': '8.8.8.8' } })).json();
  assert.equal(config.clientIp, '127.0.0.1');
  assert.equal(config.ipSource, 'loopback');
});
