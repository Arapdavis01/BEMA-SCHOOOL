// Fills the database with sample people and records so you can try every screen.
// Run with: npm run seed:demo   (safe to run once; it stops if demo data exists)
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { db, subjectsFor, school } = require('./db');

if (db.prepare("SELECT 1 FROM users WHERE email = 'teacher4@demo.bema'").get()) {
  console.log('Demo data is already loaded.'); process.exit(0);
}
const hash = bcrypt.hashSync('Demo1234!', 10);
const cls = (n) => db.prepare('SELECT * FROM classes WHERE name = ?').get(n);
const addUser = db.prepare("INSERT INTO users (name, email, phone, role, password_hash, class_id) VALUES (?, ?, ?, ?, ?, ?)");
const year = new Date().getFullYear();

db.transaction(() => {
  addUser.run('Mr. Kiprop (Class 4)', 'teacher4@demo.bema', null, 'teacher', hash, cls('Class 4').id);
  addUser.run('Ms. Chebet (PP2)', 'teacher.pp2@demo.bema', null, 'teacher', hash, cls('PP2').id);
  const p1 = addUser.run('Mercy Jeptoo', 'parent1@demo.bema', '254711000001', 'parent', hash, null).lastInsertRowid;
  const p2 = addUser.run('Joseph Kibet', null, '254711000002', 'parent', hash, null).lastInsertRowid;
  const addStu = db.prepare('INSERT INTO students (adm_no, name, gender, class_id, parent_id) VALUES (?, ?, ?, ?, ?)');
  const kids = [
    ['101', 'Faith Jeptoo', 'Girl', 'Class 4', p1], ['102', 'Brian Kibet', 'Boy', 'Class 4', p2],
    ['103', 'Cynthia Chepkoech', 'Girl', 'Class 4', null], ['104', 'Dennis Kiplagat', 'Boy', 'Class 4', null],
    ['105', 'Ivy Jeptoo', 'Girl', 'PP2', p1], ['106', 'Samuel Rotich', 'Boy', 'PP2', null],
  ].map(([a, n, g, c, p]) => ({ id: addStu.run(a, n, g, cls(c).id, p).lastInsertRowid, c }));

  const addRes = db.prepare('INSERT INTO results (student_id, subject, term, year, exam, marks) VALUES (?, ?, 3, ?, ?, ?)');
  const addAtt = db.prepare('INSERT INTO attendance (student_id, date, status) VALUES (?, ?, ?)');
  const addFee = db.prepare('INSERT INTO fee_entries (student_id, term, year, kind, amount, ref, note) VALUES (?, 3, ?, ?, ?, ?, ?)');
  kids.forEach((k, i) => {
    subjectsFor(k.c).forEach((s, j) => school.exams.slice(0, 2).forEach((e, x) => addRes.run(k.id, s, year, e, 35 + ((i * 17 + j * 11 + x * 7) % 60))));
    for (let d = 1; d <= 10; d++) addAtt.run(k.id, new Date(Date.now() - d * 864e5).toISOString().slice(0, 10), (i + d) % 9 === 0 ? 'A' : 'P');
    addFee.run(k.id, year, 'charge', 12000, null, 'School fees');
    if (i % 2 === 0) addFee.run(k.id, year, 'payment', 8000, 'MPESA-DEMO' + i, 'Paid via M-Pesa');
  });
  const addNews = db.prepare('INSERT INTO news (title, body, category) VALUES (?, ?, ?)');
  addNews.run('Welcome to the new BEMA School website', 'Parents can now apply online and follow marks, attendance and fees from the portal.', 'News');
  addNews.run('Parents meeting', 'All parents are invited to the school for the end of term meeting. Please check the date with the class teacher.', 'Event');
})();
console.log('Demo data loaded. Password for every demo account: Demo1234!');
console.log('  Teacher: teacher4@demo.bema   Parent: parent1@demo.bema (or phone 0711000001)');
