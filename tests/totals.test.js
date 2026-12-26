import { describe, expect, test } from 'vitest';
import { computeTotals, currencyDecimals, grossPerLine, returnValue, round } from '../shared/totals.js';

const line = (qty, unitPrice, extra = {}) => ({ qty, unitPrice, taxRate: 18, ...extra });

describe('computeTotals', () => {
  test('matches the original app: 10% off, 18% tax, then shipping', () => {
    const t = computeTotals({ lines: [line(2, 50)], discount: { type: 'percent', value: 10 }, shipping: 10 });
    expect(t).toMatchObject({ subtotal: 100, discount: 10, tax: 16.2, shipping: 10, total: 116.2 });
  });
  test('tax-inclusive prices do not add tax on top', () => {
    const t = computeTotals({ lines: [line(1, 118)], taxInclusive: true });
    expect(t).toMatchObject({ tax: 18, total: 118 });
    expect(t.lines[0].revenue).toBe(100);
  });
  test('groups tax by rate and shares the discount between rates', () => {
    const t = computeTotals({
      lines: [line(1, 100), line(1, 100, { taxRate: 5 }), line(1, 100, { taxRate: 0 })],
      discount: { type: 'amount', value: 30 },
    });
    expect(t.taxLines).toEqual([{ rate: 5, base: 90, tax: 4.5 }, { rate: 18, base: 90, tax: 16.2 }]);
    expect(t.total).toBe(290.7);
  });
  test('discount shares always add up', () => {
    const t = computeTotals({
      lines: [line(1, 0.01), line(1, 0.01), line(1, 0.01)],
      discount: { type: 'amount', value: 0.02 },
    });
    expect(round(t.lines.reduce((a, l) => a + l.revenue, 0))).toBe(0.01);
  });
  test('a discount cannot exceed the subtotal', () => {
    expect(computeTotals({ lines: [line(1, 5)], discount: { type: 'amount', value: 50 } }).total).toBe(0);
  });
  test('line discounts, fractional quantities and other currencies', () => {
    expect(computeTotals({ lines: [line(0.375, 1250, { discountPct: 10, taxRate: 0 })] }).total).toBe(421.87);
    expect(computeTotals({ lines: [line(3, 33.4, { taxRate: 10 })], decimals: 0 }).total).toBe(110);
  });
  test('rounds halves the way people expect', () => {
    expect(round(1.005)).toBe(1.01);
    expect(['LKR', 'JPY', 'KWD'].map(currencyDecimals)).toEqual([2, 0, 3]);
  });
});

describe('returns', () => {
  test('line values add up to the goods total', () => {
    const items = [{ revenue: 33.33, taxRate: 18 }, { revenue: 33.33, taxRate: 18 }, { revenue: 33.34, taxRate: 0 }];
    const parts = grossPerLine(items, 112.0);
    expect(round(parts.reduce((a, b) => a + b, 0))).toBe(112);
    expect(grossPerLine([{ revenue: 0, taxRate: 18 }], 0)).toEqual([0]);
  });
  test('returning one at a time equals returning all at once', () => {
    const one = [0, 1, 2].map((before) => returnValue(10, 3, before, 1));
    expect(one).toEqual([3.33, 3.34, 3.33]);
    expect(returnValue(10, 3, 0, 3)).toBe(10);
  });
});
