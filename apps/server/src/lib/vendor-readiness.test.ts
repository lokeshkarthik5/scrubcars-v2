import { describe, expect, test } from 'bun:test'
import {
  garageChecklist,
  retiredVehicleTypes,
  vendorReadiness,
  type ReadinessInput,
} from './vendor-readiness.js'

const OPEN_WEEK = Array.from({ length: 7 }, () => ({ isClosed: false }))

/** A garage with everything done: no items at all. */
const ready = (overrides: Partial<ReadinessInput> = {}): ReadinessInput => ({
  dropinEnabled: true,
  doorstepEnabled: true,
  doorstepRadiusKm: 8,
  hasDoorstepArea: false,
  // Pickup & drop off, as most garages: its own tests turn it on.
  pickup: null,
  pickupRadiusKm: null,
  pickupTermsAcceptedAt: null,
  lat: 13.0827,
  lng: 80.2707,
  geoConfirmedAt: new Date('2026-10-01T04:30:00Z'),
  logoUrl: 'https://cdn.example/logo.webp',
  bays: 2,
  vehicleTypes: ['Hatchback', 'Sedan', 'SUV / MUV'],
  photoCount: 3,
  services: [{ description: 'Foam wash, rinse and dry.' }],
  workingHours: OPEN_WEEK,
  ...overrides,
})

const keys = (input: ReadinessInput) => vendorReadiness(input).map((item) => item.key)
const item = (input: ReadinessInput, key: string) =>
  vendorReadiness(input).find((i) => i.key === key)

describe('vendorReadiness', () => {
  test('a garage with everything done has nothing on its list', () => {
    expect(vendorReadiness(ready())).toEqual([])
  })

  test('no services blocks, and the row opens the Services tab', () => {
    expect(item(ready({ services: [] }), 'no_services')).toEqual({
      key: 'no_services',
      severity: 'blocking',
      label: 'No services',
      detail: 'Nothing for customers to book',
      short: 'services',
      tab: 'services',
    })
  })

  test('neither drop-in nor doorstep switched on blocks', () => {
    const input = ready({ dropinEnabled: false, doorstepEnabled: false })
    expect(item(input, 'no_booking_type')?.severity).toBe('blocking')
    // Either one on is enough.
    expect(keys(ready({ dropinEnabled: false }))).not.toContain('no_booking_type')
    expect(keys(ready({ doorstepEnabled: false }))).not.toContain('no_booking_type')
  })

  test('no opening hours blocks: no rows, or closed every day of the week', () => {
    const none = item(ready({ workingHours: [] }), 'no_hours')
    expect(none?.severity).toBe('blocking')
    expect(none?.detail).toBe('No days set, so there are no times to book')

    const closedAllWeek = item(
      ready({ workingHours: Array.from({ length: 7 }, () => ({ isClosed: true })) }),
      'no_hours'
    )
    expect(closedAllWeek?.severity).toBe('blocking')
    expect(closedAllWeek?.detail).toBe('Closed every day, so there are no times to book')

    // One open day is enough to take a booking.
    const oneDay = [...Array.from({ length: 6 }, () => ({ isClosed: true })), { isClosed: false }]
    expect(keys(ready({ workingHours: oneDay }))).not.toContain('no_hours')
  })

  test('the map pin: missing, or there but not confirmed, is to fix on Location', () => {
    expect(item(ready({ lat: null, lng: null }), 'no_pin')).toMatchObject({
      severity: 'fix',
      label: 'No map pin',
      tab: 'location',
    })
    expect(item(ready({ geoConfirmedAt: null }), 'pin_unconfirmed')).toMatchObject({
      severity: 'fix',
      label: 'Map pin not confirmed',
      tab: 'location',
    })
    // Never both: an unpinned garage has nothing to confirm.
    expect(keys(ready({ lat: null, lng: null, geoConfirmedAt: null }))).toEqual(['no_pin'])
  })

  test('services without a description are counted, blank ones included', () => {
    const one = item(
      ready({ services: [{ description: 'Wash.' }, { description: null }] }),
      'no_descriptions'
    )
    expect(one).toMatchObject({ severity: 'fix', label: '1 service without a description', tab: 'services' })

    const two = item(
      ready({ services: [{ description: '   ' }, { description: null }, { description: 'Wash.' }] }),
      'no_descriptions'
    )
    expect(two?.label).toBe('2 services without a description')
  })

  test('car types: empty is to fix', () => {
    expect(item(ready({ vehicleTypes: [] }), 'no_vehicle_types')).toMatchObject({
      severity: 'fix',
      label: 'No car types',
      tab: 'operations',
    })
  })

  test('car types: the retired ones are named, whatever their case', () => {
    const retired = item(
      ready({ vehicleTypes: ['Hatchback', 'Luxury / Premium', 'electric (ev)'] }),
      'retired_vehicle_types'
    )
    expect(retired).toMatchObject({ severity: 'fix', label: 'Car types no longer offered', tab: 'operations' })
    expect(retired?.detail).toBe('Luxury / Premium, electric (ev)')
  })

  test('car types: lowercase and spacing are the same type, as the seeds store them', () => {
    expect(keys(ready({ vehicleTypes: ['hatchback', 'sedan', 'suv'] }))).toEqual([])
    expect(keys(ready({ vehicleTypes: ['HATCHBACK', ' Sedan ', 'suv/muv'] }))).toEqual([])
    expect(retiredVehicleTypes(['SUV / MUV', 'Commercial / Van'])).toEqual(['Commercial / Van'])
  })

  test('bays empty or 0 is to fix (read as one car at a time)', () => {
    expect(item(ready({ bays: null }), 'no_bays')?.severity).toBe('fix')
    expect(item(ready({ bays: 0 }), 'no_bays')?.severity).toBe('fix')
    expect(keys(ready({ bays: 1 }))).not.toContain('no_bays')
  })

  test('doorstep with no travel radius is only optional: the default is used', () => {
    expect(item(ready({ doorstepRadiusKm: null }), 'no_doorstep_radius')).toEqual({
      key: 'no_doorstep_radius',
      severity: 'optional',
      label: 'Doorstep on, no travel radius',
      detail: 'Default 10 km used',
      short: 'travel radius',
      tab: 'operations',
    })
    // Not when the garage drew its own area, which replaces the radius.
    expect(keys(ready({ doorstepRadiusKm: null, hasDoorstepArea: true }))).toEqual([])
    // Not when it doesn't go to customers at all.
    expect(keys(ready({ doorstepRadiusKm: null, doorstepEnabled: false }))).toEqual([])
  })

  test('no logo and no photos are optional, on Details', () => {
    expect(vendorReadiness(ready({ logoUrl: null, photoCount: 0 }))).toEqual([
      { key: 'no_logo', severity: 'optional', label: 'No logo', short: 'logo', tab: 'details' },
      { key: 'no_photos', severity: 'optional', label: 'No photos', short: 'photos', tab: 'details' },
    ])
  })

  test('items come blocking first, then fix, then optional', () => {
    const all = vendorReadiness({
      dropinEnabled: false,
      doorstepEnabled: false,
      doorstepRadiusKm: null,
      hasDoorstepArea: false,
      pickup: null,
      pickupRadiusKm: null,
      pickupTermsAcceptedAt: null,
      lat: null,
      lng: null,
      geoConfirmedAt: null,
      logoUrl: null,
      bays: null,
      vehicleTypes: [],
      photoCount: 0,
      services: [],
      workingHours: [],
    })
    expect(all.map((i) => i.severity)).toEqual([
      'blocking',
      'blocking',
      'blocking',
      'fix',
      'fix',
      'fix',
      'optional',
      'optional',
    ])
  })

  test('distance from Chennai is never flagged: a garage in another town is fine', () => {
    // Vellore, about 125 km out, as the Home hub's seeded garage is.
    expect(vendorReadiness(ready({ lat: 12.9165, lng: 79.1325 }))).toEqual([])
  })

  describe('pickup & drop', () => {
    const on = (overrides: Partial<ReadinessInput> = {}) =>
      ready({
        pickup: 'yes',
        pickupRadiusKm: 6,
        pickupTermsAcceptedAt: new Date('2026-10-17T04:30:00Z'),
        ...overrides,
      })

    test('a garage with pickup on and everything done has nothing on its list', () => {
      expect(vendorReadiness(on())).toEqual([])
    })

    test('on with no map pin needs fixing: the radius is measured from it', () => {
      expect(item(on({ lat: null, lng: null }), 'pickup_no_pin')).toMatchObject({
        severity: 'fix',
        label: 'Pickup & drop on, no map pin',
        tab: 'location',
      })
      // Off, the missing pin is only the general one.
      expect(keys(on({ lat: null, lng: null, pickup: 'no' }))).not.toContain('pickup_no_pin')
    })

    test('on with no radius is optional: the 10 km default is used', () => {
      expect(item(on({ pickupRadiusKm: null }), 'no_pickup_radius')).toEqual({
        key: 'no_pickup_radius',
        severity: 'optional',
        label: 'Pickup & drop on, no pickup radius',
        detail: 'Default 10 km used',
        short: 'pickup radius',
        tab: 'operations',
      })
      expect(keys(on({ pickup: 'no', pickupRadiusKm: null }))).not.toContain('no_pickup_radius')
    })

    test('a yes from onboarding without the terms is not on, and says so', () => {
      for (const pickup of ['yes', 'nearby'] as const) {
        const input = on({ pickup, pickupTermsAcceptedAt: null, pickupRadiusKm: null, lat: null, lng: null })
        expect(item(input, 'pickup_terms_missing')?.severity).toBe('fix')
        // Not on, so neither of the "on" items.
        expect(keys(input)).not.toContain('pickup_no_pin')
        expect(keys(input)).not.toContain('no_pickup_radius')
      }
      expect(keys(on({ pickup: 'no', pickupTermsAcceptedAt: null }))).not.toContain(
        'pickup_terms_missing'
      )
      expect(keys(ready({ pickup: null, pickupTermsAcceptedAt: null }))).not.toContain(
        'pickup_terms_missing'
      )
    })
  })

  describe('garage documents', () => {
    const docs = (overrides: Partial<NonNullable<ReadinessInput['documents']>> = {}) => ({
      verified: false,
      approvedRequired: 2,
      required: 4,
      toReview: 0,
      ...overrides,
    })

    test('not verified is optional, never blocking, and opens the Documents tab', () => {
      expect(item(ready({ documents: docs() }), 'documents_not_verified')).toEqual({
        key: 'documents_not_verified',
        severity: 'optional',
        label: 'Documents not checked',
        detail: '2 of 4 required approved',
        short: 'documents',
        tab: 'documents',
      })
    })

    test('says how many wait for review', () => {
      expect(item(ready({ documents: docs({ toReview: 2 }) }), 'documents_not_verified')?.detail).toBe(
        '2 of 4 required approved · 2 to review'
      )
    })

    test('nothing once verified, and nothing while documents are off', () => {
      expect(vendorReadiness(ready({ documents: docs({ verified: true, approvedRequired: 4 }) }))).toEqual([])
      expect(vendorReadiness(ready({ documents: null }))).toEqual([])
      expect(vendorReadiness(ready())).toEqual([])
    })
  })
})

describe('the admin round (0064)', () => {
  test('at-garage with no address or no 6-digit pincode is blocking; doorstep-only needs neither', () => {
    expect(keys(ready({ address: '', pincode: '600020' }))).toContain('no_address')
    expect(keys(ready({ address: '1, Main Rd', pincode: '' }))).toContain('no_address')
    expect(item(ready({ address: '', pincode: '' }), 'no_address')).toMatchObject({
      severity: 'blocking',
      label: 'No address for at-garage customers',
      tab: 'location',
    })
    expect(keys(ready({ dropinEnabled: false, address: '', pincode: '' }))).not.toContain('no_address')
    expect(keys(ready({ address: '1, Main Rd', pincode: '600020' }))).not.toContain('no_address')
    // A caller that did not read the address is not judged on it.
    expect(keys(ready())).not.toContain('no_address')
  })

  test('services with no duration are counted as optional, never blocking', () => {
    const it = item(
      ready({
        services: [
          { description: 'A.', durationMins: null },
          { description: 'B.', durationMins: null },
          { description: 'C.', durationMins: 45 },
        ],
      }),
      'no_durations'
    )
    expect(it).toMatchObject({
      severity: 'optional',
      label: 'Duration not set on 2 services',
      detail: '60 min is held in the calendar',
      tab: 'services',
    })
    expect(keys(ready({ services: [{ description: 'A.', durationMins: 30 }] }))).not.toContain('no_durations')
    // Not read (undefined) is not unset.
    expect(keys(ready())).not.toContain('no_durations')
  })
})

// ─── The garage's own checklist (P-08) ──────────────────────────────────────

const checklist = (input: ReadinessInput) => garageChecklist(vendorReadiness(input), input)

describe('garageChecklist', () => {
  test('a ready garage has every counted item done', () => {
    const list = checklist(ready())
    expect(list.items.map((i) => i.key)).toEqual([
      'services',
      'booking_type',
      'address',
      'hours',
      'pin',
      'descriptions',
      'bays',
      'photos',
      'logo',
    ])
    expect(list.items.every((i) => i.done && i.counted)).toBe(true)
    expect([list.doneCount, list.totalCount]).toEqual([9, 9])
  })

  test('blocking and fix items count, and photos and logo count too', () => {
    const list = checklist(ready({ services: [], photoCount: 0, logoUrl: null, bays: null }))
    expect(list.items.filter((i) => !i.done).map((i) => [i.key, i.level])).toEqual([
      ['services', 'blocking'],
      ['bays', 'fix'],
      ['photos', 'optional'],
      ['logo', 'optional'],
    ])
    expect([list.doneCount, list.totalCount]).toEqual([5, 9])
  })

  test('a doorstep-only garage has no address item', () => {
    const list = checklist(ready({ dropinEnabled: false, address: null, pincode: null }))
    expect(list.items.some((i) => i.key === 'address')).toBe(false)
    expect(list.totalCount).toBe(8)
  })

  test('the address is not done while At the garage has none', () => {
    const list = checklist(ready({ address: null, pincode: null }))
    expect(list.items.find((i) => i.key === 'address')).toEqual({
      key: 'address',
      level: 'blocking',
      done: false,
      counted: true,
    })
  })

  test('no map pin is the pin item; an unconfirmed pin is Detlio’s check, not the garage’s', () => {
    expect(checklist(ready({ lat: null, lng: null })).items.find((i) => i.key === 'pin')?.done).toBe(false)
    const unconfirmed = checklist(ready({ geoConfirmedAt: null }))
    expect(unconfirmed.items.find((i) => i.key === 'pin')?.done).toBe(true)
    expect(unconfirmed.doneCount).toBe(unconfirmed.totalCount)
  })

  test('extras are listed only while not done, and never counted', () => {
    const list = checklist(
      ready({ vehicleTypes: [], doorstepRadiusKm: null, services: [{ description: 'x', durationMins: null }] })
    )
    const extras = list.items.filter((i) => !i.counted)
    expect(extras.map((i) => [i.key, i.done])).toEqual([
      ['car_types', false],
      ['doorstep_radius', false],
      ['durations', false],
    ])
    expect([list.doneCount, list.totalCount]).toEqual([9, 9])
  })

  test('the pickup agreement shows, and counts, only while it is missing', () => {
    const list = checklist(ready({ pickup: 'yes', pickupTermsAcceptedAt: null }))
    expect(list.items.find((i) => i.key === 'pickup_terms')).toEqual({
      key: 'pickup_terms',
      level: 'fix',
      done: false,
      counted: true,
    })
    expect([list.doneCount, list.totalCount]).toEqual([9, 10])
  })
})
