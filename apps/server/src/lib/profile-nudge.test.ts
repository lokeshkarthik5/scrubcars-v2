import { describe, expect, test } from 'bun:test'
import {
  isNudgeQuietHour,
  NUDGE_ORDER,
  nudgeDue,
  pickNudge,
  PROFILE_NUDGE_WORDS,
  profileNudgeMessage,
} from './profile-nudge.js'
import type { GarageChecklistItem } from './vendor-readiness.js'

const coreUrl = new URL('../../../../packages/core/src/garage-readiness.ts', import.meta.url).href
const IST = (iso: string) => new Date(`${iso}+05:30`)

const item = (key: GarageChecklistItem['key'], done: boolean, counted = true): GarageChecklistItem => ({
  key,
  level: 'fix',
  done,
  counted,
})

describe('the one item a weekly nudge asks for', () => {
  test('the most important missing one', () => {
    const items = [item('services', true), item('hours', false), item('photos', false), item('logo', false)]
    expect(pickNudge({ items })).toBe('hours')
    expect(pickNudge({ items: [item('logo', false), item('photos', false)] })).toBe('photos')
  })

  test('never car types or the optional extras (not counted), and nothing when complete', () => {
    expect(pickNudge({ items: [item('car_types', false, false), item('durations', false, false), item('photos', true)] })).toBe(null)
    expect(pickNudge({ items: [item('services', true), item('logo', true)] })).toBe(null)
  })

  test('the order is the checklist’s, and every item has words and a screen', () => {
    expect(NUDGE_ORDER.slice(0, 4)).toEqual(['services', 'booking_type', 'address', 'hours'])
    expect(NUDGE_ORDER.slice(-2)).toEqual(['photos', 'logo'])
    for (const key of NUDGE_ORDER) {
      expect(PROFILE_NUDGE_WORDS[key].url.startsWith('/')).toBe(true)
      expect(PROFILE_NUDGE_WORDS[key].body.length).toBeLessThanOrEqual(80)
    }
  })

  test('the titles and screens are the garage app’s checklist words and routes', async () => {
    const core = (await import(coreUrl)) as {
      GARAGE_READINESS_WORDS: Record<string, { label: string; route: string | null }>
    }
    for (const key of NUDGE_ORDER) {
      expect(PROFILE_NUDGE_WORDS[key].title).toBe(core.GARAGE_READINESS_WORDS[key]!.label)
      expect(PROFILE_NUDGE_WORDS[key].url).toBe(core.GARAGE_READINESS_WORDS[key]!.route!)
    }
  })

  test('the order and reasons are the garage app’s Home banner’s (core GARAGE_NUDGE_ORDER, GARAGE_NUDGE_REASONS)', async () => {
    const core = (await import(coreUrl)) as {
      GARAGE_NUDGE_ORDER: readonly string[]
      GARAGE_NUDGE_REASONS: Record<string, string>
    }
    expect<string[]>([...NUDGE_ORDER]).toEqual([...core.GARAGE_NUDGE_ORDER])
    for (const key of NUDGE_ORDER) expect(PROFILE_NUDGE_WORDS[key].body).toBe(core.GARAGE_NUDGE_REASONS[key]!)
  })
})

describe('when a nudge may go', () => {
  test('at most one a garage every 7 days', () => {
    const now = IST('2026-12-22T11:00:00')
    expect(nudgeDue(null, now)).toBe(true)
    expect(nudgeDue(IST('2026-12-16T11:00:00'), now)).toBe(false)
    expect(nudgeDue(IST('2026-12-15T11:00:00'), now)).toBe(true)
  })

  test('never in the quiet hours, 22:00 to 07:00 IST', () => {
    expect(isNudgeQuietHour(IST('2026-12-22T11:00:00'))).toBe(false)
    expect(isNudgeQuietHour(IST('2026-12-22T21:59:00'))).toBe(false)
    expect(isNudgeQuietHour(IST('2026-12-22T22:00:00'))).toBe(true)
    expect(isNudgeQuietHour(IST('2026-12-22T06:59:00'))).toBe(true)
    expect(isNudgeQuietHour(IST('2026-12-22T07:00:00'))).toBe(false)
  })

  test('the push: a reminder with the screen to open, one per garage on the phone', () => {
    expect(profileNudgeMessage('photos')).toMatchObject({
      title: 'Add photos of your garage',
      body: 'Customers like to see the bay before they book. It takes a minute.',
      url: '/photos',
      tag: 'profile-nudge',
      category: 'reminder',
      urgency: 'normal',
    })
  })
})
