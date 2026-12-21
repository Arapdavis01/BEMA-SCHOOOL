const express = require('express');
const { db, subjectsFor, school } = require('./db');
const { requirePerm } = require('./permissions');
const { audit } = require('./audit');
const { clean, isDate, bad } = require('./util');

const router = express.Router();
router.use(requirePerm('class.work'));

// A teacher works on their own class. Principal, head teacher, deputy and administrator may pick any class.
async function classOf(req) {
  const id = req.user.role === 'teacher' ? req.user.class_id : Number(req.query.class_id || req.body?.class_id) || null;
  return id ? db.get('SELECT * FROM classes WHERE id = ?', id) : null;
}
const rosterIds = async (classId) => new Set((await db.all('SELECT id FROM students WHERE class_id = ? AND active = 1', classId)).map((r) => r.id));
const invalid = (msg) => Object.assign(new Error(msg), { expose: true });

router.get('/context', async (req, res) => {
  const classes = req.user.role === 'teacher'
    ? await db.all('SELECT * FROM classes WHERE id = ?', req.user.class_id ?? -1)
    : await db.all('SELECT * FROM classes ORDER BY sort');
  res.json({ classes, exams: school.exams });
});

router.get('/roster', async (req, res) => {
  const c = await classOf(req);
  if (!c) return bad(res, 'No class is assigned to you yet. Ask the administrator.');
  res.json({ class: c, subjects: subjectsFor(c.name),
    students: await db.all('SELECT id, adm_no, name, gender FROM students WHERE class_id = ? AND active = 1 ORDER BY name', c.id) });
});

router.get('/attendance', async (req, res) => {
  const c = await classOf(req);
  if (!c || !isDate(req.query.date)) return bad(res, 'Choose a class and date.');
  res.json(await db.all(`SELECT a.student_id, a.status FROM attendance a JOIN students s ON s.id = a.student_id
    WHERE s.class_id = ? AND a.date = ?`, c.id, req.query.date));
});

router.post('/attendance', async (req, res) => {
  const c = await classOf(req), { date, marks } = req.body || {};
  if (!c || !isDate(date) || !Array.isArray(marks)) return bad(res, 'Choose a class and date.');
  const ok = await rosterIds(c.id);
  let saved = 0;
  await db.tx(async (t) => {
    for (const m of marks) {
      if (ok.has(Number(m.student_id)) && ['P', 'A', 'L'].includes(m.status)) {
        await t.run(`INSERT INTO attendance (student_id, date, status) VALUES (?, ?, ?)
          ON CONFLICT (student_id, date) DO UPDATE SET status = excluded.status`, Number(m.student_id), date, m.status);
        saved++;
      }
    }
  });
  await audit(req, 'attendance_saved', `${c.name}, ${date}`);
  res.json({ saved });
});

router.get('/results', async (req, res) => {
  const c = await classOf(req);
  const { subject, term, year, exam } = req.query;
  if (!c || !subject || !term || !year || !exam) return bad(res, 'Choose subject, term, year and exam.');
  res.json(await db.all(`SELECT r.student_id, r.marks FROM results r JOIN students s ON s.id = r.student_id
    WHERE s.class_id = ? AND r.subject = ? AND r.term = ? AND r.year = ? AND r.exam = ?`, c.id, subject, Number(term), Number(year), exam));
});

router.post('/results', async (req, res) => {
  const c = await classOf(req), b = req.body || {};
  const subject = clean(b.subject, 60), exam = clean(b.exam, 30), term = Number(b.term), year = Number(b.year);
  if (!c || !subject || !exam || ![1, 2, 3].includes(term) || !year || !Array.isArray(b.marks)) return bad(res, 'Choose subject, term, year and exam.');
  if (!subjectsFor(c.name).includes(subject) || !school.exams.includes(exam)) return bad(res, 'That subject or exam is not set up for this class.');
  const ok = await rosterIds(c.id);
  let saved = 0;
  try {
    await db.tx(async (t) => {
      for (const m of b.marks) {
        const sid = Number(m.student_id);
        if (!ok.has(sid)) continue;
        if (m.marks === '' || m.marks === null || m.marks === undefined) {
          await t.run('DELETE FROM results WHERE student_id = ? AND subject = ? AND term = ? AND year = ? AND exam = ?', sid, subject, term, year, exam);
          continue;
        }
        const v = Number(m.marks);
        if (!(v >= 0 && v <= 100)) throw invalid('Marks must be between 0 and 100.');
        await t.run(`INSERT INTO results (student_id, subject, term, year, exam, marks) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT (student_id, subject, term, year, exam) DO UPDATE SET marks = excluded.marks`, sid, subject, term, year, exam, v);
        saved++;
      }
    });
  } catch (e) { if (e.expose) return bad(res, e.message); throw e; }
  await audit(req, 'marks_saved', `${c.name}, ${subject}, ${exam}, term ${term} ${year}`);
  res.json({ saved });
});

module.exports = router;
