import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const notFound = (what) => new HttpError(404, `${what} not found`);

const UNIQUE_MESSAGES = {
  users_email_key: 'That email address already has an account',
  products_barcode: 'Another product already uses that barcode',
  products_sku: 'Another product already uses that SKU',
};

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err instanceof ZodError) {
    const [issue] = err.issues;
    const row = issue.path[0] === 'rows' ? `Row ${issue.path[1] + 1}: ` : '';
    const field = issue.code === 'custom' || !issue.path.length ? '' : `${issue.path.at(-1)}: `;
    return res.status(400).json({ error: row + field + issue.message });
  }
  if (err.code === '23505') {
    return res.status(409).json({ error: UNIQUE_MESSAGES[err.constraint] || 'That already exists' });
  }
  // Malformed id in the URL
  if (err.code === '22P02') return res.status(404).json({ error: 'Not found' });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server' : err.message });
}
