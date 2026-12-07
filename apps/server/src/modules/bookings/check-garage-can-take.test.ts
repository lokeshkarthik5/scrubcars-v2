/**
 * checkGarageCanTake's refusals for the garage's own held jobs (Enquiries'
 * "Book it" and moving one, 0088), with a stand-in transaction that answers
 * its reads in order: the garage, its holiday (skipped for an own job), the
 * paid bookings and the held jobs.
 *
 * Owner default (6 Dec 2026, to be confirmed by him): a pause stops only new
 * Detlio customer bookings, so an own job ignores it and the garage's
 * holidays (the garage chose the day itself), but room is still counted and
 * a garage in the Bin is still refused.
 */
import { describe, expect, test } from 'bun:test'

process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test'

const { checkGarageCanTake } = await import('./bookings.repository.js')

const GARAGE = 'e2e00000-0000-4000-8000-000000008597'
const DAY = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)
const at = (time: string) => new Date(`${DAY}T${time}:00+05:30`)

/** A transaction whose selects answer `answers` in order; it counts them. */
function fakeTx(answers: unknown[][]) {
  const queue = [...answers]
  let selects = 0
  const chain = (rows: unknown[]) => {
    const link: Record<string, unknown> = {
      from: () => link,
      where: () => link,
      limit: () => link,
      then: (resolve: (value: unknown[]) => unknown, reject: (err: unknown) => unknown) =>
        Promise.resolve(rows).then(resolve, reject),
    }
    return link
  }
  const tx = {
    execute: async () => [],
    select: () => {
      selects += 1
      return chain(queue.shift() ?? [])
    },
  }
  return { tx: tx as never, selects: () => selects }
}

const garage = (extra: Record<string, unknown> = {}) => ({
  bays: 1,
  jobsPerDay: null,
  bookingsPausedAt: null,
  deletedAt: null,
  ...extra,
})
const PAUSED = { bookingsPausedAt: new Date('2026-12-01T00:00:00Z') }
const params = (extra: Record<string, unknown> = {}) => ({
  vendorId: GARAGE,
  scheduledAt: at('10:00'),
  durationMins: 60,
  ...extra,
})

describe('a Detlio customer booking', () => {
  test('a paused garage refuses it', async () => {
    const { tx } = fakeTx([[garage(PAUSED)]])
    expect(await checkGarageCanTake(tx, params())).toBe('paused')
  })

  test('a holiday refuses it', async () => {
    const { tx } = fakeTx([[garage()], [{ id: 'closure' }]])
    expect(await checkGarageCanTake(tx, params())).toBe('closed')
  })
})

describe('the garage’s own held job', () => {
  test('a pause doesn’t stop Book it or a move', async () => {
    const { tx } = fakeTx([[garage(PAUSED)], [], []])
    expect(await checkGarageCanTake(tx, params({ ownJob: true }))).toBeNull()
  })

  test('a holiday doesn’t stop it: the holiday isn’t even read', async () => {
    // Were the holiday read, its row would be the second answer, and the
    // bookings' read would get the job below instead.
    const { tx, selects } = fakeTx([[garage()], [], []])
    expect(await checkGarageCanTake(tx, params({ ownJob: true }))).toBeNull()
    expect(selects()).toBe(3)
  })

  test('a full garage still refuses it, paused or not', async () => {
    const busy = [{ start: at('10:00'), durationMins: 60 }]
    const paused = fakeTx([[garage(PAUSED)], busy, []])
    expect(await checkGarageCanTake(paused.tx, params({ ownJob: true }))).toBe('slot_full')
    const open = fakeTx([[garage()], [], busy])
    expect(await checkGarageCanTake(open.tx, params({ ownJob: true }))).toBe('slot_full')
  })

  test('a garage in the Bin still refuses it', async () => {
    const { tx } = fakeTx([[garage({ deletedAt: new Date() })]])
    expect(await checkGarageCanTake(tx, params({ ownJob: true }))).toBe('paused')
  })
})
