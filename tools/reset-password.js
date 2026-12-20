/*
 * Forgot your password? Run on the shop computer (with the app's server stopped or running):
 *
 *   node tools/reset-password.js 01XXXXXXXXX
 *   node tools/reset-password.js yourname@gmail.com
 *
 * Prints a new temporary password for that account. Sign in with it, then change it in
 * Accounts → My account → Change password. Shop data is not touched.
 */
'use strict';
const path = require('path');
const { createAccounts } = require('../lib/accounts.js');

const id = process.argv[2];
const dataArg = process.argv.find((a) => a.startsWith('--data='));
const dataDir = path.resolve(dataArg ? dataArg.slice(7) : process.env.OTL_DATA_DIR || path.join(__dirname, '..', 'data'));
if (!id) {
  console.log('Usage: node tools/reset-password.js <gmail or mobile number>');
  process.exit(1);
}
const acc = createAccounts({ dataDir });
const r = acc.adminReset(id);
if (!r) {
  console.log('No account found for "' + id + '".');
  process.exit(1);
}
console.log('\n  Account:            ' + r.user.name + ' (' + r.user.identifier + ')');
console.log('  Temporary password: ' + r.tempPassword);
console.log('\n  Sign in with it, then change it from Accounts → Change password.\n');
