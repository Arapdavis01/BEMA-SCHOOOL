// Roles and what each one may do. Change the lists below to change who can do what.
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
const PERMS = {
  'dashboard': ['Overview page', ['admin', ...L, 'bursar']],
  'students.view': ['See students', ['admin', ...L, 'bursar']],
  'students.manage': ['Add, move and archive students', ['admin', 'manager', 'principal', 'headteacher']],
  'people.view': ['See staff and parent accounts', ['admin', ...L, 'bursar']],
  'people.manage': ['Create accounts and reset passwords', ['admin', 'manager']],
  'applications.view': ['See admission applications', ['admin', ...L]],
  'applications.manage': ['Update application status', ['admin', 'manager', 'principal', 'headteacher']],
  'messages.view': ['See messages from the website', ['admin', ...L]],
  'messages.manage': ['Mark messages as handled', ['admin', 'manager', 'principal', 'headteacher', 'deputy']],
  'news.manage': ['Post and delete notices', ['admin', 'manager', 'principal', 'headteacher', 'deputy']],
  'fees.view': ['See fee balances', ['admin', 'director', 'manager', 'principal', 'bursar']],
  'fees.manage': ['Record fee payments and charge fees', ['admin', 'bursar']],
  'finance.view': ['See the finance summary', ['admin', 'director', 'manager', 'principal', 'bursar']],
  'suppliers.view': ['See suppliers', ['admin', 'director', 'manager', 'principal', 'bursar']],
  'suppliers.manage': ['Add and edit suppliers', ['admin', 'manager', 'bursar']],
  'purchases.view': ['See all purchase requests', ['admin', 'director', 'manager', 'principal', 'bursar']],
  'purchases.request': ['Request a purchase', ['admin', 'manager', 'principal', 'headteacher', 'deputy', 'bursar']],
  'purchases.approve': ['Approve or reject purchases', ['admin', 'director', 'manager']],
  'purchases.pay': ['Mark purchases as paid', ['admin', 'bursar']],
  'store.view': ['See store stock', ['admin', 'director', 'manager', 'principal', 'bursar', 'staff']],
  'store.move': ['Record stock in and out', ['admin', 'manager', 'bursar', 'staff']],
  'store.manage': ['Add store items', ['admin', 'manager', 'bursar']],
  'visitors.view': ['See the visitor book', ['admin', ...L, 'staff']],
  'visitors.record': ['Record visitors in and out', ['admin', 'manager', 'principal', 'headteacher', 'deputy', 'staff']],
  'discipline.view': ['See all discipline records', ['admin', 'director', 'principal', 'headteacher', 'deputy']],
  'discipline.report': ['Report a discipline incident', ['admin', 'principal', 'headteacher', 'deputy', 'teacher']],
  'staffatt.view': ['See staff attendance', ['admin', ...L]],
  'staffatt.manage': ['Take staff attendance', ['admin', 'manager', 'principal', 'headteacher', 'deputy']],
  'class.work': ['Take class attendance and enter marks', ['admin', 'principal', 'headteacher', 'deputy', 'teacher']],
  'parent.portal': ['Parent portal for own children', ['parent']],
  'audit.view': ['See the activity log', ['admin', 'director']],
  'roles.view': ['See roles and permissions', ['admin', 'director', 'manager']],
};
const permsOf = (role) => Object.keys(PERMS).filter((k) => PERMS[k][1].includes(role));
const can = (user, perm) => !!user && !!PERMS[perm] && PERMS[perm][1].includes(user.role);

// Who may create or change which kinds of account
const CREATABLE = { admin: Object.keys(ROLES), manager: ['teacher', 'staff', 'parent'] };
const creatable = (role) => CREATABLE[role] || [];

const deny = (res, code, msg) => res.status(code).json({ error: msg });
const requirePerm = (...perms) => (req, res, next) =>
  !req.user ? deny(res, 401, 'Please sign in.')
  : perms.some((p) => can(req.user, p)) ? next()
  : deny(res, 403, 'You do not have access to this.');
const requireStaff = (req, res, next) =>
  !req.user ? deny(res, 401, 'Please sign in.') : req.user.role !== 'parent' ? next() : deny(res, 403, 'You do not have access to this.');

module.exports = { ROLES, ROLE_INFO, PERMS, permsOf, can, creatable, requirePerm, requireStaff };
