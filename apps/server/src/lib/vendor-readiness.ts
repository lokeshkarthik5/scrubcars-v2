/**
 * What a garage still needs before it can take bookings properly: the admin
 * garage list's "what's missing" checklist. Pure, so every rule is pinned by
 * vendor-readiness.test.ts rather than read off a screen.
 *
 * Three levels (owner decision):
 *
 *   blocking  customers cannot book it at all until this is done: no
 *             services, no booking type switched on, or no open day.
 *   fix       it works, but something is wrong or missing that should be put
 *             right soon: the map pin, service descriptions, car types, bays.
 *   optional  nice to have: a logo, photos, a doorstep travel radius (empty
 *             means the 10 km default, which the owner is happy with), a
 *             pickup radius (the same 10 km default).
 *
 * Pickup & drop (0037) adds two fix items: pickup on with no map pin (the
 * radius is measured from it, so no customer can be matched), and a garage
 * that answered yes to pickup at onboarding but has not accepted the
 * responsibility terms, so it is not on.
 *
 * Garage documents (0043) add one optional item: not every required
 * document approved yet, so not checked (one of Silver's steps, 0063). Never
 * blocking: listing is the "Show to customers" switch's, not the documents'.
 *
 * The admin round (0064) adds two. Blocking: at-garage on with no address
 * or no 6-digit pincode (a doorstep-only garage needs only its pin; owner,
 * 28 Oct 2026). Optional: services with no duration, counted, which hold the
 * default 60 minutes in the slot calendar.
 *
 * Only blocking and fix count as "needs fixing"; a garage with nothing but
 * optional items is Ready.
 *
 * Deliberately not checked: distance from Chennai (the owner allows garages
 * in other towns, and the out-of-town sign is its own change), whether the
 * garage is shown to customers (that is the "Show to customers" switch, not a
 * form to fill), and the
 * stage (Pending, Archived…), which the list's chips already say.
 */

import { atGarageAddressMissing } from './garage-address.js'
import { DEFAULT_PICKUP_RADIUS_KM, isPickupOffered, type VendorPickupAnswer } from './pickup.js'
import { DEFAULT_SERVICE_DURATION_MINS } from './service-duration.js'
import { progressLine, type DocumentsSummary } from './vendor-documents.js'

export type ReadinessSeverity = 'blocking' | 'fix' | 'optional'

/** The edit page tab where each item is fixed (its `?tab=` allow-list). */
export type ReadinessTab = 'details' | 'location' | 'operations' | 'services' | 'documents'

export interface ReadinessItem {
  key: string
  severity: ReadinessSeverity
  /** The checklist row: "No services". */
  label: string
  /** A quieter second line, when the label needs one. */
  detail?: string
  /** A word or two for the card's summary: "1 to fix: map pin". */
  short: string
  tab: ReadinessTab
}

/** What the checklist reads about one garage. */
export interface ReadinessInput {
  dropinEnabled: boolean
  doorstepEnabled: boolean
  doorstepRadiusKm: number | null
  /** The garage drew its own doorstep area, which then replaces the radius. */
  hasDoorstepArea: boolean
  /** "All over <city>" (0069), which replaces the radius for that mode. */
  doorstepWholeCity?: boolean
  pickupWholeCity?: boolean
  /** Pickup & drop: the stored answer, radius and terms (lib/pickup.ts). */
  pickup: VendorPickupAnswer | null
  pickupRadiusKm: number | null
  pickupTermsAcceptedAt: Date | string | null
  lat: number | null
  lng: number | null
  geoConfirmedAt: Date | string | null
  logoUrl: string | null
  bays: number | null
  vehicleTypes: string[]
  photoCount: number
  /**
   * Its address and pincode. Absent (a caller from before 0064) skips the
   * at-garage address rule.
   */
  address?: string | null
  pincode?: string | null
  /**
   * Its live plain services: active, packages left out, as everywhere in
   * admin. `durationMins` absent is not counted as unset.
   */
  services: Array<{ description: string | null; durationMins?: number | null }>
  /** Its weekly rows. A day with no row is closed, as slots.ts reads it. */
  workingHours: Array<{ isClosed: boolean }>
  /**
   * Its garage documents (0043, lib/vendor-documents.ts summariseDocuments),
   * or null/absent while garage documents are off, when there is nothing to
   * ask of it.
   */
  documents?: Pick<DocumentsSummary, 'verified' | 'approvedRequired' | 'required' | 'toReview'> | null
}

/**
 * How far a doorstep garage with no radius travels. The owner's default, the
 * same 10 km the admin editor quotes (apps/admin/lib/garage-edit.ts).
 */
export const DEFAULT_DOORSTEP_RADIUS_KM = 10

/**
 * The car types a garage can still say it takes, compared without case or
 * spaces: the seeds and some older rows store "hatchback", "suv", and the
 * checklist offers "SUV / MUV". Anything else ("Luxury / Premium",
 * "Electric (EV)", "Commercial / Van") was retired from the checklist,
 * because no service can be priced for it (packages/core/src/vehicles.ts).
 */
const CURRENT_VEHICLE_TYPES = new Set(['hatchback', 'sedan', 'suv/muv', 'suv'])

const normaliseVehicleType = (value: string) => value.toLowerCase().replace(/\s+/g, '')

/** Stored car types the checklist no longer offers, as stored. */
export function retiredVehicleTypes(stored: string[]): string[] {
  return stored.filter((t) => !CURRENT_VEHICLE_TYPES.has(normaliseVehicleType(t)))
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** The garage's checklist, blocking first, then fix, then optional. */
export function vendorReadiness(v: ReadinessInput): ReadinessItem[] {
  const items: ReadinessItem[] = []

  // ─── Blocking: nothing can be booked ──────────────────────────────────────

  if (v.services.length === 0) {
    items.push({
      key: 'no_services',
      severity: 'blocking',
      label: 'No services',
      detail: 'Nothing for customers to book',
      short: 'services',
      tab: 'services',
    })
  }

  if (!v.dropinEnabled && !v.doorstepEnabled) {
    items.push({
      key: 'no_booking_type',
      severity: 'blocking',
      label: 'No booking type switched on',
      detail: 'Pick At the garage, Doorstep or Both',
      short: 'booking type',
      tab: 'operations',
    })
  }

  // At the garage, customers drive in: they need the address. Doorstep-only
  // garages go to the customer, so their pin is enough (lib/garage-address.ts).
  if (v.address !== undefined && atGarageAddressMissing(v)) {
    items.push({
      key: 'no_address',
      severity: 'blocking',
      label: 'No address for at-garage customers',
      detail: 'At the garage needs the address and a 6-digit pincode',
      short: 'address',
      tab: 'location',
    })
  }

  // No rows at all is how a garage added without hours looks; every row
  // closed is a week of days off. Either way there is no time to book.
  if (!v.workingHours.some((day) => !day.isClosed)) {
    items.push({
      key: 'no_hours',
      severity: 'blocking',
      label: 'No opening hours',
      detail:
        v.workingHours.length === 0
          ? 'No days set, so there are no times to book'
          : 'Closed every day, so there are no times to book',
      short: 'opening hours',
      tab: 'operations',
    })
  }

  // ─── Fix: works, but put it right soon ────────────────────────────────────

  if (v.lat === null || v.lng === null) {
    items.push({
      key: 'no_pin',
      severity: 'fix',
      label: 'No map pin',
      detail: 'Customers can’t see how far away it is',
      short: 'map pin',
      tab: 'location',
    })
  } else if (!v.geoConfirmedAt) {
    items.push({
      key: 'pin_unconfirmed',
      severity: 'fix',
      label: 'Map pin not confirmed',
      detail: 'Check the pin sits on the garage',
      short: 'map pin',
      tab: 'location',
    })
  }

  const undescribed = v.services.filter((s) => !s.description?.trim()).length
  if (undescribed > 0) {
    items.push({
      key: 'no_descriptions',
      severity: 'fix',
      label: `${plural(undescribed, 'service')} without a description`,
      detail: 'Customers see only the name',
      short: 'service descriptions',
      tab: 'services',
    })
  }

  const retired = retiredVehicleTypes(v.vehicleTypes)
  if (v.vehicleTypes.length === 0) {
    items.push({
      key: 'no_vehicle_types',
      severity: 'fix',
      label: 'No car types',
      detail: 'Pick the car sizes it takes',
      short: 'car types',
      tab: 'operations',
    })
  } else if (retired.length > 0) {
    items.push({
      key: 'retired_vehicle_types',
      severity: 'fix',
      label: 'Car types no longer offered',
      detail: retired.join(', '),
      short: 'car types',
      tab: 'operations',
    })
  }

  const pickupOn = isPickupOffered(v)
  if (pickupOn && (v.lat === null || v.lng === null)) {
    items.push({
      key: 'pickup_no_pin',
      severity: 'fix',
      label: 'Pickup & drop on, no map pin',
      detail: 'The pickup radius is measured from the pin, so no customer can book it',
      short: 'pickup pin',
      tab: 'location',
    })
  }

  // A yes from onboarding before the terms existed: not on, and the panel's
  // switch says off, which would otherwise read as the garage's choice.
  if (!pickupOn && (v.pickup === 'yes' || v.pickup === 'nearby')) {
    items.push({
      key: 'pickup_terms_missing',
      severity: 'fix',
      label: 'Pickup & drop not agreed',
      detail: 'Said yes at onboarding, but has not accepted responsibility for the car',
      short: 'pickup agreement',
      tab: 'operations',
    })
  }

  // Empty (or 0) bays is read as one car at a time (lib/slots.ts), which may
  // be less than the garage can take.
  if (!v.bays) {
    items.push({
      key: 'no_bays',
      severity: 'fix',
      label: 'Bays not set',
      detail: 'Taken as 1 car at a time',
      short: 'bays',
      tab: 'operations',
    })
  }

  // ─── Optional ─────────────────────────────────────────────────────────────

  // A drawn area replaces the radius, and so does "All over <city>" (0069),
  // so it is not missing then.
  if (v.doorstepEnabled && v.doorstepRadiusKm == null && !v.hasDoorstepArea && !v.doorstepWholeCity) {
    items.push({
      key: 'no_doorstep_radius',
      severity: 'optional',
      label: 'Doorstep on, no travel radius',
      detail: `Default ${DEFAULT_DOORSTEP_RADIUS_KM} km used`,
      short: 'travel radius',
      tab: 'operations',
    })
  }

  if (pickupOn && v.pickupRadiusKm == null && !v.pickupWholeCity) {
    items.push({
      key: 'no_pickup_radius',
      severity: 'optional',
      label: 'Pickup & drop on, no pickup radius',
      detail: `Default ${DEFAULT_PICKUP_RADIUS_KM} km used`,
      short: 'pickup radius',
      tab: 'operations',
    })
  }

  // Null is unset; a caller that did not read the column (undefined) is not.
  const noDuration = v.services.filter((s) => s.durationMins === null).length
  if (noDuration > 0) {
    items.push({
      key: 'no_durations',
      severity: 'optional',
      label: `Duration not set on ${plural(noDuration, 'service')}`,
      detail: `${DEFAULT_SERVICE_DURATION_MINS} min is held in the calendar`,
      short: 'durations',
      tab: 'services',
    })
  }

  if (!v.logoUrl) {
    items.push({ key: 'no_logo', severity: 'optional', label: 'No logo', short: 'logo', tab: 'details' })
  }

  if (v.photoCount === 0) {
    items.push({ key: 'no_photos', severity: 'optional', label: 'No photos', short: 'photos', tab: 'details' })
  }

  // Optional, never blocking: documents are a step to Silver, and a garage
  // is listed on `is_verified` ("Show to customers") alone (owner decision,
  // 17 Oct 2026).
  if (v.documents && !v.documents.verified) {
    items.push({
      key: 'documents_not_verified',
      severity: 'optional',
      label: 'Documents not checked',
      detail:
        v.documents.toReview > 0
          ? `${progressLine(v.documents)} · ${v.documents.toReview} to review`
          : progressLine(v.documents),
      short: 'documents',
      tab: 'documents',
    })
  }

  return items
}

// ─── The garage's own checklist (Partner 1.0.1, P-08) ───────────────────────

/**
 * The garage app's "x of y" setup checklist (GET /vendors/me/readiness),
 * built from the same items as admin's, on the same facts
 * (vendors-readiness.service.ts). Its keys are its own and stable, since the
 * apps map them to words and screens (packages/core/src/garage-readiness.ts).
 *
 * What counts toward "x of y": every blocking and fix item the garage can put
 * right itself, plus photos and a logo. Left out of the count, but listed
 * while not done: car types (only Detlio sets them after onboarding) and the
 * optional extras (radii, durations, documents). Left out entirely: "Map pin
 * not confirmed", which is Detlio's check, not the garage's.
 *
 * An item that only applies sometimes is listed only then: the address while
 * At the garage is on, and the pickup agreement while it is missing.
 */
export type GarageChecklistKey =
  | 'services'
  | 'booking_type'
  | 'address'
  | 'hours'
  | 'pin'
  | 'descriptions'
  | 'bays'
  | 'pickup_terms'
  | 'photos'
  | 'logo'
  | 'car_types'
  | 'doorstep_radius'
  | 'pickup_radius'
  | 'durations'
  | 'documents'

export interface GarageChecklistItem {
  key: GarageChecklistKey
  level: ReadinessSeverity
  done: boolean
  /** Whether it counts toward doneCount / totalCount. */
  counted: boolean
}

export interface GarageChecklist {
  items: GarageChecklistItem[]
  doneCount: number
  totalCount: number
}

interface ChecklistRule {
  key: GarageChecklistKey
  level: ReadinessSeverity
  /** The admin readiness keys that mean "not done". */
  from: string[]
  counted: boolean
  /** Listed always, or only while not done. */
  always: boolean
  /** Listed only when this holds (the address: At the garage on). */
  applies?: (input: Pick<ReadinessInput, 'dropinEnabled'>) => boolean
}

const CHECKLIST: ChecklistRule[] = [
  { key: 'services', level: 'blocking', from: ['no_services'], counted: true, always: true },
  { key: 'booking_type', level: 'blocking', from: ['no_booking_type'], counted: true, always: true },
  {
    key: 'address',
    level: 'blocking',
    from: ['no_address'],
    counted: true,
    always: true,
    applies: (input) => input.dropinEnabled,
  },
  { key: 'hours', level: 'blocking', from: ['no_hours'], counted: true, always: true },
  { key: 'pin', level: 'fix', from: ['no_pin', 'pickup_no_pin'], counted: true, always: true },
  { key: 'descriptions', level: 'fix', from: ['no_descriptions'], counted: true, always: true },
  { key: 'bays', level: 'fix', from: ['no_bays'], counted: true, always: true },
  { key: 'pickup_terms', level: 'fix', from: ['pickup_terms_missing'], counted: true, always: false },
  { key: 'photos', level: 'optional', from: ['no_photos'], counted: true, always: true },
  { key: 'logo', level: 'optional', from: ['no_logo'], counted: true, always: true },
  { key: 'car_types', level: 'fix', from: ['no_vehicle_types', 'retired_vehicle_types'], counted: false, always: false },
  { key: 'doorstep_radius', level: 'optional', from: ['no_doorstep_radius'], counted: false, always: false },
  { key: 'pickup_radius', level: 'optional', from: ['no_pickup_radius'], counted: false, always: false },
  { key: 'durations', level: 'optional', from: ['no_durations'], counted: false, always: false },
  { key: 'documents', level: 'optional', from: ['documents_not_verified'], counted: false, always: false },
]

/** The garage's checklist from admin's readiness items: blocking, then fix, then optional. */
export function garageChecklist(
  readiness: ReadinessItem[],
  input: Pick<ReadinessInput, 'dropinEnabled'>
): GarageChecklist {
  const open = new Set(readiness.map((item) => item.key))
  const items: GarageChecklistItem[] = []
  for (const rule of CHECKLIST) {
    if (rule.applies && !rule.applies(input)) continue
    const done = !rule.from.some((key) => open.has(key))
    if (done && !rule.always) continue
    items.push({ key: rule.key, level: rule.level, done, counted: rule.counted })
  }
  const counted = items.filter((item) => item.counted)
  return {
    items,
    doneCount: counted.filter((item) => item.done).length,
    totalCount: counted.length,
  }
}
