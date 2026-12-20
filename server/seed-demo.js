// Fills the database with sample people and records so you can try every screen.
// WARNING: it writes to whatever database DATABASE_URL points at. Use it on a test database.
// Run with: npm run seed:demo
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { db, init, pool, subjectsFor, school } = require('./db');

(async () => {
  await init();
  if (await db.get("SELECT 1 FROM users WHERE email = 'teacher4@demo.bema'")) { console.log('Demo data is already loaded.'); return; }
  const hash = bcrypt.hashSync('Demo1234!', 10);
  const year = new Date().getFullYear();
  await db.tx(async (t) => {
    const cls = (n) => t.get('SELECT * FROM classes WHERE name = ?', n);
    const addUser = (name, email, phone, role, classId) =>
      t.insert('INSERT INTO users (name, email, phone, role, password_hash, class_id) VALUES (?, ?, ?, ?, ?, ?)', name, email, phone, role, hash, classId);
    await addUser('Mr. Kiprop (Class 4)', 'teacher4@demo.bema', null, 'teacher', (await cls('Class 4')).id);
    await addUser('Ms. Chebet (PP2)', 'teacher.pp2@demo.bema', null, 'teacher', (await cls('PP2')).id);
    const p1 = await addUser('Mercy Jeptoo', 'parent1@demo.bema', '254711000001', 'parent', null);
    const p2 = await addUser('Joseph Kibet', null, '254711000002', 'parent', null);
    const kids = [];
    for (const [a, n, g, c, p] of [
      ['101', 'Faith Jeptoo', 'Girl', 'Class 4', p1], ['102', 'Brian Kibet', 'Boy', 'Class 4', p2],
      ['103', 'Cynthia Chepkoech', 'Girl', 'Class 4', null], ['104', 'Dennis Kiplagat', 'Boy', 'Class 4', null],
      ['105', 'Ivy Jeptoo', 'Girl', 'PP2', p1], ['106', 'Samuel Rotich', 'Boy', 'PP2', null]]) {
      kids.push({ id: await t.insert('INSERT INTO students (adm_no, name, gender, class_id, parent_id) VALUES (?, ?, ?, ?, ?)', a, n, g, (await cls(c)).id, p), c });
    }
    for (const [i, k] of kids.entries()) {
      for (const [j, s] of subjectsFor(k.c).entries()) for (const [x, e] of school.exams.slice(0, 2).entries()) {
        await t.run('INSERT INTO results (student_id, subject, term, year, exam, marks) VALUES (?, ?, 3, ?, ?, ?)', k.id, s, year, e, 35 + ((i * 17 + j * 11 + x * 7) % 60));
      }
      for (let d = 1; d <= 10; d++) {
        await t.run('INSERT INTO attendance (student_id, date, status) VALUES (?, ?, ?)', k.id, new Date(Date.now() - d * 864e5).toISOString().slice(0, 10), (i + d) % 9 === 0 ? 'A' : 'P');
      }
      await t.run("INSERT INTO fee_entries (student_id, term, year, kind, amount, note) VALUES (?, 3, ?, 'charge', 12000, 'School fees')", k.id, year);
      if (i % 2 === 0) await t.run("INSERT INTO fee_entries (student_id, term, year, kind, amount, ref, note) VALUES (?, 3, ?, 'payment', 8000, ?, 'Paid via M-Pesa')", k.id, year, 'MPESA-DEMO' + i);
    }
    await t.run('INSERT INTO news (title, body, category) VALUES (?, ?, ?)', 'Welcome to the new BEMA School website', 'Parents can now apply online and follow marks, attendance and fees from the portal.', 'News');
    await t.run('INSERT INTO news (title, body, category) VALUES (?, ?, ?)', 'Parents meeting', 'All parents are invited to the school for the end of term meeting. Please check the date with the class teacher.', 'Event');
  });
  console.log('Demo data loaded. Password for every demo account: Demo1234!');
  console.log('  Teacher: teacher4@demo.bema   Parent: parent1@demo.bema (or phone 0711000001)');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => pool.end());
