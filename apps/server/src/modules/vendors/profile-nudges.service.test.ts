/**
 * The weekly profile nudge's run over stand-ins for its reads and the push
 * sender: the top missing item, one push to the owner's devices, nothing for
 * a complete garage, nothing when the claim is refused (7 days, or a booking
 * came in), quiet hours, and nothing while notifications are off. The SQL
 * (who is a candidate, the claim): profile-nudges.db.test.ts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test'

const { env } = await import('../../lib/env.js')
const { pushService } = await import('../push/push.service.js')
const { profileNudgesRepository } = await import('./profile-nudges.repository.js')
const { vendorReadinessService } = await import('./vendors-readiness.service.js')
const { profileNudgesService } = await import('./profile-nudges.service.js')

type Patchable = Record<string, unknown>
const originals: Array<[Patchable, string, unknown]> = []
function patch(target: object, key: string, value: unknown) {
  const object = target as Patchable
  originals.push([object, key, object[key]])
  object[key] = value
}
const envValues = env as unknown as Record<string, unknown>
const savedEnv = { expoPushAccessToken: envValues.expoPushAccessToken }

const IST = (iso: string) => new Date(`${iso}+05:30`)
const TUESDAY = IST('2026-12-22T11:00:00')

type Item = { key: string; level: string; done: boolean; counted: boolean }
let checklists: Record<string, Item[]> = {}
let refusedClaims = new Set<string>()
let claimed: string[] = []
let checked: string[] = []
let sent: Array<{ vendorId: string; userId?: string; title: string; url: string; category: string }> = []

const done = (key: string): Item => ({ key, level: 'fix', done: true, counted: true })
const missing = (key: string, counted = true): Item => ({ key, level: 'fix', done: false, counted })

beforeAll(() => {
  patch(profileNudgesRepository, 'candidates', async () =>
    Object.keys(checklists).map((vendorId) => ({ vendorId, ownerId: `owner-${vendorId}` }))
  )
  patch(profileNudgesRepository, 'claim', async (vendorId: string) => {
    if (refusedClaims.has(vendorId)) return false
    claimed.push(vendorId)
    return true
  })
  patch(profileNudgesRepository, 'markChecked', async (vendorId: string) => {
    checked.push(vendorId)
  })
  patch(vendorReadinessService, 'garageChecklist', async (vendorId: string) => ({ items: checklists[vendorId], doneCount: 0, totalCount: 0 }))
  patch(pushService, 'sendNow', async (recipient: { vendorId: string; userId?: string }, message: { title: string; url: string; category: string }) => {
    sent.push({ vendorId: recipient.vendorId, userId: recipient.userId, title: message.title, url: message.url, category: message.category })
    return null
  })
})

beforeEach(() => {
  envValues.expoPushAccessToken = 'test-token'
  checklists = {}
  refusedClaims = new Set()
  claimed = []
  checked = []
  sent = []
})

afterAll(() => {
  for (const [object, key, value] of originals.reverse()) object[key] = value
  Object.assign(envValues, savedEnv)
})

describe('the weekly profile nudge', () => {
  test('one push to the owner, for the most important missing item', async () => {
    checklists = {
      g1: [done('services'), missing('hours'), missing('photos')],
      g2: [done('services'), done('hours'), missing('photos'), missing('logo')],
    }
    const summary = await profileNudgesService.sweep({ dryRun: false }, TUESDAY)
    expect(sent).toEqual([
      { vendorId: 'g1', userId: 'owner-g1', title: 'Set your opening hours', url: '/settings?section=hours', category: 'reminder' },
      { vendorId: 'g2', userId: 'owner-g2', title: 'Add photos of your garage', url: '/photos', category: 'reminder' },
    ])
    expect(summary).toMatchObject({ checked: 2, sent: 2, complete: 0, items: { hours: 1, photos: 1 } })
  })

  test('a complete garage gets nothing, and goes to the back of the queue', async () => {
    checklists = { g1: [done('services'), done('photos'), missing('car_types', false), missing('durations', false)] }
    const summary = await profileNudgesService.sweep({ dryRun: false }, TUESDAY)
    expect(sent).toEqual([])
    expect(claimed).toEqual([])
    expect(checked).toEqual(['g1'])
    expect(summary).toMatchObject({ checked: 1, sent: 0, complete: 1, failed: 0 })
  })

  test('nothing when the claim is refused: nudged in the last 7 days, or a booking just came in', async () => {
    checklists = { g1: [missing('photos')] }
    refusedClaims.add('g1')
    const summary = await profileNudgesService.sweep({ dryRun: false }, TUESDAY)
    expect(sent).toEqual([])
    expect(checked).toEqual(['g1'])
    expect(summary).toMatchObject({ sent: 0, skipped: 1, failed: 0 })
  })

  test('a dry run counts without claiming or sending', async () => {
    checklists = { g1: [missing('logo')] }
    const summary = await profileNudgesService.sweep({ dryRun: true }, TUESDAY)
    expect([sent, claimed, checked]).toEqual([[], [], []])
    expect(summary).toMatchObject({ sent: 1, items: { logo: 1 } })
  })

  test('quiet hours send nothing; notifications off read nothing', async () => {
    checklists = { g1: [missing('photos')] }
    expect(await profileNudgesService.sweep({ dryRun: false }, IST('2026-12-22T23:00:00'))).toEqual({
      enabled: true,
      quietHours: true,
    })
    envValues.expoPushAccessToken = undefined
    const pushOff = { vapid: envValues.vapidPublicKey, fake: envValues.pushFake }
    envValues.vapidPublicKey = undefined
    expect(await profileNudgesService.sweep({ dryRun: false }, TUESDAY)).toEqual({ enabled: false })
    envValues.vapidPublicKey = pushOff.vapid
    expect(sent).toEqual([])
  })
})
