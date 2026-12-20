// Small helpers shared by the route files.
const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s));
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
module.exports = { clean, isDate, bad };
