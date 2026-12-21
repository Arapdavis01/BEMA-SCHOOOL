// Roles and what each one may do.
// The lists below are the DEFAULTS. The Administrator can change them on the Roles page; those changes are
// stored in the database (table role_permissions) and replace the defaults until reset.
const ROLES = {
  admin: 'Administrator', director: 'Director', manager: 'Manager', principal: 'Principal', headteacher: 'Head teacher',
  deputy: 'Deputy head teacher', bursar: 'Bursar', teacher: 'Teacher', staff: 'Support staff', parent: 'Parent',
};
const ROLE_INFO = {
  admin: 'Looks after the system. Creates every kind of account and can see and do everything.',
  director: 'Owns the school. Sees reports, money, suppliers and the activity log, and approves spending.',
  manager: 'Runs daily operations. Manages staff accounts, suppliers, the store, visitors and staff attendance, and approves spending.',
  principal: 'Leads the school. Sees students, staff, money and discipline, and works across every class.',
  headteacher: 'Leads teaching and learning. Manages students, admissions, notices and discipline, and works across every class.',
  deputy: 'Supports the head teacher. Handles discipline, attendance, visitors and notices, and works across every class.',
  bursar: 'Looks after school money. Records fee payments, pays approved purchases and keeps supplier and store records.',
  teacher: 'Teaches a class. Takes attendance, enters marks and reports discipline for their own class.',
  staff: 'Support staff such as security and kitchen. Reads notices, records visitors and records store use.',
  parent: 'Sees only their own children: marks, attendance, fees and notices.',
};
const L = ['director', 'manager', 'principal', 'headteacher', 'deputy'];
// permission: [label, default roles, group]
const PERMS = {
  'dashboard': ['Overview page', ['admin', ...L, 'bursar'], 'School'],
  'students.view': ['See students', ['admin', ...L, 'bursar'], 'School'],
  'students.manage': ['Add, move and archive students', ['admin', 'manager', 'principal', 'headteacher'], 'School'],
  'people.view': ['See staff and parent accounts', ['admin', ...L, 'bursar'], 'School'],
  'people.manage': ['Create accounts and reset passwords', ['admin', 'manager'], 'School'],
  'applications.view': ['See admission applications', ['admin', ...L], 'School'],
  'applications.manage': ['Update application status', ['admin', 'manager', 'principal', 'headteacher'], 'School'],
  'messages.view': ['See messages from the website', ['admin', ...L], 'School'],
  'messages.manage': ['Mark messages as handled', ['admin', 'manager', 'principal', 'headteacher', 'deputy'], 'School'],
  'news.manage': ['Post and delete notices', ['admin', 'manager', 'principal', 'headteacher', 'deputy'], 'School'],
  'staffatt.view': ['See staff attendance', ['admin', ...L], 'School'],
  'staffatt.manage': ['Take staff attendance', ['admin', 'manager', 'principal', 'headteacher', 'deputy'], 'School'],
  'class.work': ['Take class attendance and enter marks', ['admin', 'principal', 'headteacher', 'deputy', 'teacher'], 'Classroom'],
  'discipline.view': ['See all discipline records', ['admin', 'director', 'principal', 'headteacher', 'deputy'], 'Classroom'],
  'discipline.report': ['Report a discipline incident', ['admin', 'principal', 'headteacher', 'deputy', 'teacher'], 'Classroom'],
  'fees.view': ['See fee balances', ['admin', 'director', 'manager', 'principal', 'bursar'], 'Money'],
  'fees.manage': ['Record fee payments and charge fees', ['admin', 'bursar'], 'Money'],
  'finance.view': ['See the finance summary', ['admin', 'director', 'manager', 'principal', 'bursar'], 'Money'],
  'purchases.view': ['See all purchase requests', ['admin', 'director', 'manager', 'principal', 'bursar'], 'Money'],
  'purchases.request': ['Request a purchase', ['admin', 'manager', 'principal', 'headteacher', 'deputy', 'bursar'], 'Money'],
  'purchases.approve': ['Approve or reject purchases', ['admin', 'director', 'manager'], 'Money'],
  'purchases.pay': ['Mark purchases as paid', ['admin', 'bursar'], 'Money'],
  'suppliers.view': ['See suppliers', ['admin', 'director', 'manager', 'principal', 'bursar'], 'Operations'],
  'suppliers.manage': ['Add and edit suppliers', ['admin', 'manager', 'bursar'], 'Operations'],
  'store.view': ['See store stock', ['admin', 'director', 'manager', 'principal', 'bursar', 'staff'], 'Operations'],
  'store.move': ['Record stock in and out', ['admin', 'manager', 'bursar', 'staff'], 'Operations'],
  'store.manage': ['Add store items', ['admin', 'manager', 'bursar'], 'Operations'],
  'visitors.view': ['See the visitor book', ['admin', ...L, 'staff'], 'Operations'],
  'visitors.record': ['Record visitors in and out', ['admin', 'manager', 'principal', 'headteacher', 'deputy', 'staff'], 'Operations'],
  'parent.portal': ['Parent portal for own children', ['parent'], 'Parents'],
  'audit.view': ['See the activity log', ['admin', 'director'], 'System'],
  'roles.view': ['See roles and permissions', ['admin', 'director', 'manager'], 'System'],
  'roles.edit': ['Change roles and permissions', ['admin'], 'System'],
};

// Safety locks: these can never be changed from the Roles page.
const LOCKED_ROLES = ['admin', 'parent'];            // the Administrator keeps everything; parents never get staff powers
const LOCKED_PERMS = ['parent.portal', 'roles.edit']; // only parents have the parent portal; only the Administrator edits roles
// Turning these on gives a lot of power, so the page asks for confirmation.
const SENSITIVE = ['students.manage', 'people.manage', 'fees.manage', 'purchases.approve', 'purchases.pay', 'audit.view', 'roles.view'];
const isLocked = (role, perm) => LOCKED_ROLES.includes(role) || LOCKED_PERMS.includes(perm);

// Effective permissions = defaults plus whatever the Administrator changed. Kept in memory for speed.
let effective = null; // permission -> Set of roles
function setOverrides(rows) {
  const next = {};
  for (const [key, [, roles]] of Object.entries(PERMS)) {
    const set = new Set(roles);
    for (const r of rows) {
      if (r.permission !== key || !ROLES[r.role] || isLocked(r.role, key)) continue;
      if (r.allowed) set.add(r.role); else set.delete(r.role);
    }
    next[key] = set;
  }
  effective = next;
}
const rolesFor = (perm) => [...(effective ? effective[perm] : new Set(PERMS[perm][1]))];
const can = (user, perm) => !!user && !!PERMS[perm] && rolesFor(perm).includes(user.role);
const permsOf = (role) => Object.keys(PERMS).filter((k) => can({ role }, k));

// Who may create or change which kinds of account. Only the Administrator can create leadership accounts.
const creatable = (user) => (!user || !can(user, 'people.manage') ? []
  : user.role === 'admin' ? Object.keys(ROLES) : ['teacher', 'staff', 'parent']);

const deny = (res, code, msg) => res.status(code).json({ error: msg });
const requirePerm = (...perms) => (req, res, next) =>
  !req.user ? deny(res, 401, 'Please sign in.')
  : perms.some((p) => can(req.user, p)) ? next()
  : deny(res, 403, 'You do not have access to this.');
const requireStaff = (req, res, next) =>
  !req.user ? deny(res, 401, 'Please sign in.') : req.user.role !== 'parent' ? next() : deny(res, 403, 'You do not have access to this.');

module.exports = { ROLES, ROLE_INFO, PERMS, LOCKED_ROLES, LOCKED_PERMS, SENSITIVE, isLocked, setOverrides, rolesFor, permsOf, can, creatable, requirePerm, requireStaff };
