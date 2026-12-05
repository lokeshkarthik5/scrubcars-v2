/**
 * The online payment fee's routes (0087), through the real routes with their
 * auth, tenant and validation middleware and the real service. Only the
 * repositories are stood in for.
 *
 *   - admin's GET / PUT /admin/vendors/:id/own-link-fee: 0–10% with at most
 *     two decimals or null (the default), signed with the admin's name and
 *     audited; refused for a garage in the Bin, and for anyone not an admin;
 *   - the garage's POST /vendors/me/own-links: owner seat only, its own live
 *     services only, a link that verifies for its garage, 503 without a secret.
 *
 * And checkout's decision (booking-intents.service decideCheckoutFee): the
 * fee a checkout opened on a link carries, from the token and the facts the
 * repository reads.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test'

const { Hono } = await import('hono')
const { AppError } = await import('../../lib/errors.js')
const { env } = await import('../../lib/env.js')
const { signAccessToken, signAdminToken } = await import('../../lib/jwt.js')
const { membersRepository } = await import('../members/members.repository.js')
const { ownLinkRepository } = await import('./own-link.repository.js')
const { adminOwnLinkRoutes, garageOwnLinkRoutes } = await import('./own-link.routes.js')
const { verifyOwnLink, signOwnLink } = await import('../../lib/own-link.js')
const { bookingIntentsRepository } = await import('../booking-intents/booking-intents.repository.js')
const { decideCheckoutFee } = await import('../booking-intents/booking-intents.service.js')

const id = (n: number) => `e2e00000-0000-4000-8000-${String(n).padStart(12, '0')}`
const GARAGE = id(8680)
const OTHER_GARAGE = id(8681)
const OWNER = id(8682)
const OPERATOR = id(8683)
const CUSTOMER = id(8684)
const WASH = id(8685)
const SECRET = 'route-test-own-link-secret-0123456789'

type Mutable<T> = { -readonly [K in keyof T]: T[K] }
const mutableEnv = env as Mutable<typeof env>

const restores: Array<() => void> = []
function patch(target: object, key: string, value: unknown) {
  const holder = target as Record<string, unknown>
  const original = holder[key]
  holder[key] = value
  restores.push(() => {
    holder[key] = original
  })
}

let garage: { id: string; businessName: string; ownLinkFeeBps: number | null; deletedAt: Date | null; purgedAt: Date | null } | null
let audits: Array<{ vendorId: string; bps: number | null; actor: { sub: string; name: string } }>

beforeEach(() => {
  garage = { id: GARAGE, businessName: 'Velan Car Care', ownLinkFeeBps: null, deletedAt: null, purgedAt: null }
  audits = []
  patch(mutableEnv, 'ownLinkSecret', SECRET)
  patch(mutableEnv, 'ownLinkFeeDefaultBps', 300)
  patch(ownLinkRepository, 'findGarage', async (vendorId: string) => (garage && vendorId === garage.id ? { ...garage } : null))
  patch(ownLinkRepository, 'lastChange', async () =>
    audits.length ? { actorName: audits.at(-1)!.actor.name, createdAt: new Date('2026-12-06T06:00:00Z') } : null
  )
  patch(ownLinkRepository, 'setFee', async (input: { vendorId: string; bps: number | null; actor: { sub: string; name: string } }) => {
    if (!garage) return undefined
    const before = garage.ownLinkFeeBps
    garage.ownLinkFeeBps = input.bps
    audits.push({ vendorId: input.vendorId, bps: input.bps, actor: input.actor })
    return { before }
  })
  patch(ownLinkRepository, 'activeServiceIds', async (vendorId: string, ids: string[]) =>
    vendorId === GARAGE ? ids.filter((serviceId) => serviceId === WASH) : []
  )
})

afterEach(() => {
  while (restores.length) restores.pop()!()
})

function appWith(path: string, routes: InstanceType<typeof Hono>) {
  const app = new Hono()
  app.onError((err, c) =>
    err instanceof AppError
      ? c.json({ success: false, message: err.message, code: err.code }, err.statusCode as 400)
      : c.json({ success: false, message: String(err) }, 500)
  )
  app.route(path, routes)
  return app
}

describe('admin: a garage’s online payment fee', () => {
  const app = appWith('/admin', adminOwnLinkRoutes as unknown as InstanceType<typeof Hono>)
  const url = `/admin/vendors/${GARAGE}/own-link-fee`

  async function call(method: 'GET' | 'PUT', body?: unknown, who: 'admin' | 'customer' = 'admin', path = url) {
    const token =
      who === 'admin'
        ? await signAdminToken()
        : await signAccessToken({ sub: CUSTOMER, aud: 'customer', isCustomer: true, isVendorOwner: false })
    return app.request(path, {
      method,
      headers: { Cookie: `access_token=${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }

  test('reads the default when the garage has no rate of its own', async () => {
    const res = await call('GET')
    expect(res.status).toBe(200)
    expect((await res.json()).data).toEqual({
      percent: null,
      defaultPercent: 3,
      effectivePercent: 3,
      linksOn: true,
      lastChange: null,
    })
  })

  test('sets 2.5%: saved as 250 bps, signed with the admin’s name, audited', async () => {
    const res = await call('PUT', { percent: 2.5, actorName: 'Someone typed this' })
    expect(res.status).toBe(200)
    const data = (await res.json()).data
    expect(data).toMatchObject({ percent: 2.5, effectivePercent: 2.5, lastChange: { by: 'admin' } })
    expect(garage!.ownLinkFeeBps).toBe(250)
    // The name the session signs with, never one a client typed.
    expect(audits).toEqual([{ vendorId: GARAGE, bps: 250, actor: { sub: 'admin', name: 'admin' } }])
  })

  test('0% for a pilot garage, and back to the default with null', async () => {
    expect((await call('PUT', { percent: 0 })).status).toBe(200)
    expect(garage!.ownLinkFeeBps).toBe(0)
    const back = await call('PUT', { percent: null })
    expect(back.status).toBe(200)
    expect((await back.json()).data).toMatchObject({ percent: null, effectivePercent: 3 })
    expect(garage!.ownLinkFeeBps).toBeNull()
  })

  test('above 10%, below 0, more than two decimals, or not a number: 400, nothing saved', async () => {
    for (const percent of [10.5, 11, -1, 2.555, '3', true]) {
      const res = await call('PUT', { percent })
      expect(res.status).toBe(400)
    }
    // Nothing else may ride along.
    expect((await call('PUT', { percent: 3, garageId: OTHER_GARAGE })).status).toBe(400)
    expect(audits).toEqual([])
    expect(garage!.ownLinkFeeBps).toBeNull()
  })

  test('10% exactly is allowed', async () => {
    expect((await call('PUT', { percent: 10 })).status).toBe(200)
    expect(garage!.ownLinkFeeBps).toBe(1000)
  })

  test('a garage in the Bin is read-only: 409 VENDOR_IN_BIN', async () => {
    garage!.deletedAt = new Date()
    const res = await call('PUT', { percent: 1 })
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('VENDOR_IN_BIN')
    expect(audits).toEqual([])
  })

  test('a garage that doesn’t exist: 404', async () => {
    const res = await call('PUT', { percent: 1 }, 'admin', `/admin/vendors/${OTHER_GARAGE}/own-link-fee`)
    expect(res.status).toBe(404)
  })

  test('not an admin: refused, nothing saved', async () => {
    // A customer holds no platform seat.
    patch(membersRepository, 'findActivePlatformRow', async () => null)
    const res = await call('PUT', { percent: 0 }, 'customer')
    expect(res.status).toBe(403)
    expect(audits).toEqual([])
    const signedOut = await app.request(url, { method: 'GET' })
    expect(signedOut.status).toBe(401)
  })
})

describe('the garage makes a pay link', () => {
  const app = appWith('/vendors/me/own-links', garageOwnLinkRoutes as unknown as InstanceType<typeof Hono>)

  async function post(body: unknown, seat: 'owner' | 'operator' = 'owner') {
    const sub = seat === 'owner' ? OWNER : OPERATOR
    patch(membersRepository, 'listActiveVendorSeats', async () => [
      { id: id(8686), vendorId: GARAGE, role: seat === 'owner' ? 'vendor_admin' : 'vendor_operator' },
    ])
    const token = await signAccessToken({ sub, aud: 'vendor', isCustomer: false, isVendorOwner: seat === 'owner' })
    return app.request('/vendors/me/own-links', {
      method: 'POST',
      headers: { Cookie: `access_token=${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  }

  test('owner seat: a link to its checkout that verifies for its own garage', async () => {
    const res = await post({ serviceIds: [WASH], date: '2026-12-08', mode: 'doorstep' })
    expect(res.status).toBe(201)
    const data = (await res.json()).data
    const url = new URL(data.url)
    expect(url.origin).toBe(env.garageBookSiteUrl)
    expect(url.pathname).toBe(`/book/${GARAGE}`)
    expect(url.searchParams.get('service')).toBe(WASH)
    expect(url.searchParams.get('mode')).toBe('doorstep')
    expect(data.feePercent).toBe(3)
    const verdict = verifyOwnLink(url.searchParams.get('own'), new Date(), SECRET)
    expect(verdict).toMatchObject({ ok: true, vendorId: GARAGE })
    expect(new Date(data.expiresAt).getTime()).toBeGreaterThan(Date.now() + 13 * 86_400_000)
  })

  test('the garage’s own rate is what it is told', async () => {
    garage!.ownLinkFeeBps = 0
    const res = await post({ serviceIds: [WASH] })
    expect((await res.json()).data.feePercent).toBe(0)
  })

  test('another garage’s service, or one not live: 400', async () => {
    const res = await post({ serviceIds: [WASH, id(9999)] })
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('OWN_LINK_SERVICE_NOT_FOUND')
  })

  test('the garage is the tenant, never a field: anything else in the body is refused', async () => {
    expect((await post({ serviceIds: [WASH], vendorId: OTHER_GARAGE })).status).toBe(400)
    expect((await post({ serviceIds: [] })).status).toBe(400)
  })

  test('a staff seat can’t make one (it sets what Detlio takes)', async () => {
    const res = await post({ serviceIds: [WASH] }, 'operator')
    expect(res.status).toBe(403)
  })

  test('no secret: 503 OWN_LINK_OFF', async () => {
    patch(mutableEnv, 'ownLinkSecret', null)
    const res = await post({ serviceIds: [WASH] })
    expect(res.status).toBe(503)
    expect((await res.json()).code).toBe('OWN_LINK_OFF')
  })
})

describe('checkout decides the fee (decideCheckoutFee)', () => {
  type Reason = 'paid_booking' | 'request' | 'repair_quote' | null
  let facts: { garageBps: number | null; used: boolean; detlioCustomer: boolean; detlioReason: Reason }
  let asked: Array<{ vendorId: string; userId: string; linkId: string; now?: Date }>

  beforeEach(() => {
    facts = { garageBps: null, used: false, detlioCustomer: false, detlioReason: null }
    asked = []
    patch(bookingIntentsRepository, 'ownLinkFacts', async (params: { vendorId: string; userId: string; linkId: string; now?: Date }) => {
      asked.push(params)
      return facts
    })
  })

  const link = (vendorId = GARAGE, now = new Date()) =>
    signOwnLink({ vendorId, serviceIds: [WASH] }, now, { secret: SECRET, siteUrl: 'https://detlio.com' })

  test('no token: commission, and nothing is read', async () => {
    expect(await decideCheckoutFee(CUSTOMER, GARAGE, undefined)).toEqual({ kind: 'commission', refusal: null })
    expect(asked).toEqual([])
  })

  test('a good link: the fee at the default, the link’s id kept', async () => {
    const made = link()
    expect(await decideCheckoutFee(CUSTOMER, GARAGE, made.token)).toEqual({
      kind: 'own_link',
      rateBps: 300,
      linkId: made.linkId,
    })
    expect(asked).toEqual([{ vendorId: GARAGE, userId: CUSTOMER, linkId: made.linkId, now: expect.any(Date) }])
  })

  test('the garage’s own rate', async () => {
    facts.garageBps = 125
    expect(await decideCheckoutFee(CUSTOMER, GARAGE, link().token)).toMatchObject({ kind: 'own_link', rateBps: 125 })
  })

  test('used, a Detlio customer, another garage’s, expired, tampered or off: commission, never an error', async () => {
    facts.used = true
    expect(await decideCheckoutFee(CUSTOMER, GARAGE, link().token)).toEqual({ kind: 'commission', refusal: 'own_link_used' })
    facts = { garageBps: null, used: false, detlioCustomer: true, detlioReason: 'paid_booking' }
    expect(await decideCheckoutFee(CUSTOMER, GARAGE, link().token)).toEqual({
      kind: 'commission',
      refusal: 'own_link_detlio_customer',
    })
    facts.detlioCustomer = false
    expect(await decideCheckoutFee(CUSTOMER, GARAGE, link(OTHER_GARAGE).token)).toEqual({
      kind: 'commission',
      refusal: 'own_link_other_garage',
    })
    const old = link(GARAGE, new Date(Date.now() - 15 * 86_400_000))
    expect(await decideCheckoutFee(CUSTOMER, GARAGE, old.token)).toEqual({ kind: 'commission', refusal: 'own_link_expired' })
    expect(await decideCheckoutFee(CUSTOMER, GARAGE, `${link().token}x`)).toMatchObject({ kind: 'commission' })
    patch(mutableEnv, 'ownLinkSecret', null)
    expect(await decideCheckoutFee(CUSTOMER, GARAGE, link().token)).toEqual({ kind: 'commission', refusal: 'own_link_off' })
  })
  test('a customer Detlio brought by a request or a repair quote, never paid, still pays commission (silently)', async () => {
    for (const reason of ['request', 'repair_quote'] as const) {
      facts = { garageBps: null, used: false, detlioCustomer: true, detlioReason: reason }
      expect(await decideCheckoutFee(CUSTOMER, GARAGE, link().token)).toEqual({
        kind: 'commission',
        refusal: 'own_link_detlio_customer',
      })
    }
  })
})
