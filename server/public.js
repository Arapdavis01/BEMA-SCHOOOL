const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { db, school, normPhone, normEmail } = require('./db');
const { clean, bad } = require('./util');

const router = express.Router();
const formLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many submissions from this device. Please try again later or call the school.' } });

router.get('/school', (req, res) => {
  const { name, tagline, address, phone, email, whatsapp, mapQuery, classes } = school;
  res.json({ name, tagline, address, phone, email, whatsapp, mapQuery, classes });
});

router.get('/news', (req, res) => {
  res.json(db.prepare('SELECT id, title, body, category, created_at FROM news ORDER BY created_at DESC, id DESC LIMIT 20').all());
});

router.post('/applications', formLimiter, (req, res) => {
  const b = req.body || {};
  const row = {
    child_name: clean(b.child_name, 120), dob: clean(b.dob, 10), gender: clean(b.gender, 10),
    class_applying: clean(b.class_applying, 30), parent_name: clean(b.parent_name, 120),
    phone: normPhone(clean(b.phone, 30)), email: normEmail(clean(b.email, 120)), notes: clean(b.notes, 1000),
  };
  if (!row.child_name || !row.class_applying || !row.parent_name || !row.phone) {
    return bad(res, 'Please fill in the child\u2019s name, class, your name and your phone number.');
  }
  db.prepare(`INSERT INTO applications (child_name, dob, gender, class_applying, parent_name, phone, email, notes)
              VALUES (@child_name, @dob, @gender, @class_applying, @parent_name, @phone, @email, @notes)`).run(row);
  res.status(201).json({ ok: true });
});

router.post('/contact', formLimiter, (req, res) => {
  const b = req.body || {};
  const row = { name: clean(b.name, 120), phone: normPhone(clean(b.phone, 30)), email: normEmail(clean(b.email, 120)), message: clean(b.message, 2000) };
  if (!row.message || (!row.phone && !row.email)) return bad(res, 'Write your message and add a phone number or email so we can reply.');
  db.prepare('INSERT INTO messages (name, phone, email, message) VALUES (@name, @phone, @email, @message)').run(row);
  res.status(201).json({ ok: true });
});

module.exports = router;
