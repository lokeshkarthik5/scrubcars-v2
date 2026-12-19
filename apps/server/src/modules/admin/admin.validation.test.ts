import { describe, expect, test } from 'bun:test'
import {
  adminCancelBookingSchema,
  bookingViewCountsQuerySchema,
  createBookingNoteSchema,
  createBranchSchema,
  createVendorSchema,
  listBookingsQuerySchema,
  markNoShowSchema,
  pauseVendorSchema,
  pilotStatsQuerySchema,
  serviceInputSchema,
  setServiceActiveSchema,
  updateVendorSchema,
} from './admin.validation.js'

describe('listBookingsQuerySchema', () => {
  test('the panel from before search existed still parses: no params, or status alone', () => {
    expect(listBookingsQuerySchema.parse({})).toEqual({ limit: 100, page: 1 })
    expect(listBookingsQuerySchema.parse({ status: 'pending' })).toMatchObject({
      status: 'pending',
      limit: 100,
      page: 1,
    })
  })

  test('query-string numbers are coerced and bounded', () => {
    expect(
      listBookingsQuerySchema.parse({ limit: '50', page: '3' })
    ).toMatchObject({
      limit: 50,
      page: 3,
    })
    expect(listBookingsQuerySchema.safeParse({ limit: '500' }).success).toBe(
      false
    )
    expect(listBookingsQuerySchema.safeParse({ page: '0' }).success).toBe(false)
  })

  test('dates are IST calendar days, in order', () => {
    expect(
      listBookingsQuerySchema.safeParse({
        from: '2026-10-04',
        to: '2026-10-04',
      }).success
    ).toBe(true)
    expect(
      listBookingsQuerySchema.safeParse({
        from: '2026-10-05',
        to: '2026-10-04',
      }).success
    ).toBe(false)
    expect(
      listBookingsQuerySchema.safeParse({ from: '04/10/2026' }).success
    ).toBe(false)
  })

  test('a date that does not exist is refused, not rolled over or sent to the query', () => {
    // Month 13 would be an Invalid Date and a 500; 31 February would quietly
    // become 3 March.
    expect(
      listBookingsQuerySchema.safeParse({ from: '2026-13-01' }).success
    ).toBe(false)
    expect(
      listBookingsQuerySchema.safeParse({ to: '2026-02-31' }).success
    ).toBe(false)
    expect(
      listBookingsQuerySchema.safeParse({ to: '2028-02-29' }).success
    ).toBe(true)
  })

  test('a cursor is read into the row the next page starts after', () => {
    const parsed = listBookingsQuerySchema.parse({
      cursor: '2026-10-04T10:30:00.000Z_AD5EA7C1-0000-4000-8000-000000000001',
    })
    expect(parsed.cursor?.scheduledAt.toISOString()).toBe(
      '2026-10-04T10:30:00.000Z'
    )
    expect(parsed.cursor?.id).toBe('ad5ea7c1-0000-4000-8000-000000000001')
    expect(
      listBookingsQuerySchema.safeParse({ cursor: 'page-2' }).success
    ).toBe(false)
  })

  test('the garage filter must be an id', () => {
    expect(
      listBookingsQuerySchema.safeParse({ vendorId: 'garage-1' }).success
    ).toBe(false)
  })
})

describe('adminCancelBookingSchema', () => {
  test('needs whose call it was and a reason', () => {
    expect(
      adminCancelBookingSchema.safeParse({
        onBehalfOf: 'garage',
        reason: 'Power cut',
      }).success
    ).toBe(true)
    expect(
      adminCancelBookingSchema.safeParse({ onBehalfOf: 'garage' }).success
    ).toBe(false)
    expect(
      adminCancelBookingSchema.safeParse({
        onBehalfOf: 'garage',
        reason: '   ',
      }).success
    ).toBe(false)
    expect(
      adminCancelBookingSchema.safeParse({ onBehalfOf: 'admin', reason: 'x' })
        .success
    ).toBe(false)
  })

  test('caps the reason at 500 characters', () => {
    expect(
      adminCancelBookingSchema.safeParse({
        onBehalfOf: 'detlio',
        reason: 'a'.repeat(501),
      }).success
    ).toBe(false)
  })
})

describe('markNoShowSchema', () => {
  test('names the party; the note is optional', () => {
    expect(markNoShowSchema.safeParse({ party: 'customer' }).success).toBe(true)
    expect(
      markNoShowSchema.safeParse({ party: 'garage', note: 'Called twice' })
        .success
    ).toBe(true)
    expect(markNoShowSchema.safeParse({ party: 'detlio' }).success).toBe(false)
  })
})

describe('createBookingNoteSchema', () => {
  test('a note has to say something, and not too much', () => {
    expect(
      createBookingNoteSchema.safeParse({ body: 'Customer called' }).success
    ).toBe(true)
    expect(createBookingNoteSchema.safeParse({ body: '  ' }).success).toBe(
      false
    )
    expect(
      createBookingNoteSchema.safeParse({ body: 'a'.repeat(2001) }).success
    ).toBe(false)
  })
})

describe('pilotStatsQuerySchema', () => {
  test('a week unless asked otherwise, as a number', () => {
    expect(pilotStatsQuerySchema.parse({})).toEqual({ days: 7 })
    expect(pilotStatsQuerySchema.parse({ days: '30' })).toEqual({ days: 30 })
  })

  test('only the two windows the dashboard offers', () => {
    expect(pilotStatsQuerySchema.safeParse({ days: '14' }).success).toBe(false)
    expect(pilotStatsQuerySchema.safeParse({ days: '365' }).success).toBe(false)
  })
})

describe('updateVendorSchema working hours', () => {
  const day = (dayOfWeek: number, closeTime = '18:00:00') => ({
    dayOfWeek,
    openTime: '09:00:00',
    closeTime,
    isClosed: false,
  })

  test('a save that never touched the hours carries none, so none change', () => {
    const parsed = updateVendorSchema.parse({ businessName: 'Renamed Garage' })
    expect(parsed.workingHours).toBeUndefined()
    expect(parsed.workingDays).toBeUndefined()
  })

  test('takes each day on its own, so a short Saturday stays short', () => {
    const parsed = updateVendorSchema.parse({
      workingHours: [day(1), day(6, '13:00:00')],
    })
    expect(parsed.workingHours?.[1]).toMatchObject({ dayOfWeek: 6, closeTime: '13:00:00' })
  })

  test('refuses the same day twice', () => {
    expect(
      updateVendorSchema.safeParse({ workingHours: [day(1), day(1, '13:00:00')] }).success
    ).toBe(false)
  })
})

describe('pauseVendorSchema', () => {
  test('the reason is optional and capped', () => {
    expect(pauseVendorSchema.parse({})).toEqual({})
    expect(pauseVendorSchema.parse({ reason: '  Owner unwell  ' })).toEqual({
      reason: 'Owner unwell',
    })
    expect(pauseVendorSchema.safeParse({ reason: 'x'.repeat(201) }).success).toBe(false)
  })
})

describe('setServiceActiveSchema', () => {
  test('takes a yes or no, nothing else', () => {
    expect(setServiceActiveSchema.parse({ isActive: false })).toEqual({ isActive: false })
    expect(setServiceActiveSchema.parse({ isActive: true })).toEqual({ isActive: true })
    expect(setServiceActiveSchema.safeParse({}).success).toBe(false)
    expect(setServiceActiveSchema.safeParse({ isActive: 'false' }).success).toBe(false)
  })

  test('refuses other fields, so it can never be used to edit a service', () => {
    expect(
      setServiceActiveSchema.safeParse({ isActive: true, price: 100 }).success
    ).toBe(false)
  })
})

describe('admin pickup radius', () => {
  // The same 1–300 km the garage's own settings allow (lib/pickup.ts); the
  // top was 30 until the owner lifted it (10 Nov 2026).
  const garage = {
    ownerName: 'Ravi',
    ownerPhone: '9000000001',
    businessName: 'Ravi Car Care',
    phone: '9000000001',
    address: '1 Main Road',
    city: 'Chennai',
    pincode: '600001',
  }

  test('create takes 1 to 300 km and refuses anything outside it', () => {
    for (const km of [1, 8, 30, 45, 300]) {
      expect(createVendorSchema.safeParse({ ...garage, pickupRadiusKm: km }).success).toBe(true)
    }
    for (const km of [0.5, 301, 1000]) {
      expect(createVendorSchema.safeParse({ ...garage, pickupRadiusKm: km }).success).toBe(false)
    }
  })

  test('edit takes 1 to 300 km or null, and refuses anything outside it', () => {
    expect(updateVendorSchema.safeParse({ pickupRadiusKm: 45 }).success).toBe(true)
    expect(updateVendorSchema.safeParse({ pickupRadiusKm: null }).success).toBe(true)
    expect(updateVendorSchema.safeParse({ pickupRadiusKm: 301 }).success).toBe(false)
    expect(updateVendorSchema.safeParse({ pickupRadiusKm: 0.5 }).success).toBe(false)
  })

  test('the doorstep radius takes up to 300 km too, and "All over <city>" and "Show this garage anyway" are switches (0069)', () => {
    expect(createVendorSchema.safeParse({ ...garage, doorstepRadiusKm: 45, doorstepWholeCity: true }).success).toBe(true)
    expect(createVendorSchema.safeParse({ ...garage, doorstepRadiusKm: 301 }).success).toBe(false)
    expect(updateVendorSchema.parse({ showWhenCityOff: true, pickupWholeCity: false })).toEqual({
      showWhenCityOff: true,
      pickupWholeCity: false,
    })
    expect(updateVendorSchema.safeParse({ showWhenCityOff: 'yes' }).success).toBe(false)
  })
})

describe('Add a branch (0069)', () => {
  const branch = { businessName: 'Ravi Car Care – Tirupur', city: 'Tirupur', ownerPhone: '9840011203' }

  test('copies hours and photos by default; no services unless ticked; the owner’s phone always', () => {
    expect(createBranchSchema.parse(branch)).toEqual({
      ...branch,
      address: '',
      pincode: '',
      serviceIds: [],
      copyHours: true,
      copyPhotos: true,
      actorName: '',
    })
    const { ownerPhone: _phone, ...noPhone } = branch
    expect(createBranchSchema.safeParse(noPhone).success).toBe(false)
  })

  test('the owner’s phone is 10 digits, trimmed; a name is optional but never blank', () => {
    expect(createBranchSchema.parse({ ...branch, ownerPhone: ' 9840011203 ' }).ownerPhone).toBe('9840011203')
    expect(createBranchSchema.safeParse({ ...branch, ownerPhone: '+919840011203' }).success).toBe(false)
    expect(createBranchSchema.safeParse({ ...branch, ownerPhone: '98400' }).success).toBe(false)
    expect(createBranchSchema.parse({ ...branch, ownerName: ' Meena ' }).ownerName).toBe('Meena')
    expect(createBranchSchema.safeParse({ ...branch, ownerName: ' ' }).success).toBe(false)
    expect(createBranchSchema.safeParse({ ...branch, sameOwner: true }).success).toBe(false)
  })

  test('the pin goes in pairs, the pincode is six digits or none, and nothing else rides along', () => {
    expect(createBranchSchema.safeParse({ ...branch, lat: 11.1 }).success).toBe(false)
    expect(createBranchSchema.safeParse({ ...branch, lat: 11.1, lng: 77.3 }).success).toBe(true)
    expect(createBranchSchema.safeParse({ ...branch, pincode: '6410' }).success).toBe(false)
    expect(createBranchSchema.safeParse({ ...branch, isVerified: true }).success).toBe(false)
    expect(createBranchSchema.safeParse({ ...branch, serviceIds: ['not-a-uuid'] }).success).toBe(false)
    expect(createBranchSchema.safeParse({ ...branch, businessName: ' ' }).success).toBe(false)
  })
})

describe('0059: booking views and Onboarded by', () => {
  test('a saved view is optional and one of the five', () => {
    expect(listBookingsQuerySchema.parse({ view: 'needs_action' })).toMatchObject({ view: 'needs_action' })
    expect(listBookingsQuerySchema.parse({}).view).toBeUndefined()
    expect(listBookingsQuerySchema.safeParse({ view: 'all' }).success).toBe(false)
    expect(bookingViewCountsQuerySchema.parse({ q: ' #3F2A ', test: 'hide' })).toEqual({ q: '#3F2A', test: 'hide' })
  })

  test('type and payment filter the list and the counts alike; the counts take status and dates too', () => {
    const filters = {
      status: 'completed',
      from: '2026-10-01',
      to: '2026-10-31',
      bookingType: 'doorstep',
      payment: 'refund_owed',
    } as const
    expect(listBookingsQuerySchema.parse(filters)).toMatchObject(filters)
    expect(bookingViewCountsQuerySchema.parse(filters)).toEqual(filters)
    for (const schema of [listBookingsQuerySchema, bookingViewCountsQuerySchema]) {
      for (const bookingType of ['dropin', 'doorstep', 'pickup']) {
        expect(schema.safeParse({ bookingType }).success).toBe(true)
      }
      for (const payment of ['paid', 'pay_later', 'refund_owed']) {
        expect(schema.safeParse({ payment }).success).toBe(true)
      }
      expect(schema.safeParse({ bookingType: 'walkin' }).success).toBe(false)
      expect(schema.safeParse({ payment: 'cash' }).success).toBe(false)
      expect(schema.safeParse({ status: 'rescheduled' }).success).toBe(false)
      expect(schema.safeParse({ from: '2026-02-30' }).success).toBe(false)
      expect(schema.safeParse({ from: '2026-10-31', to: '2026-10-01' }).success).toBe(false)
    }
  })

  test('onboardedByName is trimmed; blank or null means not set', () => {
    expect(updateVendorSchema.parse({ onboardedByName: '  Raga  ' }).onboardedByName).toBe('Raga')
    expect(updateVendorSchema.parse({ onboardedByName: '   ' }).onboardedByName).toBeNull()
    expect(updateVendorSchema.parse({ onboardedByName: null }).onboardedByName).toBeNull()
    expect('onboardedByName' in updateVendorSchema.parse({})).toBe(false)
    expect(updateVendorSchema.safeParse({ onboardedByName: 'x'.repeat(101) }).success).toBe(false)
    const create = createVendorSchema.safeParse({
      ownerName: 'Kumar', ownerPhone: '9876500011', businessName: 'Shine', phone: '9876500011',
      address: '1, Road', city: 'Chennai', pincode: '600001', onboardedByName: 'Someone else',
    })
    expect(create.success && create.data.onboardedByName).toBe('Someone else')
  })
})

describe('the admin round (0064)', () => {
  const garage = {
    ownerName: 'Mathan M',
    ownerPhone: '9876543210',
    businessName: 'Next Level Auto Detailing',
    phone: '9876543211',
    city: 'Chennai',
  }

  test('a doorstep-only garage needs no address or pincode', () => {
    const parsed = createVendorSchema.parse({ ...garage, doorstepEnabled: true, lat: 13.08, lng: 80.27 })
    expect(parsed.address).toBe('')
    expect(parsed.pincode).toBe('')
  })

  test('an at-garage garage needs both, and a pincode given is 6 digits', () => {
    const noAddress = createVendorSchema.safeParse({ ...garage, dropinEnabled: true, pincode: '600020' })
    expect(noAddress.success).toBe(false)
    expect(noAddress.error?.issues[0].message).toContain('needs its address and a 6-digit pincode')
    expect(createVendorSchema.safeParse({ ...garage, dropinEnabled: true, address: '1, Main Rd' }).success).toBe(false)
    expect(
      createVendorSchema.safeParse({ ...garage, dropinEnabled: true, address: '1, Main Rd', pincode: '600020' }).success
    ).toBe(true)
    expect(createVendorSchema.safeParse({ ...garage, pincode: '6000' }).success).toBe(false)
  })

  test('an update may empty the address and pincode (the service decides)', () => {
    expect(updateVendorSchema.parse({ address: '', pincode: '' })).toMatchObject({ address: '', pincode: '' })
    expect(updateVendorSchema.safeParse({ pincode: '12' }).success).toBe(false)
  })

  test('a service’s duration may be empty or null; its commission percent is 0–50, two decimals, or null', () => {
    const service = { name: 'Foam wash', category: 'car_wash', pricingType: 'flat', price: 499 }
    const ok = (extra: Record<string, unknown>) =>
      updateVendorSchema.safeParse({ services: [{ ...service, ...extra }] }).success
    expect(ok({})).toBe(true)
    expect(ok({ durationMins: null })).toBe(true)
    expect(ok({ durationMins: 0 })).toBe(false)
    expect(ok({ commissionRate: 6.5 })).toBe(true)
    expect(ok({ commissionRate: 0 })).toBe(true)
    expect(ok({ commissionRate: 50 })).toBe(true)
    expect(ok({ commissionRate: null })).toBe(true)
    expect(ok({ commissionRate: 50.01 })).toBe(false)
    expect(ok({ commissionRate: -1 })).toBe(false)
    expect(ok({ commissionRate: 6.555 })).toBe(false)
    // Two decimals that floating point cannot multiply by 100 exactly.
    for (const rate of [1.1, 8.29, 4.35, 2.01, 0.07, 0.29, 0.57, 1.13, 49.99]) {
      expect(ok({ commissionRate: rate })).toBe(true)
    }
  })
})

// On inspection with no fee, and the approx price (0073).
describe('an admin service priced on inspection', () => {
  const base = { name: 'Dent repair', category: 'scratch_removal' as const, pricingType: 'on_inspection' as const }

  test('needs no fee, and takes an optional positive approx price', () => {
    expect(serviceInputSchema.safeParse(base).success).toBe(true)
    expect(serviceInputSchema.safeParse({ ...base, price: 0, approxPrice: 1500 }).success).toBe(true)
    expect(serviceInputSchema.safeParse({ ...base, approxPrice: null }).success).toBe(true)
    expect(serviceInputSchema.safeParse({ ...base, approxPrice: 0 }).success).toBe(false)
  })

  test('an approx price range (0090): at least the From, and only with one', () => {
    expect(serviceInputSchema.safeParse({ ...base, approxPrice: 1500, approxPriceMax: 4000 }).success).toBe(true)
    expect(serviceInputSchema.safeParse({ ...base, approxPrice: 1500, approxPriceMax: 1000 }).success).toBe(false)
    expect(serviceInputSchema.safeParse({ ...base, approxPriceMax: 4000 }).success).toBe(false)
    expect(serviceInputSchema.safeParse({ ...base, pricingType: 'flat', price: 499, approxPrice: 1500, approxPriceMax: 4000 }).success).toBe(false)
  })

  test('a flat price still needs to be above ₹0', () => {
    expect(serviceInputSchema.safeParse({ ...base, pricingType: 'flat', price: 0 }).success).toBe(false)
    expect(serviceInputSchema.safeParse({ ...base, pricingType: 'flat' }).success).toBe(false)
  })
})

// The mechanical and body work, and "Not this" on the category hint (0080).
describe('an admin service in the new categories', () => {
  const base = { name: 'Brake pads', pricingType: 'flat' as const, price: 1800 }

  test('takes general service, repairs and dent & paint, never a package', () => {
    for (const category of ['general_service', 'repairs', 'dent_paint'] as const) {
      expect(serviceInputSchema.safeParse({ ...base, category }).success).toBe(true)
    }
    expect(serviceInputSchema.safeParse({ ...base, category: 'package' }).success).toBe(false)
  })

  test('carries "Not this" as an optional true or false', () => {
    const others = { ...base, category: 'others' as const }
    expect(serviceInputSchema.safeParse({ ...others, categoryHintDismissed: true }).success).toBe(true)
    expect(serviceInputSchema.safeParse({ ...others, categoryHintDismissed: false }).success).toBe(true)
    expect(serviceInputSchema.safeParse(others).success).toBe(true)
    expect(serviceInputSchema.safeParse({ ...others, categoryHintDismissed: 'yes' }).success).toBe(false)
  })
})
