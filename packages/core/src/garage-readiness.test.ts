import { describe, expect, test } from 'bun:test'
import {
  GARAGE_NUDGE_ORDER,
  GARAGE_NUDGE_REASONS,
  GARAGE_READINESS_WORDS,
  garageReadinessRow,
  garageReadinessRows,
  garageReady,
  garageSetupList,
  garageTodo,
} from './garage-readiness'

describe('garage readiness words', () => {
  test('each item has short garage words and the app screen that fixes it', () => {
    expect(garageReadinessRow({ key: 'pin', level: 'fix', done: false, counted: true })).toEqual({
      key: 'pin',
      level: 'fix',
      done: false,
      counted: true,
      label: 'Pin your garage on the map',
      route: '/settings?section=location',
    })
    expect(GARAGE_READINESS_WORDS.hours.route).toBe('/settings?section=hours')
    expect(GARAGE_READINESS_WORDS.services.route).toBe('/services')
    expect(GARAGE_READINESS_WORDS.photos.route).toBe('/photos')
    expect(GARAGE_READINESS_WORDS.documents.route).toBe('/settings/documents')
  })

  test('every Settings route opens a section the garage app has', () => {
    const sections = ['profile', 'location', 'hours', 'time-off', 'capacity', 'job-types', 'pickup']
    for (const { route } of Object.values(GARAGE_READINESS_WORDS)) {
      const section = route?.match(/^\/settings\?section=(.+)$/)?.[1]
      if (section) expect(sections).toContain(section)
    }
  })

  test('a key from a newer server is skipped, not shown blank', () => {
    const rows = garageReadinessRows({
      items: [
        { key: 'services', level: 'blocking', done: true, counted: true },
        { key: 'something_new', level: 'fix', done: false, counted: false },
      ],
      doneCount: 1,
      totalCount: 1,
    })
    expect(rows.map((row) => row.key)).toEqual(['services'])
  })

  test('ready once every counted item is done', () => {
    expect(garageReady({ items: [], doneCount: 9, totalCount: 9 })).toBe(true)
    expect(garageReady({ items: [], doneCount: 8, totalCount: 9 })).toBe(false)
  })
})

describe('the one to-do a garage is asked for', () => {
  const item = (key: string, done: boolean, counted = true) => ({ key, level: 'fix' as const, done, counted })

  test('the first counted item not done, in the nudge order, with its words and screen', () => {
    const todo = garageTodo({ items: [item('logo', false), item('hours', false), item('services', true)] })
    expect(todo).toEqual({
      key: 'hours',
      label: 'Set your opening hours',
      reason: 'Customers can only pick times when you’re open. It takes a minute.',
      route: '/settings?section=hours',
    })
  })

  test('skips what is hidden, never asks for an uncounted item, and is null when done', () => {
    const items = [item('descriptions', false), item('photos', false), item('car_types', false, false)]
    expect(garageTodo({ items }, new Set(['descriptions']))?.key).toBe('photos')
    expect(garageTodo({ items }, new Set(['descriptions', 'photos']))).toBeNull()
    expect(garageTodo({ items: [item('services', true), item('logo', true)] })).toBeNull()
  })

  test('every nudged item has a reason and a screen', () => {
    for (const key of GARAGE_NUDGE_ORDER) {
      expect(GARAGE_NUDGE_REASONS[key].length).toBeGreaterThan(0)
      expect(GARAGE_READINESS_WORDS[key].route?.startsWith('/')).toBe(true)
    }
  })
})

describe('the Finish your garage list', () => {
  test('counted items only, the ones not done first in the nudge order, done ones after', () => {
    const rows = garageSetupList({
      items: [
        { key: 'services', level: 'blocking', done: true, counted: true },
        { key: 'logo', level: 'optional', done: false, counted: true },
        { key: 'hours', level: 'blocking', done: true, counted: true },
        { key: 'descriptions', level: 'fix', done: false, counted: true },
        { key: 'durations', level: 'optional', done: false, counted: false },
      ],
    })
    expect(rows.map((row) => [row.key, row.done])).toEqual([
      ['descriptions', false],
      ['logo', false],
      ['services', true],
      ['hours', true],
    ])
  })
})
