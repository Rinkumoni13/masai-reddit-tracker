const assert = require('node:assert/strict');
const { test, beforeEach } = require('node:test');
const { redis } = require('../store.js');

let requests, reply, disconnect;
global.fetch = async (url, options) => {
  assert.equal(url, 'https://redis.invalid');
  assert.equal(options.headers.Authorization, 'Bearer synthetic-token');
  requests.push(JSON.parse(options.body));
  if (disconnect) throw new Error('Synthetic network interruption');
  return { ok: true, json: async () => ({ result: reply }) };
};
const store = redis('https://redis.invalid', 'synthetic-token', () => Buffer.alloc(32));
beforeEach(() => { requests = []; reply = 1; disconnect = false; });

test('increments login attempts and sets expiry with one atomic EVAL request', async () => {
  assert.equal(await store.tries('test-ip'), 1);
  assert.equal(requests.length, 1);
  const [command, script, keyCount, key, seconds] = requests[0];
  assert.equal(command, 'EVAL');
  assert.equal(keyCount, 1);
  assert.equal(key, 'mrt:try:test-ip');
  assert.equal(seconds, 900);
  // Missing TTLs must be repaired even when the counter already existed.
  assert.match(script, /redis.call\('INCR', KEYS\[1\]\)/);
  assert.match(script, /if redis.call\('TTL', KEYS\[1\]\) < 0 then/);
  assert.match(script, /redis.call\('EXPIRE', KEYS\[1\], ARGV\[1\]\)/);
});

test('returns the shared attempt count used to block the eleventh login', async () => {
  reply = 11;
  assert.equal(await store.tries('test-ip'), 11);
  assert.equal(requests.length, 1);
});

test('network failures reject login and the next call retries the complete atomic operation', async () => {
  disconnect = true;
  await assert.rejects(store.tries('test-ip'), { status: 502 });
  disconnect = false;
  assert.equal(await store.tries('test-ip'), 1);
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0], requests[1]);
});

test('successful-login reset deletes the same attempt counter', async () => {
  await store.tries('test-ip');
  await store.forgive('test-ip');
  assert.deepEqual(requests[1], ['DEL', 'mrt:try:test-ip']);
});
