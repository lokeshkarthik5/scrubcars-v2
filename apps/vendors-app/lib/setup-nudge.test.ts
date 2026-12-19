import { describe, expect, test } from 'bun:test';

import { hiddenTodos, homeTodo, TODO_HIDE_MS, todoHiddenKey } from './setup-nudge';

const item = (key: string, done: boolean, counted = true) => ({ key, level: 'fix' as const, done, counted });
const readiness = { items: [item('services', true), item('descriptions', false), item('photos', false), item('pin', false)] };
const none = new Set<string>();

describe("Home's one to-do banner", () => {
  test('the most important item not done', () => {
    expect(homeTodo({ readiness, hidden: none, agreementShowing: false, locationNotice: false })?.key).toBe('pin');
  });

  test('never stacks: while the agreement banner shows there is no to-do banner', () => {
    expect(homeTodo({ readiness, hidden: none, agreementShowing: true, locationNotice: false })).toBeNull();
  });

  test('the location notice already asks for the pin, so the next item shows', () => {
    expect(homeTodo({ readiness, hidden: none, agreementShowing: false, locationNotice: true })?.key).toBe('descriptions');
  });

  test('a hidden item makes way for the next; all hidden or done, nothing', () => {
    expect(homeTodo({ readiness, hidden: new Set(['pin']), agreementShowing: false, locationNotice: false })?.key).toBe('descriptions');
    expect(homeTodo({ readiness, hidden: new Set(['pin', 'descriptions', 'photos']), agreementShowing: false, locationNotice: false })).toBeNull();
    expect(homeTodo({ readiness: { items: [item('services', true)] }, hidden: none, agreementShowing: false, locationNotice: false })).toBeNull();
  });

  test('nothing until the checklist is in (staff never load it)', () => {
    expect(homeTodo({ readiness: undefined, hidden: none, agreementShowing: false, locationNotice: false })).toBeNull();
  });
});

describe('✕ hides one item for 7 days, per garage', () => {
  const now = Date.parse('2026-12-19T06:00:00Z');
  const store = (entries: Record<string, number | string>) => (key: string) => (key in entries ? String(entries[key]) : null);

  test('the key names the garage and the item, in the characters the phone store allows', () => {
    expect(todoHiddenKey('5b6f2a7e-1c3d', 'pickup_terms')).toBe('detlio.todoHidden.5b6f2a7e-1c3d.pickup_terms');
    expect(todoHiddenKey('a:b/c', 'logo')).toBe('detlio.todoHidden.abc.logo');
  });

  test('hidden for 7 days, then back', () => {
    const read = store({
      [todoHiddenKey('g1', 'photos')]: now - TODO_HIDE_MS + 60_000,
      [todoHiddenKey('g1', 'logo')]: now - TODO_HIDE_MS,
    });
    expect([...hiddenTodos(read, 'g1', now)]).toEqual(['photos']);
  });

  test("another garage's ✕ doesn't hide it here, and junk is ignored", () => {
    const read = store({ [todoHiddenKey('g2', 'photos')]: now, [todoHiddenKey('g1', 'logo')]: 'junk' });
    expect(hiddenTodos(read, 'g1', now).size).toBe(0);
  });

  test('a time ahead of the clock (it was changed) hides nothing, so it can never hide for good', () => {
    const read = store({ [todoHiddenKey('g1', 'hours')]: now + 30 * TODO_HIDE_MS });
    expect(hiddenTodos(read, 'g1', now).size).toBe(0);
  });
});
