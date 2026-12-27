// Daily job.  node refresh.js jobs                                          prints the Reddit reads to run (uses config.json if present)
//             node refresh.js collect <claude-project-dir> <datasetId>...   copies tool results into raw/
//             node refresh.js build [raw files]                             rebuilds data.js from raw/
const fs = require('fs'), path = require('path'), M = require('./core.js');
const at = f => path.join(__dirname, f), [cmd, ...rest] = process.argv.slice(2);
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(at(f), 'utf8')); } catch { return d; } };
const loadData = () => { try { const s = fs.readFileSync(at('data.js'), 'utf8'); return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)); } catch { return null; } };

if (cmd === 'jobs') {
  for (const j of M.jobs(Object.assign({}, M.DEFAULTS, readJSON('config.json', {})))) console.log(JSON.stringify({ actor: j.actor, input: j.input, fields: j.fields }));
} else if (cmd === 'collect') {
  const [dir, ...ids] = rest, got = {};
  fs.rmSync(at('raw'), { recursive: true, force: true }); fs.mkdirSync(at('raw'));
  const keep = s => { const i = s.indexOf('{"datasetId":"'); if (i < 0) return;
    const id = s.slice(i + 14, s.indexOf('"', i + 14)); if (!ids.includes(id)) return;
    try { const d = JSON.parse(s.slice(i, s.lastIndexOf('}') + 1)); if (d.items && d.items.length >= (got[id] || 0)) { got[id] = d.items.length; fs.writeFileSync(at('raw/' + id + '.json'), JSON.stringify(d)); } } catch { } };
  const walk = o => { if (typeof o === 'string') keep(o); else if (o && typeof o === 'object') Object.values(o).forEach(walk); };
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.jsonl')) for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) if (ids.some(i => l.includes(i))) try { walk(JSON.parse(l)); } catch { }
  for (const d of fs.readdirSync(dir)) for (const t of ['tool-results', path.join(d, 'tool-results')]) {
    const p = path.join(dir, t); if (!fs.existsSync(p)) continue;
    for (const f of fs.readdirSync(p)) { const s = fs.readFileSync(path.join(p, f), 'utf8'); if (ids.some(i => s.includes('"datasetId":"' + i))) keep(s); } }
  console.log(got); const no = ids.filter(i => !got[i]); if (no.length) { console.log('NOT FOUND: ' + no.join(' ')); process.exit(1); }
} else if (cmd === 'build') {
  const cfg = Object.assign({}, M.DEFAULTS, readJSON('config.json', {})), old = loadData();
  const rows = fs.readdirSync(at('raw')).filter(f => f.endsWith('.json')).flatMap(f => { const s = fs.readFileSync(at('raw/' + f), 'utf8'); return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)).items; });
  const prev = old ? old.items : [], r = M.build(rows, cfg, prev, readJSON('tones.json', {}));
  if (!rows.length || !r.items.length || r.items.length < prev.length / 2) { console.error(`Refusing: ${rows.length} rows gave ${r.items.length} items, ${prev.length} saved. data.js left alone.`); process.exit(1); }
  const had = new Set(prev.map(x => x.id)), fresh = r.items.filter(x => !had.has(x.id));
  const data = { fetched_at: Math.floor(Date.now() / 1000), members: Object.assign({}, old && old.members, r.members), items: r.items };
  fs.writeFileSync(at('data.js'), 'window.MRT_DATA = ' + JSON.stringify(data).replace(/</g, '\\u003c') + ';\n');
  console.log(`${rows.length} rows, ${r.items.length} items saved, ${old ? fresh.length : 0} new`);
  if (old) for (const x of fresh) console.log(`NEW ${x.id} ${x.kind} r/${x.sub} ${x.us ? '(ours) ' : ''}${x.title.slice(0, 90)}`);
  const auto = r.items.filter(x => x.auto); if (auto.length) console.log('\nNeeds a tone in tones.json (positive, neutral or negative towards Masai School):');
  for (const x of auto) console.log(`${x.id} | ${x.title.slice(0, 90)} | ${x.full || x.text}`);
} else { console.log('Usage: node refresh.js jobs | collect <dir> <datasetId>... | build'); process.exit(1); }
