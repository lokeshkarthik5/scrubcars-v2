import { expect, test } from 'bun:test';

import { androidGlassFill } from './glass-fill';

test('the Android glass keeps its colour and closes most of the see-through gap', () => {
  expect(androidGlassFill('rgba(12,12,14,0.72)')).toBe('rgba(12,12,14,0.9)');
  expect(androidGlassFill('rgba(18,18,22,0.55)')).toBe('rgba(18,18,22,0.84)');
  expect(androidGlassFill('rgba(247, 247, 248, 0.82)')).toBe('rgba(247,247,248,0.94)');
  expect(androidGlassFill('rgba(0,0,0,0)')).toBe('rgba(0,0,0,0.65)');
  expect(androidGlassFill('rgba(0,0,0,1)')).toBe('rgba(0,0,0,1)');
});

test('anything but rgba() comes back unchanged', () => {
  expect(androidGlassFill('#101014')).toBe('#101014');
  expect(androidGlassFill('transparent')).toBe('transparent');
});
