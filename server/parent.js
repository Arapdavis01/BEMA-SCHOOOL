const express = require('express');
const { db } = require('./db');
const { requireRole } = require('./auth');
const { bad } = require('./util');

const router = express.Router();
router.use(requireRole('parent'));

const child = (req) => db.prepare('SELECT s.*, c.name AS class_name FROM students s JOIN classes c ON c.id = s.class_id WHERE s.id = ? AND s.parent_id = ? AND s.active = 1')
  .get(req.params.id, req.user.id);

router.get('/children', (req, res) => res.json(db.prepare(`SELECT s.id, s.adm_no, s.name, c.name AS class_name FROM students s
  JOIN classes c ON c.id = s.class_id WHERE s.parent_id = ? AND s.active = 1 ORDER BY s.name`).all(req.user.id)));

router.get('/children/:id/results', (req, res) => {
  const s = child(req); if (!s) return bad(res, 'Child not found.', 404);
  res.json(db.prepare('SELECT subject, term, year, exam, marks FROM results WHERE student_id = ? ORDER BY year DESC, term DESC, subject').all(s.id));
});

router.get('/children/:id/attendance', (req, res) => {
  const s = child(req); if (!s) return bad(res, 'Child not found.', 404);
  const counts = db.prepare('SELECT status, COUNT(*) AS n FROM attendance WHERE student_id = ? GROUP BY status').all(s.id);
  const recent = db.prepare('SELECT date, status FROM attendance WHERE student_id = ? ORDER BY date DESC LIMIT 30').all(s.id);
  res.json({ counts, recent });
});

router.get('/children/:id/fees', (req, res) => {
  const s = child(req); if (!s) return bad(res, 'Child not found.', 404);
  const entries = db.prepare('SELECT id, term, year, kind, amount, ref, note, created_at FROM fee_entries WHERE student_id = ? ORDER BY created_at DESC, id DESC').all(s.id);
  const balance = entries.reduce((t, e) => t + (e.kind === 'charge' ? e.amount : -e.amount), 0);
  res.json({ entries, balance });
});

module.exports = router;
