const express = require('express');
const { db } = require('./db');
const { requirePerm } = require('./permissions');
const { bad } = require('./util');

const router = express.Router();
router.use(requirePerm('parent.portal'));

const child = (req) => db.get('SELECT s.*, c.name AS class_name FROM students s JOIN classes c ON c.id = s.class_id WHERE s.id = ? AND s.parent_id = ? AND s.active = 1',
  req.params.id, req.user.id);

router.get('/children', async (req, res) => res.json(await db.all(`SELECT s.id, s.adm_no, s.name, c.name AS class_name FROM students s
  JOIN classes c ON c.id = s.class_id WHERE s.parent_id = ? AND s.active = 1 ORDER BY s.name`, req.user.id)));

router.get('/children/:id/results', async (req, res) => {
  const s = await child(req); if (!s) return bad(res, 'Child not found.', 404);
  res.json(await db.all('SELECT subject, term, year, exam, marks FROM results WHERE student_id = ? ORDER BY year DESC, term DESC, subject', s.id));
});

router.get('/children/:id/attendance', async (req, res) => {
  const s = await child(req); if (!s) return bad(res, 'Child not found.', 404);
  const counts = await db.all('SELECT status, COUNT(*)::int AS n FROM attendance WHERE student_id = ? GROUP BY status', s.id);
  const recent = await db.all('SELECT date, status FROM attendance WHERE student_id = ? ORDER BY date DESC LIMIT 30', s.id);
  res.json({ counts, recent });
});

router.get('/children/:id/fees', async (req, res) => {
  const s = await child(req); if (!s) return bad(res, 'Child not found.', 404);
  const entries = await db.all('SELECT id, term, year, kind, amount, ref, note, created_at FROM fee_entries WHERE student_id = ? ORDER BY created_at DESC, id DESC', s.id);
  res.json({ entries, balance: entries.reduce((t, e) => t + (e.kind === 'charge' ? e.amount : -e.amount), 0) });
});

module.exports = router;
