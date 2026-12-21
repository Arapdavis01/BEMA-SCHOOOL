// Operations modules: overview, suppliers, purchases, store, visitors, discipline, staff attendance, finance, roles, activity log.
const express = require('express');
const { db, normPhone, normEmail } = require('./db');
const { ROLES, ROLE_INFO, PERMS, LOCKED_ROLES, LOCKED_PERMS, SENSITIVE, isLocked, rolesFor, can, requirePerm } = require('./permissions');
const { loadPermissions } = require('./permstore');
const { audit } = require('./audit');
const { clean, isDate, bad } = require('./util');

const router = express.Router();
const kenyaNow = () => new Date(Date.now() + 3 * 3600 * 1000);
const today = () => kenyaNow().toISOString().slice(0, 10);
const money = (n) => 'KES ' + Math.round(n).toLocaleString('en-KE');
const PURCHASE_CATEGORIES = ['Food', 'Stationery', 'Cleaning', 'Maintenance', 'Utilities', 'Transport', 'Sports', 'Learning materials', 'Furniture', 'Other'];
const STORE_CATEGORIES = ['Food', 'Stationery', 'Cleaning', 'Sports', 'Learning materials', 'Maintenance', 'Other'];
const INCIDENT_CATEGORIES = ['Late coming', 'Absenteeism', 'Uniform', 'Disrespect', 'Fighting', 'Bullying', 'Damaging property', 'Other'];

router.get('/meta', requirePerm(...Object.keys(PERMS).filter((p) => p !== 'parent.portal')), (req, res) =>
  res.json({ purchaseCategories: PURCHASE_CATEGORIES, storeCategories: STORE_CATEGORIES, incidentCategories: INCIDENT_CATEGORIES }));

// ---------- Overview tiles (only what the person's role may see)
router.get('/overview', requirePerm('dashboard'), async (req, res) => {
  const u = req.user, tiles = [], n = (sql, ...p) => db.val(sql, ...p);
  if (can(u, 'students.view')) tiles.push({ label: 'Students', value: await n('SELECT COUNT(*)::int FROM students WHERE active = 1') });
  if (can(u, 'people.view')) {
    tiles.push({ label: 'Staff accounts', value: await n("SELECT COUNT(*)::int FROM users WHERE active = 1 AND role NOT IN ('parent','admin')") });
    tiles.push({ label: 'Parent accounts', value: await n("SELECT COUNT(*)::int FROM users WHERE active = 1 AND role = 'parent'") });
  }
  if (can(u, 'applications.view')) tiles.push({ label: 'New applications', value: await n("SELECT COUNT(*)::int FROM applications WHERE status = 'New'") });
  if (can(u, 'messages.view')) tiles.push({ label: 'Open messages', value: await n('SELECT COUNT(*)::int FROM messages WHERE handled = 0') });
  if (can(u, 'fees.view')) tiles.push({ label: 'Fees owed, all terms', value: await n("SELECT COALESCE(SUM(CASE kind WHEN 'charge' THEN amount ELSE -amount END), 0) FROM fee_entries"), money: true });
  if (can(u, 'purchases.approve')) tiles.push({ label: 'Purchases awaiting approval', value: await n("SELECT COUNT(*)::int FROM purchases WHERE status = 'Requested'") });
  if (can(u, 'purchases.pay')) tiles.push({ label: 'Approved, awaiting payment', value: await n("SELECT COUNT(*)::int FROM purchases WHERE status = 'Approved'") });
  if (can(u, 'store.view')) tiles.push({ label: 'Store items running low', value: await n('SELECT COUNT(*)::int FROM store_items WHERE active = 1 AND reorder_level > 0 AND quantity <= reorder_level') });
  if (can(u, 'visitors.view')) tiles.push({ label: 'Visitors on site now', value: await n('SELECT COUNT(*)::int FROM visitors WHERE time_out IS NULL') });
  res.json({ tiles });
});

// ---------- Suppliers
router.get('/suppliers/options', requirePerm('suppliers.view', 'purchases.request'), async (req, res) =>
  res.json(await db.all('SELECT id, name, category FROM suppliers WHERE active = 1 ORDER BY name')));

router.get('/suppliers', requirePerm('suppliers.view'), async (req, res) => res.json(await db.all(`
  SELECT s.*, COUNT(p.id)::int AS orders,
    COALESCE(SUM(CASE WHEN p.status = 'Paid' THEN p.amount END), 0) AS paid_total,
    COALESCE(SUM(CASE WHEN p.status = 'Approved' THEN p.amount END), 0) AS owed
  FROM suppliers s LEFT JOIN purchases p ON p.supplier_id = s.id GROUP BY s.id ORDER BY s.active DESC, s.name`)));

const supplierArgs = (b) => [clean(b.name, 120), clean(b.contact_person, 120), normPhone(clean(b.phone, 30)), normEmail(clean(b.email, 120)),
  clean(b.category, 60), clean(b.address, 200), clean(b.notes, 500)];
router.post('/suppliers', requirePerm('suppliers.manage'), async (req, res) => {
  const a = supplierArgs(req.body || {});
  if (!a[0]) return bad(res, 'Enter the supplier\u2019s name.');
  const id = await db.insert('INSERT INTO suppliers (name, contact_person, phone, email, category, address, notes) VALUES (?, ?, ?, ?, ?, ?, ?)', ...a);
  await audit(req, 'supplier_added', a[0]);
  res.status(201).json({ id });
});
router.put('/suppliers/:id', requirePerm('suppliers.manage'), async (req, res) => {
  const cur = await db.get('SELECT * FROM suppliers WHERE id = ?', req.params.id);
  if (!cur) return bad(res, 'Supplier not found.', 404);
  const b = req.body || {};
  if (b.name !== undefined) {
    const a = supplierArgs(b);
    if (!a[0]) return bad(res, 'Enter the supplier\u2019s name.');
    await db.run('UPDATE suppliers SET name = ?, contact_person = ?, phone = ?, email = ?, category = ?, address = ?, notes = ? WHERE id = ?', ...a, cur.id);
    await audit(req, 'supplier_updated', a[0]);
  }
  if (b.active !== undefined) {
    await db.run('UPDATE suppliers SET active = ? WHERE id = ?', b.active ? 1 : 0, cur.id);
    await audit(req, b.active ? 'supplier_activated' : 'supplier_deactivated', cur.name);
  }
  res.json({ ok: true });
});

// ---------- Purchases: request, approve, pay
router.get('/purchases', requirePerm('purchases.view', 'purchases.request'), async (req, res) => {
  const all = can(req.user, 'purchases.view');
  res.json(await db.all(`SELECT p.*, s.name AS supplier_name, r.name AS requested_by_name, d.name AS decided_by_name, pb.name AS paid_by_name
    FROM purchases p LEFT JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN users r ON r.id = p.requested_by
    LEFT JOIN users d ON d.id = p.decided_by LEFT JOIN users pb ON pb.id = p.paid_by
    WHERE (?::boolean OR p.requested_by = ?) ORDER BY p.created_at DESC, p.id DESC LIMIT 300`, all, req.user.id));
});
router.post('/purchases', requirePerm('purchases.request'), async (req, res) => {
  const b = req.body || {}, amount = Number(b.amount), description = clean(b.description, 300);
  if (!description || !(amount > 0) || !PURCHASE_CATEGORIES.includes(b.category)) return bad(res, 'Describe what is needed, choose a category and enter a positive amount.');
  const id = await db.insert('INSERT INTO purchases (supplier_id, description, category, amount, requested_by) VALUES (?, ?, ?, ?, ?)',
    b.supplier_id ? Number(b.supplier_id) : null, description, b.category, amount, req.user.id);
  await audit(req, 'purchase_requested', `${description}, ${money(amount)}`);
  res.status(201).json({ id });
});
async function purchaseOr404(req, res) {
  const p = await db.get('SELECT * FROM purchases WHERE id = ?', req.params.id);
  if (!p) bad(res, 'Purchase not found.', 404);
  return p;
}
router.post('/purchases/:id/decide', requirePerm('purchases.approve'), async (req, res) => {
  const p = await purchaseOr404(req, res); if (!p) return;
  if (p.status !== 'Requested') return bad(res, 'This request has already been decided.');
  if (p.requested_by === req.user.id) return bad(res, 'You cannot approve or reject your own request. Ask someone else to do it.');
  const approve = req.body?.decision === 'approve';
  await db.run('UPDATE purchases SET status = ?, decided_by = ?, decided_at = now(), decision_note = ? WHERE id = ?',
    approve ? 'Approved' : 'Rejected', req.user.id, clean(req.body?.note, 300) || null, p.id);
  await audit(req, approve ? 'purchase_approved' : 'purchase_rejected', `${p.description}, ${money(p.amount)}`);
  res.json({ ok: true });
});
router.post('/purchases/:id/pay', requirePerm('purchases.pay'), async (req, res) => {
  const p = await purchaseOr404(req, res); if (!p) return;
  if (p.status !== 'Approved') return bad(res, 'Only approved purchases can be marked as paid.');
  await db.run("UPDATE purchases SET status = 'Paid', paid_by = ?, paid_at = now(), pay_ref = ? WHERE id = ?", req.user.id, clean(req.body?.ref, 80) || null, p.id);
  await audit(req, 'purchase_paid', `${p.description}, ${money(p.amount)}${req.body?.ref ? ', ref ' + clean(req.body.ref, 80) : ''}`);
  res.json({ ok: true });
});
router.post('/purchases/:id/cancel', requirePerm('purchases.request'), async (req, res) => {
  const p = await purchaseOr404(req, res); if (!p) return;
  if (p.requested_by !== req.user.id || p.status !== 'Requested') return bad(res, 'Only your own pending requests can be cancelled.');
  await db.run("UPDATE purchases SET status = 'Cancelled' WHERE id = ?", p.id);
  await audit(req, 'purchase_cancelled', p.description);
  res.json({ ok: true });
});

// ---------- Store
router.get('/store', requirePerm('store.view'), async (req, res) => res.json(await db.all(
  'SELECT *, (reorder_level > 0 AND quantity <= reorder_level) AS low FROM store_items WHERE active = 1 ORDER BY category, name')));
router.get('/store/moves', requirePerm('store.view'), async (req, res) => res.json(await db.all(`
  SELECT m.id, m.change, m.reason, m.created_at, i.name AS item, i.unit, u.name AS by_name FROM store_moves m
  JOIN store_items i ON i.id = m.item_id LEFT JOIN users u ON u.id = m.by_user ORDER BY m.created_at DESC, m.id DESC LIMIT 40`)));
router.post('/store/items', requirePerm('store.manage'), async (req, res) => {
  const b = req.body || {}, name = clean(b.name, 100), qty = Number(b.quantity) || 0, reorder = Number(b.reorder_level) || 0;
  if (!name || qty < 0 || reorder < 0) return bad(res, 'Enter the item name. Quantities cannot be negative.');
  const id = await db.tx(async (t) => {
    const itemId = await t.insert('INSERT INTO store_items (name, category, unit, quantity, reorder_level) VALUES (?, ?, ?, ?, ?)',
      name, STORE_CATEGORIES.includes(b.category) ? b.category : 'Other', clean(b.unit, 20) || 'pcs', qty, reorder);
    if (qty > 0) await t.run('INSERT INTO store_moves (item_id, change, reason, by_user) VALUES (?, ?, ?, ?)', itemId, qty, 'Opening stock', req.user.id);
    return itemId;
  });
  await audit(req, 'store_item_added', name);
  res.status(201).json({ id });
});
router.post('/store/move', requirePerm('store.move'), async (req, res) => {
  const b = req.body || {}, q = Number(b.quantity), item = await db.get('SELECT * FROM store_items WHERE id = ? AND active = 1', Number(b.item_id));
  if (!item || !(q > 0) || !['in', 'out'].includes(b.kind)) return bad(res, 'Choose an item, in or out, and a quantity above zero.');
  const change = b.kind === 'in' ? q : -q;
  const ok = await db.tx(async (t) => {
    const changed = await t.run('UPDATE store_items SET quantity = quantity + ? WHERE id = ? AND quantity + ? >= 0', change, item.id, change);
    if (!changed) return false;
    await t.run('INSERT INTO store_moves (item_id, change, reason, by_user) VALUES (?, ?, ?, ?)', item.id, change, clean(b.reason, 200) || null, req.user.id);
    return true;
  });
  if (!ok) return bad(res, `There is not enough ${item.name} in the store.`);
  await audit(req, b.kind === 'in' ? 'store_in' : 'store_out', `${item.name}: ${q} ${item.unit}${b.reason ? ', ' + clean(b.reason, 200) : ''}`);
  res.json({ ok: true });
});

// ---------- Visitors
router.get('/visitors', requirePerm('visitors.view'), async (req, res) => res.json(await db.all(`
  SELECT v.*, u.name AS recorded_by_name FROM visitors v LEFT JOIN users u ON u.id = v.recorded_by
  ORDER BY (v.time_out IS NULL) DESC, v.time_in DESC LIMIT 120`)));
router.post('/visitors', requirePerm('visitors.record'), async (req, res) => {
  const b = req.body || {}, name = clean(b.name, 120), purpose = clean(b.purpose, 200);
  if (!name || !purpose) return bad(res, 'Enter the visitor\u2019s name and the reason for the visit.');
  const id = await db.insert('INSERT INTO visitors (name, phone, purpose, visiting, recorded_by) VALUES (?, ?, ?, ?, ?)',
    name, normPhone(clean(b.phone, 30)), purpose, clean(b.visiting, 120), req.user.id);
  await audit(req, 'visitor_in', `${name}, ${purpose}`);
  res.status(201).json({ id });
});
router.post('/visitors/:id/out', requirePerm('visitors.record'), async (req, res) => {
  await db.run('UPDATE visitors SET time_out = now() WHERE id = ? AND time_out IS NULL', req.params.id);
  res.json({ ok: true });
});

// ---------- Discipline
router.get('/incidents', requirePerm('discipline.view', 'discipline.report'), async (req, res) => {
  const all = can(req.user, 'discipline.view');
  res.json(await db.all(`SELECT i.*, s.name AS student_name, s.adm_no, c.name AS class_name, u.name AS reported_by_name
    FROM incidents i JOIN students s ON s.id = i.student_id JOIN classes c ON c.id = s.class_id LEFT JOIN users u ON u.id = i.reported_by
    WHERE (?::boolean OR i.reported_by = ?) ORDER BY i.date DESC, i.id DESC LIMIT 300`, all, req.user.id));
});
router.post('/incidents', requirePerm('discipline.report'), async (req, res) => {
  const b = req.body || {}, student = await db.get('SELECT * FROM students WHERE id = ? AND active = 1', Number(b.student_id));
  const description = clean(b.description, 1000), date = isDate(b.date) ? b.date : today();
  if (!student || !INCIDENT_CATEGORIES.includes(b.category) || !description) return bad(res, 'Choose a student and a type, and describe what happened.');
  if (req.user.role === 'teacher' && student.class_id !== req.user.class_id) return bad(res, 'You can only report students in your own class.', 403);
  const id = await db.insert('INSERT INTO incidents (student_id, date, category, description, action_taken, reported_by) VALUES (?, ?, ?, ?, ?, ?)',
    student.id, date, b.category, description, clean(b.action_taken, 500) || null, req.user.id);
  await audit(req, 'incident_reported', `${student.name}: ${b.category}`);
  res.status(201).json({ id });
});

// ---------- Staff attendance
router.get('/staff-attendance', requirePerm('staffatt.view'), async (req, res) => {
  const date = isDate(req.query.date) ? req.query.date : today();
  res.json(await db.all(`SELECT u.id, u.name, u.role, u.job_title, a.status FROM users u
    LEFT JOIN staff_attendance a ON a.user_id = u.id AND a.date = ?
    WHERE u.active = 1 AND u.role NOT IN ('parent','admin') ORDER BY u.role, u.name`, date));
});
router.post('/staff-attendance', requirePerm('staffatt.manage'), async (req, res) => {
  const { date, marks } = req.body || {};
  if (!isDate(date) || !Array.isArray(marks)) return bad(res, 'Choose a date.');
  let saved = 0;
  await db.tx(async (t) => {
    for (const m of marks) {
      if (['P', 'A', 'L', 'V'].includes(m.status) && Number(m.user_id)) {
        await t.run(`INSERT INTO staff_attendance (user_id, date, status) VALUES (?, ?, ?)
          ON CONFLICT (user_id, date) DO UPDATE SET status = excluded.status`, Number(m.user_id), date, m.status);
        saved++;
      }
    }
  });
  await audit(req, 'staff_attendance_saved', date);
  res.json({ saved });
});

// ---------- Finance summary
router.get('/finance/summary', requirePerm('finance.view'), async (req, res) => {
  const year = Number(req.query.year) || kenyaNow().getUTCFullYear();
  const fees = await db.get(`SELECT COALESCE(SUM(CASE WHEN kind = 'charge' THEN amount END), 0) AS charged,
    COALESCE(SUM(CASE WHEN kind = 'payment' THEN amount END), 0) AS collected FROM fee_entries WHERE year = ?`, year);
  const spend = await db.get(`SELECT COALESCE(SUM(CASE WHEN status = 'Paid' THEN amount END), 0) AS paid,
    COALESCE(SUM(CASE WHEN status = 'Approved' THEN amount END), 0) AS approved,
    COALESCE(SUM(CASE WHEN status = 'Requested' THEN amount END), 0) AS requested
    FROM purchases WHERE EXTRACT(YEAR FROM created_at)::int = ?`, year);
  const byCategory = await db.all(`SELECT category, SUM(amount) AS total FROM purchases WHERE status = 'Paid' AND EXTRACT(YEAR FROM created_at)::int = ?
    GROUP BY category ORDER BY total DESC`, year);
  const bySupplier = await db.all(`SELECT COALESCE(s.name, 'No supplier') AS name, SUM(p.amount) AS total FROM purchases p LEFT JOIN suppliers s ON s.id = p.supplier_id
    WHERE p.status = 'Paid' AND EXTRACT(YEAR FROM p.created_at)::int = ? GROUP BY 1 ORDER BY total DESC LIMIT 8`, year);
  res.json({ year, ...fees, spentPaid: spend.paid, approvedUnpaid: spend.approved, pendingApproval: spend.requested, byCategory, bySupplier });
});

// ---------- Roles and permissions (read only), activity log
router.get('/roles', requirePerm('roles.view'), async (req, res) => {
  const counts = Object.fromEntries((await db.all('SELECT role, COUNT(*)::int AS n FROM users WHERE active = 1 GROUP BY role')).map((r) => [r.role, r.n]));
  res.json({
    editable: can(req.user, 'roles.edit'),
    lockedRoles: LOCKED_ROLES,
    roles: Object.keys(ROLES).map((k) => ({ key: k, label: ROLES[k], info: ROLE_INFO[k], accounts: counts[k] || 0 })),
    permissions: Object.entries(PERMS).map(([key, [label, defaults, group]]) => ({
      key, label, group, defaults, roles: rolesFor(key), locked: LOCKED_PERMS.includes(key), sensitive: SENSITIVE.includes(key) })),
  });
});
router.put('/roles/permissions', requirePerm('roles.edit'), async (req, res) => {
  const { role, permission, allowed } = req.body || {};
  if (!ROLES[role] || !PERMS[permission]) return bad(res, 'Unknown role or permission.');
  if (isLocked(role, permission)) return bad(res, 'This setting is fixed for safety and cannot be changed.');
  const isDefault = PERMS[permission][1].includes(role);
  if (!!allowed === isDefault) await db.run('DELETE FROM role_permissions WHERE role = ? AND permission = ?', role, permission);
  else await db.run(`INSERT INTO role_permissions (role, permission, allowed) VALUES (?, ?, ?)
    ON CONFLICT (role, permission) DO UPDATE SET allowed = excluded.allowed`, role, permission, !!allowed);
  await loadPermissions();
  await audit(req, 'role_permission_changed', `${ROLES[role]}: ${PERMS[permission][0]} turned ${allowed ? 'on' : 'off'}`);
  res.json({ ok: true });
});
router.post('/roles/reset', requirePerm('roles.edit'), async (req, res) => {
  const role = req.body?.role;
  if (role && !ROLES[role]) return bad(res, 'Unknown role.');
  if (role) await db.run('DELETE FROM role_permissions WHERE role = ?', role); else await db.run('DELETE FROM role_permissions');
  await loadPermissions();
  await audit(req, 'role_permissions_reset', role ? ROLES[role] : 'All roles');
  res.json({ ok: true });
});
router.get('/audit', requirePerm('audit.view'), async (req, res) => {
  const q = clean(req.query.q, 60) || null, like = q ? `%${q}%` : null;
  res.json(await db.all(`SELECT * FROM audit_log WHERE (?::text IS NULL OR action ILIKE ? OR detail ILIKE ? OR user_name ILIKE ?)
    ORDER BY created_at DESC, id DESC LIMIT 200`, q, like, like, like));
});

module.exports = router;
