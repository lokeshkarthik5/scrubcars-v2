import { describe, expect, test } from 'bun:test'
import {
  OWN_LINK_DEFAULT_BPS,
  OWN_LINK_TTL_DAYS,
  bpsFromPercent,
  checkoutFee,
  garageOwnLinkBps,
  newOwnLinkId,
  ownLinkFeePaise,
  ownLinkPath,
  ownLinkToken,
  parseOwnLinkDefaultBps,
  percentFromBps,
  readOwnLinkSecret,
  signOwnLink,
  verifyOwnLink,
  carriedFee,
  phoneVariants,
} from './own-link.js'

const SECRET = 'e2e-own-link-secret-0123456789abcdef'
const OTHER_SECRET = 'another-own-link-secret-0123456789abcdef'
const GARAGE = 'e2e00000-0000-4000-8000-000000008600'
const OTHER_GARAGE = 'e2e00000-0000-4000-8000-000000008601'
const ENQUIRY = 'e2e00000-0000-4000-8000-000000008650'
const SERVICE = 'e2e00000-0000-4000-8000-000000008602'
const NOW = new Date('2026-12-06T06:00:00.000Z')
const DAY = 24 * 60 * 60 * 1000
const SITE = 'https://detlio.com'

const make = (over: Partial<Parameters<typeof signOwnLink>[0]> = {}, now = NOW, secret = SECRET) =>
  signOwnLink({ vendorId: GARAGE, serviceIds: [SERVICE], ...over }, now, { secret, siteUrl: SITE })

/** The `own` parameter of a link. */
const tokenOf = (url: string) => new URL(url).searchParams.get('own')!

describe('the settings', () => {
  test('the secret must be at least 32 characters, or links are off', () => {
    expect(readOwnLinkSecret(undefined)).toBeNull()
    expect(readOwnLinkSecret('')).toBeNull()
    expect(readOwnLinkSecret('x'.repeat(31))).toBeNull()
    expect(readOwnLinkSecret(`  ${'x'.repeat(32)}  `)).toBe('x'.repeat(32))
  })

  test('the default fee: basis points 0–1000, else 3%', () => {
    expect(parseOwnLinkDefaultBps(undefined)).toBe(300)
    expect(parseOwnLinkDefaultBps('300')).toBe(300)
    expect(parseOwnLinkDefaultBps('0')).toBe(0)
    expect(parseOwnLinkDefaultBps('1000')).toBe(1000)
    expect(parseOwnLinkDefaultBps('1001')).toBe(OWN_LINK_DEFAULT_BPS)
    expect(parseOwnLinkDefaultBps('2.5')).toBe(OWN_LINK_DEFAULT_BPS)
    expect(parseOwnLinkDefaultBps('-1')).toBe(OWN_LINK_DEFAULT_BPS)
    expect(parseOwnLinkDefaultBps('3%')).toBe(OWN_LINK_DEFAULT_BPS)
  })

  test('percent and basis points', () => {
    expect(percentFromBps(300)).toBe(3)
    expect(percentFromBps(250)).toBe(2.5)
    expect(percentFromBps(0)).toBe(0)
    expect(bpsFromPercent(3)).toBe(300)
    expect(bpsFromPercent(2.5)).toBe(250)
    expect(bpsFromPercent(0)).toBe(0)
    expect(bpsFromPercent(10)).toBe(1000)
    expect(bpsFromPercent(0.01)).toBe(1)
    expect(bpsFromPercent(2.55)).toBe(255)
    // Past 10%, below 0, more than two decimals, not a number.
    expect(bpsFromPercent(10.01)).toBeNull()
    expect(bpsFromPercent(-0.5)).toBeNull()
    expect(bpsFromPercent(2.555)).toBeNull()
    expect(bpsFromPercent(Number.NaN)).toBeNull()
  })

  test('the garage’s own rate, else the default', () => {
    expect(garageOwnLinkBps(null, 300)).toBe(300)
    expect(garageOwnLinkBps(undefined, 300)).toBe(300)
    expect(garageOwnLinkBps(0, 300)).toBe(0)
    expect(garageOwnLinkBps(150, 300)).toBe(150)
  })
})

describe('the fee in paise', () => {
  test('₹14,999 at 3% is exactly ₹449.97', () => {
    expect(ownLinkFeePaise(1_499_900, 300)).toBe(44_997)
  })

  test('rounded to the paisa, half up', () => {
    // ₹333.33 at 3% = 999.99 paise → 1000.
    expect(ownLinkFeePaise(33_333, 300)).toBe(1_000)
    // ₹0.50 at 1% = 0.5 paise → 1.
    expect(ownLinkFeePaise(50, 100)).toBe(1)
    // ₹0.49 at 1% = 0.49 paise → 0.
    expect(ownLinkFeePaise(49, 100)).toBe(0)
    // ₹999.99 at 2.55% = 2549.97 paise → 2550.
    expect(ownLinkFeePaise(99_999, 255)).toBe(2_550)
  })

  test('nothing at 0%, nothing on nothing', () => {
    expect(ownLinkFeePaise(1_499_900, 0)).toBe(0)
    expect(ownLinkFeePaise(0, 300)).toBe(0)
    expect(ownLinkFeePaise(-100, 300)).toBe(0)
  })
})

describe('signing a link', () => {
  test('the garage’s checkout with the services, day, time and mode, and the token', () => {
    const slot = '2026-12-08T04:30:00.000Z'
    const link = make({ date: '2026-12-08', slot, mode: 'doorstep', enquiryId: ENQUIRY })
    const url = new URL(link.url)
    expect(url.origin).toBe(SITE)
    expect(url.pathname).toBe(`/book/${GARAGE}`)
    expect(url.searchParams.get('service')).toBe(SERVICE)
    expect(url.searchParams.get('date')).toBe('2026-12-08')
    expect(url.searchParams.get('slot')).toBe(slot)
    expect(url.searchParams.get('mode')).toBe('doorstep')
    expect(url.searchParams.get('own')).toBe(link.token)
    expect(link.expiresAt.getTime()).toBe(NOW.getTime() + OWN_LINK_TTL_DAYS * DAY)
    expect(link.linkId).toMatch(/^[A-Za-z0-9_-]{22}$/)
  })

  test('at the garage is the default: no mode in the link', () => {
    expect(new URL(make({ mode: 'dropin' }).url).searchParams.has('mode')).toBe(false)
    expect(ownLinkPath({ vendorId: GARAGE, serviceIds: [] }, 'tok')).toBe(`/book/${GARAGE}?own=tok`)
  })

  test('the site’s trailing slash is not doubled', () => {
    const link = signOwnLink({ vendorId: GARAGE, serviceIds: [SERVICE] }, NOW, { secret: SECRET, siteUrl: `${SITE}/` })
    expect(link.url.startsWith(`${SITE}/book/`)).toBe(true)
  })

  test('every link has its own id', () => {
    const ids = new Set(Array.from({ length: 50 }, () => newOwnLinkId()))
    expect(ids.size).toBe(50)
    expect(make().linkId).not.toBe(make().linkId)
  })

  test('nothing that isn’t a link anyone could use', () => {
    expect(() => make({ vendorId: 'not-a-garage' })).toThrow()
    expect(() => make({ serviceIds: ['nope'] })).toThrow()
    expect(() => make({ enquiryId: 'nope' })).toThrow()
    expect(() => make({ date: '8 Dec' })).toThrow()
    expect(() => make({ slot: 'tomorrow' })).toThrow()
  })

  test('no personal data in the token: the garage, the link, the expiry and the enquiry only', () => {
    const link = make({ enquiryId: ENQUIRY })
    const payload = JSON.parse(Buffer.from(link.token.split('.')[0], 'base64url').toString('utf8'))
    expect(Object.keys(payload).sort()).toEqual(['e', 'j', 'v', 'x'])
    expect(link.token.length).toBeLessThan(400)
  })
})

describe('verifying a link', () => {
  test('a good link: its garage, id, enquiry and expiry', () => {
    const link = make({ enquiryId: ENQUIRY })
    expect(verifyOwnLink(tokenOf(link.url), NOW, SECRET)).toEqual({
      ok: true,
      vendorId: GARAGE,
      linkId: link.linkId,
      enquiryId: ENQUIRY,
      expiresAt: new Date(Math.floor(link.expiresAt.getTime() / 1000) * 1000),
    })
  })

  test('good for 14 days, then expired', () => {
    const token = make().token
    expect(verifyOwnLink(token, new Date(NOW.getTime() + 14 * DAY - 1000), SECRET).ok).toBe(true)
    expect(verifyOwnLink(token, new Date(NOW.getTime() + 14 * DAY), SECRET)).toEqual({ ok: false, code: 'own_link_expired' })
    expect(verifyOwnLink(token, new Date(NOW.getTime() + 30 * DAY), SECRET)).toEqual({ ok: false, code: 'own_link_expired' })
  })

  test('off without a secret', () => {
    expect(verifyOwnLink(make().token, NOW, null)).toEqual({ ok: false, code: 'own_link_off' })
  })

  test('signed with another secret: refused', () => {
    expect(verifyOwnLink(make({}, NOW, OTHER_SECRET).token, NOW, SECRET)).toEqual({
      ok: false,
      code: 'own_link_bad_signature',
    })
  })

  test('tampered: another garage, a later expiry, or a changed signature', () => {
    const link = make()
    const [body, signature] = link.token.split('.')
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    const forge = (next: object) => `${Buffer.from(JSON.stringify(next)).toString('base64url')}.${signature}`

    expect(verifyOwnLink(forge({ ...payload, v: OTHER_GARAGE }), NOW, SECRET).ok).toBe(false)
    expect(verifyOwnLink(forge({ ...payload, x: payload.x + 365 * 86_400 }), NOW, SECRET).ok).toBe(false)
    expect(verifyOwnLink(forge({ ...payload, e: ENQUIRY }), NOW, SECRET).ok).toBe(false)
    // Change the FIRST character: the last base64url character carries padding bits, so swapping it can decode to the same bytes.
    const flipped = (signature.startsWith('A') ? 'B' : 'A') + signature.slice(1)
    expect(verifyOwnLink(`${body}.${flipped}`, NOW, SECRET)).toEqual({ ok: false, code: 'own_link_bad_signature' })
    expect(verifyOwnLink(`${body}.${signature.slice(0, 10)}`, NOW, SECRET)).toEqual({
      ok: false,
      code: 'own_link_bad_signature',
    })
  })

  test('a well-signed token with a bad payload is still refused', () => {
    // Signed with our own secret, but a link id too short to be one of ours.
    const short = ownLinkToken({ vendorId: GARAGE, linkId: 'abc', expiresAt: new Date(NOW.getTime() + DAY) }, SECRET)
    expect(verifyOwnLink(short, NOW, SECRET)).toEqual({ ok: false, code: 'own_link_malformed' })
  })

  test('malformed: empty, no dot, too long, not base64url', () => {
    for (const token of ['', 'abc', 'a.b.c', 'a+b.c/d', 'x'.repeat(401), undefined, null]) {
      const verdict = verifyOwnLink(token as string, NOW, SECRET)
      expect(verdict.ok).toBe(false)
    }
    expect(verifyOwnLink('abc', NOW, SECRET)).toEqual({ ok: false, code: 'own_link_malformed' })
  })
})

describe('which fee a checkout carries', () => {
  const good = () => verifyOwnLink(make().token, NOW, SECRET)
  const base = { vendorId: GARAGE, used: false, detlioCustomer: false, garageBps: null, defaultBps: 300 }

  test('no link: commission, nothing to log', () => {
    expect(checkoutFee({ ...base, verdict: null })).toEqual({ kind: 'commission', refusal: null })
  })

  test('a good link of this garage’s, unused, for its own customer: the online payment fee at the default', () => {
    const verdict = good()
    expect(checkoutFee({ ...base, verdict })).toEqual({
      kind: 'own_link',
      rateBps: 300,
      linkId: (verdict as { linkId: string }).linkId,
    })
  })

  test('the garage’s own rate wins, 0% included (a pilot garage)', () => {
    expect(checkoutFee({ ...base, verdict: good(), garageBps: 0 })).toMatchObject({ kind: 'own_link', rateBps: 0 })
    expect(checkoutFee({ ...base, verdict: good(), garageBps: 150 })).toMatchObject({ kind: 'own_link', rateBps: 150 })
  })

  test('another garage’s link: commission', () => {
    expect(checkoutFee({ ...base, vendorId: OTHER_GARAGE, verdict: good() })).toEqual({
      kind: 'commission',
      refusal: 'own_link_other_garage',
    })
  })

  test('the garage id is compared whatever its case', () => {
    expect(checkoutFee({ ...base, vendorId: GARAGE.toUpperCase(), verdict: good() }).kind).toBe('own_link')
  })

  test('a link that already paid for a booking: commission (single use)', () => {
    expect(checkoutFee({ ...base, verdict: good(), used: true })).toEqual({ kind: 'commission', refusal: 'own_link_used' })
  })

  test('a customer Detlio brought here (a paid commission booking at this garage): commission', () => {
    expect(checkoutFee({ ...base, verdict: good(), detlioCustomer: true })).toEqual({
      kind: 'commission',
      refusal: 'own_link_detlio_customer',
    })
  })

  test('a bad token: commission, with its code', () => {
    expect(checkoutFee({ ...base, verdict: { ok: false, code: 'own_link_expired' } })).toEqual({
      kind: 'commission',
      refusal: 'own_link_expired',
    })
  })
})

describe('who counts as the same customer (0087)', () => {
  test('one number, however an account holds it', () => {
    expect(phoneVariants('9876543210')).toEqual(['9876543210', '+919876543210', '919876543210', '09876543210'])
    expect(phoneVariants('+91 98765 43210')).toEqual(phoneVariants('9876543210'))
    expect(phoneVariants('098765-43210')).toEqual(phoneVariants('9876543210'))
  })

  test('no number to match: a deleted account, nothing, a short one', () => {
    expect(phoneVariants('deleted-3f2a9c1b')).toEqual([])
    expect(phoneVariants(null)).toEqual([])
    expect(phoneVariants('12345')).toEqual([])
  })
})

describe('the fee a copied booking carries (a reschedule, a Guarantee redo)', () => {
  test('a pay-link booking stays one, at its own rate', () => {
    expect(carriedFee({ feeKind: 'own_link', feeRateBps: 300 })).toEqual({ feeKind: 'own_link', feeRateBps: 300 })
    expect(carriedFee({ feeKind: 'own_link', feeRateBps: 0 })).toEqual({ feeKind: 'own_link', feeRateBps: 0 })
  })

  test('a commission booking stays commission, with no rate', () => {
    expect(carriedFee({ feeKind: 'commission', feeRateBps: null })).toEqual({ feeKind: 'commission', feeRateBps: null })
  })
})
