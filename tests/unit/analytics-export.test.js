import { describe, expect, it } from 'vitest';
import {
  ANALYTICS_EXPORTS,
  normalizeAnalyticsBundle,
  rowsToCsv,
} from '../../lib/analyticsExport';

describe('analytics export contract', () => {
  it('defines exactly the five approved analytics views', () => {
    expect(ANALYTICS_EXPORTS.map((item) => item.key)).toEqual([
      'transactions',
      'monthly_financial_summary',
      'monthly_inputs',
      'das_payments',
      'pf_other_income_annual',
    ]);
  });

  it('never includes user_id in exported columns or normalized rows', () => {
    for (const item of ANALYTICS_EXPORTS) {
      expect(item.columns).not.toContain('user_id');
    }

    const bundle = normalizeAnalyticsBundle({
      version: 1,
      generated_at: '2026-12-20T00:00:00.000Z',
      data: Object.fromEntries(
        ANALYTICS_EXPORTS.map((item) => [
          item.key,
          [{ user_id: 'internal-id', [item.columns[0]]: 'sample' }],
        ]),
      ),
    });

    for (const item of ANALYTICS_EXPORTS) {
      expect(bundle.data[item.key][0]).not.toHaveProperty('user_id');
      expect(Object.keys(bundle.data[item.key][0])).toEqual(item.columns);
    }
  });

  it('rejects malformed RPC responses', () => {
    expect(() => normalizeAnalyticsBundle(null)).toThrow(/inválido/i);
    expect(() => normalizeAnalyticsBundle({ version: 2, data: {} })).toThrow(/inválido/i);
    expect(() => normalizeAnalyticsBundle({
      version: 1,
      data: { transactions: 'not-an-array' },
    })).toThrow(/transactions/i);
  });

  it('serializes CSV values safely, including commas, quotes and newlines', () => {
    const csv = rowsToCsv(
      [{ category: 'Serviços, "PJ"\nmensal', amount: 123.45 }],
      ['category', 'amount'],
    );

    expect(csv).toContain('"Serviços, ""PJ""\nmensal"');
    expect(csv).toContain('"123.45"');
    expect(csv.charCodeAt(0)).toBe(0xFEFF);
  });
});
