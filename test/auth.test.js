const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { test, beforeEach } = require('node:test');

// Synthetic credentials only; exercise the Redis adapter without a network call.
const PASSWORD = 'test-admin-password-123';
process.env.VERCEL = '1';
process.env.ADMIN_PASSWORD = PASSWORD;
process.env.KV_REST_API_URL = 'https://redis.invalid';
process.env.KV_REST_API_TOKEN = 'test-token';
delete process.env.APIFY_TOKEN;
const saved = new Map();
let commands = [];
global.fetch = async (url, options) => {
  assert.equal(url, 'https://redis.invalid');
  assert.equal(options.headers.Authorization, 'Bearer test-token');
  const [command, key, value, scriptKey, window] = JSON.parse(options.body);
  commands.push(command);
  let result;
  switch (command) {
    case 'EVAL':
      assert.equal(value, 1);
      assert.equal(window, 900);
      result = (saved.get(scriptKey) || 0) + 1; saved.set(scriptKey, result); break;
    case 'DEL': result = +saved.delete(key); break;
    case 'GET': result = saved.get(key) ?? null; break;
    case 'SET': saved.set(key, value); result = 'OK'; break;
    case 'HGETALL': result = []; break;
    case 'EXISTS': result = +saved.has(key); break;
    default: throw new Error('Unexpected Redis command: ' + command);
  }
  return { ok: true, json: async () => ({ result }) };
};
const { handle } = require('../service.js');
beforeEach(() => { saved.clear(); commands = []; });

async function request({ body, chunks = [], method = 'POST', name = 'login', cookie } = {}) {
  const req = Readable.from(chunks);
  Object.assign(req, { method, headers: { 'content-type': 'application/json', 'x-real-ip': 'test', cookie } });
  if (body !== undefined) req.body = body;
  let status, headers, data;
  await handle(req, {
    writeHead(code, values) { status = code; headers = values; },
    end(value) { data = JSON.parse(value); }
  }, name);
  return { status, headers, data };
}

for (const format of ['object', 'string', 'buffer', 'stream']) {
  test('accepts the correct password from a JSON ' + format, async () => {
    const json = JSON.stringify({ password: PASSWORD });
    const result = await request(format === 'stream' ? { chunks: [json.slice(0, 10), json.slice(10)] } : {
      body: format === 'object' ? JSON.parse(json) : format === 'buffer' ? Buffer.from(json) : json
    });
    assert.equal(result.status, 200);
    assert.match(result.headers['Set-Cookie'], /^mrt=[\w.-]+; HttpOnly; SameSite=Strict; Path=\/; Max-Age=43200; Secure$/);
    assert.equal(commands.at(-1), 'DEL');
  });
}

test('rejects an incorrect password without issuing a cookie', async () => {
  const result = await request({ body: { password: 'incorrect-password' } });
  assert.equal(result.status, 401);
  assert.match(result.data.error, /Wrong password/);
  assert.equal(result.headers['Set-Cookie'], undefined);
});

test('reports a missing password without consuming a login attempt', async () => {
  for (const body of [{}, { password: '' }, { password: 123 }]) {
    const result = await request({ body });
    assert.equal(result.status, 400);
    assert.equal(result.data.error, 'Enter the admin password.');
  }
  assert.deepEqual(commands, []);
});

test('rejects malformed JSON and non-object JSON', async () => {
  for (const body of ['{', 'null', '[]', '123', '"text"']) {
    assert.equal((await request({ body })).status, 400);
  }
  assert.deepEqual(commands, []);
});

test('rejects oversized requests in every body format', async () => {
  const json = JSON.stringify({ password: 'x'.repeat(20000) });
  for (const body of [JSON.parse(json), json, Buffer.from(json)]) {
    assert.equal((await request({ body })).status, 413);
  }
  assert.equal((await request({ chunks: [json] })).status, 413);
  assert.deepEqual(commands, []);
});

test('enforces the size limit in UTF-8 bytes and preserves split characters', async () => {
  assert.equal((await request({ chunks: [JSON.stringify({ password: 'é'.repeat(11000) })] })).status, 413);
  const raw = Buffer.from(JSON.stringify({ password: PASSWORD, note: 'é' }));
  const split = raw.indexOf(Buffer.from('é')) + 1;
  assert.equal((await request({ chunks: [raw.subarray(0, split), raw.subarray(split)] })).status, 200);
});

test('keeps the Redis login attempt limit', async () => {
  for (let i = 0; i < 10; i++) {
    assert.equal((await request({ body: { password: 'wrong' } })).status, 401);
  }
  assert.equal((await request({ body: { password: PASSWORD } })).status, 429);
});

test('a successful login resets failed attempts', async () => {
  await request({ body: { password: 'wrong' } });
  assert.equal((await request({ body: { password: PASSWORD } })).status, 200);
  assert.equal(saved.has('mrt:try:test'), false);
});

test('accepts the issued session cookie and rejects a modified cookie', async () => {
  const login = await request({ body: { password: PASSWORD } });
  const cookie = login.headers['Set-Cookie'].split(';')[0];
  const state = await request({ method: 'GET', name: 'state', cookie });
  assert.equal(state.status, 200);
  assert.equal(state.data.admin, true);
  const anonymous = await request({ method: 'GET', name: 'state', cookie: cookie + 'x' });
  assert.equal(anonymous.data.admin, false);
  assert.equal((await request({ method: 'PUT', name: 'config', body: {}, cookie: cookie + 'x' })).status, 401);
});
