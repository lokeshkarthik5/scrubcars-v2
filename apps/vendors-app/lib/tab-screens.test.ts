/// <reference types="bun" />
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, test } from 'bun:test';

import { focusedPage, NAVLESS_SCREENS, SECTION_ANCHOR, SECTION_SCREENS, TAB_SCREENS, type Section } from './tab-screens';

const TABS_DIR = join(import.meta.dir, '..', 'app', '(tabs)');
const SECTIONS = Object.keys(SECTION_SCREENS) as Section[];

function screenFiles(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return screenFiles(path, base);
    if (!entry.name.endsWith('.tsx') || entry.name === '_layout.tsx') return [];
    return [relative(base, path).replace(/\.tsx$/, '').split('\\').join('/')];
  });
}

/** Screens straight under app/(tabs), outside the section folders. */
function tabFiles(): string[] {
  return screenFiles(TABS_DIR).filter((name) => !SECTIONS.some((section) => name.startsWith(`${section}/`)));
}

test('every screen under app/(tabs) is declared, or Expo Router sends it back to Home', () => {
  const tabs = TAB_SCREENS.filter((name) => !name.startsWith('('));
  expect([...tabs].sort() as string[]).toEqual(tabFiles().sort());
  for (const section of SECTIONS) {
    expect([...SECTION_SCREENS[section]].sort()).toEqual(screenFiles(join(TABS_DIR, section)).sort());
    expect(TAB_SCREENS as readonly string[]).toContain(section);
  }
});

test('each section has its layout, and its anchor is its first page', () => {
  for (const section of SECTIONS) {
    const layout = readFileSync(join(TABS_DIR, section, '_layout.tsx'), 'utf8');
    expect(layout).toContain(`anchor: '${SECTION_ANCHOR[section]}'`);
    expect(SECTION_SCREENS[section][0]).toBe(SECTION_ANCHOR[section]);
  }
});

test('Home is the first tab, each screen once', () => {
  expect(TAB_SCREENS[0]).toBe('home');
  const all = [...TAB_SCREENS, ...SECTIONS.flatMap((section) => SECTION_SCREENS[section])];
  expect(new Set(all).size).toBe(all.length);
});

test('the tab bar is hidden on exactly the screens that say hasNav={false}', () => {
  const files = [
    ...tabFiles().map((name) => ({ name, path: join(TABS_DIR, `${name}.tsx`) })),
    ...SECTIONS.flatMap((section) => screenFiles(join(TABS_DIR, section)).map((name) => ({ name, path: join(TABS_DIR, section, `${name}.tsx`) }))),
  ];
  const navless = files.filter((file) => readFileSync(file.path, 'utf8').includes('hasNav={false}')).map((file) => file.name);
  expect([...NAVLESS_SCREENS].sort()).toEqual(navless.sort());
});

test('the page on screen is read through a section stack', () => {
  expect(focusedPage({ index: 0, routes: [{ name: 'home' }] })).toBe('home');
  expect(
    focusedPage({ index: 1, routes: [{ name: 'home' }, { name: '(business)', state: { index: 1, routes: [{ name: 'book/business' }, { name: 'book/stock/order' }] } }] })
  ).toBe('book/stock/order');
  // A section not opened yet has no state of its own.
  expect(focusedPage({ index: 0, routes: [{ name: '(jobs)' }] })).toBe('(jobs)');
  expect(focusedPage(undefined)).toBeNull();
});
