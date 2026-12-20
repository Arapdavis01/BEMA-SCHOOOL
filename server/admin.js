const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db, normPhone, normEmail } = require('./db');
const { requireRole } = require('./auth');
const { clean, bad } = require('./util');

const router = express.Router();
router.use(requireRole('admin'));

const tempPassword = () => crypto.randomBytes(6).toString('base64url').slice(0, 8);

router.get('/summary', async (req, res) => {
  const [students, teachers, parents, newApplications, openMessages, outstanding] = await Promise.all([
    db.val("SELECT COUNT(*)::int FROM students WHERE active = 1"),
    db.val("SELECT COUNT(*)::int FROM users WHERE role = 'teacher' AND active = 1"),
    db.val("SELECT COUNT(*)::int FROM users WHERE role = 'parent' AND active = 1"),
    db.val("SELECT COUNT(*)::int FROM applications WHERE status = 'New'"),
    db.val("SELECT COUNT(*)::int FROM messages WHERE handled = 0"),
    db.val("SELECT COALESCE(SUM(CASE kind WHEN 'charge' THEN amount ELSE -amount END), 0) FROM fee_entries"),
  ]);
  res.json({ students, teachers, parents, newApplications, openMessages, outstanding });
});

router.get('/classes', async (req, res) => res.json(await db.all('SELECT * FROM classes ORDER BY sort, name')));

// ---- Students
router.get('/students', async (req, res) => res.json(await db.all(`
  SELECT s.*, c.name AS class_name, u.name AS parent_name FROM students s
  JOIN classes c ON c.id = s.class_id LEFT JOIN users u ON u.id = s.parent_id
  WHERE s.active = 1 ORDER BY c.sort, s.name`)));

router.post('/students', async (req, res) => {
  const b = req.body || {};
  const name = clean(b.name, 120);
  if (!name || !b.class_id) return bad(res, 'Enter the student\u2019s name and choose a class.');
  const adm = clean(b.adm_no, 30) || String(await db.val("SELECT COALESCE(MAX(CASE WHEN adm_no ~ '^[0-9]{1,9}$' THEN adm_no::int END), 0) + 1 FROM students"));
  const id = await db.insert('INSERT INTO students (adm_no, name, gender, class_id, parent_id) VALUES (?, ?, ?, ?, ?)',
    adm, name, clean(b.gender, 10), Number(b.class_id), b.parent_id ? Number(b.parent_id) : null);
  res.status(201).json({ id, adm_no: adm });
});

router.put('/students/:id', async (req, res) => {
  const cur = await db.get('SELECT * FROM students WHERE id = ?', req.params.id);
  if (!cur) return bad(res, 'Student not found.', 404);
  const b = req.body || {};
  await db.run('UPDATE students SET name = ?, class_id = ?, parent_id = ?, active = ? WHERE id = ?',
    b.name !== undefined ? clean(b.name, 120) : cur.name,
    b.class_id !== undefined ? Number(b.class_id) : cur.class_id,
    b.parent_id !== undefined ? (b.parent_id ? Number(b.parent_id) : null) : cur.parent_id,
    b.active !== undefined ? (b.active ? 1 : 0) : cur.active, cur.id);
  res.json({ ok: true });
});

// ---- Staff and parents
router.get('/users', async (req, res) => {
  const role = ['teacher', 'parent'].includes(req.query.role) ? req.query.role : null;
  res.json(await db.all(`SELECT u.id, u.name, u.email, u.phone, u.role, u.class_id, u.active, c.name AS class_name,
      (SELECT COUNT(*)::int FROM students s WHERE s.parent_id = u.id AND s.active = 1) AS children
    FROM users u LEFT JOIN classes c ON c.id = u.class_id
    WHERE u.role IN ('teacher','parent') AND (?::text IS NULL OR u.role = ?) ORDER BY u.role, u.name`, role, role));
});

router.post('/users', async (req, res) => {
  const b = req.body || {};
  const name = clean(b.name, 120);
  const email = normEmail(clean(b.email, 120));
  const phone = normPhone(clean(b.phone, 30));
  if (!['teacher', 'parent'].includes(b.role)) return bad(res, 'Choose teacher or parent.');
  if (!name || (!email && !phone)) return bad(res, 'Enter a name and an email or phone number.');
  const temp = tempPassword();
  const id = await db.insert('INSERT INTO users (name, email, phone, role, password_hash, class_id, must_change) VALUES (?, ?, ?, ?, ?, ?, 1)',
    name, email, phone, b.role, bcrypt.hashSync(temp, 10), b.role === 'teacher' && b.class_id ? Number(b.class_id) : null);
  res.status(201).json({ id, temp_password: temp });
});

router.put('/users/:id', async (req, res) => {
  const cur = await db.get("SELECT * FROM users WHERE id = ? AND role IN ('teacher','parent')", req.params.id);
  if (!cur) return bad(res, 'Person not found.', 404);
  const b = req.body || {};
  await db.run('UPDATE users SET name = ?, class_id = ?, active = ? WHERE id = ?',
    b.name !== undefined ? clean(b.name, 120) : cur.name,
    b.class_id !== undefined ? (b.class_id ? Number(b.class_id) : null) : cur.class_id,
    b.active !== undefined ? (b.active ? 1 : 0) : cur.active, cur.id);
  let temp;
  if (b.reset) {
    temp = tempPassword();
    await db.run('UPDATE users SET password_hash = ?, must_change = 1 WHERE id = ?', bcrypt.hashSync(temp, 10), cur.id);
  }
  res.json({ ok: true, temp_password: temp });
});

// ---- Admissions and messages
router.get('/applications', async (req, res) => res.json(await db.all('SELECT * FROM applications ORDER BY created_at DESC, id DESC')));
router.patch('/applications/:id', async (req, res) => {
  const status = clean(req.body?.status, 20);
  if (!['New', 'Contacted', 'Admitted', 'Declined'].includes(status)) return bad(res, 'Unknown status.');
  await db.run('UPDATE applications SET status = ? WHERE id = ?', status, req.params.id);
  res.json({ ok: true });
});
router.get('/messages', async (req, res) => res.json(await db.all('SELECT * FROM messages ORDER BY handled, created_at DESC, id DESC')));
router.patch('/messages/:id', async (req, res) => {
  await db.run('UPDATE messages SET handled = ? WHERE id = ?', req.body?.handled ? 1 : 0, req.params.id);
  res.json({ ok: true });
});

// ---- News and notices
router.get('/news', async (req, res) => res.json(await db.all('SELECT * FROM news ORDER BY created_at DESC, id DESC')));
router.post('/news', async (req, res) => {
  const title = clean(req.body?.title, 150), body = clean(req.body?.body, 4000);
  const category = ['News', 'Event', 'Notice'].includes(req.body?.category) ? req.body.category : 'News';
  if (!title || !body) return bad(res, 'Add a title and the text of the post.');
  res.status(201).json({ id: await db.insert('INSERT INTO news (title, body, category) VALUES (?, ?, ?)', title, body, category) });
});
router.delete('/news/:id', async (req, res) => { await db.run('DELETE FROM news WHERE id = ?', req.params.id); res.json({ ok: true }); });

// ---- Fees
router.get('/fees/balances', async (req, res) => {
  const year = Number(req.query.year) || new Date().getFullYear();
  const term = Number(req.query.term) || 0; // 0 means every term in the year
  res.json(await db.all(`
    SELECT s.id, s.adm_no, s.name, c.name AS class_name, u.phone AS parent_phone,
      COALESCE(SUM(CASE WHEN f.kind = 'charge' THEN f.amount END), 0) AS charged,
      COALESCE(SUM(CASE WHEN f.kind = 'payment' THEN f.amount END), 0) AS paid
    FROM students s JOIN classes c ON c.id = s.class_id LEFT JOIN users u ON u.id = s.parent_id
    LEFT JOIN fee_entries f ON f.student_id = s.id AND f.year = ? AND (?::int = 0 OR f.term = ?)
    WHERE s.active = 1 GROUP BY s.id, s.adm_no, s.name, c.name, c.sort, u.phone ORDER BY c.sort, s.name`, year, term, term));
});

function feeArgs(b) {
  const term = Number(b.term), year = Number(b.year), amount = Number(b.amount);
  if (![1, 2, 3].includes(term) || !year || !(amount > 0)) return null;
  return { term, year, amount };
}
router.post('/fees', async (req, res) => {
  const b = req.body || {}, a = feeArgs(b);
  if (!a || !b.student_id || !['charge', 'payment'].includes(b.kind)) return bad(res, 'Choose a student, term, year and a positive amount.');
  await db.run('INSERT INTO fee_entries (student_id, term, year, kind, amount, ref, note) VALUES (?, ?, ?, ?, ?, ?, ?)',
    Number(b.student_id), a.term, a.year, b.kind, a.amount, clean(b.ref, 60), clean(b.note, 200));
  res.status(201).json({ ok: true });
});
router.post('/fees/charge-class', async (req, res) => {
  const b = req.body || {}, a = feeArgs(b);
  if (!a || !b.class_id) return bad(res, 'Choose a class, term, year and a positive amount.');
  const ids = (await db.all('SELECT id FROM students WHERE class_id = ? AND active = 1', Number(b.class_id))).map((r) => r.id);
  await db.tx(async (t) => {
    for (const id of ids) {
      await t.run("INSERT INTO fee_entries (student_id, term, year, kind, amount, note) VALUES (?, ?, ?, 'charge', ?, ?)",
        id, a.term, a.year, a.amount, clean(b.note, 200) || 'School fees');
    }
  });
  res.status(201).json({ students: ids.length });
});

module.exports = router;
