import { describe, expect, test } from 'bun:test';

import { lastVisitLine } from './customer-line';

describe('lastVisitLine (P-11)', () => {
  test("India's day and clock", () => {
    // 04:50 UTC is 10:20 am in India.
    expect(lastVisitLine('2026-12-19T04:50:00.000Z')).toBe('last visit 19 Dec, 10:20 am');
    // 20:00 UTC on the 18th is already 1:30 am on the 19th in India.
    expect(lastVisitLine('2026-12-18T20:00:00.000Z')).toBe('last visit 19 Dec, 1:30 am');
  });
  test('no visit, or a bad date: no line', () => {
    expect(lastVisitLine(null)).toBeNull();
    expect(lastVisitLine('not a date')).toBeNull();
  });
});
