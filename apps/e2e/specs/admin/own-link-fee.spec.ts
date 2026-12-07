/**
 * The online payment fee for a garage's own customers (0087).
 *
 * A garage sends one of its OWN customers a Detlio pay link; the booking that
 * comes of it is charged the garage's online payment fee (default 3%) instead
 * of commission, even inside the free 25. A link pays for one booking; a
 * customer Detlio brought, or a tampered link, is a normal commission
 * booking. Admin sets each garage's rate, 0–10%, on the garage editor's
 * Team & payout tab, and every change is audited.
 *
 * Everything here is OWN_LINK's (e2e-ids.ts), a garage nobody else books.
 * Payment is E2E_FAKE_PAYMENTS: any signature passes for an order this server
 * minted. The money rules are unit-tested in apps/server/src/lib/own-link*.test.ts;
 * this checks them end to end.
 */
import type { APIRequestContext } from '@playwright/test'
import { test, expect, asRole } from '../../support/fixtures'
import { API, loginViaApi } from '../../support/auth'
import { sql } from '../../support/db'
import { OWN_LINK } from '../../support/seed-ids'

test.use({ storageState: asRole('admin') })

const O = OWN_LINK
const FEE_API = `${API}/api/v1/admin/vendors/${O.garage.id}/own-link-fee`
const GARAGE_PAYOUTS = `${API}/api/v1/admin/payouts/vendors/${O.garage.id}`

const tomorrow = () =>
  new Date(Date.now() + 24 * 60 * 60 * 1000).toLocaleDateString('en-CA', {
    timeZone: 'Asia/Kolkata',
  })

/** An IST wall-clock time tomorrow; the garage is open 06:00–22:00. */
const tomorrowAt = (hhmm: string) => new Date(`${tomorrow()}T${hhmm}:00+05:30`)

/** The owner makes a pay link for the coating; its `own` token. */
async function makeLink(owner: APIRequestContext) {
  const response = await owner.post(`${API}/api/v1/vendors/me/own-links`, {
    headers: { 'X-Vendor-Id': O.garage.id },
    data: { serviceIds: [O.coating.id], date: tomorrow(), mode: 'dropin' },
  })
  expect(response.status()).toBe(201)
  const { data } = (await response.json()) as {
    data: { url: string; expiresAt: string; feePercent: number }
  }
  const url = new URL(data.url)
  return { ...data, url, token: url.searchParams.get('own') ?? '' }
}

/** A customer opens checkout for the coating, with a pay link's token or none. */
async function openCheckout(
  customer: APIRequestContext,
  vehicleId: string,
  at: Date,
  ownLink?: string
) {
  const response = await customer.post(`${API}/api/v1/booking-intents`, {
    data: {
      vendorId: O.garage.id,
      serviceIds: [O.coating.id],
      vehicleId,
      bookingType: 'dropin',
      paymentMethod: 'online',
      scheduledAt: at.toISOString(),
      ...(ownLink !== undefined && { ownLink }),
    },
  })
  expect(response.status()).toBe(201)
  return (await response.json()).data as { intentId: string; orderId: string; amount: number }
}

async function intentFee(intentId: string) {
  const [row] = await sql<{ fee_kind: string; fee_rate_bps: number | null; own_link_id: string | null }[]>`
    select fee_kind, fee_rate_bps, own_link_id from booking_intents where id = ${intentId}
  `
  return row
}

const pay = (customer: APIRequestContext, intentId: string, orderId: string) =>
  customer.post(`${API}/api/v1/payments/verify`, {
    data: {
      intentId,
      razorpayOrderId: orderId,
      razorpayPaymentId: `pay_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      razorpaySignature: 'e2e',
    },
  })

let owner: APIRequestContext
let own: APIRequestContext
let detlio: APIRequestContext

test.describe.serial('online payment fee for a garage’s own customers @p0', () => {
  let token = ''
  let bookingId = ''

  test.beforeAll(async () => {
    // As seeded, whatever an earlier attempt left: the default rate, and no
    // booking of the own customer's still holding tomorrow's times.
    await sql`update vendors set own_link_fee_bps = null where id = ${O.garage.id}`
    await sql`
      update bookings set status = 'cancelled', cancelled_by = 'user', cancelled_at = now()
       where vendor_id = ${O.garage.id} and user_id = ${O.own.id} and status <> 'completed'
         and status <> 'cancelled'
    `
    owner = await loginViaApi(O.owner.phone, 'vendor')
    own = await loginViaApi(O.own.phone)
    detlio = await loginViaApi(O.detlio.phone)
  })

  test.afterAll(async () => {
    await sql`update vendors set own_link_fee_bps = null where id = ${O.garage.id}`
    await owner?.dispose()
    await own?.dispose()
    await detlio?.dispose()
  })

  test('the owner makes a pay link: the garage’s checkout, signed, at the default 3%', async () => {
    const link = await makeLink(owner)
    expect(link.url.pathname).toBe(`/book/${O.garage.id}`)
    expect(link.url.searchParams.get('service')).toBe(O.coating.id)
    expect(link.url.searchParams.get('date')).toBe(tomorrow())
    expect(link.token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)
    expect(link.feePercent).toBe(3)
    // Good for 14 days.
    const days = (Date.parse(link.expiresAt) - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(13.9)
    expect(days).toBeLessThanOrEqual(14)
    token = link.token
  })

  test('the garage’s own customer pays through it: the booking carries the online payment fee', async () => {
    const checkout = await openCheckout(own, O.own.vehicleId, tomorrowAt('10:00'), token)
    // The customer pays the price, the same as without a link (the order is in paise).
    expect(checkout.amount).toBe(1_499_900)
    expect(await intentFee(checkout.intentId)).toMatchObject({ fee_kind: 'own_link', fee_rate_bps: 300 })

    const paid = await pay(own, checkout.intentId, checkout.orderId)
    expect(paid.status()).toBe(200)
    bookingId = (await paid.json()).data.bookingId
    const [row] = await sql<{ fee_kind: string; fee_rate_bps: number | null; own_link_id: string | null }[]>`
      select fee_kind, fee_rate_bps, own_link_id from bookings where id = ${bookingId}
    `
    expect(row.fee_kind).toBe('own_link')
    expect(row.fee_rate_bps).toBe(300)
    expect(row.own_link_id).toEqual(expect.any(String))
  })

  test('a link pays for one booking: used again, it is a normal commission booking', async () => {
    const again = await openCheckout(own, O.own.vehicleId, tomorrowAt('15:00'), token)
    expect(await intentFee(again.intentId)).toEqual({ fee_kind: 'commission', fee_rate_bps: null, own_link_id: null })
  })

  test('a customer Detlio brought pays commission, even through a fresh link', async () => {
    const link = await makeLink(owner)
    const checkout = await openCheckout(detlio, O.detlio.vehicleId, tomorrowAt('12:00'), link.token)
    expect(await intentFee(checkout.intentId)).toMatchObject({ fee_kind: 'commission', fee_rate_bps: null })
  })

  test('a tampered link is a normal booking, never refused', async () => {
    const link = await makeLink(owner)
    const [body, signature] = link.token.split('.')
    const flipped = `${body}.${signature.startsWith('A') ? 'B' : 'A'}${signature.slice(1)}`
    const checkout = await openCheckout(own, O.own.vehicleId, tomorrowAt('17:00'), flipped)
    expect(await intentFee(checkout.intentId)).toMatchObject({ fee_kind: 'commission' })
  })

  test('once the job is done, the payout takes 3% · ₹449.97 and the garage gets ₹14,549.03', async ({ page }) => {
    await sql`
      update bookings set status = 'completed', completed_at = now() - interval '1 hour'
       where id = ${bookingId}
    `
    const response = await page.request.get(GARAGE_PAYOUTS)
    expect(response.status()).toBe(200)
    const { data } = await response.json()
    const line = data.lines.find((l: { bookingId: string }) => l.bookingId === bookingId)
    expect(line.commission).toEqual({
      kind: 'own_link',
      rates: [0.03],
      amount: 449.97,
      freePosition: null,
      freeOf: 25,
    })
    expect(line.price).toBe(14999)
    expect(line.share).toBe(14549.03)

    // The Detlio customer's finished booking is still commission, inside the free 25.
    const prior = data.lines.find((l: { bookingId: string }) => l.bookingId === O.priorBooking)
    expect(prior.commission.kind).toBe('commission')
    expect(prior.commission.freePosition).not.toBeNull()

    // Admin's booking page says which fee it carries.
    await page.goto(`/bookings/${bookingId}`)
    await expect(page.getByText('Online payment fee', { exact: false }).first()).toBeVisible()
  })

  test('admin sets the garage’s rate on the editor: saved, audited, and new links carry it', async ({ page }) => {
    await page.goto(`/vendors/${O.garage.id}/edit?tab=team`)
    const field = page.getByLabel("Online payment fee for the garage's own customers (%)")
    await expect(field).toBeVisible()
    await expect(field).toHaveValue('')
    await expect(page.getByText('Charged now: 3% (Detlio’s default)')).toBeVisible()

    await field.fill('10.5')
    await expect(page.getByText('Enter 0 to 10, with at most two decimals, like 2.5.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save online payment fee' })).toBeDisabled()

    await field.fill('0')
    await page.getByRole('button', { name: 'Save online payment fee' }).click()
    await expect(page.getByText(/Last changed by E2E Admin/)).toBeVisible()
    await expect(page.getByText('Charged now: 0%')).toBeVisible()

    const [garage] = await sql<{ own_link_fee_bps: number | null }[]>`
      select own_link_fee_bps from vendors where id = ${O.garage.id}
    `
    expect(garage.own_link_fee_bps).toBe(0)
    const [audit] = await sql<{ actor_name: string; detail: { beforeBps: number | null; afterBps: number | null } }[]>`
      select actor_name, detail from admin_audit_log
       where action = 'own_link_fee_changed' and summary->>'vendorId' = ${O.garage.id}
       order by created_at desc limit 1
    `
    expect(audit.actor_name).toBe('E2E Admin')
    expect(audit.detail).toMatchObject({ beforeBps: null, afterBps: 0 })

    // A new link carries the garage's own rate.
    expect((await makeLink(owner)).feePercent).toBe(0)
  })

  test('the API refuses a rate over 10% or with three decimals, and null goes back to the default', async ({ page }) => {
    for (const percent of [10.5, 2.555, -1]) {
      const refused = await page.request.put(FEE_API, { data: { percent } })
      expect(refused.status()).toBe(400)
    }
    const reset = await page.request.put(FEE_API, { data: { percent: null } })
    expect(reset.status()).toBe(200)
    expect((await reset.json()).data).toMatchObject({ percent: null, defaultPercent: 3, effectivePercent: 3 })
  })
})
