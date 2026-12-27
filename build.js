// Vercel: puts only the files a browser needs into public/.
const fs = require('fs'), path = require('path'), at = (...p) => path.join(__dirname, ...p);
fs.mkdirSync(at('public'), { recursive: true });
for (const f of ['app.js', 'core.js', 'styles.css']) fs.copyFileSync(at(f), at('public', f));
fs.writeFileSync(at('public', 'data.js'), ''); // the page asks /api/data instead
const page = fs.readFileSync(at('index.html'), 'utf8'), out = page.replace('<html lang="en">', '<html lang="en" data-server>');
if (out === page) throw new Error('index.html has no <html lang="en"> to mark');
fs.writeFileSync(at('public', 'index.html'), out);
