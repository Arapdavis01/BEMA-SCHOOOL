// Loads the Administrator's permission changes from the database into memory.
const { db } = require('./db');
const { setOverrides } = require('./permissions');
async function loadPermissions() {
  setOverrides(await db.all('SELECT role, permission, allowed FROM role_permissions'));
}
module.exports = { loadPermissions };
