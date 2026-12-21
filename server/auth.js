const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { db, normPhone } = require('./db');
const { clean, bad } = require('./util');
const { ROLES, permsOf, creatable, requirePerm } = require('./permissions');
const { audit } = require('./audit');

const SECRET = process.env.JWT_SECRET || 'dev-only-secret-change-me';
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('Set JWT_SECRET in the environment before running in production.');
}

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, role_label: ROLES[u.role], job_title: u.job_title,
  class_id: u.class_id, must_change: !!u.must_change, permissions: permsOf(u.role), creatable: creatable(u.role) });

async function loadUser(req, res, next) {
  try {
    const token = req.cookies?.bema_token;
    if (token) {
      const { id } = jwt.verify(token, SECRET);
      const u = await db.get('SELECT * FROM users WHERE id = ?', id);
      if (u && u.active) req.user = u;
    }
  } catch { /* invalid or expired token: treat as signed out */ }
  next();
}
const requireRole = (...roles) => (req, res, next) =>
  !req.user ? bad(res, 'Please sign in.', 401)
  : roles.includes(req.user.role) ? next()
  : bad(res, 'You do not have access to this page.', 403);

const router = express.Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Wait a few minutes and try again.' } });

router.post('/login', loginLimiter, async (req, res) => {
  const id = clean(req.body?.identifier, 120);
  const password = String(req.body?.password ?? '');
  if (!id || !password) return bad(res, 'Enter your email or phone number and your password.');
  const u = await db.get('SELECT * FROM users WHERE email = lower(?) OR (phone IS NOT NULL AND phone = ?)', id, normPhone(id));
  if (!u || !u.active || !bcrypt.compareSync(password, u.password_hash)) {
    await audit(req, 'login_failed', id, null);
    return bad(res, 'Email, phone number or password is not correct.', 401);
  }
  const token = jwt.sign({ id: u.id }, SECRET, { expiresIn: '7d' });
  res.cookie('bema_token', token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 24 * 3600 * 1000 });
  await audit(req, 'login', '', u);
  res.json({ user: publicUser(u) });
});

router.post('/logout', (req, res) => { res.clearCookie('bema_token'); res.json({ ok: true }); });

router.get('/me', (req, res) => req.user ? res.json({ user: publicUser(req.user) }) : bad(res, 'Not signed in.', 401));

router.post('/password', async (req, res) => {
  if (!req.user) return bad(res, 'Please sign in.', 401);
  const { current, next } = req.body || {};
  if (!bcrypt.compareSync(String(current ?? ''), req.user.password_hash)) return bad(res, 'Your current password is not correct.');
  if (String(next ?? '').length < 8) return bad(res, 'Use at least 8 characters for the new password.');
  await db.run('UPDATE users SET password_hash = ?, must_change = 0 WHERE id = ?', bcrypt.hashSync(String(next), 10), req.user.id);
  await audit(req, 'password_changed');
  res.json({ ok: true });
});

module.exports = { authRouter: router, loadUser, requireRole, requirePerm };
