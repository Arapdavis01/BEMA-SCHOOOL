require('dotenv').config();
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const { init } = require('./db');
const { loadPermissions } = require('./permstore');
const { authRouter, loadUser } = require('./auth');

const app = express();
app.disable('x-powered-by');
// Behind Render (and Vercel's proxy) the real visitor address is in X-Forwarded-For.
// TRUST_PROXY is how many proxy hops to trust. See the README.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
  next();
});

app.use('/api', loadUser);
app.use('/api', require('./public'));
app.use('/api/auth', authRouter);
app.use('/api/admin', require('./admin'));
app.use('/api/staff', require('./staff'));
app.use('/api/parent', require('./parent'));
app.use('/api', require('./modules'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

app.use((err, req, res, next) => {
  if (err.code === '23505') return res.status(409).json({ error: 'That already exists (for example the same admission number, email or phone number).' });
  if (err.code === '23503' || err.code === '22P02' || err.code === '22003') return res.status(400).json({ error: 'Some of the information sent is not valid.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request could not be read.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
init().then(loadPermissions).then(() => {
  setInterval(() => loadPermissions().catch((e) => console.error('permission refresh failed:', e.message)), 30000).unref();
  return app.listen(PORT, HOST, () => {
  console.log(`BEMA School is running at http://localhost:${PORT}`);
  console.log(`Staff and parent portal: http://localhost:${PORT}/portal`);
  });
}).catch((e) => { console.error('Could not start. Check DATABASE_URL.\n', e.message); process.exit(1); });
