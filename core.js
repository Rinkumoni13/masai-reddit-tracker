// Shared by the page, the self-hosted server and the daily job, so all three
// read Reddit the same way. No dependencies.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.MRT = make();
})(typeof self !== 'undefined' ? self : this, function () {
  const DEFAULTS = {
    keywords: ['Masai School', 'masaischool', 'Leap by Masai', 'leapbymasai'],
    channels: ['MasaiSchool_in', 'LeapByMasai', 'IITJodhpurBSMgmtTech', 'MBAIndiaCareers'],
    accounts: ['masaischool_in']
  };
  const ACTORS = {
    search: 'red_crawler/reddit-search',
    comments: 'red_crawler/reddit-search-v2',
    feed: 'red_crawler/reddit-content-fetcher'
  };
  const BOTS = /^(automoderator|remindmebot|.*-modteam)$/i;
  const low = s => String(s || '').toLowerCase();
  const quote = k => /\s/.test(k) ? '"' + k.replace(/"/g, '') + '"' : k;

  // The Reddit reads that make up one refresh.
  function jobs(cfg) {
    const q = cfg.keywords.map(quote).join(' OR ');
    return [
      { name: 'Posts that mention us', actor: ACTORS.search, fields: POST_FIELDS,
        input: { search_type: 'posts', search_query: q, search_sort: 'new', search_time_filter: 'year', search_limit: 250 } },
      { name: 'Comments that mention us', actor: ACTORS.comments, fields: COMMENT_FIELDS,
        input: { endpoint: 'search', search_type: 'comments', search_query: q, search_sort: 'new', search_time: 'year', search_limit: 250 } },
      ...cfg.channels.map(c => ({ name: 'r/' + c, channel: c, actor: ACTORS.feed, fields: POST_FIELDS,
        input: { endpoint: 'subreddit_posts', subreddit: c, sort: 'new', limit: 100 } })),
      // Reddit has no "all comments" search, so this asks for very common words.
      ...(cfg.channels.length ? [{ name: 'Comments in our channels', actor: ACTORS.comments, fields: COMMENT_FIELDS,
        input: { endpoint: 'search', search_type: 'comments', search_query: 'the OR a OR to OR you OR is OR it OR for OR and OR i OR masai',
          search_sort: 'new', search_time: 'year', search_subreddit: cfg.channels.join(','), search_limit: 250 } }] : [])
    ];
  }
  const POST_FIELDS = 'id,title,subreddit,permalink,created_utc,score,upvote_ratio,num_comments,removed_by_category,selftext,author,subreddit_subscribers';
  const COMMENT_FIELDS = 'id,createdAt,score,isOP,content.markdown,authorInfo.name,postInfo.id,postInfo.title,postInfo.commentCount,postInfo.subreddit.name';

  // A keyword matches as whole words, with any spacing between them.
  function matcher(cfg) {
    const words = cfg.keywords.map(k => k.trim()).filter(Boolean)
      .map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s_-]*'));
    return words.length ? new RegExp('(^|[^a-z0-9])(' + words.join('|') + ')', 'i') : /$^/;
  }
  // "Masai" alone also counts, except when it is clearly the Maasai people or a place.
  const BARE = /(^|[^a-z0-9])masai(?![a-z])/i, ELSEWHERE = /\b(mara|tribe|warriors?|kenya|tanzania|giraffe|safari|ujiri)\b/i;
  // "the Masai school of thought" and the like is basketball talk about Masai Ujiri.
  const UJIRI = /masai school of (?!technology|coding|tech\b)/i;

  function clean(md) {
    return String(md || '')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x200B;|\u200b/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]+)\]\((?:[^()]|\([^)]*\))*\)/g, '$1')
      .replace(/https?:\/\/\S+/g, ' ').replace(/^\s*[>#]+\s*/gm, '').replace(/\|?:?-+:?\|[-:|]*/g, ' ')
      .replace(/[*_`~\\|]+/g, m => /^_+$/.test(m) ? '_' : ' ').replace(/\s+/g, ' ').trim();
  }
  // Up to `max` characters, opened around the first match so the reader sees why it is here.
  function excerpt(text, re, max) {
    const s = clean(text); if (s.length <= max) return s;
    const at = re ? s.search(re) : 0;
    let from = at > max * .6 ? s.lastIndexOf(' ', at - Math.round(max * .35)) + 1 : 0;
    if (from < 0) from = 0;
    let to = Math.min(s.length, from + max);
    if (to < s.length) to = s.lastIndexOf(' ', to);
    return (from ? '… ' : '') + s.slice(from, to).trim() + (to < s.length ? ' …' : '');
  }

  // The whole text with its paragraphs, for reading an item inside the app.
  function whole(md) {
    const s = String(md || '').split(/\n\s*\n|\n(?=\s*(?:[*•-]|\d+[.)])\s)/).map(clean).filter(Boolean).join('\n');
    return s.length > 4000 ? s.slice(0, s.lastIndexOf(' ', 4000)) + ' …' : s;
  }

  const TOPICS = [
    ['Trust', /\b(scam\w*|fraud\w*|fake|legit|genuine|trust\w*|cheat\w*|mislead\w*|honest review|worth it|beware|avoid)\b/i],
    ['Fees and refunds', /\b(fees?|refund\w*|emi|loan|isa|income share|pay after|pap|₹|lakhs?|price|cost|nbfc)\b/i],
    ['Placements', /\b(placement\w*|placed|jobs?|hiring|salary|lpa|package|interviews?|recruit\w*|offer letter)\b/i],
    ['Teaching', /\b(curriculum|syllabus|mentors?|instructors?|teach\w*|classes|lectures?|course content|assignments?|certificates?)\b/i],
    ['IIT and partner degrees', /\b(iit\w*|iim\w*|bits\w*|mica|degree|b\.?\s?s\.?\b|e&ict)\b/i],
    ['Leap', /\bleap\b/i]
  ];
  const topics = s => TOPICS.filter(t => t[1].test(s)).map(t => t[0]);

  // First guess only. Labels in tones.json (made by reading each item) replace it.
  const BAD = /\b(scam\w*|fraud\w*|fake|cheat\w*|worst|waste|avoid|beware|regret\w*|refund|mislead\w*|pathetic|poor|trap|don'?t (join|go|enrol\w*|trust)|not worth|stay away|useless|terrible|horrible)\b/ig;
  const GOOD = /\b(recommend\w*|great|amazing|helped|helpful|got placed|excellent|best decision|worth it|loved?|good experience|thankful|grateful)\b/ig;
  function guess(s) {
    const b = (s.match(BAD) || []).length, g = (s.match(GOOD) || []).length;
    return b > g ? 'negative' : g > b ? 'positive' : 'neutral';
  }

  // Turns raw actor rows into items. `prev` is the last saved set, `tones` a map of id -> tone.
  function build(rows, cfg, prev, tones, opt) {
    const re = matcher(cfg), own = new Set(cfg.channels.map(low)), us = new Set(cfg.accounts.map(low));
    const old = new Map((prev || []).map(x => [x.id, x])), out = new Map(), members = {}, gone = new Set();
    const now = (opt && opt.now) || Math.floor(Date.now() / 1000);
    const hit = s => !UJIRI.test(s) && (re.test(s) || (BARE.test(s) && !ELSEWHERE.test(s)));
    const g = (o, path) => o[path] !== undefined ? o[path] : path.split('.').reduce((v, k) => v == null ? undefined : v[k], o);
    for (const r of rows) {
      let x;
      if (r.title !== undefined && r.created_utc !== undefined) {
        if (r.removed_by_category) { gone.add(r.id); continue; }
        if (!/^[a-z0-9]+$/i.test(r.id)) continue;
        const full = r.title + '\n' + (r.selftext || '');
        x = { id: r.id, kind: 'post', sub: r.subreddit, author: r.author || '', title: clean(r.title), t: Math.round(r.created_utc),
          score: r.score || 0, ratio: r.upvote_ratio, n: r.num_comments || 0, m: hit(full), text: excerpt(r.selftext, re, 320), _: full,
          url: 'https://www.reddit.com/r/' + r.subreddit + '/comments/' + r.id + '/' };
        if (r.subreddit_subscribers) members[low(r.subreddit)] = r.subreddit_subscribers;
      } else {
        const body = g(r, 'content.markdown'), sub = g(r, 'postInfo.subreddit.name'), pid = String(g(r, 'postInfo.id') || '').replace(/^t3_/, '');
        const id = String(r.id || '').replace(/^t1_/, ''), t = Date.parse(String(r.createdAt || '').replace(/\+0000$/, 'Z')) / 1000;
        if (!body || !sub || !t || !/^[a-z0-9]+$/i.test(id) || !/^[a-z0-9]+$/i.test(pid)) continue;
        x = { id: 'c_' + id, kind: 'comment', sub, author: g(r, 'authorInfo.name') || '', title: clean(g(r, 'postInfo.title')), t: Math.round(t),
          score: r.score || 0, m: hit(body), text: excerpt(body, re, 420), _: body, post: pid,
          url: 'https://www.reddit.com/r/' + sub + '/comments/' + pid + '/comment/' + id + '/' };
      }
      if (!/^[A-Za-z0-9_]+$/.test(x.sub) || BOTS.test(x.author) || /^\[(removed|deleted)\]$/.test(x.text)) continue;
      x.ch = own.has(low(x.sub)); x.us = us.has(low(x.author));
      if (!x.m && !x.ch) continue;
      // The name can sit only inside a link, which the excerpt leaves out.
      if (x.m && !re.test(x.title + ' ' + x.text) && !BARE.test(x.title + ' ' + x.text)) x.link = true;
      const all = x.title + '\n' + x._, body = x.us ? '' : whole(x.kind === 'post' ? r.selftext : x._); delete x._;
      if (body.length > x.text.length + 10) x.full = body;
      x.topics = topics(x.kind === 'post' ? all : x.text);
      const was = old.get(x.id), read = (tones && tones[x.id]) || (was && !was.auto && was.tone !== 'own' && was.tone);
      x.tone = x.us ? 'own' : read || guess(all); if (!x.us && !read) x.auto = true;
      x.first = was ? was.first : now; x.last = now;
      out.set(x.id, x);
    }
    // Search never returns everything each time, so keep what was saved before. Something Reddit
    // should have returned but has not for 14 days was probably deleted, and is dropped.
    const floor = {};
    for (const x of out.values()) floor[x.kind] = Math.min(floor[x.kind] || Infinity, x.t);
    for (const [id, x] of old) {
      if (out.has(id) || gone.has(id)) continue;
      if (x.t > (floor[x.kind] || Infinity) && now - x.last > 14 * 86400) continue;
      const ch = own.has(low(x.sub)), us2 = us.has(low(x.author));
      if (x.m || ch) out.set(id, Object.assign({}, x, { ch, us: us2 }));
    }
    return { items: [...out.values()].sort((a, b) => b.t - a.t), members };
  }
  return { DEFAULTS, ACTORS, jobs, build, matcher, excerpt, clean, low };
});
