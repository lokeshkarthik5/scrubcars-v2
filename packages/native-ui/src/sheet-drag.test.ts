import { describe, expect, test } from 'bun:test';

import { closesOnRelease, panelMayCapture, sheetOffset } from './sheet-drag';

const down = { canDrag: true, atTopOnDown: true, scrollTop: 0, dy: 20, dx: 0 };

describe('panelMayCapture', () => {
  test('a downward drag that starts with the list at its top is taken', () => {
    expect(panelMayCapture(down)).toBe(true);
  });

  test('scrolling the list back to its top in the same drag is never taken (B3)', () => {
    // The finger went down mid-list; the list has since reached 0 and dy is large.
    expect(panelMayCapture({ ...down, atTopOnDown: false, scrollTop: 0, dy: 240 })).toBe(false);
  });

  test('not while the list is scrolled down', () => {
    expect(panelMayCapture({ ...down, scrollTop: 12 })).toBe(false);
  });

  test('not within the slop, upward, or mostly sideways', () => {
    expect(panelMayCapture({ ...down, dy: 8 })).toBe(false);
    expect(panelMayCapture({ ...down, dy: -30 })).toBe(false);
    expect(panelMayCapture({ ...down, dy: 20, dx: 18 })).toBe(false);
  });

  test('not when the sheet cannot be dismissed', () => {
    expect(panelMayCapture({ ...down, canDrag: false })).toBe(false);
  });
});

describe('sheetOffset and closesOnRelease', () => {
  test('the sheet moves only by the travel after it took the drag', () => {
    expect(sheetOffset(30, 10)).toBe(20);
    expect(sheetOffset(5, 10)).toBe(0);
    expect(sheetOffset(50, 0)).toBe(50);
  });

  test('closes past 80 px from where it was taken, or on a quick flick', () => {
    expect(closesOnRelease(100, 10, 0)).toBe(true);
    expect(closesOnRelease(85, 10, 0)).toBe(false);
    expect(closesOnRelease(20, 10, 1.2)).toBe(true);
  });
});
