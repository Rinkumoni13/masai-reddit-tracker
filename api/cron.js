// Vercel: the daily refresh (see crons in vercel.json).
const { handle } = require('../service.js');
module.exports = (req, res) => handle(req, res, 'cron');
