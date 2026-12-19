/**
 * Monthly plans (0091, P-12) and deleting an own customer (P-11) through the
 * real routes and the real auth and tenant middleware: who may call what,
 * and the refusals' codes. Only the database is stood in for. The rules
 * against a real Postgres: garage-book-plans.db.test.ts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test'

const { Hono } = await import('hono')
const { env } = await import('../../lib/env.js')
const { AppError } = await import('../../lib/errors.js')
const { signAccessToken } = await import('../../lib/jwt.js')
const { membersRepository } = await import('../members/members.repository.js')
const { garageBookRepository } = await import('./garage-book.repository.js')
const { plansRepository } = await import('./garage-book-plans.repository.js')
const { garageBookRoutes } = await import('./garage-book.routes.js')

const GARAGE = 'e2e00000-0000-4000-8000-000000009210'
const PEOPLE = {
  owner: 'e2e00000-0000-4000-8000-000000009201',
  operator: 'e2e00000-0000-4000-8000-000000009202',
}
const SEATS = [
  { userId: PEOPLE.owner, vendorId: GARAGE, role: 'vendor_admin' as const },
  { userId: PEOPLE.operator, vendorId: GARAGE, role: 'vendor_operator' as const },
]
const CUSTOMER = 'e2e00000-0000-4000-8000-000000009220'
const DETLIO_USER = 'e2e00000-0000-4000-8000-000000009230'
const PLAN = 'e2e00000-0000-4000-8000-000000009240'
const SALE = 'e2e00000-0000-4000-8000-000000009250'

type Patchable = Record<string, unknown>
const originals: Array<[Patchable, string, unknown]> = []
function patch(target: object, key: string, value: unknown) {
  const object = target as Patchable
  originals.push([object, key, object[key]])
  object[key] = value
}

const envValues = env as unknown as Record<string, unknown>
const savedGarageBook = envValues.garageBook
const NOW = new Date()
const MONTH_END = new Date(NOW.getTime() + 5 * 86_400_000)

let balance = 0
let openJobs = false
let livePlans: unknown[] = []
let soldAlready = false
let deleted: string[] = []
let inserted: Array<Record<string, unknown>> = []

const planRow = {
  id: PLAN,
  vendorId: GARAGE,
  name: 'Monthly wash club',
  serviceId: null,
  visitsPerPeriod: 4,
  pricePaise: 159_900,
  active: true,
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
}
const saleRow = {
  id: SALE,
  planId: PLAN,
  planName: 'Monthly wash club',
  serviceId: null,
  garageCustomerId: CUSTOMER,
  periodStart: new Date(NOW.getTime() - 5 * 86_400_000),
  periodEnd: MONTH_END,
  visitsTotal: 4,
  pricePaise: 159_900,
  paidVia: 'upi' as const,
  createdAt: NOW,
  cancelledAt: null,
  used: 0,
}

beforeAll(() => {
  patch(membersRepository, 'listActiveVendorSeats', async (userId: string) => SEATS.filter((s) => s.userId === userId))
  patch(membersRepository, 'findActiveVendorSeat', async (vendorId: string, userId: string) =>
    SEATS.find((s) => s.vendorId === vendorId && s.userId === userId)
  )
  const book = garageBookRepository as unknown as Patchable
  patch(book, 'transaction', async (work: (tx: unknown) => Promise<unknown>) => work({}))
  patch(book, 'lockCustomer', async () => undefined)
  patch(book, 'ownCustomer', async (_v: string, id: string) =>
    id === CUSTOMER ? { id, vendorId: GARAGE, name: 'Suresh Kumar', phone: '9840012345', note: null, createdAt: NOW, deletedAt: null } : null
  )
  patch(book, 'balance', async () => balance)
  patch(book, 'hasOpenJobs', async () => openJobs)
  patch(book, 'softDeleteCustomer', async (_tx: unknown, _v: string, id: string) => {
    deleted.push(id)
    return true
  })
  const plans = plansRepository as unknown as Patchable
  patch(plans, 'liveForCustomer', async () => livePlans)
  patch(plans, 'plan', async (_v: string, id: string) => (id === PLAN ? planRow : null))
  patch(plans, 'plans', async () => [{ ...planRow, serviceName: null, liveCount: 1 }])
  patch(plans, 'insertPlan', async () => ({ id: PLAN }))
  patch(plans, 'liveSale', async () => (soldAlready ? { id: SALE } : null))
  patch(plans, 'insertSubscription', async (_tx: unknown, data: Record<string, unknown>) => {
    inserted.push(data)
    return { id: SALE }
  })
  patch(plans, 'subscription', async () => saleRow)
})

beforeEach(() => {
  envValues.garageBook = true
  balance = 0
  openJobs = false
  livePlans = []
  soldAlready = false
  deleted = []
  inserted = []
})

afterAll(() => {
  for (const [object, key, value] of originals.reverse()) object[key] = value
  envValues.garageBook = savedGarageBook
})

const app = new Hono()
app.onError((err, c) =>
  err instanceof AppError
    ? c.json({ success: false, message: err.message, code: err.code }, err.statusCode as 400)
    : c.json({ success: false, message: String(err) }, 500)
)
app.route('/vendors/me/book', garageBookRoutes)

async function call(method: string, path: string, who: keyof typeof PEOPLE, body?: unknown) {
  const token = await signAccessToken({ sub: PEOPLE[who], aud: 'vendor', isCustomer: false, isVendorOwner: true })
  const response = await app.request(`/vendors/me/book${path}`, {
    method,
    headers: { 'content-type': 'application/json', Cookie: `access_token=${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  return { status: response.status, body: (await response.json()) as { code?: string; data?: any } }
}

describe('DELETE /customers/:id (P-11)', () => {
  test('the owner deletes their own customer (soft)', async () => {
    const { status, body } = await call('DELETE', `/customers/own:${CUSTOMER}`, 'owner')
    expect(status).toBe(200)
    expect(body.data).toEqual({ deleted: true, id: `own:${CUSTOMER}` })
    expect(deleted).toEqual([CUSTOMER])
  })

  test('a customer from Detlio bookings is refused, with words that say why', async () => {
    const { status, body } = await call('DELETE', `/customers/detlio:${DETLIO_USER}`, 'owner')
    expect([status, body.code]).toEqual([400, 'DETLIO_CUSTOMER'])
    expect(deleted).toEqual([])
  })

  test('staff are refused; an unknown customer is a 404', async () => {
    expect((await call('DELETE', `/customers/own:${CUSTOMER}`, 'operator')).status).toBe(403)
    expect((await call('DELETE', `/customers/own:${DETLIO_USER}`, 'owner')).status).toBe(404)
  })

  test('refused while they owe money, have a job open or a plan running', async () => {
    balance = 50_000
    expect((await call('DELETE', `/customers/own:${CUSTOMER}`, 'owner')).body.code).toBe('CUSTOMER_OWES')
    balance = 0
    openJobs = true
    const open = await call('DELETE', `/customers/own:${CUSTOMER}`, 'owner')
    expect([open.status, open.body.code]).toEqual([409, 'CUSTOMER_HAS_OPEN_JOBS'])
    openJobs = false
    livePlans = [saleRow]
    expect((await call('DELETE', `/customers/own:${CUSTOMER}`, 'owner')).body.code).toBe('CUSTOMER_HAS_PLAN')
    expect(deleted).toEqual([])
  })
})

describe('monthly plans (P-12)', () => {
  test('the plans and selling are the owner’s; staff are refused', async () => {
    expect((await call('GET', '/plans', 'operator')).status).toBe(403)
    expect((await call('POST', `/plans/${PLAN}/sell`, 'operator', { customerId: `own:${CUSTOMER}`, paidVia: 'cash' })).status).toBe(403)
    expect((await call('POST', `/plan-sales/${SALE}/cancel`, 'operator')).status).toBe(403)
    const list = await call('GET', '/plans', 'owner')
    expect(list.status).toBe(200)
    expect(list.body.data.plans[0]).toMatchObject({ id: PLAN, name: 'Monthly wash club', visitsPerPeriod: 4, pricePaise: 159_900 })
    expect(list.body.data.months).toHaveLength(2)
  })

  test('creating a plan checks its numbers', async () => {
    const made = await call('POST', '/plans', 'owner', { name: 'Monthly wash club', visitsPerPeriod: 4, pricePaise: 159_900 })
    expect(made.status).toBe(201)
    expect((await call('POST', '/plans', 'owner', { name: 'Too many', visitsPerPeriod: 40, pricePaise: 100_000 })).status).toBe(400)
    expect((await call('POST', '/plans', 'owner', { name: 'Free', visitsPerPeriod: 4, pricePaise: 0 })).status).toBe(400)
  })

  test('selling: the plan’s washes and price are copied onto the sale', async () => {
    const { status, body } = await call('POST', `/plans/${PLAN}/sell`, 'owner', { customerId: `own:${CUSTOMER}`, paidVia: 'upi' })
    expect(status).toBe(201)
    expect(inserted[0]).toMatchObject({ planId: PLAN, garageCustomerId: CUSTOMER, visitsTotal: 4, pricePaise: 159_900, paidVia: 'upi' })
    expect(body.data).toMatchObject({ id: SALE, visitsLeft: 4, live: true, customerId: `own:${CUSTOMER}` })
  })

  test('selling: never to a Detlio customer, once per month, this month or next only', async () => {
    expect(
      (await call('POST', `/plans/${PLAN}/sell`, 'owner', { customerId: `detlio:${DETLIO_USER}`, paidVia: 'cash' })).body.code
    ).toBe('PLAN_OWN_CUSTOMERS_ONLY')
    soldAlready = true
    expect((await call('POST', `/plans/${PLAN}/sell`, 'owner', { customerId: `own:${CUSTOMER}`, paidVia: 'cash' })).body.code).toBe(
      'PLAN_ALREADY_SOLD'
    )
    expect(
      (await call('POST', `/plans/${PLAN}/sell`, 'owner', { customerId: `own:${CUSTOMER}`, paidVia: 'cash', month: '2020-01' })).body
        .code
    ).toBe('PLAN_MONTH_OUT_OF_RANGE')
    expect(inserted).toEqual([])
  })

  test('the payment method can only be upi or cash', async () => {
    expect((await call('POST', `/plans/${PLAN}/sell`, 'owner', { customerId: `own:${CUSTOMER}`, paidVia: 'online' })).status).toBe(400)
  })
})
