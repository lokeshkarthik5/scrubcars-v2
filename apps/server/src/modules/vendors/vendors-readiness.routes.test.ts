/**
 * GET /vendors/me/readiness (P-08): the garage's own "x of y" checklist,
 * through the real route, auth and tenant middleware. Only the database is
 * stood in for (the seat lookups and the garage's detail reads).
 *
 *   - owner seat only: staff are refused (403), as every owner route here
 *   - built from the same facts as admin's checklist (one read path)
 *   - the reads go one after another, never together
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test'

const { Hono } = await import('hono')
const { AppError } = await import('../../lib/errors.js')
const { signAccessToken } = await import('../../lib/jwt.js')
const { membersRepository } = await import('../members/members.repository.js')
const { adminRepository } = await import('../admin/admin.repository.js')
const { vendorsRoutes } = await import('./vendors.routes.js')

const GARAGE = 'e2e00000-0000-4000-8000-000000009110'
const PEOPLE = {
  owner: 'e2e00000-0000-4000-8000-000000009101',
  operator: 'e2e00000-0000-4000-8000-000000009102',
}
const SEATS = [
  { userId: PEOPLE.owner, vendorId: GARAGE, role: 'vendor_admin' as const },
  { userId: PEOPLE.operator, vendorId: GARAGE, role: 'vendor_operator' as const },
]

type Patchable = Record<string, unknown>
const originals: Array<[Patchable, string, unknown]> = []
function patch(target: object, key: string, value: unknown) {
  const object = target as Patchable
  originals.push([object, key, object[key]])
  object[key] = value
}

let vendor: Record<string, unknown> | null
let inFlight = 0
let overlapped = false
const reads: string[] = []

/** A read that notes whether another was still running when it started. */
function read<T>(name: string, value: () => T) {
  return async () => {
    reads.push(name)
    if (inFlight > 0) overlapped = true
    inFlight += 1
    await new Promise((resolve) => setTimeout(resolve, 5))
    inFlight -= 1
    return value()
  }
}

const garage = (overrides: Record<string, unknown> = {}) => ({
  id: GARAGE,
  purgedAt: null,
  dropinEnabled: true,
  doorstepEnabled: false,
  doorstepRadiusKm: null,
  doorstepWholeCity: false,
  pickupWholeCity: false,
  pickup: null,
  pickupRadiusKm: null,
  pickupTermsAcceptedAt: null,
  lat: 13.08,
  lng: 80.27,
  geoConfirmedAt: null,
  logoUrl: null,
  bays: 2,
  vehicleTypes: ['Hatchback', 'Sedan'],
  address: '12 Anna Salai',
  pincode: '600002',
  photos: [{ id: 'p1' }],
  services: [{ description: '', durationMins: 30 }],
  workingHours: [{ isClosed: false }],
  ...overrides,
})

beforeAll(() => {
  patch(membersRepository, 'listActiveVendorSeats', async (userId: string) => SEATS.filter((s) => s.userId === userId))
  patch(membersRepository, 'findActiveVendorSeat', async (vendorId: string, userId: string) =>
    SEATS.find((s) => s.vendorId === vendorId && s.userId === userId)
  )
  patch(adminRepository, 'findVendorDetailById', read('detail', () => vendor))
  patch(adminRepository, 'hasDoorstepArea', read('doorstepArea', () => false))
})

beforeEach(() => {
  vendor = garage()
  reads.length = 0
  overlapped = false
})

afterAll(() => {
  for (const [object, key, value] of originals.reverse()) object[key] = value
})

const app = new Hono()
app.onError((err, c) =>
  err instanceof AppError
    ? c.json({ success: false, message: err.message, code: err.code }, err.statusCode as 400)
    : c.json({ success: false, message: String(err) }, 500)
)
app.route('/vendors', vendorsRoutes)

async function get(who: keyof typeof PEOPLE | null) {
  const headers: Record<string, string> = {}
  if (who) {
    const token = await signAccessToken({ sub: PEOPLE[who], aud: 'vendor', isCustomer: false, isVendorOwner: true })
    headers.Cookie = `access_token=${token}`
  }
  const response = await app.request('/vendors/me/readiness', { headers })
  return { status: response.status, body: (await response.json()) as { code?: string; data?: any } }
}

describe('GET /vendors/me/readiness', () => {
  test('the owner gets the checklist: items with level and done, and the counts', async () => {
    const { status, body } = await get('owner')
    expect(status).toBe(200)
    const items = body.data.items as Array<{ key: string; level: string; done: boolean; counted: boolean }>
    expect(items.filter((i) => !i.done).map((i) => i.key)).toEqual(['descriptions', 'logo'])
    expect(items.find((i) => i.key === 'services')).toEqual({ key: 'services', level: 'blocking', done: true, counted: true })
    // An unconfirmed pin is Detlio's check: the garage's pin item is done.
    expect(items.find((i) => i.key === 'pin')?.done).toBe(true)
    expect([body.data.doneCount, body.data.totalCount]).toEqual([7, 9])
  })

  test('reads one after another, never together', async () => {
    await get('owner')
    expect(reads).toEqual(['detail', 'doorstepArea'])
    expect(overlapped).toBe(false)
  })

  test('staff are refused, and no one signed out gets in', async () => {
    expect((await get('operator')).status).toBe(403)
    expect((await get(null)).status).toBe(401)
  })

  test('a garage deleted forever is a 404', async () => {
    vendor = garage({ purgedAt: new Date() })
    const { status, body } = await get('owner')
    expect(status).toBe(404)
    expect(body.code).toBe('VENDOR_NOT_FOUND')
  })
})
