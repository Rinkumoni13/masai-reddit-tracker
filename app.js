{
const $ = id => document.getElementById(id), DAY = 86400, NOW = () => Date.now() / 1000;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const num = n => (n ?? 0).toLocaleString('en-IN'), plural = (n, w, m = w + 's') => num(n) + ' ' + (n === 1 ? w : m);
const when = (t, o) => new Date(t * 1e3).toLocaleDateString('en-IN', o);
const day = t => when(t, { day: 'numeric', month: 'short', year: 'numeric' }), dm = t => when(t, { day: 'numeric', month: 'short' });
const clock = t => { const d = new Date(t * 1e3), same = d.toDateString() === new Date().toDateString(); return d.toLocaleString('en-IN', { ...(!same && { day: 'numeric', month: 'short' }), hour: 'numeric', minute: '2-digit' }); };
const TONE = { negative: 'Critical', neutral: 'Neutral', positive: 'Favourable' }, CLS = { negative: 'x', neutral: 'n', positive: 'p' }, ORDER = ['negative', 'neutral', 'positive'];
const STATE = { new: 'New', opened: 'Opened', todo: 'Needs reply', checked: 'Checked', skip: 'Ignored' };
const SERVER = document.documentElement.hasAttribute('data-server'), KEY = 'masai-tracker-3';
const SAVED = window.MRT_DATA || { fetched_at: 0, members: {}, items: [] };
const blank = { q: '', range: '365', kind: '', tone: '', topic: '', sub: '', who: 'others', sort: 't' };

let D = SAVED, cfg = structuredClone(MRT.DEFAULTS), marks = {}, all = [], view = 'overview', range = '30', range2 = '365', F = { ...blank }, tab = '', span = null, shown = 40, chan = '';
let srv = null, db = null, mcp = null, me = null, people = {}, user = null, log = [], busy = false, conn = { s: 'wait', m: 'Checking the connection' };
let openId = null, list = [], base = 0; const seen = new Set;

/* ---------- data ---------- */
const stateOf = (k, id) => k.s === 'skip' ? 'skip' : k.c ? 'checked' : k.s === 'todo' ? 'todo' : k.o || seen.has(id) ? 'opened' : 'new';
function prep() {
  const own = new Set(cfg.channels.map(MRT.low)), us = new Set(cfg.accounts.map(MRT.low));
  base = Math.min(...D.items.map(x => x.first || Infinity));
  all = D.items.map(x => { const k = marks[x.id] || {}, r = x.ratio;
    const ups = x.kind === 'post' && r > .55 && x.score > 0 ? Math.round(x.score * r / (2 * r - 1)) : null, mine = us.has(MRT.low(x.author));
    return { ...x, ch: own.has(MRT.low(x.sub)), us: mine, tone: mine ? 'own' : k.tone || (x.tone === 'own' ? 'neutral' : x.tone), auto: x.auto && !k.tone, state: stateOf(k, x.id), ups, downs: ups == null ? null : ups - x.score }; })
    .filter(x => x.m || x.ch);
}
// Periods are whole days in the viewer's time zone, today included.
const midnight = (back = 0) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back) / 1e3; };
const since = r => +r ? midnight(r - 1) : 0;
const inRange = (x, r) => x.t >= since(r);
const theirs = r => all.filter(x => !x.us && inRange(x, r));
const between = (a, b) => all.filter(x => !x.us && x.t >= a && x.t < b);
const waiting = x => x.state !== 'checked' && x.state !== 'skip';
const tally = (list, f) => { const o = new Map; for (const x of list) for (const k of [].concat(f(x))) { const v = o.get(k) || { negative: 0, neutral: 0, positive: 0, all: 0 }; v[x.tone]++; v.all++; o.set(k, v); } return [...o].sort((a, b) => b[1].all - a[1].all); };
function mood(L) { const c = t => L.filter(x => x.tone === t).length, v = { n: L.length, negative: c('negative'), neutral: c('neutral'), positive: c('positive') };
  v.score = v.n ? Math.round((v.positive - v.negative) / v.n * 100) : null;
  v.word = v.score == null ? 'No mentions' : v.score >= 15 ? 'Favourable' : v.score <= -15 ? 'Critical' : v.negative || v.positive ? 'Mixed' : 'Neutral'; return v; }
const signed = n => n > 0 ? '+' + n : n < 0 ? '−' + -n : '0';

/* ---------- one mention ---------- */
function hl(s) {
  const re = new RegExp(MRT.matcher(cfg).source + '|masai', 'gi'); let o = '', i = 0, m;
  while (m = re.exec(s)) { if (!m[0]) { re.lastIndex++; continue; } const pre = m[1] || ''; o += esc(s.slice(i, m.index + pre.length)) + '<mark>' + esc(m[0].slice(pre.length)) + '</mark>'; i = m.index + m[0].length; }
  return o + esc(s.slice(i));
}
const opts = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${k}"${k === v ? ' selected' : ''}>${l}</option>`).join('');
const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 12.5 4 4 8-9"/></svg>';
const place = s => /^u_/i.test(s) ? 'u/' + s.slice(2) + '’s profile' : 'r/' + s;
const name = x => (x.kind === 'comment' ? 'Re: ' : '') + x.title;
function row(x, o = {}) {
  const on = x.state === 'checked';
  return `<div class="m${x.state === 'new' ? ' new' : ''}${o.text ? ' long' : ''}"><button class="tick" data-check="${esc(x.id)}" data-f="c${esc(x.id)}" aria-pressed="${on}" aria-label="${on ? 'Checked' : 'Mark as checked'}: ${esc(name(x))}" title="${on ? 'Checked' : 'Mark as checked'}">${TICK}</button>
<button class="open" data-open="${esc(x.id)}" data-f="o${esc(x.id)}"><span class="ttl">${esc(name(x))}</span>${o.text && x.text ? `<span class="snip">${hl(x.text)}</span>` : ''}<span class="meta">${[esc(place(x.sub)), `${x.kind === 'post' ? 'Post' : 'Comment'} by u/${esc(x.author || 'deleted')}`, o.noday ? '' : new Date(x.t * 1e3).getFullYear() === new Date().getFullYear() ? dm(x.t) : day(x.t), x.kind === 'post' ? plural(x.n, 'comment') : 'Score ' + num(x.score)].filter(Boolean).map(s => `<span>${s}</span>`).join(' ')}</span></button>
<span class="tags">${x.us ? '' : `<span class="tone ${CLS[x.tone]}">${TONE[x.tone]}</span>`}<span class="st" data-s="${x.state}">${STATE[x.state]}</span></span></div>`;
}
function byDay(L, o) { // rows under a heading for each day
  let h = '', last = ''; const key = x => new Date(x.t * 1e3).toDateString();
  for (const x of L) { const k = key(x); if (k !== last) { last = k; h += dayHead(x.t, L.filter(y => key(y) === k)); } h += row(x, { ...o, noday: 1 }); }
  return h;
}
function dayHead(t, L) {
  const n = L.filter(x => x.state === 'new').length;
  const lab = t >= midnight() ? 'Today' : t >= midnight(1) ? 'Yesterday' : when(t, { weekday: 'long' });
  const y = new Date(t * 1e3).getFullYear() === new Date().getFullYear();
  return `<h3 class="dayh"><span>${lab}, ${y ? dm(t) : day(t)}</span><small>${L.length ? plural(L.length, 'mention') + (n ? `, ${n} not opened` : L.every(x => !waiting(x)) ? ', all checked' : ', all opened') : 'None'}</small></h3>`;
}

/* ---------- dashboard ---------- */
const figs = v => `<dl>${ORDER.map(t => `<div><dt><i class="${CLS[t]}"></i>${TONE[t]}</dt><dd>${v[t]}</dd></div>`).join('')}</dl>`;
const at = s => (s + 100) / 2;
function sentiment() {
  const T = mood(theirs(1)), W = mood(theirs(7)), P = mood(between(midnight(13), midnight(6)));
  const lastT = all.filter(x => !x.us)[0]?.t, d = W.score != null && P.score != null ? W.score - P.score : null;
  const vol = W.n === P.n ? `${plural(W.n, 'mention')}, the same number as before` : `${plural(W.n, 'mention')}, ${W.n > P.n ? 'up' : 'down'} from ${P.n}`;
  const card = (h, dates, v, none, cls = '') => `<section class="panel ${cls}"><h3>${h}</h3><p class="sub">${dates}</p><p class="score">${v.score == null ? '–' : signed(v.score)}<span>${v.word}</span></p>${v.n ? `<p class="vol">${plural(v.n, 'mention')}</p>` : `<p class="vol">${none}</p>`}${figs(v)}</section>`;
  $('sent').innerHTML = card('Today', dm(midnight()), T, lastT ? `Last one was on ${dm(lastT)}` : 'Nothing found yet')
    + `<section class="blue"><div><h3>This week</h3><p class="sub">Last 7 days, ${dm(midnight(6))} to ${dm(midnight())}</p><p class="score">${W.score == null ? '–' : signed(W.score)}<span>${W.word}</span></p><p class="vol">${vol}</p></div>
<div class="cmp"><p class="delta">${d == null ? (W.n ? 'No mentions in the previous week to compare with' : 'Nothing to compare yet this week') : d === 0 ? 'Same score as the previous week' : `<b>${d > 0 ? 'Better' : 'Worse'} than the previous week</b>, ${d > 0 ? 'up' : 'down'} ${plural(Math.abs(d), 'point')}`}</p>
${[['This week', W], ['Previous week', P]].map(([l, v]) => `<div class="track"><span>${l}</span><u>${v.score == null ? '' : `<i style="left:${Math.min(50, at(v.score))}%;width:${Math.abs(v.score) / 2}%"></i><b style="left:${at(v.score)}%"></b>`}</u><em>${v.score == null ? '–' : signed(v.score)}</em></div>`).join('')}<div class="ends"><span>−100</span><span>0</span><span>+100</span></div>${figs(W)}</div></section>`
    + card('Previous week', `${dm(midnight(13))} to ${dm(midnight(7))}`, P, 'Nothing was posted');
  $('sentnote').textContent = 'Below 0 is bad: more critical than favourable mentions. Above 0 is good. 0 is balanced or neutral.' + (W.n && W.n < 10 ? ` With only ${plural(W.n, 'mention')} this week, one post can move the score a lot.` : '');
  return { T, W, P, d };
}
function checks() {
  const L = theirs(30), c = s => L.filter(x => x.state === s).length, N = c('new'), O = c('opened'), R = c('todo'), C = c('checked') + c('skip'), n = L.length || 1;
  const bad = L.filter(x => x.tone === 'negative' && waiting(x)).length, next = nextUp();
  $('checks').innerHTML = `<h2>Checked by us</h2><p class="sub">Mentions from the last 30 days.</p><p class="score">${C}<span>of ${L.length} checked</span></p>
<u class="prog" role="img" aria-label="${N} new, ${O} opened, ${R} need a reply, ${C} checked">${[['checked', C], ['opened', O], ['todo', R], ['new', N]].map(([s, v]) => v ? `<i data-s="${s}" style="width:${v / n * 100}%"></i>` : '').join('')}</u>
<div class="legend">${[['new', N, 'New, not opened'], ['opened', O, 'Opened, not checked'], ['todo', R, 'Needs reply'], ['checked', c('checked'), 'Checked']].map(([s, v, l]) => `<button data-tab="${s}"><i data-s="${s}"></i><span>${l}</span><b>${v}</b></button>`).join('')}</div>
${bad ? `<p class="warn">${bad} critical ${bad === 1 ? 'mention is' : 'mentions are'} not checked.</p>` : ''}${next ? '<button class="btn main" id="next">Review next mention</button>' : `<p class="sub">${L.length ? 'Everything from the last 30 days is checked.' : 'No mentions in the last 30 days.'}</p>`}`;
}
const queue = r => theirs(r).filter(waiting).sort((a, b) => (b.tone === 'negative') - (a.tone === 'negative') || b.t - a.t);
const nextUp = () => { const q = queue(30); return q.find(x => x.state === 'new') || q[0]; };
function overview() {
  $('today').textContent = when(NOW(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  for (const [id, v] of [['range', range], ['range2', range2]]) for (const b of $(id).children) b.setAttribute('aria-pressed', b.dataset.v === v);
  sentiment(); checks();
  // daily list: today always, then each day of the week that had something
  const W = theirs(7), tod = W.filter(x => x.t >= midnight()), late = all.filter(x => !x.us && x.first > base + DAY / 2 && x.first >= midnight(6) && x.t < midnight(6));
  $('days').innerHTML = (tod.length ? '' : dayHead(NOW(), []) + '<p class="none">Nothing new today so far.</p>') + byDay(W.slice(0, 12)) + (W.length > 12 ? `<p class="none">${W.length - 12} more in Mentions.</p>` : '')
    + (late.length ? `<h3 class="dayh"><span>Older posts found this week</span><small>${plural(late.length, 'mention')}</small></h3>` + late.slice(0, 6).map(x => row(x)).join('') : '');
  const ask = /\?|\b(worth it|legit|review|scam|refund|help|opinion)\b/i;
  const R = theirs(365).filter(x => waiting(x) && (x.state === 'todo' || x.tone === 'negative' || (x.kind === 'post' && ask.test(x.title)))).map(x => { const age = (NOW() - x.t) / DAY;
    return [x, (x.state === 'todo' ? 9 : 0) + (x.tone === 'negative' ? 2 : 0) + Math.log2(1 + (x.n || 0)) * .5 + (age < 30 ? 3 : age < 90 ? 2 : age < 180 ? 1 : 0)]; }).sort((a, b) => b[1] - a[1]).slice(0, 7);
  $('reply').innerHTML = R.map(r => row(r[0])).join('') || '<p class="none">Nothing is waiting. All of it has been checked.</p>';
  const L = theirs(range2); bars($('topics'), tally(L, x => x.topics), 'topic'); bars($('subs'), tally(L, x => x.sub).slice(0, 6), 'sub');
  $('strip').innerHTML = cfg.channels.map(c => { const s = stats(c, 30); return `<button data-ch="${esc(c)}"><strong>r/${esc(s.name)}</strong><span>${s.members ? plural(s.members, 'member') + '. ' : ''}Last 30 days: ${plural(s.posts.length, 'post')}, ${plural(s.outside.length, 'comment')} from others</span></button>`; }).join('') || '<p class="none">No channels yet. Add one under Admin.</p>';
  $('key').innerHTML = ORDER.map(t => `<span><i class="${CLS[t]}"></i>${TONE[t]}</span>`).join(''); plot();
}
function bars(el, rows, what) {
  const max = rows[0]?.[1].all || 1;
  el.innerHTML = rows.map(([k, v]) => `<button data-${what}="${esc(k)}"><span>${esc(what === 'sub' ? place(k) : k)}</span><u>${ORDER.map(t => v[t] ? `<i class="${CLS[t]}" style="width:${v[t] / max * 100}%"></i>` : '').join('')}</u><small><b>${v.all}</b><em>${v.negative ? `, ${v.negative} critical` : ''}</em></small></button>`).join('') || '<p class="none">Nothing in this period.</p>';
}
function buckets() {
  const L = theirs(range), out = [], now = new Date(), r = +range;
  if (r < 365) for (let i = r - 1; i >= 0; i--) { const a = midnight(i); out.push({ a, b: midnight(i - 1), l: i ? dm(a) : 'Today', full: when(a, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) }); }
  else for (let i = 11; i >= 0; i--) { const a = new Date(now.getFullYear(), now.getMonth() - i, 1) / 1e3; out.push({ a, b: new Date(now.getFullYear(), now.getMonth() - i + 1, 1) / 1e3, l: when(a, { month: 'short' }), full: when(a, { month: 'long', year: 'numeric' }) }); }
  for (const o of out) { o.v = { negative: 0, neutral: 0, positive: 0 }; for (const x of (r < 365 ? L : all)) if (!x.us && x.t >= o.a && x.t < o.b) o.v[x.tone]++; o.n = o.v.negative + o.v.neutral + o.v.positive; }
  return out;
}
let B = [];
function plot() {
  const s = $('svg'), W = s.clientWidth, H = s.clientHeight; if (!W || !H) return;
  B = buckets(); const top = Math.max(4, ...B.map(b => b.n)), step = [1, 2, 5, 10, 20, 50, 100].find(k => top / k <= 4) || 200, max = Math.ceil(top / step) * step;
  const L = 28, Y = v => H - 28 - v / max * (H - 42), w = (W - L) / B.length, bw = Math.min(40, w * .68), every = Math.ceil(58 / w); let h = '';
  for (let v = 0; v <= max; v += step) h += `<line x1="${L}" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="0" y="${Y(v) + 4}">${v}</text>`;
  B.forEach((b, i) => { const x = L + i * w, cx = x + w / 2; let y = 0, r = '';
    for (const t of ORDER) if (b.v[t]) { const y1 = Y(y) - (y ? 2 : 0), y0 = Y(y + b.v[t]); r += `<rect x="${cx - bw / 2}" y="${y0}" width="${bw}" height="${Math.max(1, y1 - y0)}" rx="2" fill="var(--${t === 'negative' ? 'neg' : t === 'neutral' ? 'neu' : 'pos'})"/>`; y += b.v[t]; }
    const lab = (B.length - 1 - i) % every === 0, end = i === B.length - 1 && w < 46;
    h += `<g ${b.n ? 'tabindex="0" role="button"' : 'role="img"'} data-i="${i}" aria-label="${esc(b.full)}: ${plural(b.n, 'mention')}, ${b.v.negative} critical, ${b.v.neutral} neutral, ${b.v.positive} favourable"><rect class="hov" x="${x}" y="8" width="${w}" height="${H - 36}" fill="transparent"/>${r}</g>${lab ? `<text x="${end ? W : cx}" y="${H - 6}" text-anchor="${end ? 'end' : 'middle'}">${esc(b.l)}</text>` : ''}`; });
  s.innerHTML = h;
}
function tip(e) {
  const g = e.target.closest?.('[data-i]'), t = $('tip'); if (!g) { t.hidden = true; return; }
  const b = B[g.dataset.i]; t.innerHTML = `<b>${esc(b.full)}</b><br>${plural(b.n, 'mention')}` + (b.n ? `<br>${b.v.negative} critical, ${b.v.neutral} neutral, ${b.v.positive} favourable` : '');
  t.hidden = false; const W = $('svg').clientWidth, x = 28 + (+g.dataset.i + .5) * (W - 28) / B.length; t.style.left = Math.max(0, Math.min(W - t.offsetWidth, x - t.offsetWidth / 2)) + 'px'; t.style.top = '-14px';
}
const drill = i => { const b = B[i]; if (b?.n) { toMentions({ range: '0' }, '', { a: b.a, b: b.b, l: b.full }); } };
function weekly() {
  const { W, P, d } = sentiment(), L = theirs(7), line = x => `- [${TONE[x.tone]}, ${STATE[x.state].toLowerCase()}] ${name(x)} (${place(x.sub)}, ${dm(x.t)}) ${x.url}`;
  return [`Masai on Reddit, ${dm(midnight(6))} to ${day(midnight())}`, '', `Sentiment this week: ${W.score == null ? 'no mentions' : `${signed(W.score)} (${W.word.toLowerCase()})`}. ${plural(W.n, 'mention')}: ${W.negative} critical, ${W.neutral} neutral, ${W.positive} favourable.`,
    `Previous week: ${P.score == null ? 'no mentions' : `${signed(P.score)} (${P.word.toLowerCase()}), ${plural(P.n, 'mention')}`}.${d ? ` Change: ${signed(d)} points (${d > 0 ? 'better' : 'worse'}).` : ''}`, `Checked by us: ${L.filter(x => !waiting(x)).length} of ${L.length}.`, '', L.length ? 'Mentions this week:' : 'No mentions this week.', ...L.map(line)].join('\n');
}

/* ---------- mentions ---------- */
function found() {
  const q = F.q.trim().toLowerCase();
  return all.filter(x => (x.m || !x.us) && inRange(x, F.range) && (!span || (x.t >= span.a && x.t < span.b)) && (!F.who || (F.who === 'us') === x.us) && (!F.kind || x.kind === F.kind) && (!F.tone || x.tone === F.tone) && (!F.topic || x.topics.includes(F.topic)) && (!F.sub || x.sub === F.sub)
    && (!q || `${x.title} ${x.full || x.text} r/${x.sub} u/${x.author}`.toLowerCase().includes(q))).sort((a, b) => (b[F.sort] || 0) - (a[F.sort] || 0) || b.t - a.t);
}
const inTab = L => tab ? L.filter(x => x.state === tab) : L;
function mentions() {
  const M = all.filter(x => x.m || !x.us), fill = (vals, first, f = v => v) => `<option value="">${first}</option>` + vals.map(v => `<option value="${esc(v)}">${esc(f(v))}</option>`).join('');
  $('f-topic').innerHTML = fill([...new Set(M.flatMap(x => x.topics))].sort(), 'Any topic');
  $('f-sub').innerHTML = fill([...new Set(M.map(x => x.sub))].sort((a, b) => a.localeCompare(b)), 'Any community', place);
  for (const k in F) { const el = $('f-' + k); if (el.value !== F[k]) el.value = F[k]; if (k === 'topic' || k === 'sub') F[k] = el.value; }
  const A = found(), L = inTab(A), n = span || Object.keys(blank).some(k => k !== 'sort' && F[k] !== blank[k]);
  $('tabs').innerHTML = [['', 'All'], ...Object.entries(STATE)].map(([k, l]) => `<button data-tabset="${k}" data-f="t${k}" aria-pressed="${k === tab}">${l}<b>${num(k ? A.filter(x => x.state === k).length : A.length)}</b></button>`).join('');
  $('count').textContent = plural(L.length, 'mention') + (span ? `, ${span.l}` : ''); $('clear').hidden = !n;
  const todo = L.filter(waiting).length; if (!$('bulk').dataset.run) { $('bulk').hidden = !todo || locked(); $('bulk').textContent = $('bulk').dataset.sure ? `Yes, check all ${todo}` : `Mark all ${todo} as checked`; }
  const S = L.slice(0, shown), o = { text: 1 }; list = L.map(x => x.id);
  $('feed').innerHTML = (F.sort === 't' ? byDay(S, o) : S.map(x => row(x, o)).join('')) || '<p class="none">No mentions match. Try a longer period or another status.</p>';
  $('more').hidden = L.length <= shown;
}
const cell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+$/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
const copy = async (t, ok) => { try { await navigator.clipboard.writeText(t); toast(ok); } catch { toast('This browser did not allow copying.'); } };

/* ---------- reading panel ---------- */
const who = m => !m ? '' : (m.by ? (m.by === me ? ' by you' : ' by ' + esc(people[m.by]?.name || 'a teammate')) : '') + ', ' + clock(m.t);
async function names() { const ids = [...new Set(Object.values(marks).flatMap(k => [k.o?.by, k.c?.by]).filter(Boolean))]; if (user && ids.length) { people = await user.profiles(ids); if (openId) pane(); } }
function pane(focus) {
  const x = all.find(x => x.id === openId), p = $('pane'); if (!x) { if (p.open) p.close(); return; }
  const k = marks[x.id] || {}, i = list.indexOf(x.id), on = x.state === 'checked', f = document.activeElement?.dataset?.p, top = p.querySelector('.scroll')?.scrollTop;
  const votes = x.ups == null ? `Score <b>${num(x.score)}</b>` : `<b>${num(x.ups)}</b> up, <b>${num(x.downs)}</b> down (est.)`;
  p.innerHTML = `<div class="bar"><span class="st" data-s="${x.state}">${STATE[x.state]}</span><span class="grow"></span><button class="btn" data-p="prev" data-step="-1"${i > 0 ? '' : ' disabled'}>Previous</button><button class="btn" data-p="next" data-step="1"${i >= 0 && i < list.length - 1 ? '' : ' disabled'}>Next</button><button class="btn" data-p="x" data-shut>Close</button></div>
<div class="scroll"><p class="meta">${esc(place(x.sub))}<i></i>${x.kind === 'post' ? 'Post' : 'Comment'} by u/${esc(x.author || 'deleted')}<i></i>${day(x.t)}</p><h2 id="p-title">${x.kind === 'comment' ? 'Comment on: ' : ''}${esc(x.title)}</h2>
<div class="txt">${(x.full || x.text) ? (x.full || x.text).split('\n').map(s => `<p>${hl(s)}</p>`).join('') : '<p class="sub">This post has no text, only a title, picture or link.</p>'}</div>${x.link ? '<p class="sub">It links to a Masai page without naming Masai in the text.</p>' : ''}${/ …$/.test(x.full || x.text || '') ? '<p class="sub">Shortened here. The whole text is on Reddit.</p>' : ''}
<p class="nums">${votes}${x.kind === 'post' ? `<i></i><b>${num(x.n)}</b> ${x.n === 1 ? 'comment' : 'comments'}` : ''}${x.topics.length ? '<i></i>' + x.topics.map(esc).join(', ') : ''}</p>
<div class="acts"><a class="btn" href="${esc(x.url)}" target="_blank" rel="noopener">Open on Reddit</a><button class="btn" data-p="copy" data-copy="${esc(x.url)}">Copy link</button></div></div>
<div class="foot">${x.us ? '' : `<label>Tone${x.auto ? ' (guess)' : ''}<select data-set="tone" data-p="tone">${opts(TONE, x.tone)}</select></label>`}<label>Follow-up<select data-set="s" data-p="s">${opts({ '': 'None', todo: 'Needs reply', skip: 'Ignore' }, k.s || '')}</select></label>
<button class="btn main" data-check="${esc(x.id)}" data-p="check">${on ? 'Undo checked' : 'Mark as checked'}</button>
<p class="sub">${[k.o && 'Opened' + who(k.o), k.c && 'Checked' + who(k.c)].filter(Boolean).join('. ') || (locked() ? 'Sign in under Admin to record who checked this.' : 'Opened now')}</p></div>`;
  if (!p.open) p.showModal(); if (top && !focus) p.querySelector('.scroll').scrollTop = top;
  const el = f && p.querySelector(`[data-p="${f}"]:not(:disabled)`); if (el) el.focus({ preventScroll: true }); else if (focus || f) p.querySelector('[data-p=check]').focus({ preventScroll: true });
}
function show(id, L) {
  if (L) list = L; openId = id; const was = marks[id]; seen.add(id); prep(); pane(true); draw();
  if (!was?.o) mark(id, { o: stamp() }, true);
}
const stamp = () => ({ t: Math.floor(NOW()), ...(me && { by: me }) });
const toggle = id => { const k = marks[id] || {}, on = !!k.c && k.s !== 'skip'; return mark(id, on ? { c: null } : { c: stamp(), o: k.o || stamp(), s: null }); };

/* ---------- channels ---------- */
function stats(c, r) {
  const L = all.filter(x => MRT.low(x.sub) === MRT.low(c)), P = L.filter(x => x.kind === 'post');
  return { name: L[0]?.sub || c, members: D.members?.[MRT.low(c)], posts: P.filter(x => inRange(x, r)), all: P, outside: L.filter(x => x.kind === 'comment' && !x.us && inRange(x, r)), others: P.filter(x => !x.us) };
}
function channels() {
  if (!cfg.channels.some(c => c === chan)) chan = cfg.channels[0] || '';
  $('pick').innerHTML = cfg.channels.map(c => `<button data-ch="${esc(c)}" aria-pressed="${c === chan}">r/${esc(c)}</button>`).join('');
  if (!chan) { $('channel').innerHTML = '<p class="none">No channels yet. Add one under <a href="#admin">Admin</a>.</p>'; return; }
  const s = stats(chan, 0), m = s.all.filter(x => inRange(x, 30)), P = [...s.all].sort((a, b) => b.t - a.t), best = [...s.all].sort((a, b) => b.n * 2 + b.score - a.n * 2 - a.score).slice(0, 3);
  const line = x => `<tr><td><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a></td><td>${day(x.t)}</td><td class="r" data-l="up (est.)">${x.ups == null ? num(x.score) : num(x.ups)}</td><td class="r" data-l="down (est.)">${x.downs == null ? '–' : num(x.downs)}</td><td class="r" data-l="comments">${num(x.n)}</td></tr>`;
  const table = L => `<table class="stack"><thead><tr><th>Post</th><th>Date</th><th class="r">Up (est.)</th><th class="r">Down (est.)</th><th class="r">Comments</th></tr></thead><tbody>${L.map(line).join('')}</tbody></table>`;
  $('channel').innerHTML = `<dl class="facts">${[[s.members ? num(s.members) : '–', 'Members'], [num(m.length), 'Posts in the last 30 days'], [num(s.all.reduce((a, x) => a + x.n, 0)), `Comments on ${plural(s.all.length, 'saved post')}`], [num(s.others.length), 'Posts by members']].map(([v, l]) => `<div><dt>${l}</dt><dd>${v}</dd></div>`).join('')}</dl>
<section><h2>What members say</h2><p class="sub">Posts and comments in this channel that our account did not write.</p><div id="said">${[...s.others, ...s.outside].sort((a, b) => b.t - a.t).slice(0, 12).map(x => row(x, { text: 1 })).join('') || '<p class="none">No one else has posted or commented here yet.</p>'}</div></section>
${best.length ? `<section><h2>Most discussed</h2>${table(best)}</section><section><h2>All posts</h2><p class="sub">${plural(P.length, 'post')}, newest first.</p>${table(P)}</section>` : ''}`;
}

/* ---------- admin ---------- */
const FIELDS = [['keywords', 'Keywords', 'Any post or comment on Reddit with one of these counts as a mention.', 'Add a keyword'], ['channels', 'Our channels', 'Subreddits we run. Every post in them is tracked, whether or not it names Masai.', 'Add a subreddit'], ['accounts', 'Our accounts', 'What these usernames write is counted as ours, not as a mention by others.', 'Add a username']];
let draft = null, adminErr = {};
const locked = () => SERVER && !srv?.admin;
function admin() {
  const c = draft || cfg, dirty = draft && JSON.stringify(draft) !== JSON.stringify(cfg);
  const left = (h, p) => `<div><h2>${h}</h2><p class="sub">${p}</p></div>`;
  const err = k => adminErr[k] ? `<p class="err" id="e-${k}">${esc(adminErr[k])}</p>` : '';
  let h = '';
  if (SERVER) {
    h += `<section class="card">${left('Admin sign-in', 'Anyone who can reach this app can read it. Changes need the admin password.')}<div>` + (locked()
      ? `<form class="row" id="a-login"><label class="field">Admin password<input id="a-pass" type="password" autocomplete="current-password" required></label><button class="btn main">Sign in</button></form>${err('login')}` : '<p class="status" data-s="ok"><i></i>Signed in</p><div><button class="btn" id="a-out">Sign out</button></div>') + '</div></section>';
    const k = srv?.key;
    h += `<section class="card">${left('Apify API key', 'Used to read Reddit through Apify. It stays on this server and is never sent back to a browser.')}<div><p class="status" data-s="${k ? 'ok' : 'bad'}"><i></i>${k ? 'Key saved' + (k.last4 ? `, ending ${esc(k.last4)}` : '') + (k.env ? ' (set on the server)' : '') : 'No key saved'}</p>` + (locked() ? '<p class="sub">Sign in to add or change the key.</p>' : k?.env ? '' :
      `<form class="row" id="a-key"><label class="field">${k ? 'Replace the key' : 'API key'}<input id="a-k" type="password" autocomplete="off" spellcheck="false" placeholder="apify_api_…" required></label><button class="btn main">Check and save</button>${k ? '<button type="button" class="btn" id="a-del">Remove key</button>' : ''}</form><p class="sub">Create one in Apify under Settings, API &amp; Integrations.</p>`) + err('key') + '</div></section>';
  } else {
    h += `<section class="card">${left('Apify connection', 'How this app reads Reddit.')}<div><p class="status" data-s="${conn.s}"><i></i>${esc(conn.m)}</p>
<div class="note"><p><b>No API key is needed here.</b> Inside Claude, the app uses the Apify connector on your account.</p><p>There is no key field in this version because it could not work: Claude blocks pages from calling Apify directly, and a key saved in a page can be read by anyone you share it with. The self-hosted version of this app has the key field.</p></div></div></section>`;
  }
  h += `<section class="card">${left('What to track', 'Applies from the next refresh.')}<div>` + FIELDS.map(([k, l, p, add]) => `<div><h3>${l}</h3><p class="sub" style="margin:2px 0 10px">${p}</p><div class="chips">${c[k].map((v, i) => `<span>${k === 'channels' ? 'r/' : k === 'accounts' ? 'u/' : ''}${esc(v)}${locked() ? '&nbsp;&nbsp;&nbsp;' : `<button data-rm="${k}" data-i="${i}" aria-label="Remove ${esc(v)}">×</button>`}</span>`).join('')}</div>${locked() ? '' : `<form class="row" data-add="${k}" style="margin-top:10px"><label class="field">${add}<input id="a-${k}" autocomplete="off" spellcheck="false"${adminErr[k] ? ` aria-invalid="true" aria-describedby="e-${k}"` : ''}></label><button class="btn">Add</button></form>${err(k)}`}</div>`).join('')
    + (dirty ? '<div class="row"><button class="btn main" id="a-save">Save changes</button><button class="btn" id="a-undo">Discard</button></div>' : '') + err('save') + '</div></section>';
  h += `<section class="card">${left('Last refresh', D.fetched_at ? 'Data from ' + clock(D.fetched_at) + '.' : 'No data yet.')}<div>` + (log.length ? `<table><thead><tr><th>Source</th><th class="r">Result</th></tr></thead><tbody>${log.map(j => `<tr><td>${esc(j.name)}</td><td class="r">${j.error ? `<span class="err">${esc(j.error)}</span>` : j.rows == null ? 'Reading' : num(j.rows) + ' read'}</td></tr>`).join('')}</tbody></table>` : '<p class="sub">Details appear here after a refresh in this app.</p>')
    + `<p class="sub">Reddit is read with free Apify tools only. If one starts to charge, the app stops using it and says so.</p></div></section>`;
  $('adminbox').innerHTML = h;
}
const CLEAN = { keywords: s => s.replace(/["\\]/g, '').trim(), channels: s => s.trim().replace(/^https?:\/\/(\w+\.)?reddit\.com\//i, '').replace(/^\/?r\//i, '').replace(/\/.*$/, ''), accounts: s => s.trim().replace(/^https?:\/\/(\w+\.)?reddit\.com\//i, '').replace(/^\/?(u|user)\//i, '').replace(/\/.*$/, '') };
const OK = { keywords: s => s.length >= 2 && s.length <= 60, channels: s => /^[A-Za-z0-9_]{2,30}$/.test(s), accounts: s => /^[A-Za-z0-9_-]{2,30}$/.test(s) };
const BAD = { keywords: 'Use 2 to 60 characters.', channels: 'Enter a subreddit name, such as MasaiSchool_in, or its link.', accounts: 'Enter a Reddit username or its link.' };

/* ---------- saving ---------- */
const api = async (method, path, body) => {
  const r = await fetch('/api/' + path, { method, headers: body && { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).catch(() => { throw new Error('The server did not answer.'); });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Something went wrong.'); return j; };
const refused = e => e?.code === 'invalid_argument' ? 'You can view this app but not save changes. Ask the owner for access to contribute.' : 'Could not save. Try again shortly.';
// Marks are read before any is written, so opening an item never overwrites a colleague's mark.
let marksIn, loaded = false, chain = {}; const ready = new Promise(r => marksIn = r), inTime = () => Promise.race([ready, new Promise(r => setTimeout(r, 10e3))]);
function mark(id, patch, quiet) { return chain[id] = (chain[id] || Promise.resolve()).then(() => write(id, patch, quiet)); }
async function write(id, patch, quiet) {
  if (!SERVER) { await inTime(); if (!db || !loaded) { if (!quiet) toast(db ? 'Saved marks have not loaded yet. Try again in a moment.' : 'Saving works when this app is open in Claude and you are signed in.'); return false; } }
  if (quiet && (locked() || marks[id]?.o)) return false;
  const was = marks[id], next = { ...was, ...patch }; for (const k in next) if (next[k] == null || next[k] === '') delete next[k];
  marks = { ...marks, [id]: next }; repaint();
  try { if (SERVER) await api('PUT', 'mark', { id, ...next }); else if (Object.keys(next).length) await db.doc('marks/' + id).set(next); else await db.doc('marks/' + id).delete(); return true; }
  catch (e) { marks = { ...marks }; if (was) marks[id] = was; else delete marks[id]; repaint(); if (!quiet) toast(SERVER ? e.message : refused(e)); return false; }
}
function repaint() { prep(); if (!typing() && view !== 'admin') draw(); if (openId) pane(); }
async function checkAll() {
  const b = $('bulk'), L = inTab(found()).filter(waiting); if (!b.dataset.sure) { b.dataset.sure = 1; mentions(); setTimeout(() => { delete b.dataset.sure; if (view === 'mentions' && !b.dataset.run) mentions(); }, 5000); return; }
  delete b.dataset.sure; b.dataset.run = 1; b.disabled = true; let ok = 0;
  for (let i = 0; i < L.length; i += 8) { b.textContent = `Checking ${i + 1} of ${L.length}`; const r = await Promise.all(L.slice(i, i + 8).map((x, j) => mark(x.id, { c: stamp(), o: marks[x.id]?.o || stamp(), s: null }, false))); ok += r.filter(Boolean).length; if (!r.some(Boolean)) break; }
  delete b.dataset.run; b.disabled = false; if (view === 'mentions') mentions(); if (ok) toast(`${plural(ok, 'mention')} marked as checked`);
}
let tm; function toast(m) { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(tm); tm = setTimeout(() => t.hidden = true, 3500); }
const say = (s, m) => { $('live').dataset.s = s; $('live').textContent = m; };

/* ---------- live reads through the Apify connector (inside Claude) ---------- */
const fail = m => Object.assign(new Error(m), { code: 'page' });
const json = r => { if (r.payload && typeof r.payload === 'object') return r.payload; for (const b of r.content || []) if (b.type === 'text') try { const o = JSON.parse(b.text); if (o && typeof o === 'object') return o; } catch { } throw fail('Unreadable answer.'); };
const call = async (tool, input) => json(await mcp.callTool('Apify', tool, input, { cache: false }));
const WHY = { needs_reauth: 'Reconnect Apify in Claude’s connector settings.', server_not_connected: 'Connect Apify in Claude’s connector settings.', selection_required: 'Choose which Apify connector to use.', approval_required: 'Press Refresh now and allow Apify.', consent_required: 'Press Refresh now and allow Apify.', not_in_manifest: 'Apify is not allowed for this app.', not_granted: 'Apify is not allowed for this app.', blocked_by_policy: 'Apify is not available here.', server_unavailable: 'Apify did not answer.', rate_limited: 'Too many requests. Try again shortly.', response_too_large: 'The result was too large.', tool_error: 'Apify reported a problem.' };
const STOP = new Set(['needs_reauth', 'server_not_connected', 'selection_required', 'approval_required', 'consent_required', 'not_in_manifest', 'not_granted', 'blocked_by_policy']);
const why = e => e?.code === 'page' ? e.message : WHY[e?.code] || 'Failed.';
async function readOne(j, free) {
  if (!free.has(j.actor)) { const i = await call('fetch-actor-details', { actor: j.actor, output: { pricing: true } }); if (i.actorInfo?.pricing?.model !== 'FREE') throw fail('This Apify tool now charges, so it was not run.'); free.add(j.actor); }
  let r = await call('call-actor', { actor: j.actor, input: j.input, waitSecs: 45 });
  for (let i = 0; i < 3 && /^(READY|RUNNING)$/.test(r.status); i++) r = await call('get-actor-run', { runId: r.runId, waitSecs: 45 });
  const id = r.storages?.datasets?.default?.id; if (r.status !== 'SUCCEEDED' || !id) throw fail('The read did not finish.');
  return (await call('get-dataset-items', { datasetId: id, limit: 250, fields: j.fields })).items || [];
}
async function refresh() {
  if (busy) return; busy = true; $('go').disabled = true;
  try {
    if (SERVER) { say('busy', 'Reading Reddit. This can take a few minutes'); await api('POST', 'refresh', {}); do { await new Promise(r => setTimeout(r, 2500)); srv = await api('GET', 'state'); log = srv.log; if (view === 'admin') admin(); } while (srv.busy);
      if (srv.error) throw new Error(srv.error); const n = D.items, was = D.fetched_at; use(await api('GET', 'data')); if (D.fetched_at === was) throw new Error('Nothing was updated. Try again.'); tellNew(n); return; }
    log = MRT.jobs(cfg).map(j => ({ name: j.name })); const jobs = MRT.jobs(cfg), rows = [], free = new Set, before = D.items; let stop = null;
    for (let i = 0; i < jobs.length && !stop; i++) { say('busy', `Reading Reddit, ${i + 1} of ${jobs.length}`);
      try { const got = await readOne(jobs[i], free); rows.push(...got); log[i].rows = got.length; } catch (e) { log[i].error = why(e); if (STOP.has(e?.code)) stop = e; } if (view === 'admin' && !draft) admin(); }
    if (stop) { log = log.map(j => j.rows == null && !j.error ? { ...j, error: 'Not read' } : j); conn = { s: 'bad', m: why(stop) }; throw stop; }
    if (!rows.length) throw fail(log.find(j => j.error)?.error || 'Reddit returned nothing.');
    conn = { s: 'ok', m: 'Connected through your Apify connector' };
    const r = MRT.build(rows, cfg, D.items, null); use({ fetched_at: Math.floor(NOW()), members: { ...D.members, ...r.members }, items: r.items });
    try { localStorage.setItem(KEY, JSON.stringify(D)); } catch { } tellNew(before);
  } catch (e) { say('bad', `${SERVER ? e.message : why(e)} Showing data from ${clock(D.fetched_at)}.`); }
  finally { busy = false; $('go').disabled = false; if (view === 'admin' && !draft) admin(); }
}
function tellNew(before) { const had = new Set(before.map(x => x.id)), n = D.items.filter(x => !had.has(x.id)).length, bad = log.filter(j => j.error).length;
  say(bad ? 'bad' : 'live', `Updated ${clock(D.fetched_at)}` + (n ? `, ${plural(n, 'new item')}` : '') + (bad ? `. ${bad} of ${log.length} sources failed, see Admin` : '')); }
function use(d) { D = d; prep(); draw(); if (openId) pane(); }

/* ---------- screen ---------- */
const VIEWS = { overview, mentions, channels, admin };
function draw() { // keeps keyboard focus on the same row when the list is rebuilt
  const f = document.activeElement?.dataset?.f; VIEWS[view](); if (f) [...$('v-' + view).querySelectorAll('[data-f]')].find(e => e.dataset.f === f)?.focus({ preventScroll: true });
  const n = theirs(30).filter(x => x.state === 'new').length, b = $('badge'); b.hidden = !n; b.textContent = n; b.title = `${n} not opened, last 30 days`; b.setAttribute('aria-label', `${n} not opened in the last 30 days`); }
function route() {
  const v = location.hash.slice(1); view = Object.hasOwn(VIEWS, v) ? v : 'overview';
  for (const k in VIEWS) $('v-' + k).hidden = k !== view;
  for (const a of document.querySelectorAll('nav a')) a.hash === '#' + view ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  draw();
}
const go = v => { if (location.hash === '#' + v) route(); else location.hash = v; scrollTo(0, 0); };
const toMentions = (f, t = '', s = null) => { F = { ...blank, ...f }; tab = t; span = s; shown = 40; go('mentions'); };
addEventListener('hashchange', () => { route(); scrollTo(0, 0); });
$('range').onclick = e => { const v = e.target.dataset.v; if (v) { range = v; overview(); } };
$('range2').onclick = e => { const v = e.target.dataset.v; if (v) { range2 = v; overview(); } };
$('go').onclick = refresh; $('bulk').onclick = checkAll; $('report').onclick = () => copy(weekly(), 'Weekly report copied. Paste it into an email or chat.');
$('allcrit').onclick = e => { e.preventDefault(); toMentions({ tone: 'negative' }); }; $('allnew').onclick = e => { e.preventDefault(); toMentions({}); };
$('clear').onclick = () => { F = { ...blank, sort: F.sort }; span = null; shown = 40; mentions(); $('f-q').focus(); };
$('more').onclick = () => { const n = shown; shown += 40; mentions(); $('feed').querySelectorAll('.open')[n]?.focus(); };
$('filters').onsubmit = e => e.preventDefault();
$('filters').oninput = e => { const k = e.target.id.slice(2); if (k in F && F[k] !== e.target.value) { F[k] = e.target.value; shown = 40; mentions(); } };
$('csv').onclick = () => { const L = inTab(found()), stampOf = m => m ? new Date(m.t * 1e3).toISOString().slice(0, 16).replace('T', ' ') : ''; copy([['Type', 'Date', 'Subreddit', 'Author', 'Title', 'Text', 'Tone', 'Status', 'Opened (UTC)', 'Checked (UTC)', 'Topics', 'Score', 'Upvotes (est.)', 'Downvotes (est.)', 'Comments', 'Link'], ...L.map(x => [x.kind, new Date(x.t * 1e3).toISOString().slice(0, 10), 'r/' + x.sub, 'u/' + x.author, x.title, x.full || x.text, TONE[x.tone] || 'Ours', STATE[x.state], stampOf(marks[x.id]?.o), stampOf(marks[x.id]?.c), x.topics.join('; '), x.score, x.ups, x.downs, x.kind === 'post' ? x.n : '', x.url])].map(r => r.map(cell).join(',')).join('\r\n'), `${plural(L.length, 'mention')} copied. Paste into a sheet or a .csv file.`); };
const nearby = b => { if (view === 'mentions') return list; const box = b.closest('#days,#reply,#said'); return box ? [...new Set([...box.querySelectorAll('[data-open]')].map(e => e.dataset.open))] : [b.dataset.open]; };
document.addEventListener('click', async e => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.copy) copy(d.copy, 'Link copied'); else if (d.open) show(d.open, nearby(b)); else if (d.check) { const was = marks[d.check]?.c; if (await toggle(d.check)) toast(was ? 'No longer marked as checked' : 'Marked as checked'); }
  else if (d.step) { const id = list[list.indexOf(openId) + +d.step]; if (id) show(id); } else if ('shut' in d) $('pane').close();
  else if (b.id === 'next') { const q = queue(30), x = nextUp(); if (x) show(x.id, q.map(x => x.id)); }
  else if ('tabset' in d) { tab = d.tabset; shown = 40; mentions(); [...$('tabs').children].find(x => x.dataset.tabset === tab).focus(); } else if (d.tab) toMentions({ range: '30' }, d.tab);
  else if (d.topic) toMentions({ topic: d.topic, range: range2 }); else if (d.sub) toMentions({ sub: d.sub, range: range2 }); else if (d.ch) { chan = d.ch; if (view === 'channels') { channels(); [...$('pick').children].find(x => x.dataset.ch === chan)?.focus(); } else go('channels'); } });
document.addEventListener('change', async e => { const k = e.target.dataset?.set; if (!k) return; const v = e.target.value, p = k === 's' && v ? { s: v, c: null } : { [k]: v }; if (await mark(openId, p)) toast('Saved'); else pane(); });
$('pane').addEventListener('close', () => { const id = openId; openId = null; draw(); [...$('v-' + view).querySelectorAll('[data-open]')].find(e => e.dataset.open === id)?.focus({ preventScroll: true }); });
$('pane').addEventListener('click', e => { if (e.target === $('pane')) $('pane').close(); });
$('svg').addEventListener('click', e => { const g = e.target.closest('[data-i]'); if (g) drill(+g.dataset.i); });
$('svg').addEventListener('keydown', e => { const g = e.target.closest('[data-i]'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); drill(+g.dataset.i); } });
for (const v of ['pointerover', 'focusin']) $('svg').addEventListener(v, tip); for (const v of ['pointerleave', 'focusout']) $('svg').addEventListener(v, () => $('tip').hidden = true);
const setAdmin = async (k, f) => { adminErr = {}; try { await f(); } catch (e) { adminErr[k] = SERVER ? e.message : refused(e); } admin(); if (adminErr[k]) $('adminbox').querySelector(k === 'login' ? '#a-pass' : k === 'key' ? '#a-k' : '#a-save')?.focus(); };
const sync = async () => { srv = await api('GET', 'state'); cfg = srv.config; marks = srv.marks; log = srv.log; prep(); $('go').hidden = !srv.admin; };
$('adminbox').addEventListener('submit', e => { e.preventDefault(); const f = e.target, k = f.dataset.add;
  if (f.id === 'a-login') return setAdmin('login', async () => { await api('POST', 'login', { password: $('a-pass').value }); await sync(); });
  if (f.id === 'a-key') return setAdmin('key', async () => { await api('PUT', 'key', { key: $('a-k').value }); await sync(); toast('Key works and is saved'); });
  const v = CLEAN[k]($('a-' + k).value); adminErr = {}; draft ??= structuredClone(cfg);
  if (!OK[k](v)) adminErr[k] = BAD[k]; else if (draft[k].some(x => MRT.low(x) === MRT.low(v))) adminErr[k] = 'That is already in the list.'; else draft[k].push(v);
  const typed = $('a-' + k).value; admin(); if (adminErr[k]) $('a-' + k).value = typed; $('a-' + k).focus(); });
$('adminbox').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.rm) { draft ??= structuredClone(cfg); adminErr = {}; if (d.rm === 'keywords' && draft.keywords.length === 1) adminErr.keywords = 'Keep at least one keyword.'; else draft[d.rm].splice(+d.i, 1); admin(); $('a-' + d.rm).focus(); }
  if (b.id === 'a-undo') { draft = null; adminErr = {}; admin(); }
  if (b.id === 'a-save') setAdmin('save', async () => { const c = draft; if (SERVER) await api('PUT', 'config', c); else if (db) await db.doc('config/main').set(c); else { adminErr.save = 'Saving works when this app is open in Claude and you are signed in.'; return; } cfg = c; draft = null; prep(); toast('Saved. Refresh to read Reddit with the new list.'); });
  if (b.id === 'a-out') setAdmin('login', async () => { await api('POST', 'logout', {}); await sync(); });
  if (b.id === 'a-del') setAdmin('key', async () => { await api('DELETE', 'key', {}); await sync(); toast('Key removed'); }); });
new ResizeObserver(() => { if (view === 'overview') plot(); }).observe($('svg'));

const typing = () => ['INPUT', 'SELECT'].includes(document.activeElement?.tagName);
async function start() {
  const hot = window.claude?.hot; hot?.snapshot?.(() => ({ range, range2, F, tab, chan })); if (hot?.data?.F && 'tab' in hot.data) ({ range, range2, F, tab, chan } = { range, range2, F, tab, chan, ...hot.data });
  try { localStorage.removeItem('masai-tracker-2'); } catch { }
  if (!SERVER) try { const c = JSON.parse(localStorage.getItem(KEY)); if (c?.fetched_at > SAVED.fetched_at && Array.isArray(c.items)) { // a newer daily file wins on tone
    const t = Object.fromEntries(SAVED.items.filter(x => !x.auto).map(x => [x.id, x.tone])); c.items = c.items.map(x => t[x.id] ? { ...x, tone: t[x.id], auto: undefined } : x); D = c; } } catch { }
  prep(); route(); say('off', `Data from ${clock(D.fetched_at)}`);
  if (SERVER) { try { await sync(); D = await api('GET', 'data'); prep(); draw(); say('live', `Updated ${clock(D.fetched_at)}`); } catch (e) { say('bad', e.message); } return; }
  const use1 = async n => { try { return await window.claude?.use?.(n) || null; } catch { return null; } };
  use1('user').then(async u => { user = u; me = await u?.id?.() || null; names(); });
  use1('db').then(v => { db = v; if (!db) return marksIn();
    db.collection('marks').onSnapshot(s => { marks = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); if (!s.metadata?.fromCache) { loaded = true; marksIn(); } repaint(); names(); }, () => { if (!loaded) marksIn(); });
    db.doc('config/main').onSnapshot(s => { const c = s.exists && s.data(); if (c && FIELDS.every(([k]) => Array.isArray(c[k]))) { cfg = { keywords: [...c.keywords], channels: [...c.channels], accounts: [...c.accounts] }; prep(); if (!typing() && !draft) draw(); } }, () => { }); });
  mcp = await use1('mcp');
  if (!mcp) { conn = { s: 'bad', m: 'Not connected in this view' }; if (view === 'admin') admin(); say('off', `Data from ${clock(D.fetched_at)}. Live reads work inside Claude.`); return; }
  conn = { s: 'wait', m: 'Ready. Press Refresh now to read Reddit.' }; $('go').hidden = false; if (view === 'admin') admin();
  const due = () => { if (!busy && !document.hidden && conn.s !== 'bad' && NOW() - D.fetched_at > 3600) refresh(); }; due(); setInterval(due, 300e3);
}
start();
}
