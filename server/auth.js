import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const DAY = 86_400_000;
const SESSION_DAYS = 30;
const COOKIE = 'billfold_session';

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [salt, key] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await scryptAsync(password, salt, 64), key);
}

// Only the hash is stored, so a leaked database does not leak live sessions.
const hashToken = (token) => createHash('sha256').update(token).digest('hex');

const readToken = (req) =>
  (req.headers.cookie || '')
    .split(';')
    .map((c) => c.trim().split('='))
    .find(([key]) => key === COOKIE)?.[1];

const cookieOptions = (req) => ({ httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/' });

export async function startSession(q, req, res, userId) {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * DAY);
  await q('DELETE FROM sessions WHERE expires_at < now()');
  await q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [
    hashToken(token),
    userId,
    expires,
  ]);
  res.cookie(COOKIE, token, { ...cookieOptions(req), expires });
}

export async function endSession(q, req, res) {
  const token = readToken(req);
  if (token) await q('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
  res.clearCookie(COOKIE, cookieOptions(req));
}

export async function findSessionUser(q, req) {
  const token = readToken(req);
  if (!token) return null;
  const [user] = await q(
    `SELECT u.id, u.company_id, u.name, u.email, u.role
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`,
    [hashToken(token)],
  );
  return user || null;
}
