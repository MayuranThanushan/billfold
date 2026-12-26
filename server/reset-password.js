// Usage: node server/reset-password.js <email> <new password>
// For an owner who is locked out. With the embedded database, stop the server first.
import { hashPassword } from './auth.js';
import { config } from './config.js';
import { openDb } from './db.js';

const [email, password] = process.argv.slice(2);
if (!email || !password || password.length < 8) {
  console.error('Usage: node server/reset-password.js <email> <new password, 8+ characters>');
  process.exit(1);
}
const db = await openDb({ url: config.databaseUrl, dataDir: config.dataDir });
const [user] = await db.query('UPDATE users SET password_hash = $2 WHERE email = $1 RETURNING id', [
  email.toLowerCase(),
  await hashPassword(password),
]);
if (user) await db.query('DELETE FROM sessions WHERE user_id = $1', [user.id]);
await db.close();
console.log(user ? 'Password changed.' : 'No account uses that email.');
process.exit(user ? 0 : 1);
