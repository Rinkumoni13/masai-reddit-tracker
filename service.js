// The app's API, shared by server.js (self-hosted) and api/ (Vercel). No packages.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const M = require('./core.js'), stores = require('./store.js'), E = process.env, CLOUD = !!E.VERCEL;
const LOCAL_DEV = !CLOUD && E.NODE_ENV === 'development';
const API = E.APIFY_API || 'https://api.apify.com', EVERY = Math.max(1, +E.REFRESH_HOURS || 24) * 3600e3, BUDGET = CLOUD ? 270e3 : 1800e3;
const oops = (status, message) => Object.assign(new Error(message), { status });

let password = (E.ADMIN_PASSWORD || '').trim(); // a pasted value often ends in a line break
if (!password && LOCAL_DEV) password = 'rinkumoni@123'; // temporary default, only in explicit local development
const made = {}, derive = use => made[use] ||= crypto.scryptSync(password, 'masai-tracker:' + use, 32);
const rurl = E.KV_REST_API_URL || E.UPSTASH_REDIS_REST_URL, rtok = E.KV_REST_API_TOKEN || E.UPSTASH_REDIS_REST_TOKEN;
const store = rurl && rtok ? stores.redis(rurl, rtok, () => derive('key')) : CLOUD ? stores.none() : stores.files(E.DATA_DIR || path.join(__dirname, 'data'));

const seed = (() => { const s = fs.readFileSync(path.join(__dirname, 'data.js'), 'utf8'); return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)); })();
const tones = JSON.parse(fs.readFileSync(path.join(__dirname, 'tones.json'), 'utf8'));
const items = async () => { const d = await store.get('items'); return d && d.fetched_at >= seed.fetched_at ? d : seed; };
const config = async () => Object.assign({}, M.DEFAULTS, await store.get('config', {}));
const apiKey = async () => E.APIFY_TOKEN || (await store.get('key', {})).key || '';

// Sign-in is a signed, expiring cookie, so it works across servers. Changing the password ends every sign-in.
const sign = s => crypto.createHmac('sha256', derive('session')).update(s).digest('base64url');
const same = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(), crypto.createHash('sha256').update(String(b)).digest());
const signedIn = c => { const [exp, sig] = (/(?:^|;\s*)mrt=([\w.-]+)/.exec(c || '')?.[1] || '').split('.'); return !!password && !!sig && +exp > Date.now() && same(sig, sign(exp)); };

async function apify(p, opt, k, ms = 60e3) {
  let r; try { r = await fetch(API + p, { ...opt, headers: { Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(ms) }); }
  catch (e) { throw oops(502, e.name === 'TimeoutError' ? 'Took too long.' : 'Could not reach Apify. Check this server’s internet access.'); }
  if (r.status === 401) throw oops(400, 'Apify did not accept this key.');
  if (r.status === 402 || r.status === 403) throw oops(400, 'Apify refused: check the key’s permissions and your plan’s remaining usage.');
  if (!r.ok) throw oops(502, 'Apify answered with an error (' + r.status + ').');
  return r.json();
}
const free = new Map();
async function mustBeFree(actor, key) { // never start a tool that has begun to charge
  if (Date.now() - (free.get(actor) || 0) < 3600e3) return;
  const d = (await apify('/v2/acts/' + actor.replace('/', '~'), {}, key)).data, now = new Date().toISOString();
  const cur = (d.pricingInfos || []).filter(p => !p.startedAt || p.startedAt <= now).pop();
  if (cur && cur.pricingModel !== 'FREE') throw oops(400, actor + ' now charges, so it was not run.');
  free.set(actor, Date.now());
}
async function readAll(key) {
  const rows = [], end = Date.now() + BUDGET, tried = Date.now(); let log = [], error = '';
  // Saved first and replaced at the end, so a run that the host stops halfway is still reported.
  await store.set('run', { error: 'The last refresh was cut off before it finished, so nothing was updated. Try again.', log, tried });
  try {
    const cfg = await config(), jobs = M.jobs(cfg); log = jobs.map(j => ({ name: j.name })); let next = 0, stop = false;
    const reader = async () => { while (next < jobs.length && !stop) {
      const e = log[next], j = jobs[next++]; e.at = Math.floor(Date.now() / 1000);
      try { const left = Math.min(CLOUD ? 90 : 300, Math.floor((end - Date.now()) / 1000) - 5); if (left < 15) throw oops(504, 'Not read: out of time.');
        await mustBeFree(j.actor, key);
        const got = await apify('/v2/acts/' + j.actor.replace('/', '~') + '/run-sync-get-dataset-items?timeout=' + left + '&fields=' + encodeURIComponent(j.fields), { method: 'POST', body: JSON.stringify(j.input) }, key, left * 1e3 + 4e3);
        if (!Array.isArray(got)) throw oops(502, 'Unexpected answer.'); rows.push(...got); e.rows = got.length;
      } catch (x) { e.error = x.status ? x.message : 'Failed.'; if (/key/.test(e.error)) stop = true; }
    } };
    await Promise.all([reader(), reader(), reader()]); // three at a time: quick, and within Apify's free memory
    for (const e of log) if (e.rows == null && !e.error) e.error = 'Not read';
    if (!rows.length) throw oops(502, log.find(e => e.error)?.error || 'Reddit returned nothing.');
    const was = await items(), r = M.build(rows, cfg, was.items, tones);
    await store.set('items', { fetched_at: Math.floor(Date.now() / 1000), members: { ...was.members, ...r.members }, items: r.items });
  } catch (x) { error = x.status ? x.message : 'Refresh failed.'; if (!x.status) console.error(x.message); }
  await store.set('run', { error, log, tried });
}
// Self-hosted, the read goes on after the answer is sent. On Vercel it must finish first.
async function refresh(wait = CLOUD) {
  const key = await apiKey(); if (!key) throw oops(400, 'Add an Apify API key first.');
  if (!await store.lock()) return;
  const work = readAll(key).catch(e => console.error(e.message)).finally(() => store.unlock().catch(() => { }));
  if (wait) await work;
}
async function refreshIfDue(every = EVERY) {
  if (!await apiKey()) return 'no key';
  const last = Math.max((await store.get('run', {})).tried || 0, (await items()).fetched_at * 1e3);
  if (Date.now() - last < every) return 'not due'; await refresh(); return 'done';
}

const names = (v, re, max) => { if (!Array.isArray(v) || v.length > max) throw oops(400, 'Too many entries.');
  return [...new Set(v.map(s => String(s).trim()))].filter(Boolean).map(s => { if (!re.test(s)) throw oops(400, '“' + s.slice(0, 40) + '” is not valid here.'); return s; }); };
const fixed = () => { if (E.APIFY_TOKEN) throw oops(400, 'The key is set by APIFY_TOKEN on the server. Change it there.'); };
const api = {
  'GET state': async (b, me) => { const [key, cfg, marks, busy, run] = await Promise.all([apiKey(), config(), store.marks(), store.busy(), store.get('run', {})]);
    return { admin: me, key: key ? { last4: me ? key.slice(-4) : '', env: !!E.APIFY_TOKEN } : null, config: cfg, marks, busy, error: busy ? '' : run.error || '', log: run.log || [], everyHours: EVERY / 3600e3 }; },
  'GET data': items,
  'PUT key': async b => { const k = String(b.key || '').trim(); if (!/^[\w-]{20,200}$/.test(k)) throw oops(400, 'That does not look like an Apify API key.');
    fixed(); await apify('/v2/users/me', {}, k); await store.set('key', { key: k }); return {}; },
  'DELETE key': async () => { fixed(); await store.del('key'); return {}; },
  'PUT config': async b => { const c = { keywords: names(b.keywords, /^[^"\\]{2,60}$/, 12), channels: names(b.channels, /^[A-Za-z0-9_]{2,30}$/, 10), accounts: names(b.accounts, /^[A-Za-z0-9_-]{2,30}$/, 20) };
    if (!c.keywords.length) throw oops(400, 'Keep at least one keyword.'); await store.set('config', c); return {}; },
  'PUT mark': async b => { const id = String(b.id); if (!(await items()).items.some(x => x.id === id)) throw oops(404, 'That item is no longer saved.');
    const m = {}, was = (await store.marks())[id] || {}, at = Math.floor(Date.now() / 1000);
    if (b.o) m.o = was.o || { t: at }; if (b.c) m.c = was.c || { t: at }; if (['todo', 'skip'].includes(b.s)) m.s = b.s; if (['positive', 'neutral', 'negative'].includes(b.tone)) m.tone = b.tone;
    await store.mark(id, Object.keys(m).length ? m : null); return {}; },
  'POST refresh': async () => { await refresh(); return {}; }
};
const OPEN = new Set(['GET state', 'GET data']);
const HEAD = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store' };
const read = async req => {
  // Vercel normally supplies parsed JSON. Also accept raw JSON and Node streams.
  let body; try { body = req.body; } catch { throw oops(400, 'Bad request.'); }
  if (body === undefined) {
    const chunks = []; let size = 0;
    for await (const c of req) { const chunk = Buffer.from(c); size += chunk.length; if (size > 2e4) throw oops(413, 'Too large.'); chunks.push(chunk); }
    body = Buffer.concat(chunks).toString('utf8');
  }
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  let json; try { json = typeof body === 'string' ? body : JSON.stringify(body); } catch { throw oops(400, 'Bad request.'); }
  if (Buffer.byteLength(json || '', 'utf8') > 2e4) throw oops(413, 'Too large.');
  let value; try { value = json ? JSON.parse(json) : {}; } catch { throw oops(400, 'Bad request.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw oops(400, 'Send a JSON object.');
  return value;
};

async function handle(req, res, name) {
  const send = (code, body, h = {}) => { res.writeHead(code, { ...HEAD, 'Content-Type': 'application/json', ...h }); res.end(JSON.stringify(body)); };
  try {
    const what = req.method + ' ' + name, me = signedIn(req.headers.cookie);
    if (what === 'GET cron') { // Vercel's daily call. Without CRON_SECRET anyone could make it, so it then does nothing until a refresh is due.
      if (E.CRON_SECRET && !same(req.headers.authorization || '', 'Bearer ' + E.CRON_SECRET)) throw oops(401, 'Not allowed.');
      return send(200, { result: await refreshIfDue(20 * 3600e3) }); }
    if (req.method !== 'GET' && !/^application\/json/.test(req.headers['content-type'] || '')) throw oops(415, 'Send JSON.');
    const body = req.method === 'GET' ? {} : await read(req);
    const cookie = (v, age) => `mrt=${v}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}` + (CLOUD || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '');
    if (what === 'POST login') {
      if (!LOCAL_DEV && password.length < 12) throw oops(503, CLOUD ? 'Set ADMIN_PASSWORD (12 characters or more) in Vercel’s environment variables, then redeploy.' : 'Set ADMIN_PASSWORD (12 characters or more) on the server, then restart.');
      if (typeof body.password !== 'string' || !body.password.trim()) throw oops(400, 'Enter the admin password.');
      const ip = (CLOUD && req.headers['x-real-ip']) || req.socket.remoteAddress;
      if (await store.tries(ip) > 10) throw oops(429, 'Too many tries. Wait 15 minutes.');
      if (!same(String(body.password || '').trim(), password)) throw oops(401, CLOUD ? 'Wrong password. Use the ADMIN_PASSWORD value from Vercel. If you changed it there, redeploy first.' : 'Wrong password.');
      await store.forgive(ip); const exp = String(Date.now() + 12 * 3600e3);
      return send(200, {}, { 'Set-Cookie': cookie(exp + '.' + sign(exp), 43200) });
    }
    if (what === 'POST logout') return send(200, {}, { 'Set-Cookie': cookie('', 0) });
    if (!Object.hasOwn(api, what)) throw oops(404, 'Not found.');
    if (!OPEN.has(what) && !me) throw oops(401, 'Sign in under Admin first.');
    send(200, await api[what](body, me));
  } catch (e) { if (!e.status) console.error(e.message); if (!res.headersSent) send(e.status || 500, { error: e.status ? e.message : 'Something went wrong.' }); }
}
module.exports = { handle, refreshIfDue, HEAD };
