// Where saved things live: files when self-hosted, Upstash Redis (over plain HTTPS) on Vercel.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const LOCK = 300; // seconds; one refresh never runs longer than this
// One atomic operation also repairs counters left without an expiry by older versions.
const LOGIN_TRIES = "local n = redis.call('INCR', KEYS[1]); if redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end; return n";

function files(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const at = f => path.join(dir, f + '.json'), fails = new Map(); let until = 0;
  const get = async (f, d = null) => { try { return JSON.parse(fs.readFileSync(at(f), 'utf8')); } catch { return d; } };
  const set = async (f, v) => { const t = at(f) + '.tmp'; fs.writeFileSync(t, JSON.stringify(v), { mode: 0o600 }); fs.renameSync(t, at(f)); };
  return { get, set, del: async f => fs.rmSync(at(f), { force: true }),
    marks: () => get('marks', {}),
    mark: async (id, m) => { const all = await get('marks', {}); if (m) all[id] = m; else delete all[id]; await set('marks', all); },
    lock: async () => { if (until > Date.now()) return false; until = Date.now() + LOCK * 1e3; return true; },
    unlock: async () => { until = 0; }, busy: async () => until > Date.now(),
    tries: async ip => { const f = (fails.get(ip) || []).filter(t => t > Date.now() - 900e3); fails.set(ip, [...f, Date.now()]); return f.length + 1; },
    forgive: async ip => { fails.delete(ip); } };
}

// `secret` encrypts the Apify key before it leaves for the database.
function redis(url, token, secret) {
  const k = f => 'mrt:' + f;
  const run = async (...cmd) => {
    let r, j; try { r = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(cmd), signal: AbortSignal.timeout(15e3) }); j = await r.json(); }
    catch { throw Object.assign(new Error('Could not reach the storage.'), { status: 502 }); }
    if (!r.ok || j.error) { console.error('storage: ' + j.error); throw Object.assign(new Error('The storage answered with an error.'), { status: 502 }); }
    return j.result; };
  const seal = s => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', secret(), iv), b = Buffer.concat([c.update(s, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), b]).toString('base64'); };
  const open = s => { const b = Buffer.from(s, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', secret(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return d.update(b.subarray(28), undefined, 'utf8') + d.final('utf8'); };
  return {
    get: async (f, d = null) => { const s = await run('GET', k(f)); if (s == null) return d; try { return JSON.parse(f === 'key' ? open(s) : s); } catch { return d; } },
    set: async (f, v) => { const s = JSON.stringify(v); await run('SET', k(f), f === 'key' ? seal(s) : s); },
    del: f => run('DEL', k(f)),
    marks: async () => { const a = await run('HGETALL', k('marks')) || [], o = {}; for (let i = 0; i < a.length; i += 2) o[a[i]] = JSON.parse(a[i + 1]); return o; },
    mark: (id, m) => m ? run('HSET', k('marks'), id, JSON.stringify(m)) : run('HDEL', k('marks'), id),
    lock: async () => await run('SET', k('lock'), '1', 'NX', 'EX', LOCK) === 'OK', unlock: () => run('DEL', k('lock')), busy: async () => !!await run('EXISTS', k('lock')),
    tries: ip => run('EVAL', LOGIN_TRIES, 1, k('try:' + ip), 900),
    forgive: ip => run('DEL', k('try:' + ip)) };
}

// Vercel before a database is connected: the page works, but nothing can be saved.
function none() {
  const no = async () => { throw Object.assign(new Error('Saving needs a database. In Vercel, open Storage, connect Upstash Redis to this project, then redeploy.'), { status: 503 }); };
  return { get: async (f, d = null) => d, set: no, del: no, marks: async () => ({}), mark: no, lock: no, unlock: no, busy: async () => false, tries: no, forgive: no };
}
module.exports = { files, redis, none };
