// Vercel: every /api/... address lands here (see rewrites in vercel.json).
const { handle } = require('../service.js');
module.exports = (req, res) => { const u = new URL(req.url, 'http://x'); return handle(req, res, u.searchParams.get('p') || u.pathname.replace(/^\/api\//, '')); };
