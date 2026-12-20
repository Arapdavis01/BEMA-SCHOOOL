# BEMA School website and web app

Public school website plus a login portal for the school office, teachers and parents.
Works on computers and phones, and can be added to a phone's home screen (PWA).

## Run it on your computer (PowerShell)

1. Install Node.js 22 LTS from https://nodejs.org (one time).
2. Open PowerShell in this folder, then:

```powershell
npm install
Copy-Item .env.example .env      # then open .env and change JWT_SECRET and ADMIN_PASSWORD
npm run seed:demo                # optional: sample students, teachers, parents, marks
npm start
```

3. Open http://localhost:3000 (website) and http://localhost:3000/portal (login).

First administrator: the ADMIN_EMAIL and ADMIN_PASSWORD from `.env`. You are asked to change the password at first sign-in.
Demo accounts (only if you ran seed:demo), password `Demo1234!` for all:
teacher4@demo.bema (teacher, Class 4), parent1@demo.bema or phone 0711 000 001 (parent).

### Test on a phone
Phone and computer on the same Wi-Fi. In PowerShell run `ipconfig`, find the IPv4 address (for example 192.168.1.20),
then open `http://192.168.1.20:3000` on the phone. If Windows asks, allow Node.js through the firewall (private networks).

## Put it on GitHub

```powershell
git init
git add .
git commit -m "BEMA School website and web app"
git branch -M main
git remote add origin https://github.com/YOUR-NAME/bema-school.git
git push -u origin main
```
`.gitignore` already keeps `node_modules`, `.env` and the `data` folder (the database) out of GitHub.

## What is in it

| Who | What they can do |
| --- | --- |
| Visitors | Read about the school, apply online, send messages, see news |
| Administrator | Students, teachers and parent accounts, admissions, messages, fees and payments, news |
| Teacher | Class list, daily attendance, marks per subject and test (CBC levels EE, ME, AE, BE) |
| Parent | Own children only: marks, attendance, fee balance and statement, notices |

## Replace before going live
- `server/school.json`: phone, email, WhatsApp number (digits, e.g. 2547XXXXXXXX), address, class list, subjects, tests.
- `public/index.html`: the About text and wording. Add real photos (put files in `public/`).
- Marks cut-offs for levels: `level()` at the top of `public/js/portal.js` (EE 75+, ME 50+, AE 30+, BE below).

## Notes
- Data is stored in `data/bema.db` (SQLite). Back this file up regularly.
- GitHub Pages cannot run this app. It needs a Node.js host (a VPS or a Node hosting service). Set `NODE_ENV=production`, a strong `JWT_SECRET`, and serve over HTTPS.
- Not built yet: M-Pesa STK push, SMS alerts, printable report cards, parent-teacher messaging.
