const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db, normPhone, normEmail } = require('./db');
const { requireRole } = require('./auth');
const { clean, bad } = require('./util');

const router = express.Router();
router.use(requireRole('admin'));

const tempPassword = () => crypto.randomBytes(6).toString('base64url').slice(0, 8);
const one = (sql, ...p) => db.prepare(sql).pluck().get(...p);

router.get('/summary', (req, res) => res.json({
  students: one("SELECT COUNT(*) FROM students WHERE active = 1"),
  teachers: one("SELECT COUNT(*) FROM users WHERE role = 'teacher' AND active = 1"),
  parents: one("SELECT COUNT(*) FROM users WHERE role = 'parent' AND active = 1"),
  newApplications: one("SELECT COUNT(*) FROM applications WHERE status = 'New'"),
  openMessages: one("SELECT COUNT(*) FROM messages WHERE handled = 0"),
  outstanding: one("SELECT COALESCE(SUM(CASE kind WHEN 'charge' THEN amount ELSE -amount END), 0) FROM fee_entries"),
}));

router.get('/classes', (req, res) => res.json(db.prepare('SELECT * FROM classes ORDER BY sort, name').all()));

// ---- Students
router.get('/students', (req, res) => res.json(db.prepare(`
  SELECT s.*, c.name AS class_name, u.name AS parent_name FROM students s
  JOIN classes c ON c.id = s.class_id LEFT JOIN users u ON u.id = s.parent_id
  WHERE s.active = 1 ORDER BY c.sort, s.name`).all()));

router.post('/students', (req, res) => {
  const b = req.body || {};
  const name = clean(b.name, 120);
  if (!name || !b.class_id) return bad(res, 'Enter the student\u2019s name and choose a class.');
  const adm = clean(b.adm_no, 30) || String(one("SELECT COALESCE(MAX(CAST(adm_no AS INTEGER)), 0) + 1 FROM students"));
  const info = db.prepare('INSERT INTO students (adm_no, name, gender, class_id, parent_id) VALUES (?, ?, ?, ?, ?)')
    .run(adm, name, clean(b.gender, 10), Number(b.class_id), b.parent_id ? Number(b.parent_id) : null);
  res.status(201).json({ id: info.lastInsertRowid, adm_no: adm });
});

router.put('/students/:id', (req, res) => {
  const cur = db.prepare('SELECT * FROM students WHERE id = ?').get(req.params.id);
  if (!cur) return bad(res, 'Student not found.', 404);
  const b = req.body || {};
  db.prepare('UPDATE students SET name = ?, class_id = ?, parent_id = ?, active = ? WHERE id = ?').run(
    b.name !== undefined ? clean(b.name, 120) : cur.name,
    b.class_id !== undefined ? Number(b.class_id) : cur.class_id,
    b.parent_id !== undefined ? (b.parent_id ? Number(b.parent_id) : null) : cur.parent_id,
    b.active !== undefined ? (b.active ? 1 : 0) : cur.active, cur.id);
  res.json({ ok: true });
});

// ---- Staff and parents
router.get('/users', (req, res) => {
  const role = ['teacher', 'parent'].includes(req.query.role) ? req.query.role : null;
  res.json(db.prepare(`SELECT u.id, u.name, u.email, u.phone, u.role, u.class_id, u.active, c.name AS class_name,
      (SELECT COUNT(*) FROM students s WHERE s.parent_id = u.id AND s.active = 1) AS children
    FROM users u LEFT JOIN classes c ON c.id = u.class_id
    WHERE u.role IN ('teacher','parent') AND (? IS NULL OR u.role = ?) ORDER BY u.role, u.name`).all(role, role));
});

router.post('/users', (req, res) => {
  const b = req.body || {};
  const name = clean(b.name, 120);
  const email = normEmail(clean(b.email, 120));
  const phone = normPhone(clean(b.phone, 30));
  if (!['teacher', 'parent'].includes(b.role)) return bad(res, 'Choose teacher or parent.');
  if (!name || (!email && !phone)) return bad(res, 'Enter a name and an email or phone number.');
  const temp = tempPassword();
  const info = db.prepare('INSERT INTO users (name, email, phone, role, password_hash, class_id, must_change) VALUES (?, ?, ?, ?, ?, ?, 1)')
    .run(name, email, phone, b.role, bcrypt.hashSync(temp, 10), b.role === 'teacher' && b.class_id ? Number(b.class_id) : null);
  res.status(201).json({ id: info.lastInsertRowid, temp_password: temp });
});

router.put('/users/:id', (req, res) => {
  const cur = db.prepare("SELECT * FROM users WHERE id = ? AND role IN ('teacher','parent')").get(req.params.id);
  if (!cur) return bad(res, 'Person not found.', 404);
  const b = req.body || {};
  db.prepare('UPDATE users SET name = ?, class_id = ?, active = ? WHERE id = ?').run(
    b.name !== undefined ? clean(b.name, 120) : cur.name,
    b.class_id !== undefined ? (b.class_id ? Number(b.class_id) : null) : cur.class_id,
    b.active !== undefined ? (b.active ? 1 : 0) : cur.active, cur.id);
  let temp;
  if (b.reset) {
    temp = tempPassword();
    db.prepare('UPDATE users SET password_hash = ?, must_change = 1 WHERE id = ?').run(bcrypt.hashSync(temp, 10), cur.id);
  }
  res.json({ ok: true, temp_password: temp });
});

// ---- Admissions and messages
router.get('/applications', (req, res) => res.json(db.prepare('SELECT * FROM applications ORDER BY created_at DESC, id DESC').all()));
router.patch('/applications/:id', (req, res) => {
  const status = clean(req.body?.status, 20);
  if (!['New', 'Contacted', 'Admitted', 'Declined'].includes(status)) return bad(res, 'Unknown status.');
  db.prepare('UPDATE applications SET status = ? WHERE id = ?').run(status, req.params.id);
  res.json({ ok: true });
});
router.get('/messages', (req, res) => res.json(db.prepare('SELECT * FROM messages ORDER BY handled, created_at DESC, id DESC').all()));
router.patch('/messages/:id', (req, res) => {
  db.prepare('UPDATE messages SET handled = ? WHERE id = ?').run(req.body?.handled ? 1 : 0, req.params.id);
  res.json({ ok: true });
});

// ---- News and notices
router.get('/news', (req, res) => res.json(db.prepare('SELECT * FROM news ORDER BY created_at DESC, id DESC').all()));
router.post('/news', (req, res) => {
  const title = clean(req.body?.title, 150), body = clean(req.body?.body, 4000);
  const category = ['News', 'Event', 'Notice'].includes(req.body?.category) ? req.body.category : 'News';
  if (!title || !body) return bad(res, 'Add a title and the text of the post.');
  const info = db.prepare('INSERT INTO news (title, body, category) VALUES (?, ?, ?)').run(title, body, category);
  res.status(201).json({ id: info.lastInsertRowid });
});
router.delete('/news/:id', (req, res) => { db.prepare('DELETE FROM news WHERE id = ?').run(req.params.id); res.json({ ok: true }); });

// ---- Fees
router.get('/fees/balances', (req, res) => {
  const year = Number(req.query.year) || new Date().getFullYear();
  const term = Number(req.query.term) || 0; // 0 means every term in the year
  res.json(db.prepare(`
    SELECT s.id, s.adm_no, s.name, c.name AS class_name, u.phone AS parent_phone,
      COALESCE(SUM(CASE WHEN f.kind = 'charge' THEN f.amount END), 0) AS charged,
      COALESCE(SUM(CASE WHEN f.kind = 'payment' THEN f.amount END), 0) AS paid
    FROM students s JOIN classes c ON c.id = s.class_id LEFT JOIN users u ON u.id = s.parent_id
    LEFT JOIN fee_entries f ON f.student_id = s.id AND f.year = ? AND (? = 0 OR f.term = ?)
    WHERE s.active = 1 GROUP BY s.id ORDER BY c.sort, s.name`).all(year, term, term));
});

function feeArgs(b) {
  const term = Number(b.term), year = Number(b.year), amount = Number(b.amount);
  if (![1, 2, 3].includes(term) || !year || !(amount > 0)) return null;
  return { term, year, amount };
}
router.post('/fees', (req, res) => {
  const b = req.body || {}, a = feeArgs(b);
  if (!a || !b.student_id || !['charge', 'payment'].includes(b.kind)) return bad(res, 'Choose a student, term, year and a positive amount.');
  db.prepare('INSERT INTO fee_entries (student_id, term, year, kind, amount, ref, note) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(Number(b.student_id), a.term, a.year, b.kind, a.amount, clean(b.ref, 60), clean(b.note, 200));
  res.status(201).json({ ok: true });
});
router.post('/fees/charge-class', (req, res) => {
  const b = req.body || {}, a = feeArgs(b);
  if (!a || !b.class_id) return bad(res, 'Choose a class, term, year and a positive amount.');
  const ids = db.prepare('SELECT id FROM students WHERE class_id = ? AND active = 1').pluck().all(Number(b.class_id));
  const ins = db.prepare("INSERT INTO fee_entries (student_id, term, year, kind, amount, note) VALUES (?, ?, ?, 'charge', ?, ?)");
  db.transaction(() => ids.forEach((id) => ins.run(id, a.term, a.year, a.amount, clean(b.note, 200) || 'School fees')))();
  res.status(201).json({ students: ids.length });
});

module.exports = router;
