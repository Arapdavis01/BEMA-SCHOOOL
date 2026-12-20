'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => 'KES ' + Math.round(Number(n || 0)).toLocaleString('en-KE');
const YEAR = new Date().getFullYear();
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const fd = (form) => Object.fromEntries(new FormData(form).entries());
const opts = (arr, sel = '', v = 'id', l = 'name') => arr.map((o) => `<option value="${esc(o[v])}"${String(o[v]) === String(sel) ? ' selected' : ''}>${esc(o[l])}</option>`).join('');
const termOpts = (sel, all) => (all ? `<option value="0"${sel == 0 ? ' selected' : ''}>All terms</option>` : '') + [1, 2, 3].map((t) => `<option value="${t}"${t == sel ? ' selected' : ''}>Term ${t}</option>`).join('');
const contact = (p) => p.phone ? `+${esc(p.phone)}` : esc(p.email || '');

// CBC performance levels for primary marks (adjust the cut-offs here if the school uses different ones)
const level = (m) => (m >= 75 ? 'EE' : m >= 50 ? 'ME' : m >= 30 ? 'AE' : 'BE');
const LEVEL_NAME = { EE: 'Exceeding expectations', ME: 'Meeting expectations', AE: 'Approaching expectations', BE: 'Below expectations' };
const EXAM_ORDER = ['Opener', 'Mid-term', 'End of term'];

const state = { user: null };

// Password field with a show/hide eye button (inline SVG icons)
const ICON = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const EYE = ICON('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>');
const EYE_OFF = ICON('<path d="M3 3l18 18"/><path d="M10.6 6.1A10.5 10.5 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.2"/><path d="M6.7 6.7C3.9 8.5 2 12 2 12s3.6 7 10 7c1.6 0 3-.4 4.3-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>');
const pw = (label, name, auto, extra = '') => `<label>${label}<span class="pw"><input type="password" name="${name}" autocomplete="${auto}" ${extra} required><button type="button" class="eye" aria-label="Show password" aria-pressed="false">${EYE}</button></span></label>`;
document.addEventListener('click', (e) => {
  const b = e.target.closest('.eye'); if (!b) return;
  const input = $('input', b.parentElement), show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  b.innerHTML = show ? EYE_OFF : EYE;
  b.setAttribute('aria-pressed', String(show));
  b.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
});
const root = $('#root');

function toast(msg, bad) {
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : ''); t.setAttribute('role', 'status'); t.textContent = msg;
  document.body.append(t); setTimeout(() => t.remove(), 3500);
}
async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch('/api' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && state.user && path !== '/auth/login') { state.user = null; showLogin('Your session ended. Please sign in again.'); }
    throw new Error(data.error || 'Something went wrong. Please try again.');
  }
  return data;
}
// Runs an action, shows errors as a toast, and keeps the button from being pressed twice.
async function act(btn, fn) {
  if (btn) btn.disabled = true;
  try { await fn(); } catch (e) { toast(e.message, true); }
  if (btn && btn.isConnected) btn.disabled = false;
}

/* ---------- Sign in ---------- */
function showLogin(msg) {
  document.title = 'Sign in | BEMA School';
  root.innerHTML = `<div class="login-box">
    <a class="brand" href="/" style="margin-bottom:1.2rem"><img src="/logo.png" alt="" width="40" height="46">BEMA School</a>
    <div class="card"><h1 style="font-size:1.7rem">Sign in</h1>
      <p class="muted">Parents, teachers and the school office.</p>
      ${msg ? `<p class="notice err">${esc(msg)}</p>` : ''}
      <form class="stack" id="lf">
        <label>Phone number or email<input name="identifier" autocomplete="username" required></label>
        ${pw('Password', 'password', 'current-password')}
        <p class="notice err" id="le" hidden></p>
        <button class="btn" type="submit">Sign in</button>
      </form></div>
    <p style="margin-top:1rem"><a href="/">Back to the school website</a></p></div>`;
  $('#lf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button', e.target), err = $('#le'); err.hidden = true; btn.disabled = true;
    try { state.user = (await api('/auth/login', { method: 'POST', body: fd(e.target) })).user; renderApp(); }
    catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; }
  });
}

/* ---------- App shell ---------- */
const NAV = {
  admin: [['overview', 'Overview'], ['students', 'Students'], ['people', 'Staff and parents'], ['applications', 'Applications'], ['messages', 'Messages'], ['fees', 'Fees'], ['news', 'News'], ['account', 'Account']],
  teacher: [['class', 'My class'], ['attendance', 'Attendance'], ['marks', 'Marks'], ['account', 'Account']],
  parent: [['children', 'My children'], ['notices', 'Notices'], ['account', 'Account']],
};
const ROLE_NAME = { admin: 'Administrator', teacher: 'Teacher', parent: 'Parent' };

function renderApp() {
  const nav = NAV[state.user.role];
  root.innerHTML = `<div class="app">
    <aside class="side"><a class="brand" href="/"><img src="/logo.png" alt="" width="40" height="46">BEMA School</a>
      <nav aria-label="Portal">${nav.map(([k, l]) => `<a href="#/${k}" data-k="${k}">${l}</a>`).join('')}</nav>
      <div class="who">${esc(state.user.name)}<br>${ROLE_NAME[state.user.role]}</div></aside>
    <main class="view" id="view" tabindex="-1"></main></div>`;
  window.onhashchange = route; route();
}

async function route() {
  if (!state.user) return;
  const nav = NAV[state.user.role];
  let key = location.hash.replace('#/', '') || nav[0][0];
  if (!nav.some(([k]) => k === key)) key = nav[0][0];
  if (state.user.must_change) key = 'account';
  $$('.side nav a').forEach((a) => (a.dataset.k === key ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  document.title = nav.find(([k]) => k === key)[1] + ' | BEMA School';
  const el = $('#view'); el.innerHTML = '<p class="empty">Loading.</p>';
  try { await VIEWS[key](el); } catch (e) { el.innerHTML = `<p class="notice err">${esc(e.message)}</p>`; }
}
const reload = () => route();

/* ---------- Everyone ---------- */
async function account(el) {
  el.innerHTML = `<h1>Account</h1>
    ${state.user.must_change ? '<p class="notice err">Choose a new password before you continue.</p>' : ''}
    <div class="card" style="max-width:420px"><p><b>${esc(state.user.name)}</b><br><span class="muted">${contact(state.user)}</span></p>
    <h2 style="margin-top:1rem">Change password</h2>
    <form class="stack" id="pf">
      ${pw('Current password', 'current', 'current-password')}
      ${pw('New password (8 or more characters)', 'next', 'new-password', 'minlength="8"')}
      <button class="btn" type="submit">Save new password</button></form></div>
    <p style="margin-top:1.5rem"><button class="btn ghost" id="out">Sign out</button></p>`;
  $('#pf').addEventListener('submit', (e) => { e.preventDefault(); act($('button', e.target), async () => {
    await api('/auth/password', { method: 'POST', body: fd(e.target) }); state.user.must_change = false; toast('Password saved.'); location.hash = '#/' + NAV[state.user.role][0][0]; reload(); }); });
  $('#out').addEventListener('click', async () => { await api('/auth/logout', { method: 'POST' }).catch(() => {}); state.user = null; showLogin(); });
}

function newsList(items) {
  return items.length ? `<div class="news-list">${items.map((n) => `<article class="news-item">
    <div><span class="tag">${esc(n.category)}</span><br><small class="muted">${esc(n.created_at.slice(0, 10))}</small></div>
    <div><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p></div></article>`).join('')}</div>` : '<p class="empty">No notices yet.</p>';
}
async function notices(el) { el.innerHTML = '<h1>Notices</h1>' + newsList(await api('/news')); }

/* ---------- Administrator ---------- */
async function overview(el) {
  const [s, apps] = await Promise.all([api('/admin/summary'), api('/admin/applications')]);
  const tile = (n, l) => `<div class="tile"><b>${n}</b>${l}</div>`;
  el.innerHTML = `<h1>Overview</h1><div class="tiles">
    ${tile(s.students, 'Students')}${tile(s.teachers, 'Teachers')}${tile(s.parents, 'Parent accounts')}
    ${tile(s.newApplications, 'New applications')}${tile(s.openMessages, 'Open messages')}${tile(money(s.outstanding), 'Fees owed, all terms')}</div>
    <h2>Latest applications</h2>${appTable(apps.slice(0, 5), false)}`;
}

function appTable(apps, editable) {
  if (!apps.length) return '<p class="empty">No applications yet.</p>';
  return `<div class="tablewrap"><table><thead><tr><th>Received</th><th>Child</th><th>Class</th><th>Parent</th><th>Status</th></tr></thead><tbody>
    ${apps.map((a) => `<tr><td>${esc(a.created_at.slice(0, 10))}</td>
      <td>${esc(a.child_name)}<br><small class="muted">${esc([a.gender, a.dob].filter(Boolean).join(', '))}</small></td><td>${esc(a.class_applying)}</td>
      <td>${esc(a.parent_name)}<br><a href="tel:+${esc(a.phone)}">+${esc(a.phone)}</a>${a.email ? `<br><small>${esc(a.email)}</small>` : ''}${a.notes ? `<br><small class="muted">${esc(a.notes)}</small>` : ''}</td>
      <td>${editable ? `<select data-app="${a.id}" aria-label="Status for ${esc(a.child_name)}">${['New', 'Contacted', 'Admitted', 'Declined'].map((s) => `<option${s === a.status ? ' selected' : ''}>${s}</option>`).join('')}</select>` : esc(a.status)}</td></tr>`).join('')}
    </tbody></table></div>`;
}
async function applications(el) {
  el.innerHTML = '<h1>Applications</h1>' + appTable(await api('/admin/applications'), true);
  $$('[data-app]', el).forEach((s) => s.addEventListener('change', () => act(s, async () => {
    await api('/admin/applications/' + s.dataset.app, { method: 'PATCH', body: { status: s.value } }); toast('Status saved.'); })));
}

async function students(el) {
  const [list, classes, parents] = await Promise.all([api('/admin/students'), api('/admin/classes'), api('/admin/users?role=parent')]);
  const plist = parents.filter((p) => p.active).map((p) => ({ id: p.id, name: `${p.name} (${p.phone ? '+' + p.phone : p.email})` }));
  el.innerHTML = `<h1>Students</h1>
    <details class="add"><summary>Add a student</summary><form class="stack" id="sf">
      <div class="row2"><label>Full name<input name="name" required></label><label>Admission number (optional)<input name="adm_no"></label></div>
      <div class="row2"><label>Class<select name="class_id" required>${opts(classes)}</select></label>
        <label>Gender<select name="gender"><option value="">Not set</option><option>Girl</option><option>Boy</option></select></label></div>
      <label>Parent account<select name="parent_id"><option value="">Not linked yet</option>${opts(plist)}</select></label>
      <button class="btn" type="submit">Add student</button></form></details>
    <div class="toolbar"><label>Show<select id="cf"><option value="">All classes</option>${opts(classes)}</select></label></div>
    <div class="tablewrap" id="tb"></div>`;
  const draw = () => {
    const f = $('#cf').value, rows = list.filter((s) => !f || String(s.class_id) === f);
    $('#tb').innerHTML = rows.length ? `<table><thead><tr><th>Adm no</th><th>Name</th><th>Class</th><th>Parent</th><th></th></tr></thead><tbody>
      ${rows.map((s) => `<tr><td>${esc(s.adm_no)}</td><td>${esc(s.name)}</td>
        <td><select data-sid="${s.id}" data-f="class_id" aria-label="Class for ${esc(s.name)}">${opts(classes, s.class_id)}</select></td>
        <td><select data-sid="${s.id}" data-f="parent_id" aria-label="Parent of ${esc(s.name)}"><option value="">Not linked</option>${opts(plist, s.parent_id)}</select></td>
        <td><button class="btn danger small" data-arch="${s.id}">Archive</button></td></tr>`).join('')}</tbody></table>` : '<p class="empty">No students here yet.</p>';
    $$('[data-sid]', el).forEach((s) => s.addEventListener('change', () => act(s, async () => {
      await api('/admin/students/' + s.dataset.sid, { method: 'PUT', body: { [s.dataset.f]: s.value } }); toast('Saved.');
      const st = list.find((x) => x.id == s.dataset.sid); st[s.dataset.f] = s.value ? Number(s.value) : null; })));
    $$('[data-arch]', el).forEach((b) => b.addEventListener('click', () => {
      if (!confirm('Archive this student? They will no longer appear in class lists.')) return;
      act(b, async () => { await api('/admin/students/' + b.dataset.arch, { method: 'PUT', body: { active: false } }); toast('Student archived.'); reload(); }); }));
  };
  $('#cf').addEventListener('change', draw); draw();
  $('#sf').addEventListener('submit', (e) => { e.preventDefault(); act($('button', e.target), async () => {
    const r = await api('/admin/students', { method: 'POST', body: fd(e.target) }); toast('Student added, admission number ' + r.adm_no + '.'); reload(); }); });
}

async function people(el, note) {
  const [users, classes] = await Promise.all([api('/admin/users'), api('/admin/classes')]);
  const table = (role) => {
    const rows = users.filter((u) => u.role === role);
    return rows.length ? `<div class="tablewrap"><table><thead><tr><th>Name</th><th>Login</th><th>${role === 'teacher' ? 'Class' : 'Children'}</th><th></th></tr></thead><tbody>
      ${rows.map((u) => `<tr><td>${esc(u.name)}${u.active ? '' : ' <small class="muted">(inactive)</small>'}</td><td>${contact(u)}</td>
        <td>${role === 'teacher' ? `<select data-uid="${u.id}" aria-label="Class for ${esc(u.name)}"><option value="">None</option>${opts(classes, u.class_id)}</select>` : u.children}</td>
        <td><button class="btn ghost small" data-reset="${u.id}" data-n="${esc(u.name)}">Reset password</button>
            <button class="btn ghost small" data-act="${u.id}" data-on="${u.active ? 1 : 0}">${u.active ? 'Deactivate' : 'Activate'}</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">Nobody added yet.</p>';
  };
  el.innerHTML = `<h1>Staff and parents</h1>
    ${note ? `<p class="notice">${note}</p>` : ''}
    <details class="add"><summary>Add a teacher or parent</summary><form class="stack" id="uf">
      <div class="row2"><label>Full name<input name="name" required></label><label>Role<select name="role" id="role"><option value="parent">Parent</option><option value="teacher">Teacher</option></select></label></div>
      <div class="row2"><label>Phone number<input name="phone" type="tel" placeholder="0712 345 678"></label><label>Email<input name="email" type="email"></label></div>
      <label id="cl" hidden>Class taught<select name="class_id"><option value="">None</option>${opts(classes)}</select></label>
      <button class="btn" type="submit">Create account</button></form></details>
    <h2>Teachers</h2>${table('teacher')}<h2>Parents</h2>${table('parent')}`;
  $('#role').addEventListener('change', (e) => { $('#cl').hidden = e.target.value !== 'teacher'; });
  $('#uf').addEventListener('submit', (e) => { e.preventDefault(); act($('button', e.target), async () => {
    const d = fd(e.target), r = await api('/admin/users', { method: 'POST', body: d });
    people(el, `Account created for ${esc(d.name)}. Temporary password: <b>${esc(r.temp_password)}</b>. Give it to them privately. They must choose a new one at first sign-in.`); }); });
  $$('[data-uid]', el).forEach((s) => s.addEventListener('change', () => act(s, async () => { await api('/admin/users/' + s.dataset.uid, { method: 'PUT', body: { class_id: s.value } }); toast('Class saved.'); })));
  $$('[data-reset]', el).forEach((b) => b.addEventListener('click', () => { if (!confirm('Reset the password for ' + b.dataset.n + '?')) return;
    act(b, async () => { const r = await api('/admin/users/' + b.dataset.reset, { method: 'PUT', body: { reset: true } });
      people(el, `New temporary password for ${esc(b.dataset.n)}: <b>${esc(r.temp_password)}</b>`); }); }));
  $$('[data-act]', el).forEach((b) => b.addEventListener('click', () => act(b, async () => {
    await api('/admin/users/' + b.dataset.act, { method: 'PUT', body: { active: b.dataset.on !== '1' } }); reload(); })));
}

async function messages(el) {
  const list = await api('/admin/messages');
  el.innerHTML = '<h1>Messages</h1>' + (list.length ? list.map((m) => `<div class="card" style="margin-bottom:1rem${m.handled ? ';opacity:.65' : ''}">
    <p><b>${esc(m.name || 'No name given')}</b> <span class="muted">${esc(m.created_at.slice(0, 16))}</span><br>
    ${m.phone ? `<a href="tel:+${esc(m.phone)}">+${esc(m.phone)}</a> ` : ''}${m.email ? `<a href="mailto:${esc(m.email)}">${esc(m.email)}</a>` : ''}</p>
    <p>${esc(m.message)}</p><button class="btn ghost small" data-m="${m.id}" data-h="${m.handled ? 0 : 1}">${m.handled ? 'Reopen' : 'Mark as handled'}</button></div>`).join('') : '<p class="empty">No messages yet.</p>');
  $$('[data-m]', el).forEach((b) => b.addEventListener('click', () => act(b, async () => {
    await api('/admin/messages/' + b.dataset.m, { method: 'PATCH', body: { handled: b.dataset.h === '1' } }); reload(); })));
}

async function fees(el, q = { term: 0, year: YEAR }) {
  const [rows, classes] = await Promise.all([api(`/admin/fees/balances?term=${q.term}&year=${q.year}`), api('/admin/classes')]);
  const studs = rows.map((s) => ({ id: s.id, name: `${s.name} (${s.class_name})` }));
  el.innerHTML = `<h1>Fees</h1>
    <div class="toolbar"><label>Term<select id="ft">${termOpts(q.term, true)}</select></label>
      <label>Year<input id="fy" type="number" value="${q.year}" min="2020" max="2100"></label></div>
    <div class="tablewrap">${rows.length ? `<table><thead><tr><th>Adm no</th><th>Student</th><th>Class</th><th>Charged</th><th>Paid</th><th>Balance</th></tr></thead><tbody>
      ${rows.map((s) => { const b = s.charged - s.paid; return `<tr><td>${esc(s.adm_no)}</td><td>${esc(s.name)}</td><td>${esc(s.class_name)}</td><td>${money(s.charged)}</td><td>${money(s.paid)}</td>
        <td class="${b > 0 ? 'money-due' : 'money-ok'}">${money(b)}</td></tr>`; }).join('')}</tbody></table>` : '<p class="empty">Add students first.</p>'}</div>
    <details class="add"><summary>Record a payment</summary><form class="stack" id="pf">
      <label>Student<select name="student_id" required>${opts(studs)}</select></label>
      <div class="row2"><label>Amount (KES)<input name="amount" type="number" min="1" step="1" required></label><label>M-Pesa code or receipt no<input name="ref"></label></div>
      <div class="row2"><label>Term<select name="term">${termOpts(q.term || 1)}</select></label><label>Year<input name="year" type="number" value="${q.year}"></label></div>
      <input type="hidden" name="kind" value="payment"><button class="btn" type="submit">Save payment</button></form></details>
    <details class="add"><summary>Charge fees to a whole class</summary><form class="stack" id="cf">
      <label>Class<select name="class_id" required>${opts(classes)}</select></label>
      <div class="row2"><label>Amount per student (KES)<input name="amount" type="number" min="1" step="1" required></label><label>Description<input name="note" placeholder="School fees"></label></div>
      <div class="row2"><label>Term<select name="term">${termOpts(q.term || 1)}</select></label><label>Year<input name="year" type="number" value="${q.year}"></label></div>
      <button class="btn" type="submit">Charge class</button></form></details>`;
  const again = () => fees(el, { term: Number($('#ft').value), year: Number($('#fy').value) || YEAR });
  $('#ft').addEventListener('change', again); $('#fy').addEventListener('change', again);
  $('#pf').addEventListener('submit', (e) => { e.preventDefault(); act($('button', e.target), async () => { await api('/admin/fees', { method: 'POST', body: fd(e.target) }); toast('Payment saved.'); again(); }); });
  $('#cf').addEventListener('submit', (e) => { e.preventDefault(); if (!confirm('Add this charge to every student in the class?')) return;
    act($('button', e.target), async () => { const r = await api('/admin/fees/charge-class', { method: 'POST', body: fd(e.target) }); toast(`Charged ${r.students} students.`); again(); }); });
}

async function news(el) {
  const list = await api('/admin/news');
  el.innerHTML = `<h1>News</h1><details class="add" open><summary>Post news, an event or a notice</summary><form class="stack" id="nf">
    <div class="row2"><label>Title<input name="title" required></label><label>Type<select name="category"><option>News</option><option>Event</option><option>Notice</option></select></label></div>
    <label>Text<textarea name="body" required></textarea></label><button class="btn" type="submit">Publish</button></form></details>
    ${list.length ? list.map((n) => `<div class="card" style="margin-bottom:1rem"><span class="tag">${esc(n.category)}</span> <small class="muted">${esc(n.created_at.slice(0, 10))}</small>
      <h3>${esc(n.title)}</h3><p>${esc(n.body)}</p><button class="btn danger small" data-del="${n.id}">Delete</button></div>`).join('') : '<p class="empty">Nothing posted yet.</p>'}`;
  $('#nf').addEventListener('submit', (e) => { e.preventDefault(); act($('button', e.target), async () => { await api('/admin/news', { method: 'POST', body: fd(e.target) }); toast('Published.'); reload(); }); });
  $$('[data-del]', el).forEach((b) => b.addEventListener('click', () => { if (!confirm('Delete this post?')) return;
    act(b, async () => { await api('/admin/news/' + b.dataset.del, { method: 'DELETE' }); reload(); }); }));
}

/* ---------- Teacher (and administrator, for any class) ---------- */
async function classPicker(el) {
  const ctx = await api('/staff/context');
  if (!ctx.classes.length) { el.innerHTML = '<p class="notice err">No class is assigned to you yet. Ask the school office to assign one.</p>'; return null; }
  return ctx;
}
async function classView(el) {
  const ctx = await classPicker(el); if (!ctx) return;
  const show = async (cid) => {
    const r = await api('/staff/roster?class_id=' + cid);
    $('#roster').innerHTML = r.students.length ? `<table><thead><tr><th>Adm no</th><th>Name</th><th>Gender</th></tr></thead><tbody>${r.students.map((s) => `<tr><td>${esc(s.adm_no)}</td><td>${esc(s.name)}</td><td>${esc(s.gender || '')}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">No students in this class yet.</p>';
  };
  el.innerHTML = `<h1>My class</h1>${ctx.classes.length > 1 ? `<div class="toolbar"><label>Class<select id="cs">${opts(ctx.classes)}</select></label></div>` : `<p class="muted">${esc(ctx.classes[0].name)}</p>`}<div class="tablewrap" id="roster"></div>`;
  if ($('#cs')) $('#cs').addEventListener('change', (e) => show(e.target.value));
  show(ctx.classes[0].id);
}

async function attendance(el) {
  const ctx = await classPicker(el); if (!ctx) return;
  el.innerHTML = `<h1>Attendance</h1><div class="toolbar">
    ${ctx.classes.length > 1 ? `<label>Class<select id="cs">${opts(ctx.classes)}</select></label>` : ''}
    <label>Date<input type="date" id="dt" value="${today()}" max="${today()}"></label></div>
    <p class="muted">Everyone starts as present. Change only the children who are absent or late.</p>
    <form id="af"><div class="tablewrap" id="at"></div><p><button class="btn" type="submit">Save attendance</button></p></form>`;
  const cid = () => $('#cs') ? $('#cs').value : ctx.classes[0].id;
  const load = async () => {
    const [r, saved] = await Promise.all([api('/staff/roster?class_id=' + cid()), api(`/staff/attendance?class_id=${cid()}&date=${$('#dt').value}`)]);
    const by = Object.fromEntries(saved.map((x) => [x.student_id, x.status]));
    $('#at').innerHTML = r.students.length ? `<table><thead><tr><th>Name</th><th>Status</th></tr></thead><tbody>${r.students.map((s) => `<tr><td>${esc(s.name)}</td><td><div class="seg" role="radiogroup" aria-label="${esc(s.name)}">
      ${[['P', 'Present'], ['A', 'Absent'], ['L', 'Late']].map(([v, l]) => `<label title="${l}"><input type="radio" name="s${s.id}" value="${v}"${(by[s.id] || 'P') === v ? ' checked' : ''}><span>${v}</span></label>`).join('')}</div></td></tr>`).join('')}</tbody></table>` : '<p class="empty">No students in this class yet.</p>';
    el._students = r.students;
  };
  if ($('#cs')) $('#cs').addEventListener('change', load); $('#dt').addEventListener('change', load);
  $('#af').addEventListener('submit', (e) => { e.preventDefault(); act($('button', e.target), async () => {
    const marks = (el._students || []).map((s) => ({ student_id: s.id, status: (e.target.querySelector(`input[name="s${s.id}"]:checked`) || {}).value || 'P' }));
    const r = await api('/staff/attendance', { method: 'POST', body: { class_id: cid(), date: $('#dt').value, marks } }); toast(`Attendance saved for ${r.saved} children.`); }); });
  await load();
}

async function marks(el) {
  const ctx = await classPicker(el); if (!ctx) return;
  el.innerHTML = `<h1>Marks</h1><div class="toolbar">
    ${ctx.classes.length > 1 ? `<label>Class<select id="cs">${opts(ctx.classes)}</select></label>` : ''}
    <label>Subject<select id="sb"></select></label>
    <label>Exam<select id="ex">${ctx.exams.map((x) => `<option>${esc(x)}</option>`).join('')}</select></label>
    <label>Term<select id="tm">${termOpts(1)}</select></label>
    <label>Year<input id="yr" type="number" value="${YEAR}" min="2020" max="2100"></label></div>
    <p class="muted">Enter marks out of 100. Leave a box empty if the child did not sit the test.</p>
    <form id="mf"><div class="tablewrap" id="mt"></div><p><button class="btn" type="submit">Save marks</button></p></form>`;
  const cid = () => $('#cs') ? $('#cs').value : ctx.classes[0].id;
  const q = () => `class_id=${cid()}&subject=${encodeURIComponent($('#sb').value)}&term=${$('#tm').value}&year=${$('#yr').value}&exam=${encodeURIComponent($('#ex').value)}`;
  const loadMarks = async () => {
    const [r, saved] = await Promise.all([api('/staff/roster?class_id=' + cid()), api('/staff/results?' + q())]);
    const by = Object.fromEntries(saved.map((x) => [x.student_id, x.marks]));
    el._students = r.students;
    $('#mt').innerHTML = r.students.length ? `<table><thead><tr><th>Name</th><th>Marks</th><th>Level</th></tr></thead><tbody>${r.students.map((s) => `<tr><td>${esc(s.name)}</td>
      <td><input class="mark" type="number" min="0" max="100" step="0.5" inputmode="decimal" data-sid="${s.id}" value="${by[s.id] ?? ''}" aria-label="Marks for ${esc(s.name)}"></td>
      <td data-lv="${s.id}">${by[s.id] != null ? `<span class="badge ${level(by[s.id])}">${level(by[s.id])}</span>` : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">No students in this class yet.</p>';
    $$('input.mark', el).forEach((i) => i.addEventListener('input', () => {
      const v = i.value === '' ? null : Number(i.value);
      $(`[data-lv="${i.dataset.sid}"]`).innerHTML = v == null || v < 0 || v > 100 ? '' : `<span class="badge ${level(v)}">${level(v)}</span>`; }));
  };
  const loadClass = async () => { const r = await api('/staff/roster?class_id=' + cid()); $('#sb').innerHTML = r.subjects.map((s) => `<option>${esc(s)}</option>`).join(''); await loadMarks(); };
  if ($('#cs')) $('#cs').addEventListener('change', loadClass);
  ['#sb', '#ex', '#tm', '#yr'].forEach((s) => $(s).addEventListener('change', loadMarks));
  $('#mf').addEventListener('submit', (e) => { e.preventDefault(); act($('button', e.target), async () => {
    const m = $$('input.mark', el).map((i) => ({ student_id: Number(i.dataset.sid), marks: i.value }));
    const r = await api('/staff/results', { method: 'POST', body: { class_id: cid(), subject: $('#sb').value, exam: $('#ex').value, term: $('#tm').value, year: $('#yr').value, marks: m } });
    toast(`Marks saved for ${r.saved} children.`); }); });
  await loadClass();
}

/* ---------- Parent ---------- */
async function children(el) {
  const kids = await api('/parent/children');
  if (!kids.length) { el.innerHTML = '<h1>My children</h1><p class="empty">No children are linked to your account yet. Please contact the school office.</p>'; return; }
  el.innerHTML = `<h1>My children</h1><div class="tabs" role="group" aria-label="Choose a child">${kids.map((k, i) => `<button data-kid="${k.id}" aria-pressed="${i === 0}">${esc(k.name)}</button>`).join('')}</div><div id="kid"></div>`;
  const select = async (id) => {
    $$('[data-kid]', el).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kid === String(id))));
    $('#kid').innerHTML = '<p class="empty">Loading.</p>';
    const k = kids.find((x) => x.id == id);
    const [res, att, fee] = await Promise.all([api(`/parent/children/${id}/results`), api(`/parent/children/${id}/attendance`), api(`/parent/children/${id}/fees`)]);
    $('#kid').innerHTML = `<p class="muted">${esc(k.class_name)}, admission number ${esc(k.adm_no)}</p>${resultsHTML(res)}${attendanceHTML(att)}${feesHTML(fee)}`;
    const sel = $('#rt'); if (sel) sel.addEventListener('change', () => { $('#rbox').innerHTML = resultsTable(res, sel.value); });
  };
  $$('[data-kid]', el).forEach((b) => b.addEventListener('click', () => select(b.dataset.kid).catch((e) => toast(e.message, true))));
  await select(kids[0].id);
}
function resultsTable(rows, key) {
  const [year, term] = key.split('-').map(Number);
  const mine = rows.filter((r) => r.year === year && r.term === term);
  const exams = [...new Set(mine.map((r) => r.exam))].sort((a, b) => EXAM_ORDER.indexOf(a) - EXAM_ORDER.indexOf(b));
  const subjects = [...new Set(mine.map((r) => r.subject))];
  if (!subjects.length) return '<p class="empty">No marks recorded for this term yet.</p>';
  return `<div class="tablewrap"><table><thead><tr><th>Subject</th>${exams.map((e) => `<th>${esc(e)}</th>`).join('')}<th>Level</th></tr></thead><tbody>
    ${subjects.map((s) => { const m = exams.map((e) => mine.find((r) => r.subject === s && r.exam === e)?.marks);
      const last = [...m].reverse().find((v) => v != null);
      return `<tr><td>${esc(s)}</td>${m.map((v) => `<td>${v ?? '-'}</td>`).join('')}<td>${last != null ? `<span class="badge ${level(last)}" title="${LEVEL_NAME[level(last)]}">${level(last)}</span>` : ''}</td></tr>`; }).join('')}
    </tbody></table></div><p class="muted" style="margin-top:.6rem">Level shows the latest test. EE exceeding, ME meeting, AE approaching, BE below expectations.</p>`;
}
function resultsHTML(rows) {
  const keys = [...new Set(rows.map((r) => `${r.year}-${r.term}`))];
  if (!keys.length) return '<h2>Results</h2><p class="empty">No marks recorded yet.</p>';
  return `<h2>Results</h2><div class="toolbar"><label>Term<select id="rt">${keys.map((k) => { const [y, t] = k.split('-'); return `<option value="${k}">Term ${t}, ${y}</option>`; }).join('')}</select></label></div><div id="rbox">${resultsTable(rows, keys[0])}</div>`;
}
function attendanceHTML({ counts, recent }) {
  const n = (s) => counts.find((c) => c.status === s)?.n || 0, total = n('P') + n('A') + n('L');
  if (!total) return '<h2>Attendance</h2><p class="empty">No attendance recorded yet.</p>';
  return `<h2>Attendance</h2><p>Present or late on <b>${n('P') + n('L')}</b> of <b>${total}</b> recorded days (${Math.round(((n('P') + n('L')) / total) * 100)}%). Absent: ${n('A')}. Late: ${n('L')}.</p>
    <p>${recent.map((r) => `<span class="tag" style="margin:0 .3rem .4rem 0" title="${{ P: 'Present', A: 'Absent', L: 'Late' }[r.status]}">${esc(r.date.slice(5))} ${r.status}</span>`).join('')}</p>`;
}
function feesHTML({ entries, balance }) {
  return `<h2>Fees</h2><p>Balance: <span class="${balance > 0 ? 'money-due' : 'money-ok'}">${money(balance)}</span>${balance > 0 ? ' still to pay' : ''}</p>
    ${entries.length ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th>Term</th><th>Details</th><th>Amount</th></tr></thead><tbody>${entries.map((e) => `<tr><td>${esc(e.created_at.slice(0, 10))}</td><td>${e.term}, ${e.year}</td>
      <td>${e.kind === 'payment' ? 'Payment' : 'Charge'}${e.ref ? ' ' + esc(e.ref) : ''}${e.note ? `<br><small class="muted">${esc(e.note)}</small>` : ''}</td>
      <td class="${e.kind === 'payment' ? 'money-ok' : ''}">${e.kind === 'payment' ? '-' : ''}${money(e.amount)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No fee records yet.</p>'}`;
}

const VIEWS = { account, notices, overview, applications, students, people, messages, fees, news, class: classView, attendance, marks, children };

/* ---------- Start ---------- */
(async () => {
  try { state.user = (await api('/auth/me')).user; renderApp(); } catch { showLogin(); }
})();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
