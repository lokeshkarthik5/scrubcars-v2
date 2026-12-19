import { describe, expect, test } from 'bun:test'
import { GARAGE_READINESS_WORDS, garageReadinessRow, garageReadinessRows, garageReady } from './garage-readiness'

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
