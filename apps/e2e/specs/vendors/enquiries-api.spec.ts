/**
 * Enquiries (0088, part A) against the real database: the server's unit
 * tests try every rule with the repository patched out, so this is where
 * 0088_enquiries, the repository's SQL and the slot holding are proved.
 *
 * ENQUIRIES=on and GARAGE_BOOK=on for the E2E API (.env.e2e). ENQUIRIES'
 * own one-bay garage, as its owner and operator seats, so a time "Book it"
 * holds is plainly gone from the garage's Detlio slots and no other spec's
 * slots move. Every name and clientId carries this try's stamp, so a retry
 * never meets the first try's rows; lists are searched by that stamp.
 */
import type { APIRequestContext } from '@playwright/test'
import { test, expect } from '../../support/fixtures'
import { API, loginViaApi } from '../../support/auth'
import { sql } from '../../support/db'
import { ENQUIRIES } from '../../support/seed-ids'

const BASE = '/api/v1/vendors/me/book/enquiries'
const AT = { 'x-vendor-id': ENQUIRIES.garage.id }
const DIGEST = `${API}/api/v1/ops/pending-digest`
const SECRET = process.env.CRON_SECRET ?? ''

/** A stamp for this try: letters and digits, so it fits a clientId and a name. */
const stamp = () =>
  `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`
/** One of the enquiries' own phones (9000008530–9000008599), none a seeded user's. */
const phoneFor = (s: string) =>
  `90000085${String(30 + (parseInt(s, 36) % 70)).padStart(2, '0')}`
/** An IST day, `days` from today. */
const istDay = (days: number) =>
  new Date(Date.now() + 330 * 60_000 + days * 86_400_000)
    .toISOString()
    .slice(0, 10)

let owner: APIRequestContext
let operator: APIRequestContext

test.beforeAll(async () => {
  owner = await loginViaApi(ENQUIRIES.owner.phone, 'vendor')
  operator = await loginViaApi(ENQUIRIES.operator.phone, 'vendor')
})

test.afterAll(async () => {
  await owner?.dispose()
  await operator?.dispose()
})

async function data<T = any>(
  res: Awaited<ReturnType<APIRequestContext['get']>>
): Promise<T> {
  expect(res.ok(), `${res.url()} → ${res.status()} ${await res.text()}`).toBe(
    true
  )
  return (await res.json()).data as T
}

async function add(
  ctx: APIRequestContext,
  s: string,
  extra: Record<string, unknown> = {}
) {
  return data(
    await ctx.post(BASE, {
      headers: AT,
      data: {
        clientId: `e2e-enq-${s}`,
        source: 'call',
        name: `Caller Karthik ${s}`,
        phone: phoneFor(s),
        car: 'Creta',
        ...extra,
      },
    })
  )
}

/** The garage's own Detlio slots for a service on a day, as a customer sees them. */
async function customerSlots(
  request: APIRequestContext,
  date: string,
  serviceId: string
): Promise<string[]> {
  const res = await request.get(
    `${API}/api/v1/vendors/${ENQUIRIES.garage.id}/slots`,
    {
      params: { date, service_id: serviceId, booking_type: 'dropin' },
    }
  )
  const body = await data<any>(res)
  return (body.slots ?? []).map((slot: any) =>
    typeof slot === 'string'
      ? slot
      : (slot.startsAt ?? slot.scheduledAt ?? slot.time)
  )
}

test.describe('enquiries API', () => {
  test('add by hand, list with counts, open (seen), note, follow-up, lost and reopened', async () => {
    const s = stamp()
    const added = await add(owner, s, {
      phone: `+91 ${phoneFor(s).slice(0, 5)}-${phoneFor(s).slice(5)}`,
    })
    expect(added.created).toBe(true)
    expect(added.enquiry).toMatchObject({
      status: 'new',
      source: 'call',
      phone: phoneFor(s),
      seen: true,
    })
    const id = added.enquiry.id as string

    // A resend of the same clientId adds nothing.
    const again = await add(owner, s)
    expect(again.created).toBe(false)
    expect(again.enquiry.id).toBe(id)

    const list = await data(
      await owner.get(BASE, { headers: AT, params: { tab: 'new', q: s } })
    )
    expect(list.items.map((e: any) => e.id)).toEqual([id])
    expect(list.counts.new).toBeGreaterThanOrEqual(1)
    expect(list.bySource.call).toBeGreaterThanOrEqual(1)

    const noted = await data(
      await owner.post(`${BASE}/${id}/notes`, {
        headers: AT,
        data: { body: 'Wants Saturday morning' },
      })
    )
    expect(noted.enquiry.status).toBe('follow_up')
    expect(noted.messages.at(-1)).toMatchObject({
      kind: 'text',
      body: 'Wants Saturday morning',
    })

    const later = new Date(Date.now() + 3 * 3_600_000).toISOString()
    const followed = await data(
      await owner.patch(`${BASE}/${id}`, {
        headers: AT,
        data: { followUpAt: later },
      })
    )
    expect(new Date(followed.enquiry.followUpAt).getTime()).toBe(
      new Date(later).getTime()
    )

    expect(
      (
        await owner.patch(`${BASE}/${id}`, {
          headers: AT,
          data: { status: 'lost' },
        })
      ).status()
    ).toBe(400)
    const lost = await data(
      await owner.patch(`${BASE}/${id}`, {
        headers: AT,
        data: { status: 'lost', lostReason: 'price' },
      })
    )
    expect(lost.enquiry).toMatchObject({ status: 'lost', lostReason: 'price' })
    const reopened = await data(
      await owner.patch(`${BASE}/${id}`, {
        headers: AT,
        data: { status: 'follow_up' },
      })
    )
    expect(reopened.enquiry).toMatchObject({
      status: 'follow_up',
      lostReason: null,
    })

    // The database holds what the API said, phone as ten digits.
    const [row] =
      await sql`select status, phone, first_reply_at from garage_enquiries where id = ${id}`
    expect(row).toMatchObject({ status: 'follow_up', phone: phoneFor(s) })
    expect(row!.first_reply_at).not.toBeNull()
  })

  test('WhatsApp and Shared can be typed in; a body that isn’t strict is refused', async () => {
    const s = stamp()
    for (const source of ['whatsapp', 'shared'] as const) {
      const one = await add(owner, `${s}${source}`, { source })
      expect(one.enquiry.source).toBe(source)
    }
    const bad = await owner.post(BASE, {
      headers: AT,
      data: { clientId: `e2e-enq-${s}x`, source: 'instagram_dm', name: 'X' },
    })
    expect(bad.status()).toBe(400)
    const extra = await owner.post(BASE, {
      headers: AT,
      data: {
        clientId: `e2e-enq-${s}y`,
        source: 'call',
        name: 'Y',
        vendorId: ENQUIRIES.garage.id,
      },
    })
    expect(extra.status()).toBe(400)
  })

  test('roles: staff work the inbox but can’t bring in a list or see booked value', async () => {
    const s = stamp()
    const added = await add(operator, s)
    expect(added.enquiry.status).toBe('new')
    const people = await data(
      await operator.get(`${BASE}/people`, { headers: AT })
    )
    expect(people.people.some((p: any) => p.you && p.kind === 'seat')).toBe(
      true
    )
    const read = await operator.post(`${BASE}/import/extract`, {
      headers: AT,
      data: {
        name: 'x.csv',
        dataBase64: Buffer.from('Name,Phone\nA,9000008599').toString('base64'),
      },
    })
    expect(read.status()).toBe(403)
    const stats = await data(
      await operator.get(`${BASE}/stats`, { headers: AT })
    )
    expect(stats).not.toHaveProperty('bookedValuePaise')
    const ownerStats = await data(
      await owner.get(`${BASE}/stats`, { headers: AT })
    )
    expect(typeof ownerStats.bookedValuePaise).toBe('number')
    expect(ownerStats.total).toBeGreaterThanOrEqual(1)
  })

  test('Book it holds the Detlio slot: the customer no longer sees that time, a second booking of it is refused, and cancelling frees it', async ({
    request,
  }) => {
    const s = stamp()
    const day = istDay(1)
    const first = (await add(owner, `${s}a`)).enquiry.id as string
    const slots = await data(
      await owner.get(`${BASE}/${first}/slots`, {
        headers: AT,
        params: { date: day, serviceIds: ENQUIRIES.wash.id },
      })
    )
    expect(slots.durationMins).toBe(60)
    expect(slots.slots.length).toBeGreaterThan(0)
    const slot = slots.slots[0] as string
    expect(await customerSlots(request, day, ENQUIRIES.wash.id)).toContain(slot)

    const booked = await data(
      await owner.post(`${BASE}/${first}/book`, {
        headers: AT,
        data: {
          clientId: `e2e-enqbk-${s}a`,
          serviceIds: [ENQUIRIES.wash.id],
          date: day,
          slot,
          payment: 'garage',
        },
      })
    )
    expect(booked.enquiry.status).toBe('booked')
    expect(booked.bookedJob).toMatchObject({
      holdsDetlioSlot: true,
      durationMins: 60,
      enquiryId: first,
    })
    const jobId = booked.bookedJob.id as string
    const [job] =
      await sql`select holds_detlio_slot, duration_mins, enquiry_id, status from garage_jobs where id = ${jobId}`
    expect(job).toMatchObject({
      holds_detlio_slot: true,
      duration_mins: 60,
      enquiry_id: first,
      status: 'booked',
    })

    // One bay: the time is gone for a Detlio customer, and shown crossed out in Book it.
    expect(await customerSlots(request, day, ENQUIRIES.wash.id)).not.toContain(
      slot
    )
    const second = (await add(owner, `${s}b`)).enquiry.id as string
    const after = await data(
      await owner.get(`${BASE}/${second}/slots`, {
        headers: AT,
        params: { date: day, serviceIds: ENQUIRIES.wash.id },
      })
    )
    expect(after.slots).not.toContain(slot)
    expect(after.taken).toContain(slot)
    const clash = await owner.post(`${BASE}/${second}/book`, {
      headers: AT,
      data: {
        clientId: `e2e-enqbk-${s}b`,
        serviceIds: [ENQUIRIES.wash.id],
        date: day,
        slot,
        payment: 'garage',
      },
    })
    expect(clash.status()).toBe(409)
    expect((await clash.json()).code).toBe('ENQUIRY_SLOT_TAKEN')

    // While it has its job, the enquiry is not reopened by hand.
    const reopen = await owner.patch(`${BASE}/${first}`, {
      headers: AT,
      data: { status: 'follow_up' },
    })
    expect((await reopen.json()).code).toBe('ENQUIRY_HAS_JOB')

    // Cancelling the job in Garage Book frees the time and sends the enquiry back to Follow up.
    await data(
      await owner.patch(`/api/v1/vendors/me/book/jobs/${jobId}`, {
        headers: AT,
        data: { status: 'cancelled' },
      })
    )
    expect(await customerSlots(request, day, ENQUIRIES.wash.id)).toContain(slot)
    const back = await data(
      await owner.get(`${BASE}/${first}`, { headers: AT })
    )
    expect(back.enquiry).toMatchObject({
      status: 'follow_up',
      garageJobId: null,
    })
    expect(back.messages.at(-1).body).toContain('was cancelled')
  })

  test('anti-bypass: a phone that paid for a Detlio booking here gets the online link, not a garage booking', async () => {
    const s = stamp()
    const id = (await add(owner, s, { phone: ENQUIRIES.paidBefore.phone }))
      .enquiry.id as string
    const day = istDay(2)
    const slots = await data(
      await owner.get(`${BASE}/${id}/slots`, {
        headers: AT,
        params: { date: day, serviceIds: ENQUIRIES.wash.id },
      })
    )
    const refused = await owner.post(`${BASE}/${id}/book`, {
      headers: AT,
      data: {
        clientId: `e2e-enqbk-${s}`,
        serviceIds: [ENQUIRIES.wash.id],
        date: day,
        slot: slots.slots[0],
        payment: 'garage',
      },
    })
    expect(refused.status()).toBe(409)
    expect((await refused.json()).code).toBe('ENQUIRY_USE_DETLIO')

    const link = await data(
      await owner.post(`${BASE}/${id}/pay-link`, {
        headers: AT,
        data: {
          serviceIds: [ENQUIRIES.wash.id],
          date: day,
          slot: slots.slots[0],
        },
      })
    )
    expect(link.url).toContain(`/book/${ENQUIRIES.garage.id}?`)
    expect(link.url).toContain(`service=${ENQUIRIES.wash.id}`)
    expect(link.url).toContain(`date=${day}`)
    // Signed (0087): the booking it makes is charged the online fee, not commission.
    expect(link.url).toContain('own=')
    expect(link.whatsAppUrl).toContain(`wa.me/91${ENQUIRIES.paidBefore.phone}`)
    expect(link.message).toContain(link.url)
    expect(link.enquiry.status).toBe('replied')
    expect(link.messages.at(-1).body).toMatch(/^Pay link sent for /)
  })

  test('bring in a CSV list: columns matched, duplicates left out, added once', async () => {
    const s = stamp()
    // Its own phone, used by no other test: a shared pool could clash with
    // another test's open enquiry and count as an extra duplicate. Close any
    // left open by an earlier run so only this list's own repeat counts.
    const dupPhone = '9000008529'
    await sql`update garage_enquiries set status = 'lost', lost_reason = 'other'
      where vendor_id = ${ENQUIRIES.garage.id} and phone = ${dupPhone}
        and status in ('new', 'replied', 'follow_up')`
    const csv = [
      'Leads list,,,,,',
      'Customer Name,Mobile,Vehicle,Enquiry for,Remarks,Follow-up date',
      `Anu ${s},${dupPhone},Baleno,Interior,Wants pickup,`,
      `Anu again ${s},${dupPhone},Baleno,Interior,,`,
      `No phone ${s},,Innova,Detailing,Call back,`,
    ].join('\n')
    const read = await data(
      await owner.post(`${BASE}/import/extract`, {
        headers: AT,
        data: {
          name: 'leads.csv',
          dataBase64: Buffer.from(csv).toString('base64'),
        },
      })
    )
    expect(read.headers.map((h: any) => h.field)).toEqual([
      'name',
      'phone',
      'car',
      'service',
      'note',
      'followUp',
    ])
    expect(read.counts).toMatchObject({ rows: 3, duplicates: 1, noPhone: 1 })
    const rows = read.rows
      .filter((row: any) => !row.duplicate)
      .map(({ name, phone, car, service, note, askedOn, followUp }: any) => ({
        name,
        phone,
        car,
        service,
        note,
        askedOn,
        followUp,
      }))
    const batchId = `e2eimp${s}`.slice(0, 40)
    const committed = await data(
      await owner.post(`${BASE}/import/commit`, {
        headers: AT,
        data: { batchId, rows },
      })
    )
    expect(committed.added).toBe(2)
    const resent = await data(
      await owner.post(`${BASE}/import/commit`, {
        headers: AT,
        data: { batchId, rows },
      })
    )
    expect(resent.added).toBe(0)
    const list = await data(
      await owner.get(BASE, {
        headers: AT,
        params: { tab: 'all', q: s, source: 'import' },
      })
    )
    expect(list.items).toHaveLength(2)
    expect(list.items.every((e: any) => e.source === 'import' && e.seen)).toBe(
      true
    )
  })

  test('the follow-up sweep, run by the cron, claims a due follow-up once', async ({
    request,
  }) => {
    test.skip(SECRET.length < 32, 'CRON_SECRET is not set for this run')
    const s = stamp()
    const due = new Date(Date.now() - 20 * 60_000).toISOString()
    const id = (await add(owner, s, { followUpAt: due })).enquiry.id as string
    const dry = await data(
      await request.post(`${DIGEST}?dryRun=1`, {
        headers: { authorization: `Bearer ${SECRET}` },
      })
    )
    expect(dry.enquiryFollowUps.enabled).toBe(true)
    expect(dry.enquiryFollowUps.due).toBeGreaterThanOrEqual(1)
    const [before] =
      await sql`select follow_up_sent_at from garage_enquiries where id = ${id}`
    expect(before!.follow_up_sent_at).toBeNull()

    const run = await data(
      await request.post(DIGEST, {
        headers: { authorization: `Bearer ${SECRET}` },
      })
    )
    expect(run.enquiryFollowUps.enabled).toBe(true)
    const [after] =
      await sql`select follow_up_sent_at from garage_enquiries where id = ${id}`
    expect(after!.follow_up_sent_at).not.toBeNull()

    // Setting a new time sends it again when that comes.
    const later = new Date(Date.now() + 3_600_000).toISOString()
    await data(
      await owner.patch(`${BASE}/${id}`, {
        headers: AT,
        data: { followUpAt: later },
      })
    )
    const [reset] =
      await sql`select follow_up_sent_at from garage_enquiries where id = ${id}`
    expect(reset!.follow_up_sent_at).toBeNull()
  })

  test('another garage’s enquiry is a 404, and Delete hides it', async () => {
    const s = stamp()
    const id = (await add(owner, s)).enquiry.id as string
    const other = await loginViaApi(ENQUIRIES.paidBefore.phone, 'customer')
    try {
      expect([401, 403, 404]).toContain(
        (await other.get(`${BASE}/${id}`)).status()
      )
    } finally {
      await other.dispose()
    }
    await data(await owner.delete(`${BASE}/${id}`, { headers: AT }))
    expect((await owner.get(`${BASE}/${id}`, { headers: AT })).status()).toBe(
      404
    )
  })
})
