import { describe, expect, test } from 'bun:test';

import { backOnHome, LEAVE_WINDOW_MS } from './back-to-leave';

describe('backOnHome', () => {
  test('the first press warns', () => {
    expect(backOnHome(null, 10_000)).toBe('warn');
  });

  test('a second press within two seconds leaves', () => {
    expect(backOnHome(10_000, 10_000 + 600)).toBe('leave');
    expect(backOnHome(10_000, 10_000 + LEAVE_WINDOW_MS)).toBe('leave');
  });

  test('a second press after two seconds warns again', () => {
    expect(backOnHome(10_000, 10_000 + LEAVE_WINDOW_MS + 1)).toBe('warn');
  });
});
