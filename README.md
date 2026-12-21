# BEMA School website and web app

Public school website plus a login portal for the school office, teachers and parents.
Works on computers and phones, and can be added to a phone's home screen (PWA).

## Run it on your computer (PowerShell)

1. Install Node.js 22 LTS from https://nodejs.org (one time).
2. Create the Supabase database (Deploy step 1 below) and copy its connection string.
3. In this folder:

```powershell
npm install
Copy-Item .env.example .env      # open .env, paste DATABASE_URL, set JWT_SECRET and ADMIN_PASSWORD
npm run seed:demo                # optional: sample data. It writes into the database in DATABASE_URL, so use a test database
npm start
```

4. Open http://localhost:3000 (website) and http://localhost:3000/portal (login).

First administrator: ADMIN_EMAIL and ADMIN_PASSWORD from `.env`. You are asked to change the password at first sign-in.
Demo accounts (only if you ran seed:demo), password `Demo1234!`: teacher4@demo.bema (teacher), parent1@demo.bema or phone 0711 000 001 (parent).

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

## Accounts and roles

| Role | What they do in the system |
| --- | --- |
| Administrator | Looks after the system. Creates every kind of account and can see and do everything. |
| Director | Sees reports, finances, suppliers and the activity log. Approves purchases. |
| Manager | Runs operations: creates teacher, support staff and parent accounts, manages suppliers, store, visitors and staff attendance, approves purchases. |
| Principal | Sees students, staff, money and discipline. Works across every class. |
| Head teacher | Manages students, admissions, notices and discipline. Works across every class. |
| Deputy head teacher | Discipline, attendance, visitors and notices. Works across every class. |
| Bursar | Records fee payments, pays approved purchases, keeps supplier and store records. |
| Teacher | Own class only: attendance, marks and discipline reports. |
| Support staff | Security, kitchen and others: notices, visitor book and store use. |
| Parent | Own children only: marks, attendance, fees and notices. |

The Administrator can change what each role may do in the portal under **Roles**: tick or untick a box and it applies immediately.
Changes are saved in the database, shown in yellow, and written to the activity log. Reset buttons put a role (or everything) back to the defaults in `server/permissions.js`.
The Administrator and Parent columns, the parent portal, and changing roles are locked for safety. Other staff see the table but cannot edit it.
Only the Administrator can create Director, Manager, Principal, Head teacher, Deputy, Bursar and Administrator accounts.

## Modules

Students, admissions, fees and payments, class attendance, marks (CBC levels), notices, suppliers, purchase requests
(requested, approved by a different person, then paid by the bursar), store stock with low-stock warnings, visitor book,
discipline records, staff attendance, finance summary, and an activity log of who did what.

The database upgrades itself when the server starts, so an existing Supabase database keeps all its data.

Demo accounts (after `npm run seed:demo`, password `Demo1234!` for all): director@demo.bema, manager@demo.bema, principal@demo.bema,
head@demo.bema, deputy@demo.bema, bursar@demo.bema, teacher4@demo.bema, security@demo.bema, cook@demo.bema, parent1@demo.bema.

## Replace before going live
- `server/school.json`: phone, email, WhatsApp number (digits, e.g. 2547XXXXXXXX), address, class list, subjects, tests.
- `public/index.html`: the About text and wording. Add real photos (put files in `public/`).
- Marks cut-offs for levels: `level()` at the top of `public/js/portal.js` (EE 75+, ME 50+, AE 30+, BE below).

## Notes
- Data lives in your Supabase Postgres database. Use Supabase's backup options for it.
- Not built yet: M-Pesa STK push, SMS alerts, printable report cards, parent-teacher messaging.

## Deploy: Supabase (database) + Render (backend) + Vercel (frontend)

How the pieces connect: the browser talks only to your Vercel address. Vercel serves the pages from `public/`
and forwards every `/api/...` request to Render (the rewrite in `vercel.json`). Render talks to Supabase.
Because the browser only ever sees one address, sign-in cookies work on phones and in Safari without extra settings.

### 1. Supabase
1. Create a project and save the database password.
2. Click Connect (top of the project page) and copy the Session pooler connection string. It looks like
   `postgresql://postgres.PROJECTREF:[YOUR-PASSWORD]@aws-0-REGION.pooler.supabase.com:5432/postgres`.
   Use the pooler string, not the "Direct connection": Render needs IPv4 and the direct one is IPv6 only.
3. Replace `[YOUR-PASSWORD]` with your password. If it has symbols such as `@ # / :` replace them with
   URL codes (`@` = `%40`, `#` = `%23`, `/` = `%2F`, `:` = `%3A`), or reset to a simple password.
4. The tables are created automatically the first time the backend starts. You never use Supabase's API keys.

### 2. Render (Web Service from your GitHub repo)
| Setting | Value |
| --- | --- |
| Runtime | Node |
| Build command | `npm install` |
| Start command | `npm start` |
| Health check path | `/api/health` |

Environment variables on Render:

| Name | Value |
| --- | --- |
| `DATABASE_URL` | the Supabase Session pooler string from step 1 |
| `JWT_SECRET` | a long random text (see below to generate one) |
| `ADMIN_NAME` | School Administrator |
| `ADMIN_EMAIL` | the office email you will sign in with |
| `ADMIN_PASSWORD` | a strong first password (you must change it at first sign-in) |
| `NODE_ENV` | `production` |
| `NODE_VERSION` | `22` |
| `TRUST_PROXY` | `2` |

Generate a secret in PowerShell: `[Convert]::ToBase64String((1..48 | ForEach-Object { Get-Random -Maximum 256 }) -as [byte[]])`

Do not set `PORT`; Render sets it. When the deploy finishes, open `https://YOUR-RENDER-NAME.onrender.com/api/health`. It should show `{"ok":true}`.

### 3. Vercel
1. `vercel.json` already points to `bema-schoool.onrender.com`. If your Render address is different, change it there, then commit and push to GitHub.
2. In Vercel import the same GitHub repo. Framework preset: Other. Leave Build Command empty. `vercel.json` already sets the Output Directory to `public`.
3. Vercel needs no environment variables.

### 4. Test after deploying
1. `https://YOUR-VERCEL-ADDRESS/` shows the website, and the News section loads.
2. `https://YOUR-VERCEL-ADDRESS/api/news` shows JSON (this proves the Vercel to Render link).
3. `/portal`: sign in as the administrator, set a new password, add a class teacher, a parent and a student.
4. Send the admission form on the website, then check Applications in the portal and the `applications` table in Supabase.
5. Open the site on a phone and sign in as a parent.

If something fails: Render dashboard, Logs. A page that loads but shows "Something went wrong" is almost always `DATABASE_URL` (wrong password or the Direct string).

Free hosting notes: a free Render service may sleep when idle, so the first visit after a quiet period can take about a minute.
`TRUST_PROXY=2` makes sign-in limits count each visitor separately. If many people ever get "Too many sign-in attempts", tell the developer.
