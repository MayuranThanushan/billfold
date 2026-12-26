import { round } from '../../shared/totals.js';

export function money(value, { currency, locale, decimals }, style = 'narrowSymbol') {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: style,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export const plainMoney = (value, { locale, decimals }) =>
  new Intl.NumberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);

export const number = (value, locale) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(value);

export const dateTime = (value, { locale, timezone }) =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone }).format(new Date(value));

export const date = (value, { locale, timezone }) =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: timezone }).format(new Date(value));

// YYYY-MM-DD for a moment in the company's own time zone.
export const dayKey = (value, timezone) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(value);

export const shiftDay = (key, days) =>
  new Date(Date.parse(key) + days * 86_400_000).toISOString().slice(0, 10);

export function invoiceState(inv) {
  if (inv.status === 'void') return { key: 'void', label: 'Void' };
  if (inv.paid >= inv.total) return { key: 'paid', label: 'Paid' };
  if (inv.dueAt && new Date(inv.dueAt) < new Date()) return { key: 'overdue', label: 'Overdue' };
  return { key: 'due', label: inv.paid > 0 ? 'Part paid' : 'Due' };
}

// Change only happens on the payment made at the till, which is the first one.
// Show the cash handed over there, so it agrees with the change given back.
export function paymentRows(inv) {
  const change = round(inv.tendered - inv.paid, inv.decimals);
  return {
    change,
    payments: inv.payments.map((p, i) => (i ? p : { ...p, amount: round(p.amount + change, inv.decimals) })),
  };
}

// ---- Accent colour ----
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex) => {
  const [r, g, b] = channels(hex).map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const darken = (hex) =>
  `#${channels(hex).map((c) => Math.floor(c * 0.9).toString(16).padStart(2, '0')).join('')}`;

// A company may pick any accent, so derive versions that stay readable.
export function readableAccent(hex, paper) {
  let text = hex;
  while (contrast(text, paper) < 4.5) text = darken(text);
  return { fill: hex, on: contrast(hex, '#ffffff') >= 4.5 ? '#ffffff' : '#17211d', text };
}
