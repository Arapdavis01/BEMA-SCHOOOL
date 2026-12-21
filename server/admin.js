const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db, normPhone, normEmail } = require('./db');
const { requirePerm, requireStaff, creatable, ROLES } = require('./permissions');
const { audit } = require('./audit');
const { clean, bad } = require('./util');

const router = express.Router();
const tempPassword = () => crypto.randomBytes(6).toString('base64url').slice(0, 8);

router.get('/classes', requireStaff, async (req, res) => res.json(await db.all('SELECT * FROM classes ORDER BY sort, name')));

// ---- Students
router.get('/students', requirePerm('students.view'), async (req, res) => res.json(await db.all(`
  SELECT s.*, c.name AS class_name, u.name AS parent_name FROM students s
  JOIN classes c ON c.id = s.class_id LEFT JOIN users u ON u.id = s.parent_id
  WHERE s.active = 1 ORDER BY c.sort, s.name`)));

router.post('/students', requirePerm('students.manage'), async (req, res) => {
  const b = req.body || {};
  const name = clean(b.name, 120);
  if (!name || !b.class_id) return bad(res, 'Enter the student\u2019s name and choose a class.');
  const adm = clean(b.adm_no, 30) || String(await db.val("SELECT COALESCE(MAX(CASE WHEN adm_no ~ '^[0-9]{1,9}$' THEN adm_no::int END), 0) + 1 FROM students"));
  const id = await db.insert('INSERT INTO students (adm_no, name, gender, class_id, parent_id) VALUES (?, ?, ?, ?, ?)',
    adm, name, clean(b.gender, 10), Number(b.class_id), b.parent_id ? Number(b.parent_id) : null);
  await audit(req, 'student_added', `${name}, admission ${adm}`);
  res.status(201).json({ id, adm_no: adm });
});

router.put('/students/:id', requirePerm('students.manage'), async (req, res) => {
  const cur = await db.get('SELECT * FROM students WHERE id = ?', req.params.id);
  if (!cur) return bad(res, 'Student not found.', 404);
  const b = req.body || {};
  await db.run('UPDATE students SET name = ?, class_id = ?, parent_id = ?, active = ? WHERE id = ?',
    b.name !== undefined ? clean(b.name, 120) : cur.name,
    b.class_id !== undefined ? Number(b.class_id) : cur.class_id,
    b.parent_id !== undefined ? (b.parent_id ? Number(b.parent_id) : null) : cur.parent_id,
    b.active !== undefined ? (b.active ? 1 : 0) : cur.active, cur.id);
  await audit(req, b.active === false ? 'student_archived' : 'student_updated', `${cur.name}, admission ${cur.adm_no}`);
  res.json({ ok: true });
});

// ---- Accounts: staff, teachers, parents
router.get('/users', requirePerm('people.view'), async (req, res) => {
  const role = ROLES[req.query.role] ? req.query.role : null;
  res.json(await db.all(`SELECT u.id, u.name, u.email, u.phone, u.role, u.job_title, u.class_id, u.active, c.name AS class_name,
      (SELECT COUNT(*)::int FROM students s WHERE s.parent_id = u.id AND s.active = 1) AS children
    FROM users u LEFT JOIN classes c ON c.id = u.class_id
    WHERE (?::text IS NULL OR u.role = ?) ORDER BY u.role, u.name`, role, role));
});

router.post('/users', requirePerm('people.manage'), async (req, res) => {
  const b = req.body || {};
  const name = clean(b.name, 120), email = normEmail(clean(b.email, 120)), phone = normPhone(clean(b.phone, 30));
  if (!creatable(req.user.role).includes(b.role)) return bad(res, 'You cannot create that kind of account.', 403);
  if (!name || (!email && !phone)) return bad(res, 'Enter a name and an email or phone number.');
  const temp = tempPassword();
  const id = await db.insert('INSERT INTO users (name, email, phone, role, job_title, password_hash, class_id, must_change) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
    name, email, phone, b.role, clean(b.job_title, 80) || null, bcrypt.hashSync(temp, 10), b.role === 'teacher' && b.class_id ? Number(b.class_id) : null);
  await audit(req, 'account_created', `${ROLES[b.role]}: ${name}`);
  res.status(201).json({ id, temp_password: temp });
});

router.put('/users/:id', requirePerm('people.manage'), async (req, res) => {
  const cur = await db.get('SELECT * FROM users WHERE id = ?', req.params.id);
  if (!cur) return bad(res, 'Person not found.', 404);
  if (!creatable(req.user.role).includes(cur.role)) return bad(res, 'You cannot change that kind of account.', 403);
  const b = req.body || {};
  if (b.active === false && cur.id === req.user.id) return bad(res, 'You cannot deactivate your own account.');
  await db.run('UPDATE users SET name = ?, job_title = ?, class_id = ?, active = ? WHERE id = ?',
    b.name !== undefined ? clean(b.name, 120) : cur.name,
    b.job_title !== undefined ? (clean(b.job_title, 80) || null) : cur.job_title,
    b.class_id !== undefined ? (b.class_id ? Number(b.class_id) : null) : cur.class_id,
    b.active !== undefined ? (b.active ? 1 : 0) : cur.active, cur.id);
  let temp;
  if (b.reset) {
    temp = tempPassword();
    await db.run('UPDATE users SET password_hash = ?, must_change = 1 WHERE id = ?', bcrypt.hashSync(temp, 10), cur.id);
    await audit(req, 'password_reset', cur.name);
  }
  if (b.active !== undefined && !!b.active !== !!cur.active) await audit(req, b.active ? 'account_activated' : 'account_deactivated', cur.name);
  res.json({ ok: true, temp_password: temp });
});

// ---- Admissions and messages
router.get('/applications', requirePerm('applications.view'), async (req, res) => res.json(await db.all('SELECT * FROM applications ORDER BY created_at DESC, id DESC')));
router.patch('/applications/:id', requirePerm('applications.manage'), async (req, res) => {
  const status = clean(req.body?.status, 20);
  if (!['New', 'Contacted', 'Admitted', 'Declined'].includes(status)) return bad(res, 'Unknown status.');
  await db.run('UPDATE applications SET status = ? WHERE id = ?', status, req.params.id);
  await audit(req, 'application_status', `#${req.params.id} to ${status}`);
  res.json({ ok: true });
});
router.get('/messages', requirePerm('messages.view'), async (req, res) => res.json(await db.all('SELECT * FROM messages ORDER BY handled, created_at DESC, id DESC')));
router.patch('/messages/:id', requirePerm('messages.manage'), async (req, res) => {
  await db.run('UPDATE messages SET handled = ? WHERE id = ?', req.body?.handled ? 1 : 0, req.params.id);
  res.json({ ok: true });
});

// ---- Notices
router.post('/news', requirePerm('news.manage'), async (req, res) => {
  const title = clean(req.body?.title, 150), body = clean(req.body?.body, 4000);
  const category = ['News', 'Event', 'Notice'].includes(req.body?.category) ? req.body.category : 'News';
  if (!title || !body) return bad(res, 'Add a title and the text of the post.');
  const id = await db.insert('INSERT INTO news (title, body, category) VALUES (?, ?, ?)', title, body, category);
  await audit(req, 'notice_posted', title);
  res.status(201).json({ id });
});
router.delete('/news/:id', requirePerm('news.manage'), async (req, res) => {
  await db.run('DELETE FROM news WHERE id = ?', req.params.id);
  await audit(req, 'notice_deleted', `#${req.params.id}`);
  res.json({ ok: true });
});

// ---- Fees
router.get('/fees/balances', requirePerm('fees.view'), async (req, res) => {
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
router.post('/fees', requirePerm('fees.manage'), async (req, res) => {
  const b = req.body || {}, a = feeArgs(b);
  if (!a || !b.student_id || !['charge', 'payment'].includes(b.kind)) return bad(res, 'Choose a student, term, year and a positive amount.');
  await db.run('INSERT INTO fee_entries (student_id, term, year, kind, amount, ref, note) VALUES (?, ?, ?, ?, ?, ?, ?)',
    Number(b.student_id), a.term, a.year, b.kind, a.amount, clean(b.ref, 60), clean(b.note, 200));
  const who = await db.val('SELECT name FROM students WHERE id = ?', Number(b.student_id));
  await audit(req, b.kind === 'payment' ? 'fee_payment' : 'fee_charge', `${who}: KES ${a.amount}, term ${a.term} ${a.year}${b.ref ? ', ref ' + clean(b.ref, 60) : ''}`);
  res.status(201).json({ ok: true });
});
router.post('/fees/charge-class', requirePerm('fees.manage'), async (req, res) => {
  const b = req.body || {}, a = feeArgs(b);
  if (!a || !b.class_id) return bad(res, 'Choose a class, term, year and a positive amount.');
  const ids = (await db.all('SELECT id FROM students WHERE class_id = ? AND active = 1', Number(b.class_id))).map((r) => r.id);
  await db.tx(async (t) => {
    for (const id of ids) {
      await t.run("INSERT INTO fee_entries (student_id, term, year, kind, amount, note) VALUES (?, ?, ?, 'charge', ?, ?)",
        id, a.term, a.year, a.amount, clean(b.note, 200) || 'School fees');
    }
  });
  await audit(req, 'fee_charge_class', `${ids.length} students: KES ${a.amount} each, term ${a.term} ${a.year}`);
  res.status(201).json({ students: ids.length });
});

module.exports = router;
