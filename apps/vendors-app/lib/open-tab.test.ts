import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * openTab (lib/nav.ts) leans on a part of Expo Router that is not in its public type: the
 * router's `linkTo` and the `__internal__popToNavigator` option a deep link uses, which turns
 * NAVIGATE into "pop back to the page if it is in the stack". An upgrade that drops either
 * would quietly bring back the stacked copies of a tab's first page, so this reads the
 * installed build and fails first.
 */
const root = dirname(require.resolve('expo-router/package.json'));
const read = (file: string) => readFileSync(join(root, 'build', file), 'utf8');

describe('openTab still has what it needs from Expo Router', () => {
  test('the router has linkTo, which takes the options as given', () => {
    expect(read('global-state/router.js')).toMatch(/linkTo:\s*\(href, options\)\s*=>\s*linkToImpl\(enqueue, href, options\)/);
  });

  test('__internal__popToNavigator becomes a NAVIGATE with pop', () => {
    expect(read('global-state/getNavigationAction.js')).toMatch(/__internal__popToNavigator\s*\?\s*\{\s*pop:\s*true/);
  });

  test("a stack's NAVIGATE with pop goes back to the page already in it", () => {
    expect(read('react-navigation/routers/StackRouter.js')).toMatch(/action\.payload\.pop\)\s*\{\s*route = activeRoutes\.findLast/);
  });
});
