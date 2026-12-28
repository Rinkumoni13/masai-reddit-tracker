// Masai Reddit Tracker, self-hosted. Node 18+, no packages.   ADMIN_PASSWORD=... node server.js
const http = require('http'), fs = require('fs'), path = require('path'), { handle, refreshIfDue, HEAD } = require('./service.js');
const PORT = +process.env.PORT || 3000, TYPES = { 'index.html': 'text/html', 'app.js': 'text/javascript', 'core.js': 'text/javascript', 'styles.css': 'text/css' };
const CSP = JSON.parse(fs.readFileSync(path.join(__dirname, 'vercel.json'), 'utf8')).headers[0].headers.find(h => h.key === 'Content-Security-Policy').value;

http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname, send = (code, type, body) => { res.writeHead(code, { ...HEAD, 'Content-Security-Policy': CSP, 'Content-Type': type + '; charset=utf-8' }); res.end(body); };
  if (p.startsWith('/api/')) return handle(req, res, p.slice(5));
  const f = p === '/' ? 'index.html' : p.slice(1); 
  if (f === 'data.js') return send(200, 'text/javascript', ''); // the page asks /api/data here
  if (!Object.hasOwn(TYPES, f)) return send(404, 'application/json', '{"error":"Not found."}');
  let out = fs.readFileSync(path.join(__dirname, f), 'utf8');
  if (f === 'index.html') out = out.replace('<html lang="en">', '<html lang="en" data-server>');
  send(200, TYPES[f], out);
}).listen(PORT, () => console.log('Masai Reddit Tracker on http://localhost:' + PORT));
const due = () => refreshIfDue().catch(e => console.error(e.message));
setInterval(due, 300e3); setTimeout(due, 2000);
