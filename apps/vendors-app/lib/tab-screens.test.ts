/// <reference types="bun" />
import { readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { expect, test } from 'bun:test'

import { TAB_SCREENS } from './tab-screens'

const TABS_DIR = join(import.meta.dir, '..', 'app', '(tabs)')

function screenFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return screenFiles(path)
    if (!entry.name.endsWith('.tsx') || entry.name === '_layout.tsx') return []
    return [
      relative(TABS_DIR, path)
        .replace(/\.tsx$/, '')
        .split('\\')
        .join('/'),
    ]
  })
}

test('every screen under app/(tabs) is declared, or Expo Router sends it back to Home', () => {
  expect([...TAB_SCREENS].sort() as string[]).toEqual(
    screenFiles(TABS_DIR).sort()
  )
})

test('Home is the first tab, each screen once', () => {
  expect(TAB_SCREENS[0]).toBe('home')
  expect(new Set(TAB_SCREENS).size).toBe(TAB_SCREENS.length)
})
