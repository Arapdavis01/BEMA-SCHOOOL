const express = require('express');
const { db, subjectsFor, school } = require('./db');
const { requireRole } = require('./auth');
const { clean, isDate, bad } = require('./util');

const router = express.Router();
router.use(requireRole('teacher', 'admin'));

// A teacher works on their own class. An administrator may pick any class.
function classOf(req) {
  const id = req.user.role === 'teacher' ? req.user.class_id : Number(req.query.class_id || req.body?.class_id) || null;
  return id ? db.prepare('SELECT * FROM classes WHERE id = ?').get(id) : null;
}
const rosterIds = (classId) => new Set(db.prepare('SELECT id FROM students WHERE class_id = ? AND active = 1').pluck().all(classId));

router.get('/context', (req, res) => {
  const classes = req.user.role === 'teacher'
    ? db.prepare('SELECT * FROM classes WHERE id = ?').all(req.user.class_id ?? -1)
    : db.prepare('SELECT * FROM classes ORDER BY sort').all();
  res.json({ classes, exams: school.exams });
});

router.get('/roster', (req, res) => {
  const c = classOf(req);
  if (!c) return bad(res, 'No class is assigned to you yet. Ask the administrator.');
  res.json({ class: c, subjects: subjectsFor(c.name),
    students: db.prepare('SELECT id, adm_no, name, gender FROM students WHERE class_id = ? AND active = 1 ORDER BY name').all(c.id) });
});

router.get('/attendance', (req, res) => {
  const c = classOf(req);
  if (!c || !isDate(req.query.date)) return bad(res, 'Choose a class and date.');
  res.json(db.prepare(`SELECT a.student_id, a.status FROM attendance a JOIN students s ON s.id = a.student_id
    WHERE s.class_id = ? AND a.date = ?`).all(c.id, req.query.date));
});

router.post('/attendance', (req, res) => {
  const c = classOf(req), { date, marks } = req.body || {};
  if (!c || !isDate(date) || !Array.isArray(marks)) return bad(res, 'Choose a class and date.');
  const ok = rosterIds(c.id);
  const up = db.prepare(`INSERT INTO attendance (student_id, date, status) VALUES (?, ?, ?)
    ON CONFLICT (student_id, date) DO UPDATE SET status = excluded.status`);
  let saved = 0;
  db.transaction(() => marks.forEach((m) => {
    if (ok.has(Number(m.student_id)) && ['P', 'A', 'L'].includes(m.status)) { up.run(Number(m.student_id), date, m.status); saved++; }
  }))();
  res.json({ saved });
});

router.get('/results', (req, res) => {
  const c = classOf(req);
  const { subject, term, year, exam } = req.query;
  if (!c || !subject || !term || !year || !exam) return bad(res, 'Choose subject, term, year and exam.');
  res.json(db.prepare(`SELECT r.student_id, r.marks FROM results r JOIN students s ON s.id = r.student_id
    WHERE s.class_id = ? AND r.subject = ? AND r.term = ? AND r.year = ? AND r.exam = ?`).all(c.id, subject, Number(term), Number(year), exam));
});

router.post('/results', (req, res) => {
  const c = classOf(req), b = req.body || {};
  const subject = clean(b.subject, 60), exam = clean(b.exam, 30), term = Number(b.term), year = Number(b.year);
  if (!c || !subject || !exam || ![1, 2, 3].includes(term) || !year || !Array.isArray(b.marks)) return bad(res, 'Choose subject, term, year and exam.');
  if (!subjectsFor(c.name).includes(subject) || !school.exams.includes(exam)) return bad(res, 'That subject or exam is not set up for this class.');
  const ok = rosterIds(c.id);
  const up = db.prepare(`INSERT INTO results (student_id, subject, term, year, exam, marks) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (student_id, subject, term, year, exam) DO UPDATE SET marks = excluded.marks`);
  const del = db.prepare('DELETE FROM results WHERE student_id = ? AND subject = ? AND term = ? AND year = ? AND exam = ?');
  let saved = 0;
  try {
    db.transaction(() => b.marks.forEach((m) => {
      const sid = Number(m.student_id);
      if (!ok.has(sid)) return;
      if (m.marks === '' || m.marks === null || m.marks === undefined) { del.run(sid, subject, term, year, exam); return; }
      const v = Number(m.marks);
      if (!(v >= 0 && v <= 100)) throw new Error('Marks must be between 0 and 100.');
      up.run(sid, subject, term, year, exam, v); saved++;
    }))();
  } catch (e) { return bad(res, e.message); }
  res.json({ saved });
});

module.exports = router;
