/**
 * "Soonest available" (sort=soonest) through the real list code and the
 * real slot rule, with only the database stood in for: garages ordered by
 * their first bookable time in the mode asked for (holidays, weekly off
 * days and full days skipped), ties nearest first, garages with no time
 * last; each card carries the time it was ranked by; the pages continue one
 * ranking; the reads are one at a time; and no other sort computes a slot.
 */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test'

process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test'

const { Hono } = await import('hono')
const { vendorsService, clearSoonestRankings } = await import('./vendors.service.js')
const { vendorsRepository } = await import('./vendors.repository.js')
const { vendorsRoutes } = await import('./vendors.routes.js')
const { bookingsRepository } = await import('../bookings/bookings.repository.js')
const { reviewsRepository } = await import('../reviews/reviews.repository.js')
const { tiersService } = await import('../tiers/tiers.service.js')
const { citiesService } = await import('../cities/cities.service.js')
const { reachRepository } = await import('../reach/reach.repository.js')
const { branchGroupsRepository } = await import('../branch-groups/branch-groups.repository.js')
const { SOONEST_CANDIDATES } = await import('../../lib/soonest.js')

// Monday 9 November 2026, 10:00 IST (04:30 UTC). Every test runs on this clock.
const MON_10AM = new Date('2026-11-09T04:30:00.000Z')
const ist = (date: string, time: string) => new Date(`${date}T${time}+05:30`).toISOString()

const id = (n: number) => `e2e00000-0000-4000-8000-${String(n).padStart(12, '0')}`

type Garage = {
  id: string
  distanceM: number | null
  /** Weekly days off (0 = Sunday). */
  offDays?: number[]
  holidays?: string[]
  busy?: Array<{ start: Date; durationMins: number }>
  bays?: number
  paused?: boolean
  services?: Array<{ id: string; category: string; durationMins: number | null }>
  dropin?: boolean
  doorstep?: boolean
}

let garages: Garage[]
let reads: string[]
let inFlight = 0
let mostAtOnce = 0

/** A stood-in read: counted, and checked to never run beside another one. */
function read<A extends unknown[], R>(name: string, answer: (...args: A) => R) {
  return async (...args: A): Promise<R> => {
    reads.push(name)
    inFlight++
    mostAtOnce = Math.max(mostAtOnce, inFlight)
    await new Promise((resolve) => setTimeout(resolve, 1))
    inFlight--
    return answer(...args)
  }
}

const restores: Array<() => void> = []
function patch(target: object, key: string, value: unknown) {
  const holder = target as Record<string, unknown>
  const original = holder[key]
  holder[key] = value
  restores.push(() => {
    holder[key] = original
  })
}

const byId = (ids: string[]) => garages.filter((garage) => ids.includes(garage.id))

function cardRow(garage: Garage) {
  return {
    id: garage.id,
    businessName: `Garage ${garage.id.slice(-4)}`,
    logoUrl: null,
    city: 'Chennai',
    cityId: null,
    isVerified: true,
    status: 'active',
    doorstepEnabled: garage.doorstep ?? false,
    dropinEnabled: garage.dropin ?? true,
    pickupEnabled: false,
    pickupRadiusKm: null,
    doorstepWholeCity: false,
    pickupWholeCity: false,
    lat: garage.distanceM === null ? null : 13.08,
    lng: garage.distanceM === null ? null : 80.27,
    services: [],
    photos: [],
    workingHours: [],
    serviceAreas: [],
    slotIntervalMins: 30,
    bookingsPausedAt: null,
    bookingsPausedReason: null,
    createdAt: new Date('2026-10-01T00:00:00Z'),
  }
}

beforeEach(() => {
  setSystemTime(MON_10AM)
  clearSoonestRankings()
  reads = []
  inFlight = 0
  mostAtOnce = 0

  // The list's own page read: the pinned half nearest first, then the
  // unpinned tail, each sliced as SQL's LIMIT/OFFSET would.
  patch(
    vendorsRepository,
    'listPublicVendorPage',
    read('page', (params: { segment: string; limit: number; offset: number; sort: string }) => {
      const half = garages
        .filter((garage) => (params.segment === 'located' ? garage.distanceM !== null : garage.distanceM === null))
        .sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0))
      return half
        .slice(params.offset, params.offset + params.limit)
        .map((garage) => ({ id: garage.id, distanceM: garage.distanceM }))
    })
  )
  // The slot facts, as the grouped reads return them.
  patch(
    vendorsRepository,
    'findPublicVendorsByIds',
    read('garages', (ids: string[]) =>
      byId(ids).map((garage) => ({
        id: garage.id,
        dropinEnabled: garage.dropin ?? true,
        doorstepEnabled: garage.doorstep ?? false,
        pickup: 'no',
        pickupTermsAcceptedAt: null,
        bookingsPausedAt: garage.paused ? new Date('2026-11-01T00:00:00Z') : null,
        slotIntervalMins: 30,
        bays: garage.bays ?? 1,
        jobsPerDay: null,
      }))
    )
  )
  patch(
    vendorsRepository,
    'listServicesForVendors',
    read('services', (ids: string[]) =>
      byId(ids).flatMap((garage) =>
        (garage.services ?? [{ id: `${garage.id}-wash`, category: 'wash', durationMins: 60 }]).map((service) => ({
          ...service,
          vendorId: garage.id,
          isAddon: false,
        }))
      )
    )
  )
  patch(
    vendorsRepository,
    'listWorkingHoursForVendors',
    read('hours', (ids: string[]) =>
      byId(ids).flatMap((garage) =>
        Array.from({ length: 7 }, (_, dayOfWeek) => ({
          vendorId: garage.id,
          dayOfWeek,
          openTime: '09:00:00',
          closeTime: '18:00:00',
          isClosed: (garage.offDays ?? []).includes(dayOfWeek),
        }))
      )
    )
  )
  patch(
    vendorsRepository,
    'listClosuresForVendors',
    read('closures', (ids: string[]) =>
      byId(ids).flatMap((garage) => (garage.holidays ?? []).map((date) => ({ vendorId: garage.id, date })))
    )
  )
  patch(
    bookingsRepository,
    'listCapacityHoldersForVendors',
    read('bookings', (ids: string[]) =>
      byId(ids).flatMap((garage) => (garage.busy ?? []).map((busy) => ({ ...busy, vendorId: garage.id })))
    )
  )

  // The cards.
  patch(vendorsRepository, 'listPublicVendorsByIds', read('cards', (ids: string[]) => ids.map((cardId) => cardRow(garages.find((g) => g.id === cardId)!))))
  patch(reviewsRepository, 'ratingAggregates', read('ratings', () => []))
  patch(reviewsRepository, 'tagCounts', read('tags', () => []))
  patch(tiersService, 'customerTiers', async () => new Map())
  patch(branchGroupsRepository, 'listCardGroups', read('branches', () => []))
  patch(vendorsRepository, 'listLuxuryBadges', read('luxury', () => new Map()))
  patch(vendorsRepository, 'listGoogleRatings', read('google', () => []))
  patch(citiesService, 'rules', async () => ({ cities: [], standingOf: () => ({ cityShown: true }) }))
})

afterEach(() => {
  while (restores.length) restores.pop()!()
  setSystemTime()
})

// The week of Monday 9 November 2026; Monday is day 1.
const G = {
  tiedFar: id(9001),
  tiedNear: id(9002),
  tiedUnpinned: id(9003),
  holiday: id(9004),
  full: id(9005),
  offTwoDays: id(9006),
  paused: id(9007),
  nothingToSell: id(9008),
}

function theWeek(): Garage[] {
  return [
    // Free at 11:00 today (an hour's notice at the garage), three of them:
    // the nearer first, the one with no pin after both.
    { id: G.tiedFar, distanceM: 3000 },
    { id: G.tiedNear, distanceM: 1000 },
    { id: G.tiedUnpinned, distanceM: null },
    // A holiday today: tomorrow 9:00.
    { id: G.holiday, distanceM: 500, holidays: ['2026-11-09'] },
    // Its one bay is taken all day today: tomorrow 9:00 too, but further.
    { id: G.full, distanceM: 800, busy: [{ start: new Date(ist('2026-11-09', '09:00:00')), durationMins: 540 }] },
    // Shut on Mondays and Tuesdays: Wednesday 9:00.
    { id: G.offTwoDays, distanceM: 200, offDays: [1, 2] },
    // No time at all: last, nearest first.
    { id: G.paused, distanceM: 100, paused: true },
    { id: G.nothingToSell, distanceM: 50, services: [] },
  ]
}

describe('GET /vendors?sort=soonest, the order', () => {
  test('soonest first; ties nearest first; closed and full days skipped; no time last', async () => {
    garages = theWeek()
    const list = await vendorsService.listPublicVendors({ sort: 'soonest', bookingType: 'dropin', lat: 13.08, lng: 80.27 } as never)

    expect(list.items.map((card) => card.id)).toEqual([
      G.tiedNear,
      G.tiedFar,
      G.tiedUnpinned,
      G.holiday,
      G.full,
      G.offTwoDays,
      G.nothingToSell,
      G.paused,
    ])
    const free = new Map(list.items.map((card) => [card.id, card.nextFree]))
    expect(free.get(G.tiedNear)).toEqual({
      day: 'today',
      times: [ist('2026-11-09', '11:00:00'), ist('2026-11-09', '11:30:00'), ist('2026-11-09', '12:00:00')],
      serviceId: null,
    })
    expect(free.get(G.holiday)?.day).toBe('tomorrow')
    expect(free.get(G.full)?.times[0]).toBe(ist('2026-11-10', '09:00:00'))
    expect(free.get(G.offTwoDays)?.day).toBe('2026-11-11')
    expect(free.get(G.paused)).toBeNull()
    expect(free.get(G.nothingToSell)).toBeNull()
    expect(list.nextCursor).toBeNull()
  })

  test('a second bay keeps a busy day open', async () => {
    garages = [
      { id: G.full, distanceM: 800, bays: 2, busy: [{ start: new Date(ist('2026-11-09', '09:00:00')), durationMins: 540 }] },
      { id: G.holiday, distanceM: 500, holidays: ['2026-11-09'] },
    ]
    const list = await vendorsService.listPublicVendors({ sort: 'soonest', bookingType: 'dropin', lat: 13.08, lng: 80.27 } as never)
    expect(list.items.map((card) => card.id)).toEqual([G.full, G.holiday])
    expect(list.items[0]!.nextFree?.times[0]).toBe(ist('2026-11-09', '11:00:00'))
  })

  test('by the mode: doorstep asks three hours, and a garage that does not come out has no time', async () => {
    garages = [
      { id: G.tiedNear, distanceM: 1000, doorstep: true },
      { id: G.tiedFar, distanceM: 3000, doorstep: false },
    ]
    const list = await vendorsService.listPublicVendors({ sort: 'soonest', bookingType: 'doorstep', lat: 13.08, lng: 80.27 } as never)
    expect(list.items.map((card) => card.id)).toEqual([G.tiedNear, G.tiedFar])
    expect(list.items[0]!.nextFree?.times[0]).toBe(ist('2026-11-09', '13:00:00'))
    expect(list.items[1]!.nextFree).toBeNull()
  })

  test('with a service filter, the time is for that service, and names it', async () => {
    // A three-hour detail is first in its category; the 30-minute wash is first by name.
    const services = [
      { id: 'a-wash', category: 'wash', durationMins: 30 },
      { id: 'b-detail', category: 'detailing', durationMins: 180 },
    ]
    garages = [{ id: G.tiedNear, distanceM: 1000, services }]
    // 16:00 now: a 30-minute wash still fits today, a three-hour detail does not.
    setSystemTime(new Date(ist('2026-11-09', '16:00:00')))
    const detail = await vendorsService.listPublicVendors({ sort: 'soonest', bookingType: 'dropin', category: 'detailing' } as never)
    expect(detail.items[0]!.nextFree).toMatchObject({ day: 'tomorrow', serviceId: 'b-detail' })
    const any = await vendorsService.listPublicVendors({ sort: 'soonest', bookingType: 'dropin' } as never)
    expect(any.items[0]!.nextFree).toMatchObject({ day: 'today', serviceId: null })
  })

  test('works with no location: the candidates in name order, no distance to break ties', async () => {
    garages = [
      { id: G.offTwoDays, distanceM: null, offDays: [1, 2] },
      { id: G.tiedNear, distanceM: null },
    ]
    const list = await vendorsService.listPublicVendors({ sort: 'soonest', bookingType: 'dropin' } as never)
    expect(list.items.map((card) => card.id)).toEqual([G.tiedNear, G.offTwoDays])
  })
})

describe('GET /vendors?sort=soonest, the cost', () => {
  test('every read one at a time: two page reads and five slot reads for all the candidates', async () => {
    garages = theWeek()
    await vendorsService.listPublicVendors({ sort: 'soonest', bookingType: 'dropin', lat: 13.08, lng: 80.27 } as never)
    expect(mostAtOnce).toBe(1)
    const beforeCards = reads.slice(0, reads.indexOf('cards'))
    expect(beforeCards).toEqual(['page', 'page', 'garages', 'services', 'hours', 'closures', 'bookings'])
  })

  test('pages continue one ranking, and a second page reads no slots', async () => {
    garages = theWeek()
    const query = { sort: 'soonest', bookingType: 'dropin', lat: 13.08, lng: 80.27, limit: 3 } as const
    const first = await vendorsService.listPublicVendors(query as never)
    reads = []
    const second = await vendorsService.listPublicVendors({ ...query, cursor: first.nextCursor } as never)
    const third = await vendorsService.listPublicVendors({ ...query, cursor: second.nextCursor } as never)
    expect([...first.items, ...second.items, ...third.items].map((card) => card.id)).toEqual([
      G.tiedNear,
      G.tiedFar,
      G.tiedUnpinned,
      G.holiday,
      G.full,
      G.offTwoDays,
      G.nothingToSell,
      G.paused,
    ])
    expect(third.nextCursor).toBeNull()
    expect(reads).not.toContain('page')
    expect(reads).not.toContain('bookings')
  })

  test(`past ${SOONEST_CANDIDATES} garages the list goes on, unranked, in its usual order`, async () => {
    // The nearest SOONEST_CANDIDATES are shut all week; one further out is free today.
    garages = Array.from({ length: SOONEST_CANDIDATES + 1 }, (_, i) => ({
      id: id(10_000 + i),
      distanceM: 100 + i,
      ...(i < SOONEST_CANDIDATES ? { offDays: [0, 1, 2, 3, 4, 5, 6] } : {}),
    }))
    const query = { sort: 'soonest', bookingType: 'dropin', lat: 13.08, lng: 80.27, limit: 50 } as const
    const pages = []
    let cursor: string | null | undefined
    do {
      const page = await vendorsService.listPublicVendors({ ...query, cursor } as never)
      pages.push(page)
      cursor = page.nextCursor
    } while (cursor && pages.length < 10)
    const ids = pages.flatMap((page) => page.items.map((card) => card.id))
    expect(ids).toHaveLength(SOONEST_CANDIDATES + 1)
    expect(new Set(ids).size).toBe(SOONEST_CANDIDATES + 1)
    // The ranked ones carry their (empty) time; the one past them carries none.
    expect(ids.at(-1)).toBe(id(10_000 + SOONEST_CANDIDATES))
    expect(pages.at(-1)!.items.at(-1)!.nextFree).toBeUndefined()
    expect(pages[0]!.items[0]!.nextFree).toBeNull()
  })

  test('every other sort computes no slot, and carries no time', async () => {
    garages = theWeek()
    const list = await vendorsService.listPublicVendors({ sort: 'distance', bookingType: 'dropin', lat: 13.08, lng: 80.27 } as never)
    expect(reads).not.toContain('bookings')
    expect(reads).not.toContain('hours')
    expect(list.items.every((card) => card.nextFree === undefined)).toBe(true)
    // The default order is unchanged: nearest first, the unpinned after.
    expect(list.items.map((card) => card.id)).toEqual([
      G.nothingToSell,
      G.paused,
      G.offTwoDays,
      G.holiday,
      G.full,
      G.tiedNear,
      G.tiedFar,
      G.tiedUnpinned,
    ])
  })
})

describe('the route', () => {
  test('GET /vendors?sort=soonest answers with the ranked cards and their times', async () => {
    garages = theWeek()
    // The tabs' reach figures (modules/reach), their own read.
    patch(reachRepository, 'summary', async () => ({
      dropin_count: 7,
      dropin_nearest_m: 200,
      doorstep_count: 0,
      doorstep_from: null,
      pickup_count: 0,
      pickup_from: null,
    }))
    const app = new Hono().route('/vendors', vendorsRoutes)
    const response = await app.request('/vendors?sort=soonest&bookingType=dropin&lat=13.08&lng=80.27')
    expect(response.status).toBe(200)
    const body = (await response.json()) as { data: { items: Array<{ id: string; nextFree: unknown }> } }
    expect(body.data.items[0]!.id).toBe(G.tiedNear)
    expect(body.data.items[0]!.nextFree).toMatchObject({ day: 'today' })
  })

  test('an unknown sort is still refused', async () => {
    const app = new Hono().route('/vendors', vendorsRoutes)
    const response = await app.request('/vendors?sort=fastest')
    expect(response.status).toBe(400)
  })
})
