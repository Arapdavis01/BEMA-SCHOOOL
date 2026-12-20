const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const school = require('./school.json');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, 'bema.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS classes (
  id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE, phone TEXT UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('admin','teacher','parent')),
  password_hash TEXT NOT NULL, class_id INTEGER REFERENCES classes(id),
  active INTEGER NOT NULL DEFAULT 1, must_change INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY, adm_no TEXT UNIQUE NOT NULL, name TEXT NOT NULL, gender TEXT,
  class_id INTEGER NOT NULL REFERENCES classes(id), parent_id INTEGER REFERENCES users(id),
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS results (
  id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject TEXT NOT NULL, term INTEGER NOT NULL, year INTEGER NOT NULL, exam TEXT NOT NULL,
  marks REAL NOT NULL, UNIQUE (student_id, subject, term, year, exam));
CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  date TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('P','A','L')),
  UNIQUE (student_id, date));
CREATE TABLE IF NOT EXISTS fee_entries (
  id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  term INTEGER NOT NULL, year INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('charge','payment')),
  amount REAL NOT NULL CHECK (amount > 0), ref TEXT, note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS news (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'News', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY, child_name TEXT NOT NULL, dob TEXT, gender TEXT,
  class_applying TEXT NOT NULL, parent_name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT,
  notes TEXT, status TEXT NOT NULL DEFAULT 'New', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY, name TEXT, phone TEXT, email TEXT, message TEXT NOT NULL,
  handled INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
`);

// Phone numbers are stored as 2547XXXXXXXX so "0712 345 678" and "+254712345678" match.
function normPhone(p) {
  if (!p) return null;
  const d = String(p).replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('254')) return d;
  if (d.startsWith('0')) return '254' + d.slice(1);
  if (d.length === 9) return '254' + d;
  return d;
}
const normEmail = (e) => (e && String(e).trim() ? String(e).trim().toLowerCase() : null);

function bandFor(className) {
  if (/^(pp|baby|play|nursery)/i.test(className)) return 'ecd';
  const m = /(\d+)/.exec(className);
  const n = m ? Number(m[1]) : 4;
  return n <= 3 ? 'lower' : n <= 6 ? 'upper' : 'junior';
}
const subjectsFor = (className) => school.subjects[bandFor(className)];

// First-run setup: classes and an administrator account.
const insClass = db.prepare('INSERT OR IGNORE INTO classes (name, sort) VALUES (?, ?)');
school.classes.forEach((n, i) => insClass.run(n, i));

if (!db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) {
  const email = normEmail(process.env.ADMIN_EMAIL) || 'admin@bema-school.example';
  const password = process.env.ADMIN_PASSWORD || 'ChangeMe123!';
  db.prepare("INSERT INTO users (name, email, role, password_hash, must_change) VALUES (?, ?, 'admin', ?, 1)")
    .run(process.env.ADMIN_NAME || 'School Administrator', email, bcrypt.hashSync(password, 10));
  console.log(`First run: administrator created. Sign in with ${email} and the ADMIN_PASSWORD from your .env file.`);
}

module.exports = { db, school, normPhone, normEmail, bandFor, subjectsFor };
