// Single source of truth for invoice maths. The browser uses it for the live
// preview; the server recomputes with the same code and stores its own answer.

export const round = (value, decimals = 2) => toMinor(value, decimals) / 10 ** decimals;

// toPrecision(15) removes binary noise first, so 1.005 rounds to 1.01.
const toMinor = (value, decimals) =>
  Math.round(Number((value * 10 ** decimals).toPrecision(15)));

export function currencyDecimals(currency) {
  return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
    .maximumFractionDigits;
}

/**
 * lines: [{ qty, unitPrice, discountPct, taxRate }]
 * discount: { type: 'percent' | 'amount', value } applied before tax
 * shipping is added after tax and is not taxed.
 */
export function computeTotals({ lines, discount, shipping = 0, taxInclusive = false, decimals = 2 }) {
  const minor = (v) => toMinor(v, decimals);
  const major = (v) => v / 10 ** decimals;

  const nets = lines.map((l) => {
    const gross = minor(l.qty * l.unitPrice);
    return gross - Math.round((gross * (l.discountPct || 0)) / 100);
  });
  const subtotal = nets.reduce((a, b) => a + b, 0);

  const wanted =
    discount?.type === 'percent'
      ? Math.round((subtotal * (discount.value || 0)) / 100)
      : minor(discount?.value || 0);
  const discountTotal = Math.min(Math.max(wanted, 0), subtotal);

  // Spread the invoice discount over the lines so each tax rate gets its fair
  // share. Working cumulatively guarantees the shares add up exactly.
  let running = 0;
  let given = 0;
  const bases = nets.map((net) => {
    running += net;
    const upTo = subtotal ? Math.round((discountTotal * running) / subtotal) : 0;
    const share = upTo - given;
    given = upTo;
    return net - share;
  });

  const taxOf = (base, rate) =>
    Math.round(taxInclusive ? (base * rate) / (100 + rate) : (base * rate) / 100);

  const byRate = new Map();
  lines.forEach((l, i) => {
    const rate = l.taxRate || 0;
    byRate.set(rate, (byRate.get(rate) || 0) + bases[i]);
  });
  const taxLines = [...byRate]
    .filter(([rate]) => rate > 0)
    .sort((a, b) => a[0] - b[0])
    .map(([rate, base]) => ({ rate, base: major(base), tax: taxOf(base, rate) }));
  const tax = taxLines.reduce((a, t) => a + t.tax, 0);
  const ship = minor(shipping || 0);
  const total = subtotal - discountTotal + (taxInclusive ? 0 : tax) + ship;

  return {
    lines: nets.map((net, i) => ({
      total: major(net),
      // Income from the line without tax, after every discount. Used for profit.
      revenue: major(bases[i] - (taxInclusive ? taxOf(bases[i], lines[i].taxRate || 0) : 0)),
    })),
    subtotal: major(subtotal),
    discount: major(discountTotal),
    taxLines: taxLines.map((t) => ({ ...t, tax: major(t.tax) })),
    tax: major(tax),
    shipping: major(ship),
    total: major(total),
  };
}

// What the customer paid for each line, with tax and every discount counted.
// goods is the invoice total without shipping; the parts add up to it exactly.
export function grossPerLine(items, goods, decimals = 2) {
  const weights = items.map((i) => i.revenue * (1 + i.taxRate / 100));
  const all = weights.reduce((a, b) => a + b, 0);
  const target = toMinor(goods, decimals);
  let running = 0;
  let given = 0;
  return weights.map((w) => {
    running += w;
    const upTo = all ? Math.round((target * running) / all) : 0;
    const share = upTo - given;
    given = upTo;
    return share / 10 ** decimals;
  });
}

// Value of returning `now` more of a line after `before` came back earlier.
// Working from running totals means several small returns never drift from one big one.
export function returnValue(lineTotal, qty, before, now, decimals = 2) {
  const upTo = (n) => toMinor((lineTotal * n) / qty, decimals);
  return (upTo(before + now) - upTo(before)) / 10 ** decimals;
}
