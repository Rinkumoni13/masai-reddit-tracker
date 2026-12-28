const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

// Each process gets only synthetic environment values, so local secrets cannot affect the checks.
const script = `
  const { Readable } = require('node:stream');
  global.fetch = async () => ({ ok: true, json: async () => ({ result: 1 }) });
  const { handle } = require('./service.js');
  const req = Readable.from([JSON.stringify({ password: process.env.TEST_PASSWORD })]);
  Object.assign(req, {
    method: 'POST', body: { password: process.env.TEST_PASSWORD },
    headers: { 'content-type': 'application/json', 'x-real-ip': 'test' }, socket: { remoteAddress: 'test' }
  });
  let status, headers;
  handle(req, {
    writeHead(code, values) { status = code; headers = values; },
    end(body) { process.stdout.write(JSON.stringify({ status, cookie: !!headers['Set-Cookie'], body: JSON.parse(body) })); }
  }, 'login').catch(error => { console.error(error.message); process.exitCode = 1; });
`;
const configured = 'synthetic-production-password';
const checks = [
  { name: 'unset environment requires a password', env: {}, password: 'rinkumoni@123', status: 503 },
  { name: 'production rejects the development default when unconfigured', env: { NODE_ENV: 'production' }, password: 'rinkumoni@123', status: 503 },
  { name: 'test mode does not enable the development default', env: { NODE_ENV: 'test' }, password: 'rinkumoni@123', status: 503 },
  { name: 'production rejects short configured passwords', env: { NODE_ENV: 'production', ADMIN_PASSWORD: 'short' }, password: 'short', status: 503 },
  { name: 'development explicitly enables the local default', env: { NODE_ENV: 'development' }, password: 'rinkumoni@123', status: 200 },
  { name: 'development honors a configured password', env: { NODE_ENV: 'development', ADMIN_PASSWORD: configured }, password: configured, status: 200 },
  { name: 'development default cannot override configured credentials', env: { NODE_ENV: 'development', ADMIN_PASSWORD: configured }, password: 'rinkumoni@123', status: 401 },
  { name: 'production accepts a configured password', env: { NODE_ENV: 'production', ADMIN_PASSWORD: configured }, password: configured, status: 200 },
  { name: 'Vercel rejects missing credentials even in development mode', env: { VERCEL: '1', NODE_ENV: 'development' }, password: 'rinkumoni@123', status: 503 },
  { name: 'Vercel rejects short credentials', env: { VERCEL: '1', ADMIN_PASSWORD: 'short' }, password: 'short', status: 503 },
  { name: 'Vercel accepts configured credentials', env: { VERCEL: '1', ADMIN_PASSWORD: configured }, password: configured, status: 200 },
  { name: 'Vercel does not accept the local default over configured credentials', env: { VERCEL: '1', NODE_ENV: 'development', ADMIN_PASSWORD: configured }, password: 'rinkumoni@123', status: 401 }
];

for (const check of checks) {
  test(check.name, () => {
    const child = spawnSync(process.execPath, ['-e', script], {
      cwd: path.join(__dirname, '..'), encoding: 'utf8', timeout: 10000,
      env: { ...check.env, TEST_PASSWORD: check.password, KV_REST_API_URL: 'https://redis.invalid', KV_REST_API_TOKEN: 'synthetic-token' }
    });
    assert.equal(child.status, 0, child.stderr || child.error?.message);
    const result = JSON.parse(child.stdout);
    assert.equal(result.status, check.status);
    assert.equal(result.cookie, check.status === 200);
    if (check.status === 503) assert.match(result.body.error, /ADMIN_PASSWORD/);
  });
}
