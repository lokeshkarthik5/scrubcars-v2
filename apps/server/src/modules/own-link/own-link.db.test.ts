/**
 * The online payment fee (0087) through the real reads and writes against a
 * real Postgres:
 *
 *   - who counts as a customer Detlio brought (ownLinkFacts): a paid
 *     commission booking, a customer reach request or a repair-quote request
 *     in the last 180 days, by the account or the same phone written another
 *     way, at the garage or any branch of its group; never the garage's own
 *     pay-link booking, a free redo, a Test booking or an old request
 *   - decision 5 (bookedOnDetlio) agrees: a pay-link booking or its free
 *     redo never makes the garage's own customer a "Detlio customer"
 *   - a Guarantee redo of a pay-link job carries its fee
 *   - the "you earn" estimate's count of the free 25 leaves pay-link
 *     bookings out (countReceivedChains)
 *
 * Needs a throwaway, fully migrated local database, so it runs on its own
 * and only when asked (skipped in the ordinary suite):
 *
 *   OWN_LINK_DB_URL='postgresql://detlio:detlio@localhost:55432/<db>?sslmode=disable' \
 *     bun test src/modules/own-link/own-link.db.test.ts
 *
 * Never point it at a real database: it refuses any host but localhost.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

const url = process.env.OWN_LINK_DB_URL
const local = url !== undefined && /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)
if (local) process.env.DATABASE_URL = url

describe.skipIf(!local)('who Detlio brought, against a real database (0087)', () => {
  const tail = String(Date.now()).slice(-7)
  /** A ten-digit mobile unique to this run. */
  const mobile = (n: number) => `9${n}${tail}`.slice(0, 10).padEnd(10, '0')
  const ids = {
    group: randomUUID(),
    owner: randomUUID(),
    garage: randomUUID(),
    branch: randomUUID(),
    other: randomUUID(),
    service: randomUUID(),
  }
  const created: { users: string[]; bookings: string[] } = { users: [], bookings: [] }

  let mod: {
    db: typeof import('../../db/index.js').db
    sql: typeof import('drizzle-orm').sql
    repo: typeof import('../booking-intents/booking-intents.repository.js').bookingIntentsRepository
    link: typeof import('../garage-book/garage-book-link.repository.js').linkRepository
    requests: typeof import('../booking-requests/booking-requests.repository.js').bookingRequestsRepository
    guarantee: typeof import('../guarantee/guarantee.repository.js').guaranteeRepository
  }

  async function customer(phone: string) {
    const id = randomUUID()
    const vehicle = randomUUID()
    await mod.db.execute(mod.sql`insert into users (id, name, phone) values (${id}, 'Fee test customer', ${phone})`)
    await mod.db.execute(mod.sql`
      insert into user_vehicles (id, user_id, make, model, vehicle_type)
      values (${vehicle}, ${id}, 'Maruti', 'Swift', 'hatchback')`)
    created.users.push(id)
    return { id, vehicle }
  }

  async function booking(
    who: { id: string; vehicle: string },
    vendorId: string,
    opts: { feeKind?: 'commission' | 'own_link'; paid?: boolean; redo?: boolean; test?: boolean } = {}
  ) {
    const id = randomUUID()
    const own = opts.feeKind === 'own_link'
    await mod.db.execute(mod.sql`
      insert into bookings (id, user_id, vendor_id, vehicle_id, booking_type, scheduled_at, duration_mins,
                            status, subtotal_amount, discount_amount, amount, payment_method,
                            fee_kind, fee_rate_bps, own_link_id, guarantee_redo, marked_test_at, completed_at)
      values (${id}, ${who.id}, ${vendorId}, ${who.vehicle}, 'dropin', now() - interval '3 days', 60,
              'completed', 1000, 0, 1000, 'online',
              ${own ? 'own_link' : 'commission'}, ${own ? 300 : null}, ${own ? id.replace(/-/g, '').slice(0, 22) : null},
              ${opts.redo ?? false}, ${opts.test ? new Date().toISOString() : null}::timestamptz, now() - interval '3 days')`)
    if (opts.paid ?? true) {
      await mod.db.execute(mod.sql`
        insert into payments (booking_id, gateway, amount, currency, status, paid_at)
        values (${id}, 'razorpay', 1000, 'INR', 'paid', now() - interval '3 days')`)
    }
    created.bookings.push(id)
    return id
  }

  async function request(who: { id: string }, vendorId: string, daysAgo: number) {
    await mod.db.execute(mod.sql`
      insert into booking_requests (user_id, vendor_id, booking_type, vehicle_type, lat, lng, distance_km, outside_km,
                                    items, subtotal_amount, duration_mins, window_date, window_part, window_start,
                                    window_end, status, respond_by, created_at)
      values (${who.id}, ${vendorId}, 'doorstep', 'hatchback', 13.0, 80.2, 3, 0,
              '[]'::jsonb, 500, 30, current_date, 'morning', now(), now() + interval '2 hours',
              'expired', now(), now() - make_interval(days => ${daysAgo}))`)
  }

  async function repairQuote(who: { id: string }, vendorId: string, daysAgo: number) {
    const requestId = randomUUID()
    await mod.db.execute(mod.sql`
      insert into repair_quote_requests (id, user_id, vehicle_label, vehicle_type, lat, lng, note, brief, brief_source,
                                         photos, closes_at, created_at)
      values (${requestId}, ${who.id}, 'Maruti Swift', 'hatchback', 13.0, 80.2, 'Dent on the door', 'A dent', 'customer',
              '[{"key":"k","url":"u"}]'::jsonb, now(), now() - make_interval(days => ${daysAgo}))`)
    await mod.db.execute(mod.sql`
      insert into repair_quotes (request_id, vendor_id, distance_km, respond_by)
      values (${requestId}, ${vendorId}, 3, now())`)
  }

  const facts = (userId: string, vendorId = ids.garage) =>
    mod.repo.ownLinkFacts({ vendorId, userId, linkId: `none${tail}` })

  beforeAll(async () => {
    const { db } = await import('../../db/index.js')
    const { sql } = await import('drizzle-orm')
    mod = {
      db,
      sql,
      repo: (await import('../booking-intents/booking-intents.repository.js')).bookingIntentsRepository,
      link: (await import('../garage-book/garage-book-link.repository.js')).linkRepository,
      requests: (await import('../booking-requests/booking-requests.repository.js')).bookingRequestsRepository,
      guarantee: (await import('../guarantee/guarantee.repository.js')).guaranteeRepository,
    }
    await db.execute(sql`insert into users (id, name, phone) values (${ids.owner}, 'Fee test owner', ${mobile(1)})`)
    created.users.push(ids.owner)
    await db.execute(sql`insert into garage_groups (id, name) values (${ids.group}, 'Fee Test Group')`)
    for (const [id, group] of [
      [ids.garage, ids.group],
      [ids.branch, ids.group],
      [ids.other, null],
    ] as const) {
      await db.execute(sql`
        insert into vendors (id, owner_id, business_name, phone, address, city, group_id, own_link_fee_bps)
        values (${id}, ${ids.owner}, 'Fee Test Garage', ${mobile(1)}, '1 Test Road', 'Chennai', ${group}, 250)`)
      for (let weekday = 0; weekday < 7; weekday++) {
        await db.execute(sql`
          insert into vendor_working_hours (vendor_id, day_of_week, open_time, close_time)
          values (${id}, ${weekday}, '06:00', '22:00')`)
      }
    }
    await db.execute(sql`
      insert into services (id, vendor_id, name, category, price, duration_mins)
      values (${ids.service}, ${ids.garage}, 'Fee test wash', 'car_wash', 1000, 60)`)
  })

  afterAll(async () => {
    if (!local) return
    const { db, sql } = mod
    for (const vendorId of [ids.garage, ids.branch, ids.other]) {
      await db.execute(sql`delete from guarantee_claims where vendor_id = ${vendorId}`)
      await db.execute(sql`delete from booking_requests where vendor_id = ${vendorId}`)
      await db.execute(sql`delete from repair_quotes where vendor_id = ${vendorId}`)
      await db.execute(sql`delete from payments where booking_id in (select id from bookings where vendor_id = ${vendorId})`)
      await db.execute(sql`delete from booking_items where booking_id in (select id from bookings where vendor_id = ${vendorId})`)
      await db.execute(sql`delete from bookings where vendor_id = ${vendorId}`)
      await db.execute(sql`delete from services where vendor_id = ${vendorId}`)
      await db.execute(sql`delete from vendor_working_hours where vendor_id = ${vendorId}`)
      await db.execute(sql`delete from vendors where id = ${vendorId}`)
    }
    await db.execute(sql`delete from garage_groups where id = ${ids.group}`)
    for (const userId of created.users) {
      await db.execute(sql`delete from repair_quote_requests where user_id = ${userId}`)
      await db.execute(sql`delete from user_vehicles where user_id = ${userId}`)
      await db.execute(sql`delete from users where id = ${userId}`)
    }
  })

  test('a new customer is the garage’s own: its rate, nothing found', async () => {
    const fresh = await customer(mobile(2))
    expect(await facts(fresh.id)).toEqual({ garageBps: 250, used: false, detlioCustomer: false, detlioReason: null })
  })

  test('a paid commission booking at a branch of the group, on the same number written +91: Detlio brought them', async () => {
    const before = await customer(mobile(3))
    const again = await customer(`+91${mobile(3)}`)
    await booking(before, ids.branch)
    expect(await facts(again.id)).toMatchObject({ detlioCustomer: true, detlioReason: 'paid_booking' })
    // At a garage outside the group, it doesn't count.
    expect(await facts(again.id, ids.other)).toMatchObject({ detlioCustomer: false })
  })

  test('the garage’s own pay-link booking, its free redo, a Test one or an unpaid one never count', async () => {
    const own = await customer(mobile(4))
    await booking(own, ids.garage, { feeKind: 'own_link' })
    await booking(own, ids.garage, { feeKind: 'own_link', redo: true })
    await booking(own, ids.garage, { redo: true })
    await booking(own, ids.garage, { test: true })
    await booking(own, ids.garage, { paid: false })
    expect(await facts(own.id)).toMatchObject({ detlioCustomer: false, detlioReason: null })
  })

  test('a customer reach request in the last 180 days, never paid: Detlio brought them; an older one doesn’t count', async () => {
    const asked = await customer(mobile(5))
    await request(asked, ids.garage, 200)
    expect(await facts(asked.id)).toMatchObject({ detlioCustomer: false })
    await request(asked, ids.branch, 20)
    expect(await facts(asked.id)).toMatchObject({ detlioCustomer: true, detlioReason: 'request' })
  })

  test('a repair-quote request the garage (or a branch) was asked about in the last 180 days: Detlio brought them', async () => {
    const quoted = await customer(mobile(6))
    await repairQuote(quoted, ids.garage, 181)
    expect(await facts(quoted.id)).toMatchObject({ detlioCustomer: false })
    await repairQuote(quoted, ids.branch, 10)
    expect(await facts(quoted.id)).toMatchObject({ detlioCustomer: true, detlioReason: 'repair_quote' })
  })

  test('decision 5 agrees: a pay-link booking and its free redo don’t make a Detlio customer; a commission one does', async () => {
    const own = await customer(mobile(7))
    await booking(own, ids.garage, { feeKind: 'own_link' })
    await booking(own, ids.garage, { redo: true })
    expect(await mod.link.bookedOnDetlio(ids.garage, mobile(7))).toBe(false)
    await booking(own, ids.garage)
    expect(await mod.link.bookedOnDetlio(ids.garage, mobile(7))).toBe(true)
  })

  test('the “you earn” estimate counts the free 25 without pay-link bookings', async () => {
    const before = await mod.requests.countReceivedChains(ids.other)
    const own = await customer(mobile(8))
    await booking(own, ids.other, { feeKind: 'own_link' })
    expect(await mod.requests.countReceivedChains(ids.other)).toBe(before)
    await booking(own, ids.other)
    expect(await mod.requests.countReceivedChains(ids.other)).toBe(before + 1)
  })

  test('a Guarantee redo of a pay-link job carries its fee and rate', async () => {
    const own = await customer(mobile(9))
    const original = await booking(own, ids.garage, { feeKind: 'own_link' })
    await mod.db.execute(mod.sql`
      insert into booking_items (booking_id, service_id, name, amount, duration_mins, sort_order, category)
      values (${original}, ${ids.service}, 'Fee test wash', 1000, 60, 0, 'car_wash')`)
    const claimId = randomUUID()
    await mod.db.execute(mod.sql`
      insert into guarantee_claims (id, booking_id, user_id, vendor_id, issues, status, route, route_reasons,
                                    decision, decided_by, decided_at, approved_at, redo_book_by)
      values (${claimId}, ${original}, ${own.id}, ${ids.garage}, array['missed_spots'], 'redo_approved', 'detlio',
              array['first_booking'], 'redo', 'Fee test', now(), now(), now() + interval '3 days')`)
    const at = new Date(Date.now() + 86_400_000)
    at.setUTCHours(5, 30, 0, 0) // 11:00 IST tomorrow
    const result = await mod.guarantee.bookRedo({
      claimId,
      userId: own.id,
      scheduledAt: at,
      handoverCodes: { pickupCode: '1111', deliveryCode: '2222' },
      now: new Date(),
    })
    expect(result.kind).toBe('booked')
    const rows = await mod.db.execute<{ fee_kind: string; fee_rate_bps: number | null; own_link_id: string | null }>(mod.sql`
      select fee_kind, fee_rate_bps, own_link_id from bookings where vendor_id = ${ids.garage} and guarantee_redo
         and user_id = ${own.id}`)
    expect(Array.from(rows)).toEqual([{ fee_kind: 'own_link', fee_rate_bps: 300, own_link_id: null }])
  })
})
