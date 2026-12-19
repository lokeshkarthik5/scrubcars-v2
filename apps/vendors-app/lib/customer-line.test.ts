import { describe, expect, test } from 'bun:test';

import { customerRowTag, lastVisitLine } from './customer-line';

describe('lastVisitLine (P-11)', () => {
  test("India's day and clock", () => {
    // 04:50 UTC is 10:20 am in India.
    expect(lastVisitLine('2026-12-19T04:50:00.000Z')).toBe('Last visit 19 Dec, 10:20 am');
    // 20:00 UTC on the 18th is already 1:30 am on the 19th in India.
    expect(lastVisitLine('2026-12-18T20:00:00.000Z')).toBe('Last visit 19 Dec, 1:30 am');
  });
  test('no visit, or a bad date: no line', () => {
    expect(lastVisitLine(null)).toBeNull();
    expect(lastVisitLine('not a date')).toBeNull();
  });
});

describe('customerRowTag: no words the tile already shows', () => {
  const base = { viaDetlio: false, due: { state: 'none' }, owesPaise: 0, lastVisitAt: '2026-12-18T09:06:00.000Z' };
  test('"Via Detlio" goes when the DETLIO tag shows', () => {
    expect(customerRowTag({ ...base, viaDetlio: true })).toBeNull();
  });
  test('"Last 18 Dec" goes under a Last visit line; New stays', () => {
    expect(customerRowTag(base)).toBeNull();
    expect(customerRowTag({ ...base, lastVisitAt: null })).toEqual({ text: 'New', tone: 'quiet' });
  });
  test('due and owed always stay, Detlio customers too', () => {
    expect(customerRowTag({ ...base, viaDetlio: true, due: { state: 'overdue' } })).toEqual({ text: 'Due today', tone: 'due' });
    expect(customerRowTag({ ...base, owesPaise: 45_000 })?.tone).toBe('owed');
  });
});
