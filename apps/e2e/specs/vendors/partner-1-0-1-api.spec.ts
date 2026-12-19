/**
 * Partner 1.0.1's server work against the real database, through the API
 * only (the garage app's screens for these are built in the native app):
 *
 *   - P-08: the garage's setup checklist, GET /vendors/me/readiness
 *   - P-11: deleting one of the garage's own customers
 *   - P-12: monthly plans (0091), sold at the counter, a wash used on a job
 *     and given back when the job is cancelled, and the sale in the takings
 *
 * VENDORS.main, as STAFF.owner and STAFF.operator (global setup's sessions).
 * Every name, phone and clientId carries this run's stamp. Other specs write
 * to the same garage's book at the same time, so takings are compared on
 * plansPaise only, which nothing else adds to.
 */
import { request, type APIRequestContext } from '@playwright/test'
import { test, expect } from '../../support/fixtures'
import { API, statePath } from '../../support/auth'
import { sql } from '../../support/db'
import { CUSTOMERS, VENDORS } from '../../support/seed-ids'

const BOOK = '/api/v1/vendors/me/book'
const AT_MAIN = { 'x-vendor-id': VENDORS.main.id }

const stamp = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`
/** A 10-digit Indian mobile number no seeded user has. */
const phoneFor = (s: string, lead = '96') => `${lead}${String(parseInt(s, 36) % 1e8).padStart(8, '0')}`

let owner: APIRequestContext
let operator: APIRequestContext

test.beforeAll(async () => {
  const signedIn = (role: string) => request.newContext({ baseURL: API, storageState: statePath(role) })
  owner = await signedIn('vendor-owner')
  operator = await signedIn('vendor-operator')
})

test.afterAll(async () => {
  await owner?.dispose()
  await operator?.dispose()
})

async function data<T = any>(res: Awaited<ReturnType<APIRequestContext['get']>>): Promise<T> {
  expect(res.ok(), `${res.url()} → ${res.status()} ${await res.text()}`).toBe(true)
  return (await res.json()).data as T
}

async function refused(res: Awaited<ReturnType<APIRequestContext['get']>>, status: number, code?: string) {
  expect(res.status(), `${res.url()} → ${await res.text()}`).toBe(status)
  if (code) expect((await res.json()).code).toBe(code)
}

async function newCustomer(s: string, name: string, lead?: string) {
  const made = await data<{ id: string }>(
    await owner.post(`${BOOK}/customers`, { headers: AT_MAIN, data: { name, phone: phoneFor(s, lead) } })
  )
  return made.id
}

async function firstService() {
  const list = await data<Array<{ id: string; isAddon: boolean }>>(await owner.get(`${BOOK}/services`, { headers: AT_MAIN }))
  return list.find((service) => !service.isAddon)!
}

test.describe('Partner 1.0.1 API', () => {
  test('the setup checklist: the owner sees it, staff do not', async () => {
    const list = await data<{ items: Array<{ key: string; level: string; done: boolean; counted: boolean }>; doneCount: number; totalCount: number }>(
      await owner.get('/api/v1/vendors/me/readiness', { headers: AT_MAIN })
    )
    expect(list.items.length).toBeGreaterThan(0)
    const counted = list.items.filter((item) => item.counted)
    expect(list.totalCount).toBe(counted.length)
    expect(list.doneCount).toBe(counted.filter((item) => item.done).length)
    // Detlio's own check (the pin's confirmation) is never the garage's to do.
    expect(list.items.some((item) => item.key === 'pin_unconfirmed')).toBe(false)
    for (const key of ['services', 'booking_type', 'hours']) expect(list.items.map((item) => item.key)).toContain(key)

    await refused(await operator.get('/api/v1/vendors/me/readiness', { headers: AT_MAIN }), 403)
  })

  test('deleting an own customer: owner only, gone from the list, never a Detlio customer', async () => {
    const s = stamp()
    const id = await newCustomer(s, `Gone Ganesh ${s}`)

    await refused(await operator.delete(`${BOOK}/customers/${id}`, { headers: AT_MAIN }), 403)
    expect(await data(await owner.delete(`${BOOK}/customers/${id}`, { headers: AT_MAIN }))).toEqual({ deleted: true, id })

    const list = await data<{ customers: Array<{ id: string }> }>(
      await owner.get(`${BOOK}/customers`, { params: { filter: 'own', q: s }, headers: AT_MAIN })
    )
    expect(list.customers.map((row) => row.id)).not.toContain(id)
    await refused(await owner.get(`${BOOK}/customers/${id}`, { headers: AT_MAIN }), 404)
    const [row] = await sql<Array<{ deleted: boolean }>>`
      select deleted_at is not null as deleted from garage_customers where id = ${id.replace('own:', '')}`
    expect(row?.deleted).toBe(true)

    // The same number can be saved again, as a new customer.
    const back = await newCustomer(s, `Ganesh again ${s}`)
    expect(back).not.toBe(id)

    await refused(
      await owner.delete(`${BOOK}/customers/detlio:${CUSTOMERS.browse.id}`, { headers: AT_MAIN }),
      400,
      'DETLIO_CUSTOMER'
    )
  })

  test('a monthly plan: sold at the counter, washes used and given back, in the takings', async () => {
    const s = stamp()
    const service = await firstService()
    const customer = await newCustomer(s, `Plan Priya ${s}`, '95')

    await refused(await operator.get(`${BOOK}/plans`, { headers: AT_MAIN }), 403)
    const plan = await data<{ id: string }>(
      await owner.post(`${BOOK}/plans`, {
        headers: AT_MAIN,
        data: { name: `Wash club ${s}`, serviceId: service.id, visitsPerPeriod: 2, pricePaise: 99_900 },
      })
    )
    const plans = await data<{ plans: Array<{ id: string }>; months: string[] }>(await owner.get(`${BOOK}/plans`, { headers: AT_MAIN }))
    expect(plans.plans.map((row) => row.id)).toContain(plan.id)
    expect(plans.months).toHaveLength(2)

    const before = (await data<{ taken: { plansPaise: number } }>(await owner.get(`${BOOK}/today`, { headers: AT_MAIN }))).taken
    const sale = await data<{ id: string; visitsLeft: number; live: boolean }>(
      await owner.post(`${BOOK}/plans/${plan.id}/sell`, { headers: AT_MAIN, data: { customerId: customer, paidVia: 'upi' } })
    )
    expect(sale).toMatchObject({ visitsLeft: 2, live: true })
    const after = (await data<{ taken: { plansPaise: number } }>(await owner.get(`${BOOK}/today`, { headers: AT_MAIN }))).taken
    expect(after.plansPaise - before.plansPaise).toBe(99_900)

    // Sold once per month, never to a Detlio customer.
    await refused(
      await owner.post(`${BOOK}/plans/${plan.id}/sell`, { headers: AT_MAIN, data: { customerId: customer, paidVia: 'cash' } }),
      409,
      'PLAN_ALREADY_SOLD'
    )
    await refused(
      await owner.post(`${BOOK}/plans/${plan.id}/sell`, {
        headers: AT_MAIN,
        data: { customerId: `detlio:${CUSTOMERS.browse.id}`, paidVia: 'cash' },
      }),
      400,
      'PLAN_OWN_CUSTOMERS_ONLY'
    )

    const left = async () =>
      (await data<{ plans: Array<{ visitsLeft: number }> }>(await owner.get(`${BOOK}/customers/${customer}`, { headers: AT_MAIN })))
        .plans[0]?.visitsLeft

    // A walk-in paid with a wash: ₹0, payment 'plan'.
    const job = await data<{ id: string; payment: string; totalPaise: number; plan: { name: string } }>(
      await owner.post(`${BOOK}/jobs`, {
        headers: AT_MAIN,
        data: {
          clientId: `e2e-plan-${s}`,
          customer: { id: customer },
          lines: [{ serviceId: service.id }],
          scheduledAt: new Date().toISOString(),
          status: 'booked',
          payment: 'cash',
          planSubscriptionId: sale.id,
        },
      })
    )
    expect(job).toMatchObject({ payment: 'plan', totalPaise: 0, plan: { name: `Wash club ${s}` } })
    expect(await left()).toBe(1)

    // Cancelled, it gives the wash back.
    await data(await owner.patch(`${BOOK}/jobs/${job.id}`, { headers: AT_MAIN, data: { status: 'cancelled' } }))
    expect(await left()).toBe(2)

    // Staff use a wash on an open job.
    const open = await data<{ id: string }>(
      await operator.post(`${BOOK}/jobs`, {
        headers: AT_MAIN,
        data: {
          clientId: `e2e-plan-open-${s}`,
          customer: { id: customer },
          lines: [{ serviceId: service.id }],
          scheduledAt: new Date().toISOString(),
          status: 'booked',
          payment: 'cash',
        },
      })
    )
    const redeemed = await data<{ payment: string }>(
      await operator.put(`${BOOK}/jobs/${open.id}/plan`, { headers: AT_MAIN, data: { subscriptionId: sale.id } })
    )
    expect(redeemed.payment).toBe('plan')
    expect(await left()).toBe(1)

    // With a wash used, the sale can't be taken back, and the customer can't be deleted.
    await refused(await owner.post(`${BOOK}/plan-sales/${sale.id}/cancel`, { headers: AT_MAIN }), 409, 'PLAN_IN_USE')
    await refused(await owner.delete(`${BOOK}/customers/${customer}`, { headers: AT_MAIN }), 409, 'CUSTOMER_HAS_PLAN')
  })
})
