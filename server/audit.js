const { db } = require('./db');
// Records who did what. Never stops the real action if logging fails.
async function audit(req, action, detail = '', user) {
  const who = user === undefined ? req.user : user;
  try {
    await db.run('INSERT INTO audit_log (user_id, user_name, role, action, detail) VALUES (?, ?, ?, ?, ?)',
      who?.id ?? null, who?.name ?? null, who?.role ?? null, action, String(detail).slice(0, 500));
  } catch (e) { console.error('audit failed:', e.message); }
}
module.exports = { audit };
