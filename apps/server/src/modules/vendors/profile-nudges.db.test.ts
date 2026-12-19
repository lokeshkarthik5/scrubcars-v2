/**
 * The weekly profile nudge's SQL against a real Postgres (0092): who is a
 * candidate (active, owner reachable, no booking waiting, not nudged in 7
 * days), the claim that keeps it to one a week, and one whole run with the
 * real checklist reads (only the push sender stood in for).
 *
 * Opt-in, on a throwaway fully migrated local database:
 *
 *   PROFILE_NUDGES_DB_URL='postgresql://detlio:detlio@localhost:55432/detlio_e2e?sslmode=disable' \
 *     bun test src/modules/vendors/profile-nudges.db.test.ts
 *
 * Never point it at a real database: it refuses any host but localhost.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

const url = process.env.PROFILE_NUDGES_DB_URL
const local = url !== undefined && /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)
if (local) process.env.DATABASE_URL = url

describe.skipIf(!local)('the weekly profile nudge against a real database (0092)', () => {
  const tail = String(Date.now()).slice(-7)
  const phone = (n: number) => `9${n}${tail}`.slice(0, 10).padEnd(10, '0')
  const ids = {
    owner: randomUUID(),
    noDevice: randomUUID(),
    customer: randomUUID(),
    car: randomUUID(),
    garage: randomUUID(),
    quiet: randomUUID(),
  }
  const NOW = new Date(`2026-12-22T11:00:00+05:30`)
  const channels = { browsers: false, phones: true }
  const cutoff = new Date(NOW.getTime() - 7 * 86_400_000)

  let mod: {
    db: typeof import('../../db/index.js').db
    sql: typeof import('drizzle-orm').sql
    repo: typeof import('./profile-nudges.repository.js').profileNudgesRepository
    service: typeof import('./profile-nudges.service.js').profileNudgesService
    push: typeof import('../push/push.service.js').pushService
    env: Record<string, unknown>
  }
  const sent: Array<{ vendorId: string; userId?: string; title: string }> = []
  let savedSendNow: unknown
  let savedToken: unknown

  const mine = async () =>
    (await mod.repo.candidates(cutoff, channels, 10_000))
      .map((row) => row.vendorId)
      .filter((id) => id === ids.garage || id === ids.quiet)

  beforeAll(async () => {
    const { db } = await import('../../db/index.js')
    const { sql } = await import('drizzle-orm')
    mod = {
      db,
      sql,
      repo: (await import('./profile-nudges.repository.js')).profileNudgesRepository,
      service: (await import('./profile-nudges.service.js')).profileNudgesService,
      push: (await import('../push/push.service.js')).pushService,
      env: (await import('../../lib/env.js')).env as unknown as Record<string, unknown>,
    }
    await db.execute(sql`
      insert into users (id, name, phone) values
        (${ids.owner}, 'Nudge owner', ${phone(1)}),
        (${ids.noDevice}, 'Nudge owner, no phone', ${phone(2)}),
        (${ids.customer}, 'Nudge customer', ${phone(3)})`)
    // One garage whose owner has the app, one whose owner doesn't.
    await db.execute(sql`
      insert into vendors (id, owner_id, business_name, phone, address, city, status) values
        (${ids.garage}, ${ids.owner}, 'Nudge Motors', ${phone(1)}, '1 Test Road', 'Chennai', 'active'),
        (${ids.quiet}, ${ids.noDevice}, 'Quiet Motors', ${phone(2)}, '2 Test Road', 'Chennai', 'active')`)
    await db.execute(sql`
      insert into user_member_mapping (vendor_id, user_id, role) values
        (${ids.garage}, ${ids.owner}, 'vendor_admin'),
        (${ids.quiet}, ${ids.noDevice}, 'vendor_admin')`)
    await db.execute(sql`
      insert into push_devices (token, platform, user_id, vendor_id, audience)
      values (${`ExponentPushToken[nudge_test_${tail}_abcdef]`}, 'android', ${ids.owner}, ${ids.garage}, 'garage')`)
    await db.execute(sql`
      insert into user_vehicles (id, user_id, make, model, vehicle_type)
      values (${ids.car}, ${ids.customer}, 'Maruti', 'Swift', 'hatchback')`)

    savedSendNow = mod.push.sendNow
    savedToken = mod.env.expoPushAccessToken
    mod.env.expoPushAccessToken = 'test-token'
    ;(mod.push as unknown as Record<string, unknown>).sendNow = async (
      recipient: { vendorId: string; userId?: string },
      message: { title: string }
    ) => {
      sent.push({ vendorId: recipient.vendorId, userId: recipient.userId, title: message.title })
      return null
    }
  })

  afterAll(async () => {
    if (!mod) return
    ;(mod.push as unknown as Record<string, unknown>).sendNow = savedSendNow
    mod.env.expoPushAccessToken = savedToken
    const { db, sql } = mod
    await db.execute(sql`delete from bookings where vendor_id = ${ids.garage}`)
    await db.execute(sql`delete from vendors where id in (${ids.garage}, ${ids.quiet})`)
    await db.execute(sql`delete from users where id in (${ids.owner}, ${ids.noDevice}, ${ids.customer})`)
  })

  test('a candidate only with the owner reachable, and not while a booking is waiting', async () => {
    expect(await mine()).toEqual([ids.garage])

    await mod.db.execute(mod.sql`
      insert into bookings (user_id, vendor_id, vehicle_id, booking_type, scheduled_at, amount, payment_method, subtotal_amount, duration_mins)
      values (${ids.customer}, ${ids.garage}, ${ids.car}, 'dropin', ${new Date(NOW.getTime() + 86_400_000).toISOString()}::timestamptz,
              500, 'cash', 500, 30)`)
    expect(await mine()).toEqual([])
    expect(await mod.repo.claim(ids.garage, NOW, cutoff)).toBe(false)
    await mod.db.execute(mod.sql`update bookings set status = 'confirmed' where vendor_id = ${ids.garage}`)
    expect(await mine()).toEqual([ids.garage])
  })

  test('the longest-unchecked garages first, so complete ones can’t fill every batch', async () => {
    const { db, sql, repo } = mod
    // Every other reachable garage was checked just now; ours never: ours first.
    await db.execute(sql`update vendors set profile_nudge_checked_at = ${NOW.toISOString()}::timestamptz where id <> ${ids.garage}`)
    expect((await repo.candidates(cutoff, channels, 1))[0]?.vendorId).toBe(ids.garage)
    // Checked (complete, say) and it goes behind the others.
    await repo.markChecked(ids.garage, new Date(NOW.getTime() + 60_000))
    const order = (await repo.candidates(cutoff, channels, 10_000)).map((row) => row.vendorId)
    expect(order.at(-1)).toBe(ids.garage)
    await db.execute(sql`update vendors set profile_nudge_checked_at = null`)
  })

  test('one run: the top missing item to the owner, then nothing for 7 days', async () => {
    // A brand-new garage: no services, so that is what it is asked for.
    const first = await mod.service.sweep({ dryRun: false }, NOW)
    expect(sent.filter((row) => row.vendorId === ids.garage || row.vendorId === ids.quiet)).toEqual([
      { vendorId: ids.garage, userId: ids.owner, title: 'Add your services' },
    ])
    expect(first).toMatchObject({ enabled: true })

    const [row] = Array.from(
      await mod.db.execute<{ at: Date | string }>(mod.sql`select profile_nudge_sent_at as at from vendors where id = ${ids.garage}`)
    )
    expect(new Date(row!.at).getTime()).toBe(NOW.getTime())

    // Called again the same week: nothing.
    sent.length = 0
    await mod.service.sweep({ dryRun: false }, new Date(NOW.getTime() + 3 * 86_400_000))
    expect(sent.filter((r) => r.vendorId === ids.garage)).toEqual([])
    expect(await mod.repo.claim(ids.garage, new Date(NOW.getTime() + 3 * 86_400_000), cutoff)).toBe(false)

    // A week on, again.
    const nextWeek = new Date(NOW.getTime() + 7 * 86_400_000)
    expect(await mod.repo.claim(ids.garage, nextWeek, new Date(nextWeek.getTime() - 7 * 86_400_000))).toBe(true)
  })
})
