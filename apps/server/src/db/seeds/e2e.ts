/**
 * Deterministic fixture data for the E2E suite.
 *
 * Unlike the development seed next door, this one pins every id (see
 * e2e-ids.ts) and inserts rather than upserts: it assumes a database that was
 * just dropped and migrated, and it is the only writer. `bun run e2e:reset`
 * runs the two together.
 *
 * Two rules shape the data:
 *
 *   1. Every concern gets its own customer. The suite runs specs in parallel
 *      against one database, so shared mutable rows would flake.
 *   2. Anything time-sensitive is computed from `now` at seed time, never
 *      hardcoded. The 2-hour cancellation cutoff is measured against the
 *      clock, so a fixed timestamp would decay into a different test overnight.
 */
import 'dotenv/config'
import { eq, sql } from 'drizzle-orm'
import { db } from '../index.js'
import {
  adminAuditLog,
  adminLogins,
  agreementAcceptances,
  agreementVersions,
  vendorCertifications,
  vendorTierStandings,
  analyticsEvents,
  bookingCharges,
  bookingIntentItems,
  bookingIntents,
  bookingRequests,
  bookingItems,
  bookingNotes,
  bookingReschedules,
  bookings,
  bypassReports,
  collectionItems,
  collectionLists,
  complaints,
  discountRedemptions,
  discounts,
  jobPhotos,
  notices,
  payments,
  receiptCounters,
  receiptNumbers,
  receiptNumberVoids,
  refundRecords,
  reviewReports,
  reviews,
  servicePackageItems,
  serviceImages,
  services,
  userAddresses,
  zones,
  zoneSignups,
  garageRecommendations,
  userMemberMapping,
  userVehicles,
  users,
  vendorClosures,
  vendorDocumentFiles,
  vendorDocuments,
  vendorPayoutAccounts,
  vendorPayoutItems,
  vendorPayouts,
  vendorPhotos,
  vendorServiceAreas,
  vendorWorkingHours,
  vendors,
  vendorOnboardingMarks,
  vehicleServiceReminders,
  leads,
  garageClosureRequests,
  accountExitRequests,
  gifts,
  rewardChallenges,
  couponBatches,
  couponCodes,
  couponRedemptions,
  rewardStamps,
  guaranteeClaims,
  shineJobScores,
  cities,
  pickupFeeChanges,
  garageCustomers,
  garageGroups,
  luxuryApplications,
} from '../schema.js'
import {
  CITIES,
  CUSTOMER_CITIES,
  BRANCH_GROUPS,
  PREIOS,
  BOOKING_INTENTS,
  BOOKINGS,
  CHARGES,
  CUSTOMERS,
  DATA_RESET,
  DISCOUNTS,
  FILLER_VENDOR_COUNT,
  DOORSTEP_JOB_PIN,
  HOME_PROMO_PIN,
  NOTICES,
  ORIGIN,
  OTP_LIMITED_CUSTOMER,
  PICKUP_HOME,
  PICKUP_PIN,
  PROPOSALS_PIN,
  REACH_PINS,
  REQ_HOME,
  REQ_PINS,
  FREE_WASH_AREAS,
  AREA_LAUNCH_PIN,
  AREA_WAITLIST,
  REFERRAL_RECOMMENDATION,
  REFERRAL_BOOKING,
  DOCUMENTS_PIN,
  RESPONSE_OTHER_PIN,
  SLOT_ALERTS_PIN,
  RESPONSE_PIN,
  REVIEWS,
  ROUND,
  SERVICES,
  STAFF,
  STATS,
  BEHAVIOUR,
  UNSET_RADIUS_COVERED,
  UNSET_RADIUS_OUTSIDE,
  UNSET_RADIUS_PIN,
  VEHICLES,
  ADDRESSES,
  VENDORS,
  fillerVendorId,
  SERVICE_REMINDERS,
  CONTACT_DOORSTEP,
  CONTACT_GARAGE,
  ADMIN_LOGINS,
  LEADS,
  DEMAND,
  TRUST_LOOK,
  TIERS,
  PRE_IOS,
  ADD_ONS,
  OWNER_DELETE,
  CALENDAR,
  INSPECTION_NO_FEE,
  CONDITION_CHECK,
  REPAIR_QUOTES,
  OFF_APP_FLAGS,
  SHINE,
  BRING,
  PICKUP_FEE,
  SERVICE_CATEGORIES,
  GARAGE_BACKUP,
  SERVICE_TEMPLATE_FIXTURES,
  LUXURY_FIXTURES,
  GOOGLE_RATINGS,
  PHOTO_ORDER,
  ENQUIRIES,
  CHANNELS,
  CHANNELS_UI,
  OWN_LINK,
} from './e2e-ids.js'
import { hashPassword } from '../../lib/passwords.js'
import { codeSuffix, couponCodeHash, couponKeys, deriveCouponCode } from '../../lib/coupons.js'
import { env } from '../../lib/env.js'

// ─── time helpers ───────────────────────────────────────────────────────────

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE

const now = new Date()

/**
 * Tomorrow at 10:00 IST.
 *
 * Specs pick the "Tmrw" chip rather than "Today" so a run at 21:50 behaves the
 * same as one at 09:00, and so every seeded booking sits comfortably outside
 * the 2-hour cancel/reschedule cutoff.
 */
function tomorrowAt(hour: number): Date {
  const d = new Date(now)
  d.setDate(d.getDate() + 1)
  // The API treats slots as IST (+05:30); building the date in UTC terms keeps
  // the seed independent of the seeding machine's timezone. IST is UTC+5:30,
  // so 10:00 IST is 04:30 UTC — hence hour-6 with 30 minutes, not hour-5.
  d.setUTCHours(hour - 6, 30, 0, 0)
  return d
}

/** Some days from now at an IST hour, built the way tomorrowAt is. */
function daysAheadAt(days: number, hour: number): Date {
  const d = new Date(now)
  d.setDate(d.getDate() + days)
  d.setUTCHours(hour - 6, 30, 0, 0)
  return d
}

/** Inside the 2-hour cutoff. The only way to reach the WINDOW_PASSED branches. */
const insideCutoff = () => new Date(now.getTime() + 1 * HOUR)

/** Already started: a pending job here can no longer be accepted. */
const anHourAgo = () => new Date(now.getTime() - 1 * HOUR)

/** Well past its start: an accepted job here can be marked as a no-show. */
const twoHoursAgo = () => new Date(now.getTime() - 2 * HOUR)

const daysAgo = (n: number) => new Date(now.getTime() - n * 24 * HOUR)
const hoursAgo = (n: number) => new Date(now.getTime() - n * HOUR)

/** An IST calendar date some days from now, as vendor_closures stores it. */
const istDate = (offsetDays: number) =>
  new Date(now.getTime() + offsetDays * 24 * HOUR).toLocaleDateString('en-CA', {
    timeZone: 'Asia/Kolkata',
  })

// ─── people ─────────────────────────────────────────────────────────────────

async function seedPeople() {
  await db.insert(users).values([
    ...Object.values(CUSTOMERS).map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      isCustomer: true,
      isVendorOwner: false,
      phoneVerified: true,
      status: 'active' as const,
    })),
    {
      id: OTP_LIMITED_CUSTOMER.id,
      name: OTP_LIMITED_CUSTOMER.name,
      phone: OTP_LIMITED_CUSTOMER.phone,
      isCustomer: true,
      isVendorOwner: false,
      phoneVerified: true,
      status: 'active' as const,
    },
    ...Object.values(STAFF).map((s) => ({
      id: s.id,
      name: s.name,
      phone: s.phone,
      isCustomer: false,
      isVendorOwner: true,
      phoneVerified: true,
      status: 'active' as const,
    })),
  ])

  // The booking customer carries all three vehicle types: the tiered service is
  // priced for hatchback and sedan but not SUV, which is what makes the
  // unpriced-CTA case reachable by switching cars rather than switching users.
  await db.insert(userVehicles).values([
    { id: VEHICLES.hatchback, userId: CUSTOMERS.book.id, make: 'Maruti', model: 'Swift',
      color: 'Red', licensePlate: 'TN01AA0001', vehicleType: 'hatchback', isDefault: true },
    { id: VEHICLES.suv, userId: CUSTOMERS.book.id, make: 'Tata', model: 'Harrier',
      color: 'White', licensePlate: 'TN01AA0002', vehicleType: 'suv', isDefault: false },
    { id: VEHICLES.sedan, userId: CUSTOMERS.book.id, make: 'Honda', model: 'City',
      color: 'Silver', licensePlate: 'TN01AA0003', vehicleType: 'sedan', isDefault: false },
    // Everyone else gets exactly one car, so checkout auto-selects it and those
    // specs don't have to care about the vehicle step at all. The id is pinned
    // because bookings.vehicle_id is NOT NULL and the fixture bookings below
    // have to name it.
    // Two cars, because deleting one is the point: VEHICLES.booked is named by
    // BOOKINGS.vehicleArchive and must survive as an archived row, while the
    // spare is on nothing and must be deleted outright.
    { id: VEHICLES.booked, userId: CUSTOMERS.vehicles.id, make: 'Skoda', model: 'Slavia',
      color: 'Grey', licensePlate: 'TN03CC0001', vehicleType: 'sedan', isDefault: true },
    { id: VEHICLES.spare, userId: CUSTOMERS.vehicles.id, make: 'Renault', model: 'Kwid',
      color: 'Green', licensePlate: 'TN03CC0002', vehicleType: 'hatchback', isDefault: false },
    ...[CUSTOMERS.cancel, CUSTOMERS.reschedule, CUSTOMERS.review, CUSTOMERS.payLater,
        CUSTOMERS.coupons, CUSTOMERS.browse, CUSTOMERS.journey,
        CUSTOMERS.vendorJob, CUSTOMERS.vendorReject, CUSTOMERS.vendorDoorstep,
        CUSTOMERS.vendorLate,
        CUSTOMERS.logout, CUSTOMERS.session, CUSTOMERS.doorstep,
        CUSTOMERS.journeyCancel, CUSTOMERS.journeyMove, CUSTOMERS.adminOps,
        CUSTOMERS.intents, CUSTOMERS.intentsStranger, CUSTOMERS.pilotStats,
        CUSTOMERS.capacityHolder, CUSTOMERS.scheduling,
        CUSTOMERS.raceFirst, CUSTOMERS.raceSecond, CUSTOMERS.payLaterFull,
        CUSTOMERS.billPayer, CUSTOMERS.billSmall, CUSTOMERS.billStranger,
        CUSTOMERS.jobRecords, CUSTOMERS.billWebhook, CUSTOMERS.refunds,
        CUSTOMERS.receipts, CUSTOMERS.receiptsStranger, CUSTOMERS.myBookings,
        CUSTOMERS.bookAgain, CUSTOMERS.dataReset, CUSTOMERS.dataResetUi,
        CUSTOMERS.binPaid, CUSTOMERS.binHard, CUSTOMERS.binTomb, CUSTOMERS.binBrowse,
        CUSTOMERS.complaints, CUSTOMERS.payouts, CUSTOMERS.adminRound].map((c, i) => ({
      id: c.vehicleId as string,
      userId: c.id, make: 'Hyundai', model: 'i20', color: 'Blue',
      licensePlate: `TN02BB${String(i).padStart(4, '0')}`,
      vehicleType: 'hatchback' as const, isDefault: true,
    })),
  ])

  // CUSTOMERS.profile deliberately has no vehicle and no address: the profile
  // spec adds them, and asserting "added" is only meaningful from empty.
  await db.insert(userAddresses).values([
    ...[CUSTOMERS.book, CUSTOMERS.cancel, CUSTOMERS.reschedule, CUSTOMERS.review,
     CUSTOMERS.payLater, CUSTOMERS.coupons, CUSTOMERS.browse,
     CUSTOMERS.journey, CUSTOMERS.vendorJob, CUSTOMERS.vendorReject,
     CUSTOMERS.logout, CUSTOMERS.session, CUSTOMERS.vehicles,
     CUSTOMERS.journeyCancel, CUSTOMERS.journeyMove, CUSTOMERS.bookAgain].map((c) => ({
      userId: c.id, label: 'Home', address: '14, Gandhi Nagar, Adyar',
      city: 'Chennai', lat: ORIGIN.lat, lng: ORIGIN.lng, isDefault: true,
    })),
    // The doorstep fixture's pair. The default one is pinned at ORIGIN, which
    // is MAIN's own location and so comfortably inside its 15 km radius. The
    // other has no coordinates at all — the state the booking page has to
    // notice and prompt for, since the server cannot run a coverage check
    // without them.
    { id: ADDRESSES.doorstepPinned, userId: CUSTOMERS.doorstep.id, label: 'Home',
      address: '14, Gandhi Nagar, Adyar', city: 'Chennai',
      lat: ORIGIN.lat, lng: ORIGIN.lng, geoSource: 'map_pin', isDefault: true },
    { id: ADDRESSES.doorstepUnpinned, userId: CUSTOMERS.doorstep.id, label: 'Office',
      address: '9, Mount Road, Guindy', city: 'Chennai',
      lat: null, lng: null, geoSource: 'unset', isDefault: false },
  ])
}

// ─── garages ────────────────────────────────────────────────────────────────

/** Open every day across the given window. */
const hoursFor = (vendorId: string, openTime: string, closeTime: string) =>
  Array.from({ length: 7 }, (_, dayOfWeek) => ({
    vendorId, dayOfWeek, openTime, closeTime, isClosed: false,
  }))

async function seedVendorRows() {
  await db.insert(vendors).values([
    {
      id: VENDORS.main.id, ownerId: STAFF.owner.id, businessName: VENDORS.main.name,
      phone: '9000001001', address: '1, Test Street, Adyar', city: 'Chennai', pincode: '600020',
      lat: ORIGIN.lat, lng: ORIGIN.lng, geoSource: 'map_pin', geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan', 'suv'],
      // Both modes on, so the Drop In / Doorstep toggle actually renders. A
      // vendor with one mode hides it entirely, which is its own test case.
      isVerified: true, doorstepEnabled: true, dropinEnabled: true,
      // Room to spare on purpose. Many specs book tomorrow's first free slot
      // here, and a dozen fixture bookings sit on tomorrow already: with a
      // realistic bay count, the third spec to pick 06:00 would find it full.
      // Capacity itself is tried on CAPACITY, which has one bay.
      slotIntervalMins: 30, status: 'active', bays: 50, jobsPerDay: null,
      doorstepRadiusKm: 15,
    },
    {
      id: VENDORS.second.id, ownerId: STAFF.owner.id, businessName: VENDORS.second.name,
      phone: '9000001005', address: '2, Second Street, T Nagar', city: 'Chennai', pincode: '600017',
      lat: ORIGIN.lat + 0.02, lng: ORIGIN.lng + 0.02, geoSource: 'map_pin', geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan'],
      isVerified: true, doorstepEnabled: false, dropinEnabled: true,
      slotIntervalMins: 30, status: 'active',
    },
    {
      id: VENDORS.narrow.id, ownerId: STAFF.narrowOwner.id, businessName: VENDORS.narrow.name,
      phone: '9000001004', address: '3, Short Day Road, Velachery', city: 'Chennai', pincode: '600042',
      lat: ORIGIN.lat - 0.03, lng: ORIGIN.lng - 0.01, geoSource: 'map_pin', geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan', 'suv'],
      isVerified: true, doorstepEnabled: false, dropinEnabled: true,
      slotIntervalMins: 30, status: 'active',
    },
    // The scheduling garages. Spread south-west, well past every filler, so
    // they never come between MAIN and the fillers in a distance sort.
    ...[
      { id: VENDORS.capacity.id, name: VENDORS.capacity.name, ownerId: STAFF.scheduleOwner.id,
        bays: 1 },
      { id: VENDORS.holiday.id, name: VENDORS.holiday.name, ownerId: STAFF.scheduleOwner.id },
      { id: VENDORS.paused.id, name: VENDORS.paused.name, ownerId: STAFF.scheduleOwner.id,
        bookingsPausedAt: daysAgo(1), bookingsPausedReason: 'Closed for renovation' },
      { id: VENDORS.timeOff.id, name: VENDORS.timeOff.name, ownerId: STAFF.scheduleOwner.id },
      { id: VENDORS.opsEdit.id, name: VENDORS.opsEdit.name, ownerId: STAFF.narrowOwner.id },
      { id: VENDORS.lastBay.id, name: VENDORS.lastBay.name, ownerId: STAFF.scheduleOwner.id,
        bays: 1 },
    ].map(({ name, ...garage }, i) => ({
      ...garage,
      businessName: name,
      phone: `900003${String(i).padStart(4, '0')}`,
      address: `${i + 1}, Schedule Street, Tambaram`, city: 'Chennai', pincode: '600045',
      lat: ORIGIN.lat - 0.25 - i * 0.01, lng: ORIGIN.lng - 0.15,
      geoSource: 'map_pin' as const, geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan', 'suv'],
      isVerified: true, doorstepEnabled: false, dropinEnabled: true,
      slotIntervalMins: 30, status: 'active' as const,
    })),
    // Inspection jobs and final bills. Further south-west than the
    // scheduling garages, for the same reason: it never comes between MAIN
    // and the fillers in a distance sort. A few bays, so its seeded jobs never
    // look like a full garage.
    {
      id: VENDORS.inspect.id, ownerId: STAFF.inspectOwner.id, businessName: VENDORS.inspect.name,
      phone: '9000003100', address: '1, Inspection Road, Chromepet', city: 'Chennai',
      pincode: '600044', lat: ORIGIN.lat - 0.35, lng: ORIGIN.lng - 0.15,
      geoSource: 'map_pin' as const, geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan', 'suv'],
      isVerified: true, doorstepEnabled: false, dropinEnabled: true,
      slotIntervalMins: 30, status: 'active' as const, bays: 5,
    },
    // Refunds and no-show money. Further south-west again, out of every
    // distance sort that matters, and booked by nobody but the seed.
    {
      id: VENDORS.refunds.id, ownerId: STAFF.refundsOwner.id, businessName: VENDORS.refunds.name,
      phone: '9000003200', address: '1, Refund Road, Pallavaram', city: 'Chennai',
      pincode: '600043', lat: ORIGIN.lat - 0.45, lng: ORIGIN.lng - 0.15,
      geoSource: 'map_pin' as const, geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan', 'suv'],
      isVerified: true, doorstepEnabled: false, dropinEnabled: true,
      slotIntervalMins: 30, status: 'active' as const, bays: 5,
    },
    // Volume for listing, sorting and infinite scroll. Spread north-east so
    // distance ordering from ORIGIN is strictly increasing and therefore
    // assertable.
    ...Array.from({ length: FILLER_VENDOR_COUNT }, (_, i) => ({
      id: fillerVendorId(i), ownerId: STAFF.narrowOwner.id,
      businessName: `Filler Garage ${String(i + 1).padStart(2, '0')}`,
      phone: `900002${String(i).padStart(4, '0')}`,
      address: `${i + 1}, Filler Lane`, city: 'Chennai', pincode: '600001',
      lat: ORIGIN.lat + 0.05 + i * 0.01, lng: ORIGIN.lng + 0.05 + i * 0.01,
      geoSource: 'map_pin' as const, geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan'],
      isVerified: true, doorstepEnabled: false, dropinEnabled: true,
      slotIntervalMins: 30, status: 'active' as const,
    })),
  ])

  await db.insert(vendorWorkingHours).values([
    // 06:00–22:00 is wide on purpose: it guarantees tomorrow has capacity for
    // even the longest cart, whatever time the suite happens to run.
    ...hoursFor(VENDORS.main.id, '06:00:00', '22:00:00'),
    ...hoursFor(VENDORS.second.id, '09:00:00', '18:00:00'),
    // 09:00–11:00 is a two-hour day. One 90-minute service fits; two do not.
    ...hoursFor(VENDORS.narrow.id, '09:00:00', '11:00:00'),
    ...Array.from({ length: FILLER_VENDOR_COUNT }, (_, i) =>
      hoursFor(fillerVendorId(i), '09:00:00', '18:00:00')).flat(),
    // As wide as MAIN's, so tomorrow at 10:00 is a real slot whenever the
    // suite runs.
    ...[VENDORS.capacity, VENDORS.holiday, VENDORS.paused, VENDORS.timeOff, VENDORS.lastBay,
        VENDORS.inspect, VENDORS.refunds]
      .flatMap((v) => hoursFor(v.id, '06:00:00', '22:00:00')),
    // Saturday ends at 13:00; the admin spec checks a save leaves it there.
    ...hoursFor(VENDORS.opsEdit.id, '09:00:00', '18:00:00').map((day) =>
      day.dayOfWeek === 6 ? { ...day, closeTime: '13:00:00' } : day),
  ])

  // Tomorrow is a holiday at HOLIDAY, so a day its weekly hours call open
  // offers nothing and refuses checkout.
  await db.insert(vendorClosures).values({
    vendorId: VENDORS.holiday.id, date: istDate(1), reason: 'Family function',
  })

  await db.insert(vendorServiceAreas).values([
    { vendorId: VENDORS.main.id, areaName: 'Adyar', pincode: '600020' },
    { vendorId: VENDORS.main.id, areaName: 'Besant Nagar', pincode: '600090' },
    { vendorId: VENDORS.second.id, areaName: 'T Nagar', pincode: '600017' },
  ])

  // The garage page has a Photos tab; without rows it renders an empty state
  // and the tab test proves nothing.
  await db.insert(vendorPhotos).values([
    { vendorId: VENDORS.main.id, url: 'https://placehold.co/600x400/png?text=Bay+1', sortOrder: 0 },
    { vendorId: VENDORS.main.id, url: 'https://placehold.co/600x400/png?text=Bay+2', sortOrder: 1 },
  ])
}

async function seedServiceRows() {
  await db.insert(services).values([
    { id: SERVICES.wash.id, vendorId: VENDORS.main.id, name: SERVICES.wash.name,
      description: 'A quick exterior wash.', category: 'car_wash', pricingType: 'flat',
      price: SERVICES.wash.price, durationMins: SERVICES.wash.durationMins, isActive: true },

    // priceSuv left null: an SUV owner sees this line as unpriced and the CTA
    // switches to "Remove the unpriced service".
    { id: SERVICES.tiered.id, vendorId: VENDORS.main.id, name: SERVICES.tiered.name,
      description: 'Priced by vehicle size.', category: 'detailing', pricingType: 'per_vehicle',
      price: SERVICES.tiered.priceHatchback,
      priceHatchback: SERVICES.tiered.priceHatchback,
      priceSedan: SERVICES.tiered.priceSedan,
      priceSuv: SERVICES.tiered.priceSuv,
      durationMins: SERVICES.tiered.durationMins, isActive: true },

    { id: SERVICES.detail.id, vendorId: VENDORS.main.id, name: SERVICES.detail.name,
      description: 'The long one.', category: 'detailing', pricingType: 'flat',
      price: SERVICES.detail.price, durationMins: SERVICES.detail.durationMins, isActive: true },

    // Quoted after inspection, so payableAmount is null and the CTA reads
    // "Confirm booking" instead of "Pay Now".
    { id: SERVICES.inspect.id, vendorId: VENDORS.main.id, name: SERVICES.inspect.name,
      description: 'Priced after we look at it.', category: 'scratch_removal',
      pricingType: 'on_inspection', price: SERVICES.inspect.price,
      durationMins: SERVICES.inspect.durationMins, isActive: true },

    { id: SERVICES.packageDeal.id, vendorId: VENDORS.main.id, name: SERVICES.packageDeal.name,
      description: 'Wash plus full detail.', category: 'package', pricingType: 'flat',
      price: SERVICES.packageDeal.price, durationMins: SERVICES.packageDeal.durationMins,
      isActive: true },

    { id: SERVICES.inactive.id, vendorId: VENDORS.main.id, name: SERVICES.inactive.name,
      description: 'Withdrawn from sale.', category: 'coating', pricingType: 'flat',
      price: SERVICES.inactive.price, durationMins: SERVICES.inactive.durationMins,
      isActive: false },

    { id: SERVICES.secondOnly.id, vendorId: VENDORS.second.id, name: SERVICES.secondOnly.name,
      category: 'car_wash', pricingType: 'flat', price: SERVICES.secondOnly.price,
      durationMins: SERVICES.secondOnly.durationMins, isActive: true },

    { id: SERVICES.narrowA.id, vendorId: VENDORS.narrow.id, name: SERVICES.narrowA.name,
      category: 'car_wash', pricingType: 'flat', price: SERVICES.narrowA.price,
      durationMins: SERVICES.narrowA.durationMins, isActive: true },
    { id: SERVICES.narrowB.id, vendorId: VENDORS.narrow.id, name: SERVICES.narrowB.name,
      category: 'detailing', pricingType: 'flat', price: SERVICES.narrowB.price,
      durationMins: SERVICES.narrowB.durationMins, isActive: true },

    ...[
      { service: SERVICES.capacityWash, vendorId: VENDORS.capacity.id },
      { service: SERVICES.holidayWash, vendorId: VENDORS.holiday.id },
      { service: SERVICES.pausedWash, vendorId: VENDORS.paused.id },
      { service: SERVICES.timeOffWash, vendorId: VENDORS.timeOff.id },
      { service: SERVICES.lastBayWash, vendorId: VENDORS.lastBay.id },
    ].map(({ service, vendorId }) => ({
      id: service.id, vendorId, name: service.name, category: 'car_wash' as const,
      pricingType: 'flat' as const, price: service.price,
      durationMins: service.durationMins, isActive: true,
    })),

    // Priced on inspection: the ₹299 is the fee, and the work is billed
    // after. Every booking on it can get a final bill.
    { id: SERVICES.inspectFee.id, vendorId: VENDORS.inspect.id, name: SERVICES.inspectFee.name,
      description: 'We look at the dent and quote the repair.', category: 'scratch_removal',
      pricingType: 'on_inspection', price: SERVICES.inspectFee.price,
      durationMins: SERVICES.inspectFee.durationMins, isActive: true },

    { id: SERVICES.refundsWash.id, vendorId: VENDORS.refunds.id, name: SERVICES.refundsWash.name,
      category: 'car_wash', pricingType: 'flat', price: SERVICES.refundsWash.price,
      durationMins: SERVICES.refundsWash.durationMins, isActive: true },

    // One service per filler garage, so they are bookable and not just names.
    ...Array.from({ length: FILLER_VENDOR_COUNT }, (_, i) => ({
      vendorId: fillerVendorId(i), name: 'Standard Wash', category: 'car_wash' as const,
      pricingType: 'flat' as const, price: `${399 + i * 50}.00`, durationMins: 30, isActive: true,
    })),
  ])

  await db.insert(servicePackageItems).values([
    { packageId: SERVICES.packageDeal.id, serviceId: SERVICES.wash.id, sortOrder: 0 },
    { packageId: SERVICES.packageDeal.id, serviceId: SERVICES.detail.id, sortOrder: 1 },
  ])
}

// ─── membership ─────────────────────────────────────────────────────────────

async function seedMembership() {
  await db.insert(userMemberMapping).values([
    { vendorId: VENDORS.main.id, userId: STAFF.owner.id, role: 'vendor_admin', status: 'active' },
    { vendorId: VENDORS.second.id, userId: STAFF.owner.id, role: 'vendor_admin', status: 'active' },
    { vendorId: VENDORS.narrow.id, userId: STAFF.narrowOwner.id, role: 'vendor_admin', status: 'active' },
    // An operator on MAIN only. The nav must hide earnings/services/settings
    // for this role, and direct navigation must be refused.
    { vendorId: VENDORS.main.id, userId: STAFF.operator.id, role: 'vendor_operator', status: 'active' },
    ...[VENDORS.capacity, VENDORS.holiday, VENDORS.paused, VENDORS.timeOff, VENDORS.lastBay].map((v) => ({
      vendorId: v.id, userId: STAFF.scheduleOwner.id, role: 'vendor_admin' as const,
      status: 'active' as const,
    })),
    { vendorId: VENDORS.opsEdit.id, userId: STAFF.narrowOwner.id, role: 'vendor_admin', status: 'active' },
    { vendorId: VENDORS.inspect.id, userId: STAFF.inspectOwner.id, role: 'vendor_admin', status: 'active' },
    { vendorId: VENDORS.refunds.id, userId: STAFF.refundsOwner.id, role: 'vendor_admin', status: 'active' },
    // Platform scope: the CHECK constraint requires vendorId to be null here.
    { vendorId: null, userId: STAFF.superAdmin.id, role: 'super_admin', status: 'active' },
  ])
}

// ─── discounts ──────────────────────────────────────────────────────────────

async function seedDiscountRows() {
  const yearAhead = new Date(now.getTime() + 365 * 24 * HOUR)

  await db.insert(discounts).values([
    { id: DISCOUNTS.percentCapped.id, code: DISCOUNTS.percentCapped.code,
      description: '20% off, capped at ₹200', discountType: 'percentage',
      percentOff: DISCOUNTS.percentCapped.percentOff,
      maxDiscountAmount: DISCOUNTS.percentCapped.maxDiscountAmount,
      fundedBy: 'platform', startsAt: daysAgo(1), endsAt: yearAhead, isActive: true },

    { id: DISCOUNTS.fixedMinOrder.id, code: DISCOUNTS.fixedMinOrder.code,
      description: '₹100 off orders above ₹1000', discountType: 'fixed',
      amountOff: DISCOUNTS.fixedMinOrder.amountOff,
      minOrderAmount: DISCOUNTS.fixedMinOrder.minOrderAmount,
      fundedBy: 'platform', startsAt: daysAgo(1), endsAt: yearAhead, isActive: true },

    { id: DISCOUNTS.expired.id, code: DISCOUNTS.expired.code, description: 'Lapsed last week',
      discountType: 'percentage', percentOff: '10.00', fundedBy: 'platform',
      startsAt: daysAgo(30), endsAt: daysAgo(7), isActive: true },

    // Scoped to SECOND, so applying it at MAIN must be refused.
    { id: DISCOUNTS.otherVendor.id, code: DISCOUNTS.otherVendor.code,
      description: 'Second garage only', discountType: 'percentage', percentOff: '15.00',
      vendorId: VENDORS.second.id, fundedBy: 'vendor',
      startsAt: daysAgo(1), endsAt: yearAhead, isActive: true },

    { id: DISCOUNTS.exhaustedTotal.id, code: DISCOUNTS.exhaustedTotal.code,
      description: 'Single global use, already spent', discountType: 'percentage',
      percentOff: '10.00', totalUsageLimit: 1, fundedBy: 'platform',
      startsAt: daysAgo(1), endsAt: yearAhead, isActive: true },

    { id: DISCOUNTS.exhaustedPerUser.id, code: DISCOUNTS.exhaustedPerUser.code,
      description: 'One per customer, already used by the coupon customer',
      discountType: 'percentage', percentOff: '10.00', perUserLimit: 1,
      fundedBy: 'platform', startsAt: daysAgo(1), endsAt: yearAhead, isActive: true },

    { id: DISCOUNTS.vendorFunded.id, code: DISCOUNTS.vendorFunded.code,
      description: 'Funded by the garage, not the platform', discountType: 'percentage',
      percentOff: DISCOUNTS.vendorFunded.percentOff, fundedBy: 'vendor',
      startsAt: daysAgo(1), endsAt: yearAhead, isActive: true },

    { id: DISCOUNTS.toDeactivate.id, code: DISCOUNTS.toDeactivate.code,
      description: 'Active until the admin spec switches it off',
      discountType: 'percentage', percentOff: '5.00', fundedBy: 'platform',
      startsAt: daysAgo(1), endsAt: yearAhead, isActive: true },
  ])
}

// ─── bookings ───────────────────────────────────────────────────────────────

type BookingSpec = {
  id: string
  userId: string
  vendorId?: string
  /** Required: bookings.vehicle_id is NOT NULL. */
  vehicleId: string
  scheduledAt: Date
  /** 'rescheduled' is the old way a move retired a booking; a fixture keeps it. */
  status: 'pending' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled' | 'rescheduled'
  items: Array<{ id: string; name: string; amount: string; durationMins: number; isAddon?: boolean }>
  discount?: { id: string; code: string; amount: string; fundedBy: 'platform' | 'vendor' }
  /**
   * `paidAt` defaults to a day ago for a paid (or since refunded) one. A
   * refunded one carries the refund as ops records it: the running total on
   * the payment and a refund_records row (see 0029).
   */
  payment?: {
    status: 'pending' | 'paid' | 'refunded'
    txnId?: string
    paidAt?: Date
    refund?: { ref: string; at: Date }
    /** The Razorpay mode (0032); left null, as on a payment from before it. */
    gatewayMode?: 'live' | 'test' | 'fake'
  }
  /** Marked "Test" by ops (0032), at this time. */
  markedTestAt?: Date
  rescheduleCount?: number
  /** Defaults to now. Set it back to make a booking that has been waiting. */
  createdAt?: Date
  /** Defaults to an at-garage job. A doorstep one carries where to go. */
  doorstep?: { address: string; lat: number; lng: number }
  /** When the garage accepted and started it, for a job already under way. */
  acceptedAt?: Date
  startedAt?: Date
  /** When it was finished. Left null, as on a job from before 0028, unless set. */
  completedAt?: Date
  /**
   * How a cancelled booking ended, as the app's own writes leave it: who
   * cancelled, whose call an admin one was, and a no-show. The database
   * holds a no-show or an on-behalf-of to an admin cancellation (0026).
   */
  cancellation?: {
    by: 'user' | 'vendor' | 'admin'
    onBehalfOf?: 'customer' | 'garage' | 'detlio'
    noShow?: 'customer' | 'garage'
    reason?: string
    at: Date
  }
  /** Written by a reschedule: the booking this one was moved from. */
  rescheduledFromId?: string
  /** The garage's deadline to accept (0042). Null unless set, as on every booking from before it. */
  respondBy?: Date
}

/**
 * Writes a booking plus its line items, and optionally its payment row.
 *
 * A paid payment is written directly, as a row written by hand would be, and
 * gets no receipt number: nothing reads one until a receipt is opened, and
 * the receipt read issues the missing number then (its safety net), which is
 * the path receipts.spec exercises. Issuing them here instead would number
 * forty-odd bookings no spec looks at, and leave the safety net untested.
 *
 * `amount` is derived the way the API derives it — subtotal minus discount —
 * rather than being stated separately, so a fixture can never disagree with
 * the invariant the specs assert.
 */
async function insertBooking(spec: BookingSpec) {
  const subtotal = spec.items.reduce((sum, i) => sum + Number(i.amount), 0)
  const discountAmount = Number(spec.discount?.amount ?? 0)
  const durationMins = spec.items.reduce((sum, i) => sum + i.durationMins, 0)

  await db.insert(bookings).values({
    id: spec.id,
    userId: spec.userId,
    vendorId: spec.vendorId ?? VENDORS.main.id,
    vehicleId: spec.vehicleId,
    bookingType: spec.doorstep ? 'doorstep' : 'dropin',
    address: spec.doorstep?.address ?? null,
    lat: spec.doorstep?.lat ?? null,
    lng: spec.doorstep?.lng ?? null,
    scheduledAt: spec.scheduledAt,
    durationMins,
    status: spec.status,
    subtotalAmount: subtotal.toFixed(2),
    discountAmount: discountAmount.toFixed(2),
    amount: (subtotal - discountAmount).toFixed(2),
    discountId: spec.discount?.id ?? null,
    discountCode: spec.discount?.code ?? null,
    discountFundedBy: spec.discount?.fundedBy ?? null,
    paymentMethod: 'online',
    rescheduleCount: spec.rescheduleCount ?? 0,
    ...(spec.createdAt && { createdAt: spec.createdAt }),
    acceptedAt: spec.acceptedAt ?? null,
    startedAt: spec.startedAt ?? null,
    completedAt: spec.completedAt ?? null,
    ...(spec.cancellation && {
      cancelledBy: spec.cancellation.by,
      cancelledOnBehalfOf: spec.cancellation.onBehalfOf ?? null,
      cancellationReason: spec.cancellation.reason ?? null,
      cancelledAt: spec.cancellation.at,
      noShow: spec.cancellation.noShow ?? null,
      noShowMarkedAt: spec.cancellation.noShow ? spec.cancellation.at : null,
    }),
    ...(spec.rescheduledFromId && {
      rescheduledFromId: spec.rescheduledFromId,
      originalBookingId: spec.rescheduledFromId,
    }),
    ...(spec.markedTestAt && { markedTestAt: spec.markedTestAt, markedTestBy: 'E2E seed' }),
    ...(spec.respondBy && { respondBy: spec.respondBy }),
  })

  await db.insert(bookingItems).values(
    spec.items.map((item, sortOrder) => ({
      bookingId: spec.id,
      serviceId: item.id,
      name: item.name,
      amount: item.amount,
      durationMins: item.durationMins,
      sortOrder,
      isAddon: item.isAddon ?? false,
      // As a real booking keeps it (0080): the service's category when booked.
      category: sql<typeof services.$inferSelect.category>`(select ${services.category} from ${services} where ${services.id} = ${item.id})`,
    }))
  )

  if (spec.payment) {
    const paidAmount = (subtotal - discountAmount).toFixed(2)
    const refund = spec.payment.refund
    await db.insert(payments).values({
      bookingId: spec.id,
      gateway: 'razorpay',
      gatewayTxnId: spec.payment.txnId ?? null,
      gatewayMode: spec.payment.gatewayMode ?? null,
      amount: paidAmount,
      currency: 'INR',
      status: spec.payment.status,
      paidAt: spec.payment.status === 'pending' ? null : (spec.payment.paidAt ?? daysAgo(1)),
      // Only a full refund is seeded: it is what moves a payment to 'refunded'.
      ...(refund && {
        refundedAmount: paidAmount,
        refundRef: refund.ref,
        refundedAt: refund.at,
        refundedBy: 'E2E seed',
      }),
    })
    if (refund) {
      await db.insert(refundRecords).values({
        kind: 'booking',
        targetId: spec.id,
        bookingId: spec.id,
        amount: paidAmount,
        refundedBefore: '0.00',
        refundRef: refund.ref,
        recordedBy: 'E2E seed',
        recordedAt: refund.at,
      })
    }
  }

  if (spec.discount) {
    await db.insert(discountRedemptions).values({
      discountId: spec.discount.id,
      bookingId: spec.id,
      userId: spec.userId,
      code: spec.discount.code,
      discountAmount: discountAmount.toFixed(2),
    })
  }
}

const washItem = {
  id: SERVICES.wash.id, name: SERVICES.wash.name,
  amount: SERVICES.wash.price, durationMins: SERVICES.wash.durationMins,
}
const detailItem = {
  id: SERVICES.detail.id, name: SERVICES.detail.name,
  amount: SERVICES.detail.price, durationMins: SERVICES.detail.durationMins,
}
/** Sold before the garage withdrew it (isActive false): history only. */
const retiredItem = {
  id: SERVICES.inactive.id, name: SERVICES.inactive.name,
  amount: SERVICES.inactive.price, durationMins: SERVICES.inactive.durationMins,
}

async function seedBookingRows() {
  await insertBooking({ id: BOOKINGS.cancellable, userId: CUSTOMERS.cancel.id, vehicleId: CUSTOMERS.cancel.vehicleId,
    scheduledAt: tomorrowAt(10), status: 'confirmed', items: [washItem],
    payment: { status: 'paid', txnId: 'pay_seed_cancellable' } })

  // Exists only so VEHICLES.booked is referenced. Completed rather than
  // upcoming, so the garage spec cannot delete it by cancelling first — the
  // car has to be removable while real history still names it.
  await insertBooking({ id: BOOKINGS.vehicleArchive, userId: CUSTOMERS.vehicles.id,
    vehicleId: VEHICLES.booked, scheduledAt: daysAgo(3), status: 'completed',
    items: [washItem], payment: { status: 'paid', txnId: 'pay_seed_vehicle_archive' } })

  await insertBooking({ id: BOOKINGS.cancellableNoReason, userId: CUSTOMERS.cancel.id,
    vehicleId: CUSTOMERS.cancel.vehicleId, scheduledAt: tomorrowAt(18), status: 'confirmed',
    items: [washItem], payment: { status: 'paid', txnId: 'pay_seed_cancel_noreason' } })

  // now + 1h: inside the 2-hour cutoff. Cancelling must be refused with
  // CANCELLATION_WINDOW_PASSED. Unreachable through the UI — the slot picker
  // never offers a time this close — so it has to be written directly.
  await insertBooking({ id: BOOKINGS.cancelTooLate, userId: CUSTOMERS.cancel.id, vehicleId: CUSTOMERS.cancel.vehicleId,
    scheduledAt: insideCutoff(), status: 'confirmed', items: [washItem],
    payment: { status: 'paid', txnId: 'pay_seed_toolate' } })

  await insertBooking({ id: BOOKINGS.cancelWrongStatus, userId: CUSTOMERS.cancel.id, vehicleId: CUSTOMERS.cancel.vehicleId,
    scheduledAt: tomorrowAt(12), status: 'in_progress', items: [washItem],
    payment: { status: 'paid', txnId: 'pay_seed_inprogress' } })

  // Paid AND discounted: rescheduling must carry both across to the new
  // booking, without writing a second redemption row.
  await insertBooking({ id: BOOKINGS.reschedulable, userId: CUSTOMERS.reschedule.id, vehicleId: CUSTOMERS.reschedule.vehicleId,
    scheduledAt: tomorrowAt(11), status: 'confirmed', items: [washItem, detailItem],
    discount: { id: DISCOUNTS.percentCapped.id, code: DISCOUNTS.percentCapped.code,
      amount: '200.00', fundedBy: 'platform' },
    // Test mode and marked Test, so the spec can see a move carry both.
    markedTestAt: daysAgo(1),
    payment: { status: 'paid', txnId: 'pay_seed_reschedulable', gatewayMode: 'test' } })

  await insertBooking({ id: BOOKINGS.rescheduleExhausted, userId: CUSTOMERS.reschedule.id, vehicleId: CUSTOMERS.reschedule.vehicleId,
    scheduledAt: tomorrowAt(13), status: 'confirmed', items: [washItem],
    payment: { status: 'paid', txnId: 'pay_seed_exhausted' }, rescheduleCount: 2 })

  await insertBooking({ id: BOOKINGS.rescheduleTooLate, userId: CUSTOMERS.reschedule.id, vehicleId: CUSTOMERS.reschedule.vehicleId,
    scheduledAt: insideCutoff(), status: 'confirmed', items: [washItem],
    payment: { status: 'paid', txnId: 'pay_seed_rs_toolate' } })

  await insertBooking({ id: BOOKINGS.reviewable, userId: CUSTOMERS.review.id, vehicleId: CUSTOMERS.review.vehicleId,
    scheduledAt: daysAgo(2), status: 'completed', items: [washItem],
    payment: { status: 'paid', txnId: 'pay_seed_reviewable' } })

  await insertBooking({ id: BOOKINGS.alreadyReviewed, userId: CUSTOMERS.review.id, vehicleId: CUSTOMERS.review.vehicleId,
    scheduledAt: daysAgo(5), status: 'completed', items: [detailItem],
    payment: { status: 'paid', txnId: 'pay_seed_reviewed' } })

  // Pending with an unpaid payment row: the legacy createPaymentOrder path on
  // /bookings/[id], which is a different code path from checkout's intent flow.
  await insertBooking({ id: BOOKINGS.unpaid, userId: CUSTOMERS.payLater.id, vehicleId: CUSTOMERS.payLater.vehicleId,
    scheduledAt: tomorrowAt(15), status: 'pending', items: [washItem],
    payment: { status: 'pending' } })

  await insertBooking({ id: BOOKINGS.vendorIncoming, userId: CUSTOMERS.vendorJob.id,
    vehicleId: CUSTOMERS.vendorJob.vehicleId, scheduledAt: tomorrowAt(16), status: 'pending',
    items: [washItem], payment: { status: 'paid', txnId: 'pay_seed_incoming' } })

  await insertBooking({ id: BOOKINGS.vendorRejectable, userId: CUSTOMERS.vendorReject.id,
    vehicleId: CUSTOMERS.vendorReject.vehicleId, scheduledAt: tomorrowAt(17), status: 'pending',
    items: [washItem], payment: { status: 'paid', txnId: 'pay_seed_rejectable' } })

  // Pending, so the 2-hour cutoff does not apply: only an accepted booking is
  // held to it.
  await insertBooking({ id: BOOKINGS.cancelPendingSoon, userId: CUSTOMERS.cancel.id,
    vehicleId: CUSTOMERS.cancel.vehicleId, scheduledAt: insideCutoff(), status: 'pending',
    items: [washItem], payment: { status: 'paid', txnId: 'pay_seed_pending_soon' } })

  await insertBooking({ id: BOOKINGS.reschedulePendingSoon, userId: CUSTOMERS.reschedule.id,
    vehicleId: CUSTOMERS.reschedule.vehicleId, scheduledAt: insideCutoff(), status: 'pending',
    items: [washItem], payment: { status: 'paid', txnId: 'pay_seed_move_soon' } })

  await insertBooking({ id: BOOKINGS.vendorStarted, userId: CUSTOMERS.vendorLate.id,
    vehicleId: CUSTOMERS.vendorLate.vehicleId, scheduledAt: anHourAgo(), status: 'pending',
    items: [washItem], payment: { status: 'paid', txnId: 'pay_seed_started' } })

  await insertBooking({ id: BOOKINGS.vendorDoorstep, userId: CUSTOMERS.vendorDoorstep.id,
    vehicleId: CUSTOMERS.vendorDoorstep.vehicleId, scheduledAt: tomorrowAt(18), status: 'pending',
    items: [washItem], payment: { status: 'paid', txnId: 'pay_seed_doorstep_job' },
    doorstep: { address: '7, Lake View Road, Adyar', ...DOORSTEP_JOB_PIN } })

  // Lives on SECOND. While MAIN is the active tenant this must never be
  // visible — that is the whole point of the tenancy spec.
  await insertBooking({ id: BOOKINGS.secondTenant, userId: CUSTOMERS.book.id, vehicleId: VEHICLES.hatchback,
    vendorId: VENDORS.second.id, scheduledAt: tomorrowAt(14), status: 'confirmed',
    items: [{ id: SERVICES.secondOnly.id, name: SERVICES.secondOnly.name,
      amount: SERVICES.secondOnly.price, durationMins: SERVICES.secondOnly.durationMins }],
    payment: { status: 'paid', txnId: 'pay_seed_second' } })

  // The one job in CAPACITY's only bay tomorrow: 10:00–10:30. Paid, because
  // only paid bookings hold capacity — the same ones the garage can see.
  await insertBooking({ id: BOOKINGS.capacityHeld, userId: CUSTOMERS.capacityHolder.id,
    vehicleId: CUSTOMERS.capacityHolder.vehicleId, vendorId: VENDORS.capacity.id,
    scheduledAt: tomorrowAt(10), status: 'confirmed',
    items: [{ id: SERVICES.capacityWash.id, name: SERVICES.capacityWash.name,
      amount: SERVICES.capacityWash.price, durationMins: SERVICES.capacityWash.durationMins }],
    payment: { status: 'paid', txnId: 'pay_seed_capacity_held' } })

  // Booked the old way, unpaid, at the time capacityHeld fills. Holds nothing
  // while unpaid — which is why paying for it has to be checked.
  await insertBooking({ id: BOOKINGS.payLaterFull, userId: CUSTOMERS.payLaterFull.id,
    vehicleId: CUSTOMERS.payLaterFull.vehicleId, vendorId: VENDORS.capacity.id,
    scheduledAt: tomorrowAt(10), status: 'pending',
    items: [{ id: SERVICES.capacityWash.id, name: SERVICES.capacityWash.name,
      amount: SERVICES.capacityWash.price, durationMins: SERVICES.capacityWash.durationMins }],
    payment: { status: 'pending' } })

  // Admin booking ops. One customer for the lot, since one spec file drives
  // them all in order; each booking has a reference of its own so the search
  // spec can find exactly one.
  const opsCustomer = { userId: CUSTOMERS.adminOps.id, vehicleId: CUSTOMERS.adminOps.vehicleId }
  // Paid a day before it was booked, as insertBooking dates every payment:
  // the wait is counted from the later of the two, so from the booking here.
  await insertBooking({ id: BOOKINGS.adminOpsWaiting, ...opsCustomer, scheduledAt: tomorrowAt(9),
    status: 'pending', items: [washItem], createdAt: new Date(now.getTime() - 45 * MINUTE),
    payment: { status: 'paid', txnId: 'pay_seed_ops_waiting' } })
  await insertBooking({ id: BOOKINGS.adminOpsNotes, ...opsCustomer, scheduledAt: tomorrowAt(11),
    status: 'confirmed', items: [washItem], payment: { status: 'paid', txnId: 'pay_seed_ops_notes' } })
  await insertBooking({ id: BOOKINGS.adminOpsCancel, ...opsCustomer, scheduledAt: tomorrowAt(12),
    status: 'confirmed', items: [washItem], payment: { status: 'paid', txnId: 'pay_seed_ops_cancel' } })
  await insertBooking({ id: BOOKINGS.adminOpsNoShow, ...opsCustomer, scheduledAt: twoHoursAgo(),
    status: 'confirmed', items: [washItem], payment: { status: 'paid', txnId: 'pay_seed_ops_noshow' } })
  await insertBooking({ id: BOOKINGS.adminOpsTooEarly, ...opsCustomer, scheduledAt: tomorrowAt(13),
    status: 'confirmed', items: [washItem], payment: { status: 'paid', txnId: 'pay_seed_ops_early' } })

  // The job-records journey's four jobs at INSPECT, each paid ₹299 for the
  // inspection. Three are under way, so the garage can bill them now; the
  // fourth is waiting to be accepted, so its every step is the portal's.
  const inspectItem = {
    id: SERVICES.inspectFee.id, name: SERVICES.inspectFee.name,
    amount: SERVICES.inspectFee.price, durationMins: SERVICES.inspectFee.durationMins,
  }
  const underWay = {
    vendorId: VENDORS.inspect.id, scheduledAt: anHourAgo(), status: 'in_progress' as const,
    items: [inspectItem], acceptedAt: twoHoursAgo(), startedAt: anHourAgo(),
  }
  await insertBooking({ id: BOOKINGS.billDue, userId: CUSTOMERS.billPayer.id,
    vehicleId: CUSTOMERS.billPayer.vehicleId, ...underWay,
    payment: { status: 'paid', txnId: 'pay_seed_bill_due' } })
  await insertBooking({ id: BOOKINGS.billNone, userId: CUSTOMERS.billSmall.id,
    vehicleId: CUSTOMERS.billSmall.vehicleId, ...underWay,
    payment: { status: 'paid', txnId: 'pay_seed_bill_none' } })
  await insertBooking({ id: BOOKINGS.billWebhook, userId: CUSTOMERS.billWebhook.id,
    vehicleId: CUSTOMERS.billWebhook.vehicleId, ...underWay,
    payment: { status: 'paid', txnId: 'pay_seed_bill_webhook' } })
  await insertBooking({ id: BOOKINGS.jobRecords, userId: CUSTOMERS.jobRecords.id,
    vehicleId: CUSTOMERS.jobRecords.vehicleId, vendorId: VENDORS.inspect.id,
    scheduledAt: tomorrowAt(11), status: 'pending', items: [inspectItem],
    payment: { status: 'paid', txnId: 'pay_seed_job_records' } })

  // The refunds journey's bookings at REFUNDS, each a paid ₹499 wash for
  // CUSTOMERS.refunds. Cancelled the way the app itself cancels them, so the
  // refunds list has to tell them apart by the same rules it uses in
  // production.
  const refundsCustomer = {
    userId: CUSTOMERS.refunds.id, vehicleId: CUSTOMERS.refunds.vehicleId, vendorId: VENDORS.refunds.id,
    items: [{ id: SERVICES.refundsWash.id, name: SERVICES.refundsWash.name,
      amount: SERVICES.refundsWash.price, durationMins: SERVICES.refundsWash.durationMins }],
  }
  const detlioCancel = (at: Date) => ({
    by: 'admin' as const, onBehalfOf: 'detlio' as const,
    reason: 'Garage closed for the day', at,
  })
  // Paid four days ago and cancelled three days ago: owed, and late enough
  // for the amber age on the Refunds page.
  await insertBooking({ id: BOOKINGS.refundDetlio, ...refundsCustomer, scheduledAt: daysAgo(2),
    status: 'cancelled', cancellation: detlioCancel(daysAgo(3)),
    payment: { status: 'paid', txnId: 'pay_seed_refund_detlio', paidAt: daysAgo(4) } })
  await insertBooking({ id: BOOKINGS.refundDetlioStays, ...refundsCustomer, scheduledAt: tomorrowAt(11),
    status: 'cancelled', cancellation: detlioCancel(anHourAgo()),
    payment: { status: 'paid', txnId: 'pay_seed_refund_stays', paidAt: daysAgo(1) } })
  // Accepted and then not turned up for, by each side. Ops marks a no-show
  // as an admin cancellation on Detlio's own account.
  await insertBooking({ id: BOOKINGS.refundCustomerNoShow, ...refundsCustomer, scheduledAt: twoHoursAgo(),
    status: 'cancelled', acceptedAt: daysAgo(1),
    cancellation: { by: 'admin', onBehalfOf: 'detlio', noShow: 'customer', at: anHourAgo() },
    payment: { status: 'paid', txnId: 'pay_seed_refund_cust_noshow' } })
  await insertBooking({ id: BOOKINGS.refundGarageNoShow, ...refundsCustomer, scheduledAt: twoHoursAgo(),
    status: 'cancelled', acceptedAt: daysAgo(1),
    cancellation: { by: 'admin', onBehalfOf: 'detlio', noShow: 'garage', at: anHourAgo() },
    payment: { status: 'paid', txnId: 'pay_seed_refund_garage_noshow' } })
  // A move, as rescheduleBookingWithPayment leaves it: the old row cancelled
  // by the customer with its payment still 'paid', and a new row carrying a
  // copy of that payment.
  await insertBooking({ id: BOOKINGS.refundMovedFrom, ...refundsCustomer, scheduledAt: tomorrowAt(12),
    status: 'cancelled',
    cancellation: { by: 'user', reason: 'Rescheduled to a new slot by the customer', at: anHourAgo() },
    payment: { status: 'paid', txnId: 'pay_seed_refund_moved' } })
  await insertBooking({ id: BOOKINGS.refundMovedTo, ...refundsCustomer, scheduledAt: tomorrowAt(14),
    status: 'pending', rescheduledFromId: BOOKINGS.refundMovedFrom, rescheduleCount: 1,
    payment: { status: 'paid', txnId: 'pay_seed_refund_moved' } })
  // Declined by the garage an hour ago: owed, and refunded with Refund now.
  await insertBooking({ id: BOOKINGS.refundSendNow, ...refundsCustomer, scheduledAt: tomorrowAt(15),
    status: 'cancelled', cancellation: { by: 'vendor', reason: 'Fully booked that day', at: anHourAgo() },
    payment: { status: 'paid', txnId: 'pay_seed_refund_send', paidAt: daysAgo(1) } })

  // The receipt spec's bookings at MAIN. A completed one with two services
  // and a promo code, and one the garage declined that ops then refunded in
  // full, both CUSTOMERS.receipts'. Like every seed, neither has a receipt
  // number: the spec's first open issues it. The third is the stranger's,
  // with nothing paid, so it has no receipt to give.
  const receiptsCustomer = { userId: CUSTOMERS.receipts.id, vehicleId: CUSTOMERS.receipts.vehicleId }
  await insertBooking({ id: BOOKINGS.receiptPaid, ...receiptsCustomer, scheduledAt: daysAgo(1),
    status: 'completed', items: [washItem, detailItem],
    discount: { id: DISCOUNTS.percentCapped.id, code: DISCOUNTS.percentCapped.code,
      amount: '200.00', fundedBy: 'platform' },
    payment: { status: 'paid', txnId: 'pay_seed_receipt_paid', paidAt: daysAgo(2) } })
  await insertBooking({ id: BOOKINGS.receiptRefunded, ...receiptsCustomer, scheduledAt: daysAgo(1),
    status: 'cancelled', items: [washItem],
    cancellation: { by: 'vendor', reason: 'Fully booked that day', at: daysAgo(2) },
    payment: { status: 'refunded', txnId: 'pay_seed_receipt_refunded', paidAt: daysAgo(3),
      refund: { ref: 'rfnd_E2ERECEIPT0001', at: daysAgo(1) } } })
  await insertBooking({ id: BOOKINGS.receiptUnpaid, userId: CUSTOMERS.receiptsStranger.id,
    vehicleId: CUSTOMERS.receiptsStranger.vehicleId, scheduledAt: tomorrowAt(19), status: 'pending',
    items: [washItem], payment: { status: 'pending' } })

  // My bookings, for CUSTOMERS.myBookings at MAIN. Each a different service,
  // so the spec can read each tab's order off the cards. Nothing here is
  // owed a refund: the cancelled ones were never paid, or were moved.
  const history = { userId: CUSTOMERS.myBookings.id, vehicleId: CUSTOMERS.myBookings.vehicleId }
  const tieredItem = {
    id: SERVICES.tiered.id, name: SERVICES.tiered.name,
    amount: SERVICES.tiered.priceHatchback, durationMins: SERVICES.tiered.durationMins,
  }
  const inspectionItem = {
    id: SERVICES.inspect.id, name: SERVICES.inspect.name,
    amount: SERVICES.inspect.price, durationMins: SERVICES.inspect.durationMins,
  }
  const packageItem = {
    id: SERVICES.packageDeal.id, name: SERVICES.packageDeal.name,
    amount: SERVICES.packageDeal.price, durationMins: SERVICES.packageDeal.durationMins,
  }
  await insertBooking({ id: BOOKINGS.historyUpcomingSoon, ...history, scheduledAt: tomorrowAt(8),
    status: 'pending', items: [washItem], payment: { status: 'pending' } })
  await insertBooking({ id: BOOKINGS.historyUpcomingLater, ...history, scheduledAt: tomorrowAt(15),
    status: 'confirmed', items: [tieredItem],
    payment: { status: 'paid', txnId: 'pay_seed_history_later' } })
  // A move, as rescheduleBookingWithPayment leaves it (see refundMovedFrom).
  await insertBooking({ id: BOOKINGS.historyMovedFrom, ...history, scheduledAt: tomorrowAt(10),
    status: 'cancelled', items: [inspectionItem],
    cancellation: { by: 'user', reason: 'Rescheduled to a new slot by the customer', at: anHourAgo() },
    payment: { status: 'paid', txnId: 'pay_seed_history_moved' } })
  await insertBooking({ id: BOOKINGS.historyMovedTo, ...history, scheduledAt: tomorrowAt(12),
    status: 'pending', items: [inspectionItem], rescheduledFromId: BOOKINGS.historyMovedFrom,
    rescheduleCount: 1, payment: { status: 'paid', txnId: 'pay_seed_history_moved' } })
  await insertBooking({ id: BOOKINGS.historyDeclined, ...history, scheduledAt: daysAgo(1),
    status: 'cancelled', items: [packageItem],
    cancellation: { by: 'vendor', reason: 'Fully booked that day', at: daysAgo(2) },
    payment: { status: 'pending' } })
  await insertBooking({ id: BOOKINGS.historyCompleted, ...history, scheduledAt: daysAgo(3),
    status: 'completed', items: [detailItem],
    payment: { status: 'paid', txnId: 'pay_seed_history_completed' } })
  await insertBooking({ id: BOOKINGS.historyLegacyMoved, ...history, scheduledAt: daysAgo(2),
    status: 'rescheduled', items: [retiredItem], payment: { status: 'pending' } })

  // Book again, for CUSTOMERS.bookAgain at MAIN. All over, none owed.
  const rebook = { userId: CUSTOMERS.bookAgain.id, vehicleId: CUSTOMERS.bookAgain.vehicleId }
  await insertBooking({ id: BOOKINGS.rebookDoorstep, ...rebook, scheduledAt: daysAgo(4),
    status: 'completed', items: [detailItem, washItem],
    doorstep: { address: '14, Gandhi Nagar, Adyar', lat: ORIGIN.lat, lng: ORIGIN.lng },
    payment: { status: 'paid', txnId: 'pay_seed_rebook_doorstep' } })
  await insertBooking({ id: BOOKINGS.rebookPartlyRetired, ...rebook, scheduledAt: daysAgo(2),
    status: 'cancelled', items: [washItem, retiredItem],
    cancellation: { by: 'user', reason: 'Plans changed', at: daysAgo(3) },
    payment: { status: 'pending' } })
  await insertBooking({ id: BOOKINGS.rebookAllRetired, ...rebook, scheduledAt: daysAgo(6),
    status: 'completed', items: [retiredItem],
    payment: { status: 'paid', txnId: 'pay_seed_rebook_retired' } })

  // The chain behind rescheduleExhausted. rescheduleCount is denormalised onto
  // the booking, but booking_reschedules is the source of truth, so both have
  // to agree or the cap test would pass for the wrong reason.
  await db.insert(bookingReschedules).values([
    { originalBookingId: BOOKINGS.rescheduleExhausted, fromBookingId: BOOKINGS.rescheduleExhausted,
      toBookingId: BOOKINGS.rescheduleExhausted, userId: CUSTOMERS.reschedule.id, reason: 'seed 1' },
    { originalBookingId: BOOKINGS.rescheduleExhausted, fromBookingId: BOOKINGS.rescheduleExhausted,
      toBookingId: BOOKINGS.rescheduleExhausted, userId: CUSTOMERS.reschedule.id, reason: 'seed 2' },
  ])

  await db.insert(reviews).values({
    id: REVIEWS.existing, bookingId: BOOKINGS.alreadyReviewed, userId: CUSTOMERS.review.id,
    vendorId: VENDORS.main.id, rating: 4, comment: 'Solid work, seeded.',
  })
}

/**
 * A checkout whose payment landed after its car was booked elsewhere: money
 * taken, no booking. What the intent-status read reports as failed with a
 * refund message — and, being CUSTOMERS.intents', what every other customer
 * must get a 404 for.
 */
async function seedIntentRows() {
  await db.insert(bookingIntents).values({
    id: BOOKING_INTENTS.failed,
    userId: CUSTOMERS.intents.id,
    vendorId: VENDORS.main.id,
    serviceId: SERVICES.wash.id,
    vehicleId: CUSTOMERS.intents.vehicleId,
    bookingType: 'dropin',
    scheduledAt: tomorrowAt(10),
    serviceDurationMins: SERVICES.wash.durationMins,
    amount: SERVICES.wash.price,
    subtotalAmount: SERVICES.wash.price,
    paymentMethod: 'online',
    gatewayTxnId: 'order_seed_intent_failed',
    status: 'failed',
    paymentRef: 'pay_seed_intent_failed',
    failureReason: 'vehicle_double_booked',
    expiresAt: new Date(now.getTime() + 30 * MINUTE),
  })
  await db.insert(bookingIntentItems).values({
    intentId: BOOKING_INTENTS.failed,
    serviceId: SERVICES.wash.id,
    name: SERVICES.wash.name,
    amount: SERVICES.wash.price,
    durationMins: SERVICES.wash.durationMins,
    sortOrder: 0,
  })

  // The refunds journey's checkout: paid for a time REFUNDS had already
  // filled, so no booking — a refund owed with no booking to hang it on.
  await db.insert(bookingIntents).values({
    id: BOOKING_INTENTS.refundOwed,
    userId: CUSTOMERS.refunds.id,
    vendorId: VENDORS.refunds.id,
    serviceId: SERVICES.refundsWash.id,
    vehicleId: CUSTOMERS.refunds.vehicleId,
    bookingType: 'dropin',
    scheduledAt: tomorrowAt(15),
    serviceDurationMins: SERVICES.refundsWash.durationMins,
    amount: SERVICES.refundsWash.price,
    subtotalAmount: SERVICES.refundsWash.price,
    paymentMethod: 'online',
    gatewayTxnId: 'order_seed_refund_checkout',
    status: 'failed',
    paymentRef: 'pay_seed_refund_checkout',
    failureReason: 'slot_full',
    expiresAt: new Date(now.getTime() + 30 * MINUTE),
  })
  await db.insert(bookingIntentItems).values({
    intentId: BOOKING_INTENTS.refundOwed,
    serviceId: SERVICES.refundsWash.id,
    name: SERVICES.refundsWash.name,
    amount: SERVICES.refundsWash.price,
    durationMins: SERVICES.refundsWash.durationMins,
    sortOrder: 0,
  })
}

/**
 * Burns the single global use of USEDUP against a booking that already exists,
 * so the code is genuinely exhausted rather than merely configured to be.
 */
async function exhaustDiscounts() {
  await db.insert(discountRedemptions).values([
    { discountId: DISCOUNTS.exhaustedTotal.id, bookingId: BOOKINGS.reviewable,
      userId: CUSTOMERS.review.id, code: DISCOUNTS.exhaustedTotal.code, discountAmount: '49.90' },
    { discountId: DISCOUNTS.exhaustedPerUser.id, bookingId: BOOKINGS.alreadyReviewed,
      userId: CUSTOMERS.coupons.id, code: DISCOUNTS.exhaustedPerUser.code, discountAmount: '199.90' },
  ])
}

/**
 * The Home hub's fixtures (specs/users/home-api.spec.ts, the Home screen's
 * home.spec.ts and updates.spec.ts, and the admin notices and discount
 * specs): a garage of their own far from ORIGIN, two codes shown on Home
 * only to customers who booked it or stand near it, booking-window notices
 * each about one customer's slot, and one customer per state of Home.
 * Nothing here reaches any other customer's Home: there is no 'everyone'
 * offer and no 'all' notice.
 */
async function seedHomeHubRows() {
  const garage = VENDORS.homePromo.id

  await db.insert(vendors).values({
    id: garage, ownerId: STAFF.narrowOwner.id, businessName: VENDORS.homePromo.name,
    phone: '9000003300', address: '1, Hub Road, Katpadi', city: 'Vellore', pincode: '632007',
    lat: HOME_PROMO_PIN.lat, lng: HOME_PROMO_PIN.lng, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    isVerified: true, doorstepEnabled: false, dropinEnabled: true,
    slotIntervalMins: 30, status: 'active', bays: 5,
  })
  await db.insert(vendorWorkingHours).values(hoursFor(garage, '06:00:00', '22:00:00'))
  await db.insert(services).values([
    { id: SERVICES.homePromoWash.id, vendorId: garage, name: SERVICES.homePromoWash.name,
      category: 'car_wash', pricingType: 'flat', price: SERVICES.homePromoWash.price,
      durationMins: SERVICES.homePromoWash.durationMins, isActive: true },
    { id: SERVICES.homePromoInspect.id, vendorId: garage, name: SERVICES.homePromoInspect.name,
      category: 'scratch_removal', pricingType: 'on_inspection', price: SERVICES.homePromoInspect.price,
      durationMins: SERVICES.homePromoInspect.durationMins, isActive: true },
  ])

  // One car each; CUSTOMERS.homeWash has two, both on an explicit 10-day
  // interval so the October–December default never decides the assertion.
  await db.insert(userVehicles).values([
    ...[CUSTOMERS.homeOffer, CUSTOMERS.homeBill, CUSTOMERS.homeUpdates, CUSTOMERS.homeNotice,
        CUSTOMERS.homeClosed, CUSTOMERS.homeBell, CUSTOMERS.homeTile].map((c, i) => ({
      id: c.vehicleId as string, userId: c.id, make: 'Maruti', model: 'Baleno', color: 'Grey',
      licensePlate: `TN23HH${String(i).padStart(4, '0')}`, vehicleType: 'hatchback' as const,
      isDefault: true,
    })),
    { id: CUSTOMERS.homeWash.vehicleId, userId: CUSTOMERS.homeWash.id, make: 'Honda', model: 'Amaze',
      color: 'White', licensePlate: 'TN23HW0001', vehicleType: 'sedan', isDefault: true,
      washIntervalDays: 10 },
    { id: VEHICLES.homeWashSecond, userId: CUSTOMERS.homeWash.id, make: 'Tata', model: 'Nexon',
      color: 'Blue', licensePlate: 'TN23HW0002', vehicleType: 'suv', isDefault: false,
      washIntervalDays: 10 },
    { id: CUSTOMERS.homeScreenWash.vehicleId, userId: CUSTOMERS.homeScreenWash.id, make: 'Honda',
      model: 'Amaze', color: 'White', licensePlate: 'TN23HW0003', vehicleType: 'sedan',
      isDefault: true, washIntervalDays: 10 },
    { id: VEHICLES.homeScreenWashSecond, userId: CUSTOMERS.homeScreenWash.id, make: 'Tata',
      model: 'Nexon', color: 'Blue', licensePlate: 'TN23HW0004', vehicleType: 'suv',
      isDefault: false, washIntervalDays: 10 },
  ])

  // Ends at midnight IST thirty days out, so the card reads "Till <the day before>".
  const endKey = new Date(now.getTime() + 30 * 24 * HOUR).toLocaleDateString('en-CA', {
    timeZone: 'Asia/Kolkata',
  })
  const endsAt = new Date(`${endKey}T00:00:00+05:30`)
  await db.insert(discounts).values([
    { id: DISCOUNTS.homeBooked.id, code: DISCOUNTS.homeBooked.code,
      description: 'Home hub fixture: customers who booked Hub Promo', discountType: 'percentage',
      percentOff: '25.00', maxDiscountAmount: '150.00', vendorId: garage, fundedBy: 'platform',
      startsAt: daysAgo(1), endsAt, isActive: true,
      showOnHome: true, homeTitle: DISCOUNTS.homeBooked.homeTitle, homePriority: 2,
      homeAudience: 'booked_this_garage' },
    { id: DISCOUNTS.homeNear.id, code: DISCOUNTS.homeNear.code,
      description: 'Home hub fixture: customers near Hub Promo', discountType: 'fixed',
      amountOff: '75.00', vendorId: garage, fundedBy: 'vendor',
      startsAt: daysAgo(1), endsAt, isActive: true,
      showOnHome: true, homeTitle: DISCOUNTS.homeNear.homeTitle, homePriority: 0,
      homeAudience: 'near_this_garage', homeAudienceRadiusKm: 10 },
  ])

  const wash = {
    id: SERVICES.homePromoWash.id, name: SERVICES.homePromoWash.name,
    amount: SERVICES.homePromoWash.price, durationMins: SERVICES.homePromoWash.durationMins,
  }
  const at = { vendorId: garage, items: [wash] }

  await insertBooking({ ...at, id: BOOKINGS.homeOfferDone, userId: CUSTOMERS.homeOffer.id,
    vehicleId: CUSTOMERS.homeOffer.vehicleId, scheduledAt: daysAgo(3), createdAt: daysAgo(5),
    status: 'completed', acceptedAt: daysAgo(4), startedAt: daysAgo(3), completedAt: daysAgo(3),
    payment: { status: 'paid', txnId: 'pay_seed_home_offer', paidAt: daysAgo(5) } })

  // Finished five hours ago, with ₹800 of the final bill still to pay: the
  // bill card wins over "Rate your wash", which would otherwise show.
  await insertBooking({ id: BOOKINGS.homeBillJob, userId: CUSTOMERS.homeBill.id,
    vehicleId: CUSTOMERS.homeBill.vehicleId, vendorId: garage, scheduledAt: hoursAgo(8),
    createdAt: daysAgo(2), status: 'completed', acceptedAt: daysAgo(1), startedAt: hoursAgo(8),
    completedAt: hoursAgo(5),
    items: [{ id: SERVICES.homePromoInspect.id, name: SERVICES.homePromoInspect.name,
      amount: SERVICES.homePromoInspect.price, durationMins: SERVICES.homePromoInspect.durationMins }],
    payment: { status: 'paid', txnId: 'pay_seed_home_bill', paidAt: daysAgo(2) } })
  await db.insert(bookingCharges).values({
    id: CHARGES.homeBill, bookingId: BOOKINGS.homeBillJob, kind: 'final_bill',
    totalAmount: '1099.00', paidBefore: '299.00', amountDue: '800.00',
    lines: [{ description: 'Dent repair, front door', amount: '1099.00' }],
    status: 'due', createdAt: hoursAgo(4), updatedAt: hoursAgo(4),
  })

  await insertBooking({ ...at, id: BOOKINGS.homeWashFirst, userId: CUSTOMERS.homeWash.id,
    vehicleId: CUSTOMERS.homeWash.vehicleId, scheduledAt: daysAgo(8), createdAt: daysAgo(9),
    status: 'completed', completedAt: daysAgo(8),
    payment: { status: 'paid', txnId: 'pay_seed_home_wash_1', paidAt: daysAgo(9) } })
  await insertBooking({ ...at, id: BOOKINGS.homeWashSecond, userId: CUSTOMERS.homeWash.id,
    vehicleId: VEHICLES.homeWashSecond, scheduledAt: daysAgo(13), createdAt: daysAgo(14),
    status: 'completed', completedAt: daysAgo(13),
    payment: { status: 'paid', txnId: 'pay_seed_home_wash_2', paidAt: daysAgo(14) } })

  // Done ten hours ago; Updates last opened before it was accepted.
  await insertBooking({ ...at, id: BOOKINGS.homeUpdatesDone, userId: CUSTOMERS.homeUpdates.id,
    vehicleId: CUSTOMERS.homeUpdates.vehicleId, scheduledAt: hoursAgo(11), createdAt: daysAgo(3),
    status: 'completed', acceptedAt: daysAgo(2), startedAt: hoursAgo(11), completedAt: hoursAgo(10),
    payment: { status: 'paid', txnId: 'pay_seed_home_updates', paidAt: daysAgo(3) } })
  await db.update(users).set({ updatesSeenAt: daysAgo(2.5) }).where(eq(users.id, CUSTOMERS.homeUpdates.id))

  const noticeSlot = daysAheadAt(2, 10)
  await insertBooking({ ...at, id: BOOKINGS.homeNoticeUpcoming, userId: CUSTOMERS.homeNotice.id,
    vehicleId: CUSTOMERS.homeNotice.vehicleId, scheduledAt: noticeSlot, createdAt: daysAgo(1),
    status: 'confirmed', acceptedAt: hoursAgo(1),
    payment: { status: 'paid', txnId: 'pay_seed_home_notice', paidAt: daysAgo(1) } })
  await db.insert(notices).values({
    id: NOTICES.homeRain, title: 'Slot may move: rain',
    body: 'Heavy rain is forecast. The garage may call you to move your time.',
    audience: 'with_booking_between', vendorId: garage,
    bookingFrom: new Date(noticeSlot.getTime() - HOUR), bookingTo: new Date(noticeSlot.getTime() + HOUR),
    startsAt: hoursAgo(1), endsAt: new Date(now.getTime() + 3 * 24 * HOUR), createdBy: 'E2E seed',
  })

  // A holiday on the very IST day of this booking, read off the booking
  // itself so a run near midnight cannot put the two on different days.
  const closedSlot = daysAheadAt(3, 10)
  await insertBooking({ ...at, id: BOOKINGS.homeClosedUpcoming, userId: CUSTOMERS.homeClosed.id,
    vehicleId: CUSTOMERS.homeClosed.vehicleId, scheduledAt: closedSlot, createdAt: daysAgo(1),
    status: 'confirmed', acceptedAt: hoursAgo(2),
    payment: { status: 'paid', txnId: 'pay_seed_home_closed', paidAt: daysAgo(1) } })
  await db.insert(vendorClosures).values({
    vendorId: garage,
    date: closedSlot.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    reason: 'Pongal',
  })

  // The Home screen's own customers (specs/users/home.spec.ts,
  // updates.spec.ts): the same states as above, on rows the API spec never
  // resets or changes.
  await insertBooking({ ...at, id: BOOKINGS.homeScreenWashFirst, userId: CUSTOMERS.homeScreenWash.id,
    vehicleId: CUSTOMERS.homeScreenWash.vehicleId, scheduledAt: daysAgo(8), createdAt: daysAgo(9),
    status: 'completed', completedAt: daysAgo(8),
    payment: { status: 'paid', txnId: 'pay_seed_home_screen_wash_1', paidAt: daysAgo(9) } })
  await insertBooking({ ...at, id: BOOKINGS.homeScreenWashSecond, userId: CUSTOMERS.homeScreenWash.id,
    vehicleId: VEHICLES.homeScreenWashSecond, scheduledAt: daysAgo(13), createdAt: daysAgo(14),
    status: 'completed', completedAt: daysAgo(13),
    payment: { status: 'paid', txnId: 'pay_seed_home_screen_wash_2', paidAt: daysAgo(14) } })

  // Done a day ago; Updates last opened before it was accepted.
  await insertBooking({ ...at, id: BOOKINGS.homeBellDone, userId: CUSTOMERS.homeBell.id,
    vehicleId: CUSTOMERS.homeBell.vehicleId, scheduledAt: hoursAgo(27), createdAt: daysAgo(3),
    status: 'completed', acceptedAt: daysAgo(2), startedAt: hoursAgo(27), completedAt: hoursAgo(26),
    payment: { status: 'paid', txnId: 'pay_seed_home_bell', paidAt: daysAgo(3) } })
  await db.update(users).set({ updatesSeenAt: daysAgo(2.5) }).where(eq(users.id, CUSTOMERS.homeBell.id))

  // A day after homeRain's window, so that notice's audience stays one
  // customer, and clear of the holiday above.
  const tileSlot = daysAheadAt(4, 15)
  await insertBooking({ ...at, id: BOOKINGS.homeTileUpcoming, userId: CUSTOMERS.homeTile.id,
    vehicleId: CUSTOMERS.homeTile.vehicleId, scheduledAt: tileSlot, createdAt: daysAgo(1),
    status: 'confirmed', acceptedAt: hoursAgo(1),
    payment: { status: 'paid', txnId: 'pay_seed_home_tile', paidAt: daysAgo(1) } })
  await db.insert(notices).values({
    id: NOTICES.homeTileNote, title: 'Water cut: slot may move',
    body: 'The garage has a water cut that day. It may call you to move your time.',
    audience: 'with_booking_between', vendorId: garage,
    bookingFrom: new Date(tileSlot.getTime() - HOUR), bookingTo: new Date(tileSlot.getTime() + HOUR),
    startsAt: hoursAgo(1), endsAt: new Date(now.getTime() + 5 * 24 * HOUR), createdBy: 'E2E seed',
  })
}

/**
 * The listing spec's doorstep fixture (specs/users/listing-radius.spec.ts): a
 * doorstep-only garage that left its travel radius empty, so it covers the
 * default 10 km, and a customer with one address inside that and one outside.
 * Far from ORIGIN and taking no drop-ins, so no other spec's list sees it.
 */
async function seedDoorstepReachRows() {
  const garage = VENDORS.unsetRadius.id

  await db.insert(vendors).values({
    id: garage, ownerId: STAFF.narrowOwner.id, businessName: VENDORS.unsetRadius.name,
    phone: '9000005100', address: '1, Beach Road, White Town', city: 'Puducherry',
    pincode: '605001', lat: UNSET_RADIUS_PIN.lat, lng: UNSET_RADIUS_PIN.lng,
    geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    // No doorstepRadiusKm and no drawn area: the default is the point.
    isVerified: true, doorstepEnabled: true, dropinEnabled: false,
    slotIntervalMins: 30, status: 'active', bays: 5,
    notes: VENDORS.unsetRadius.notes,
  })
  await db.insert(vendorWorkingHours).values(hoursFor(garage, '06:00:00', '22:00:00'))
  await db.insert(services).values({
    id: SERVICES.unsetRadiusWash.id, vendorId: garage, name: SERVICES.unsetRadiusWash.name,
    category: 'car_wash', pricingType: 'flat', price: SERVICES.unsetRadiusWash.price,
    durationMins: SERVICES.unsetRadiusWash.durationMins, isActive: true,
  })

  const customer = CUSTOMERS.doorstepReach
  await db.insert(userVehicles).values({
    id: customer.vehicleId, userId: customer.id, make: 'Hyundai', model: 'Venue', color: 'Black',
    licensePlate: 'PY01RR0001', vehicleType: 'hatchback', isDefault: true,
  })
  await db.insert(userAddresses).values([
    { id: ADDRESSES.reachCovered, userId: customer.id, label: 'Home',
      address: '3, Lake Road, Kalapet', city: 'Puducherry',
      lat: UNSET_RADIUS_COVERED.lat, lng: UNSET_RADIUS_COVERED.lng, geoSource: 'map_pin',
      isDefault: true },
    { id: ADDRESSES.reachOutside, userId: customer.id, label: 'Office',
      address: '8, ECR, Marakkanam Road', city: 'Puducherry',
      lat: UNSET_RADIUS_OUTSIDE.lat, lng: UNSET_RADIUS_OUTSIDE.lng, geoSource: 'map_pin',
      isDefault: false },
  ])
}

// ─── admin fixtures ─────────────────────────────────────────────────────────

/**
 * Garages no customer can find (pending, unverified): one owned by a customer
 * account, which DELETE /users/me must refuse to cascade into, the admin
 * editor's two (unpinned), with the rows their specs need (see
 * VENDORS.adminServices and VENDORS.adminEditor), and the garage list's
 * checklist garage (VENDORS.adminList), set up but for its services.
 */
async function seedAdminFixtureRows() {
  await db.insert(vendors).values([
    {
      id: VENDORS.ownerAccount.id, ownerId: CUSTOMERS.garageOwner.id,
      businessName: VENDORS.ownerAccount.name, phone: '9000003400',
      address: '1, Owner Street, Mylapore', city: 'Chennai', pincode: '600004',
      vehicleTypes: ['hatchback', 'sedan', 'suv'],
      isVerified: false, doorstepEnabled: false, dropinEnabled: true,
      slotIntervalMins: 30, status: 'pending',
    },
    {
      id: VENDORS.adminServices.id, ownerId: STAFF.narrowOwner.id,
      businessName: VENDORS.adminServices.name, phone: '9000003500',
      address: '1, Editor Street, Nungambakkam', city: 'Chennai', pincode: '600034',
      vehicleTypes: ['hatchback', 'sedan', 'suv'],
      isVerified: false, doorstepEnabled: false, dropinEnabled: true,
      slotIntervalMins: 30, status: 'pending',
    },
    {
      id: VENDORS.adminEditor.id, ownerId: STAFF.narrowOwner.id,
      businessName: VENDORS.adminEditor.name, phone: '9000003600',
      address: '2, Editor Street, Nungambakkam', city: 'Chennai', pincode: '600034',
      vehicleTypes: ['hatchback', 'sedan', 'suv'],
      isVerified: false, doorstepEnabled: false, dropinEnabled: true,
      doorstepRadiusKm: null, slotIntervalMins: 30, status: 'pending',
    },
    {
      id: VENDORS.adminList.id, ownerId: STAFF.narrowOwner.id,
      businessName: VENDORS.adminList.name, phone: '9000003700',
      address: '3, Editor Street, Nungambakkam', city: 'Chennai', pincode: '600034',
      lat: ORIGIN.lat + 0.01, lng: ORIGIN.lng - 0.03, geoSource: 'map_pin', geoConfirmedAt: now,
      vehicleTypes: ['Hatchback', 'Sedan', 'SUV / MUV'], bays: 2,
      isVerified: false, doorstepEnabled: false, dropinEnabled: true,
      slotIntervalMins: 30, status: 'pending',
    },
  ])
  await db.insert(vendorWorkingHours).values(
    hoursFor(VENDORS.adminList.id, '09:00:00', '18:00:00')
  )

  const garage = VENDORS.adminServices.id
  await db.insert(services).values([
    { id: SERVICES.adminFlat.id, vendorId: garage, name: SERVICES.adminFlat.name,
      category: 'car_wash', pricingType: 'flat', price: SERVICES.adminFlat.price,
      durationMins: SERVICES.adminFlat.durationMins, isActive: true },
    // No SUV price, as some garages' older per-vehicle services have.
    { id: SERVICES.adminTiered.id, vendorId: garage, name: SERVICES.adminTiered.name,
      category: 'detailing', pricingType: 'per_vehicle',
      price: SERVICES.adminTiered.priceHatchback,
      priceHatchback: SERVICES.adminTiered.priceHatchback,
      priceSedan: SERVICES.adminTiered.priceSedan,
      priceSuv: SERVICES.adminTiered.priceSuv,
      durationMins: SERVICES.adminTiered.durationMins, isActive: true },
    { id: SERVICES.adminHidden.id, vendorId: garage, name: SERVICES.adminHidden.name,
      category: 'coating', pricingType: 'per_vehicle',
      price: SERVICES.adminHidden.priceHatchback,
      priceHatchback: SERVICES.adminHidden.priceHatchback,
      priceSedan: SERVICES.adminHidden.priceSedan,
      priceSuv: SERVICES.adminHidden.priceSuv,
      durationMins: SERVICES.adminHidden.durationMins, isActive: false },
    { id: SERVICES.adminPackage.id, vendorId: garage, name: SERVICES.adminPackage.name,
      category: 'package', pricingType: 'flat', price: SERVICES.adminPackage.price,
      durationMins: SERVICES.adminPackage.durationMins, isActive: true },
  ])
  await db.insert(servicePackageItems).values({
    packageId: SERVICES.adminPackage.id, serviceId: SERVICES.adminFlat.id, sortOrder: 0,
  })

  await db.insert(services).values([
    { id: SERVICES.editorFoam.id, vendorId: VENDORS.adminEditor.id, name: SERVICES.editorFoam.name,
      category: 'car_wash', pricingType: 'per_vehicle',
      price: SERVICES.editorFoam.priceHatchback,
      priceHatchback: SERVICES.editorFoam.priceHatchback,
      priceSedan: SERVICES.editorFoam.priceSedan,
      priceSuv: SERVICES.editorFoam.priceSuv,
      durationMins: SERVICES.editorFoam.durationMins, isActive: true },
    { id: SERVICES.editorPolish.id, vendorId: VENDORS.adminEditor.id, name: SERVICES.editorPolish.name,
      category: 'detailing', pricingType: 'flat', price: SERVICES.editorPolish.price,
      durationMins: SERVICES.editorPolish.durationMins, isActive: true },
  ])
}

/**
 * The test-data reset's fixtures (specs/admin/data-reset-api.spec.ts and
 * data-reset.spec.ts): see BOOKINGS.reset* for what each is for. All at
 * VENDORS.reset, which no customer list shows and nobody else books, and
 * the receipt numbers in 22-23 and 23-24, years nothing else numbers in.
 */
async function seedDataResetRows() {
  const garage = VENDORS.reset.id
  await db.insert(vendors).values({
    id: garage, ownerId: STAFF.narrowOwner.id, businessName: VENDORS.reset.name,
    phone: '9000003800', address: '1, Reset Road, Guindy', city: 'Chennai', pincode: '600032',
    lat: ORIGIN.lat - 0.55, lng: ORIGIN.lng - 0.15, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    // Not verified: in no list a customer sees.
    isVerified: false, doorstepEnabled: false, dropinEnabled: true,
    slotIntervalMins: 30, status: 'pending',
  })
  await db.insert(services).values({
    id: SERVICES.resetWash.id, vendorId: garage, name: SERVICES.resetWash.name,
    category: 'car_wash', pricingType: 'flat', price: SERVICES.resetWash.price,
    durationMins: SERVICES.resetWash.durationMins, isActive: true,
  })

  const wash = {
    id: SERVICES.resetWash.id, name: SERVICES.resetWash.name,
    amount: SERVICES.resetWash.price, durationMins: SERVICES.resetWash.durationMins,
  }
  const api = { userId: CUSTOMERS.dataReset.id, vehicleId: CUSTOMERS.dataReset.vehicleId, vendorId: garage }
  const ui = { userId: CUSTOMERS.dataResetUi.id, vehicleId: CUSTOMERS.dataResetUi.vehicleId, vendorId: garage }
  // Financial years 2022-23 and 2023-24, in IST mid-morning.
  const fy2223 = new Date('2022-06-10T05:00:00.000Z')
  const fy2324 = new Date('2023-06-10T05:00:00.000Z')

  // 22-23: declined, refunded in full, numbered, with its checkout, a note
  // and a photo.
  await insertBooking({ id: BOOKINGS.resetRefunded, ...api, scheduledAt: fy2223, createdAt: fy2223,
    status: 'cancelled', items: [wash],
    cancellation: { by: 'vendor', reason: 'Fully booked that day', at: fy2223 },
    payment: { status: 'refunded', txnId: 'pay_TestResetA1', paidAt: fy2223, gatewayMode: 'test',
      refund: { ref: 'rfnd_E2ERESET0001', at: fy2223 } } })
  await db.insert(bookingNotes).values({
    bookingId: BOOKINGS.resetRefunded, author: 'E2E seed', body: 'Team test booking.',
  })
  await db.insert(jobPhotos).values({
    bookingId: BOOKINGS.resetRefunded, stage: 'before',
    storageKey: `vendors/${garage}/job-photos/${BOOKINGS.resetRefunded}/seed.jpg`,
    url: `http://localhost:9000/detlio-e2e/vendors/${garage}/job-photos/${BOOKINGS.resetRefunded}/seed.jpg`,
  })

  // 23-24: a reschedule chain (test), a live payment, and a live payment
  // with no number yet.
  await insertBooking({ id: BOOKINGS.resetMovedFrom, ...api, scheduledAt: fy2324, createdAt: fy2324,
    status: 'cancelled', items: [wash],
    cancellation: { by: 'user', reason: 'Rescheduled to a new slot by the customer', at: fy2324 },
    payment: { status: 'paid', txnId: 'pay_TestResetB1', paidAt: fy2324, gatewayMode: 'test' } })
  await insertBooking({ id: BOOKINGS.resetMovedTo, ...api, scheduledAt: fy2324,
    createdAt: new Date(fy2324.getTime() + HOUR), status: 'completed', items: [wash],
    rescheduledFromId: BOOKINGS.resetMovedFrom, rescheduleCount: 1,
    payment: { status: 'paid', txnId: 'pay_TestResetB1', paidAt: fy2324, gatewayMode: 'test' } })
  await db.insert(bookingReschedules).values({
    originalBookingId: BOOKINGS.resetMovedFrom, fromBookingId: BOOKINGS.resetMovedFrom,
    toBookingId: BOOKINGS.resetMovedTo, userId: CUSTOMERS.dataReset.id, reason: 'seed',
  })
  await insertBooking({ id: BOOKINGS.resetLive, ...api, scheduledAt: fy2324,
    createdAt: new Date(fy2324.getTime() - HOUR), status: 'completed', items: [wash],
    payment: { status: 'paid', txnId: 'pay_LiveResetC1', paidAt: new Date(fy2324.getTime() - HOUR),
      gatewayMode: 'live' } })
  await insertBooking({ id: BOOKINGS.resetNextReceipt, ...api, scheduledAt: fy2324,
    createdAt: new Date(fy2324.getTime() + 2 * HOUR), status: 'completed', items: [wash],
    payment: { status: 'paid', txnId: 'pay_LiveResetE1', paidAt: new Date(fy2324.getTime() + 2 * HOUR),
      gatewayMode: 'live' } })

  // Paid before gateway_mode, with an id Razorpay is never asked about here.
  // The rest are older than the pilot card's 30 days, so they never move
  // its numbers while the specs delete them.
  await insertBooking({ id: BOOKINGS.resetUnknown, ...api, scheduledAt: daysAgo(44),
    createdAt: daysAgo(45), status: 'completed', items: [wash],
    payment: { status: 'paid', txnId: 'pay_OldResetD1', paidAt: daysAgo(45) } })
  await insertBooking({ id: BOOKINGS.resetSingle, ...api, scheduledAt: daysAgo(49),
    createdAt: daysAgo(50), status: 'completed', items: [wash],
    payment: { status: 'paid', txnId: 'pay_e2e_reset_single', paidAt: daysAgo(50), gatewayMode: 'fake' } })
  // Never paid, but its live order is open and the booking still on: a
  // late capture could land, so it is kept whatever is ticked.
  await insertBooking({ id: BOOKINGS.resetOpenOrder, ...api, scheduledAt: daysAgo(45),
    createdAt: daysAgo(46), status: 'pending', items: [wash],
    payment: { status: 'pending', txnId: 'order_LiveResetH1', gatewayMode: 'live' } })

  await insertBooking({ id: BOOKINGS.resetUiSingle, ...ui, scheduledAt: daysAgo(49),
    createdAt: daysAgo(50), status: 'completed', items: [wash],
    payment: { status: 'paid', txnId: 'pay_e2e_reset_ui_single', paidAt: daysAgo(50), gatewayMode: 'fake' } })
  await insertBooking({ id: BOOKINGS.resetUiMarked, ...ui, scheduledAt: daysAgo(48),
    createdAt: daysAgo(49), status: 'cancelled', items: [wash], markedTestAt: daysAgo(48),
    cancellation: { by: 'user', reason: 'Plans changed', at: daysAgo(48) },
    payment: { status: 'pending' } })
  await insertBooking({ id: BOOKINGS.resetUiKeep, ...ui, scheduledAt: daysAgo(47),
    createdAt: daysAgo(48), status: 'completed', items: [wash], markedTestAt: daysAgo(47),
    payment: { status: 'paid', txnId: 'pay_e2e_reset_ui_keep', paidAt: daysAgo(48), gatewayMode: 'fake' } })

  // Receipt numbers, as the app issues them: one per chain, on its first
  // booking. 22-23 holds resetRefunded's alone, plus a void from an earlier
  // run; 23-24 the live one's and the reschedule chain's.
  await db.insert(receiptNumbers).values([
    { rootBookingId: BOOKINGS.resetRefunded, financialYear: '22-23', seq: 1,
      number: 'DTL/22-23/000001', issuedAt: fy2223 },
    { rootBookingId: BOOKINGS.resetLive, financialYear: '23-24', seq: 1,
      number: 'DTL/23-24/000001', issuedAt: new Date(fy2324.getTime() - HOUR) },
    { rootBookingId: BOOKINGS.resetMovedFrom, financialYear: '23-24', seq: 2,
      number: 'DTL/23-24/000002', issuedAt: fy2324 },
  ])
  await db.insert(receiptCounters).values([
    { financialYear: '22-23', lastSeq: 2 },
    { financialYear: '23-24', lastSeq: 2 },
  ])
  await db.insert(adminAuditLog).values({
    id: DATA_RESET.earlierAudit, action: 'test_data_reset', actorSub: 'admin',
    actorName: 'E2E seed', summary: {}, detail: {},
  })
  await db.insert(receiptNumberVoids).values({
    financialYear: '22-23', seq: 2, number: 'DTL/22-23/000002', issuedAt: fy2223,
    rootBookingId: '00000000-0000-4000-8000-00000000dead', reason: 'Seeded earlier run',
    auditId: DATA_RESET.earlierAudit,
  })

  // Checkouts: resetRefunded's own, and two that never became a booking.
  const intent = {
    userId: CUSTOMERS.dataReset.id, vendorId: garage, serviceId: SERVICES.resetWash.id,
    vehicleId: CUSTOMERS.dataReset.vehicleId, bookingType: 'dropin' as const,
    serviceDurationMins: SERVICES.resetWash.durationMins, amount: SERVICES.resetWash.price,
    subtotalAmount: SERVICES.resetWash.price, paymentMethod: 'online' as const,
    gatewayMode: 'test' as const,
  }
  await db.insert(bookingIntents).values([
    { ...intent, id: BOOKING_INTENTS.resetOwn, scheduledAt: fy2223, createdAt: fy2223,
      expiresAt: fy2223, gatewayTxnId: 'order_TestResetA1', status: 'consumed',
      bookingId: BOOKINGS.resetRefunded },
    { ...intent, id: BOOKING_INTENTS.resetFailed, scheduledAt: fy2324, createdAt: fy2324,
      expiresAt: fy2324, gatewayTxnId: 'order_TestResetF1', status: 'failed',
      paymentRef: 'pay_TestResetF1', failureReason: 'slot_full',
      refundedAmount: SERVICES.resetWash.price, refundRef: 'rfnd_E2ERESET0002',
      refundedAt: fy2324, refundedBy: 'E2E seed' },
    { ...intent, id: BOOKING_INTENTS.resetAbandoned, scheduledAt: fy2324, createdAt: fy2324,
      expiresAt: fy2324, gatewayTxnId: 'order_TestResetG1', status: 'pending' },
  ])
  await db.insert(bookingIntentItems).values(
    [BOOKING_INTENTS.resetOwn, BOOKING_INTENTS.resetFailed, BOOKING_INTENTS.resetAbandoned].map(
      (intentId) => ({ intentId, ...{ serviceId: wash.id, name: wash.name, amount: wash.amount,
        durationMins: wash.durationMins }, sortOrder: 0 })
    )
  )
  await db.insert(refundRecords).values({
    kind: 'checkout', targetId: BOOKING_INTENTS.resetFailed, bookingId: null,
    amount: SERVICES.resetWash.price, refundedBefore: '0.00', refundRef: 'rfnd_E2ERESET0002',
    recordedBy: 'E2E seed', recordedAt: fy2324,
  })
}

/**
 * The service photo and video specs' garage: VENDORS.media and its services,
 * with no media at all, so each spec adds exactly what it asserts on.
 */
async function seedServiceMediaRows() {
  const garage = VENDORS.media.id
  await db.insert(vendors).values({
    id: garage, ownerId: STAFF.mediaOwner.id, businessName: VENDORS.media.name,
    phone: '9000003900', address: '1, Media Road, Porur', city: 'Chennai', pincode: '600116',
    lat: ORIGIN.lat - 0.65, lng: ORIGIN.lng - 0.15, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    isVerified: true, doorstepEnabled: false, dropinEnabled: true,
    slotIntervalMins: 30, status: 'active',
  })
  // The owner's seat is written here, after the garage row it points at:
  // seedMembership runs long before this garage exists.
  await db.insert(userMemberMapping).values({
    vendorId: garage, userId: STAFF.mediaOwner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(vendorWorkingHours).values(hoursFor(garage, '09:00:00', '18:00:00'))
  await db.insert(services).values(
    ([
      [SERVICES.mediaPhoto, 'car_wash'],
      [SERVICES.mediaVideo, 'car_wash'],
      [SERVICES.mediaAi, 'coating'],
      [SERVICES.mediaRefused, 'detailing'],
      [SERVICES.mediaBike, 'others'],
    ] as const).map(([service, category]) => ({
      id: service.id, vendorId: garage, name: service.name, category,
      pricingType: 'flat' as const, price: service.price,
      durationMins: service.durationMins, isActive: true,
    }))
  )
}

/**
 * The garage Bin's fixtures (specs/admin/garage-bin.spec.ts); see VENDORS.bin*
 * for what each garage is for. All far south-west, past every other
 * single-purpose garage, and every booking older than the pilot card's 30
 * days except the two still to come, so nothing here moves another spec's
 * numbers.
 */
async function seedGarageBinRows() {
  const pin = (n: number) => ({
    lat: ORIGIN.lat - 0.75 - n * 0.01, lng: ORIGIN.lng - 0.15,
    geoSource: 'map_pin' as const, geoConfirmedAt: now,
  })
  const garage = {
    city: 'Chennai', pincode: '600116', vehicleTypes: ['hatchback', 'sedan', 'suv'],
    doorstepEnabled: false, dropinEnabled: true, slotIntervalMins: 30,
  }
  // Seeded in the Bin, as moving it there leaves a garage.
  const binned = {
    deletedAt: daysAgo(1), deletedByName: 'E2E seed', deletedReason: 'Test garage from setup',
  }
  await db.insert(vendors).values([
    { ...garage, ...pin(0), id: VENDORS.binTeam.id, ownerId: STAFF.binOwner.id,
      businessName: VENDORS.binTeam.name, phone: '9000004000', address: '1, Bin Road, Porur',
      isVerified: true, status: 'active' },
    { ...garage, ...pin(1), id: VENDORS.binOwnerLive.id, ownerId: STAFF.binOwner.id,
      businessName: VENDORS.binOwnerLive.name, phone: '9000004100', address: '2, Bin Road, Porur',
      isVerified: false, status: 'pending' },
    { ...garage, ...pin(2), id: VENDORS.binPaid.id, ownerId: STAFF.narrowOwner.id,
      businessName: VENDORS.binPaid.name, phone: '9000004200', address: '3, Bin Road, Porur',
      isVerified: false, status: 'pending' },
    { ...garage, ...pin(3), ...binned, id: VENDORS.binHard.id, ownerId: STAFF.narrowOwner.id,
      businessName: VENDORS.binHard.name, phone: '9000004300', address: '4, Bin Road, Porur',
      isVerified: false, status: 'pending' },
    { ...garage, ...pin(4), ...binned, id: VENDORS.binTomb.id, ownerId: STAFF.narrowOwner.id,
      businessName: VENDORS.binTomb.name, phone: '9000004400', address: '5, Bin Road, Porur',
      email: 'tomb@example.com', isVerified: false, status: 'pending' },
  ])
  await db.insert(vendorWorkingHours).values([
    ...hoursFor(VENDORS.binTeam.id, '06:00:00', '22:00:00'),
    ...hoursFor(VENDORS.binPaid.id, '06:00:00', '22:00:00'),
    ...hoursFor(VENDORS.binTomb.id, '09:00:00', '18:00:00'),
  ])
  await db.insert(userMemberMapping).values([
    { vendorId: VENDORS.binTeam.id, userId: STAFF.binOwner.id, role: 'vendor_admin', status: 'active' },
    { vendorId: VENDORS.binOwnerLive.id, userId: STAFF.binOwner.id, role: 'vendor_admin', status: 'active' },
    { vendorId: VENDORS.binTeam.id, userId: STAFF.binOperator.id, role: 'vendor_operator', status: 'active' },
    ...[VENDORS.binPaid, VENDORS.binHard, VENDORS.binTomb].map((v) => ({
      vendorId: v.id, userId: STAFF.narrowOwner.id, role: 'vendor_admin' as const, status: 'active' as const,
    })),
  ])
  const flat = (service: { id: string; name: string; price: string; durationMins: number }, vendorId: string) => ({
    id: service.id, vendorId, name: service.name, category: 'car_wash' as const,
    pricingType: 'flat' as const, price: service.price, durationMins: service.durationMins,
    isActive: true,
  })
  await db.insert(services).values([
    flat(SERVICES.binTeamWash, VENDORS.binTeam.id),
    flat(SERVICES.binPaidWash, VENDORS.binPaid.id),
    flat(SERVICES.binHardWash, VENDORS.binHard.id),
    { ...flat(SERVICES.binHardPackage, VENDORS.binHard.id), category: 'package' as const },
    flat(SERVICES.binTombWash, VENDORS.binTomb.id),
  ])
  // The package's member is ON DELETE RESTRICT: what made a garage with a
  // package undeletable before.
  await db.insert(servicePackageItems).values({
    packageId: SERVICES.binHardPackage.id, serviceId: SERVICES.binHardWash.id, sortOrder: 0,
  })
  await db.insert(vendorPhotos).values({
    vendorId: VENDORS.binHard.id, sortOrder: 0,
    url: `http://localhost:9000/detlio-e2e/vendors/${VENDORS.binHard.id}/photos/seed.jpg`,
    storageKey: `vendors/${VENDORS.binHard.id}/photos/seed.jpg`,
  })

  const item = (service: { id: string; name: string; price: string; durationMins: number }) => ({
    id: service.id, name: service.name, amount: service.price, durationMins: service.durationMins,
  })
  await insertBooking({ id: BOOKINGS.binPaidUpcoming, userId: CUSTOMERS.binPaid.id,
    vehicleId: CUSTOMERS.binPaid.vehicleId, vendorId: VENDORS.binPaid.id,
    scheduledAt: daysAheadAt(3, 10), createdAt: daysAgo(40), status: 'confirmed',
    acceptedAt: daysAgo(40), items: [item(SERVICES.binPaidWash)],
    payment: { status: 'paid', txnId: 'pay_e2e_bin_paid', paidAt: daysAgo(40), gatewayMode: 'fake' } })
  await insertBooking({ id: BOOKINGS.binUnpaidUpcoming, userId: CUSTOMERS.binPaid.id,
    vehicleId: CUSTOMERS.binPaid.vehicleId, vendorId: VENDORS.binPaid.id,
    scheduledAt: daysAheadAt(4, 10), createdAt: daysAgo(40), status: 'pending',
    items: [item(SERVICES.binPaidWash)], payment: { status: 'pending' } })
  await insertBooking({ id: BOOKINGS.binHardTest, userId: CUSTOMERS.binHard.id,
    vehicleId: CUSTOMERS.binHard.vehicleId, vendorId: VENDORS.binHard.id,
    scheduledAt: daysAgo(44), createdAt: daysAgo(45), status: 'completed',
    items: [item(SERVICES.binHardWash)],
    payment: { status: 'paid', txnId: 'pay_e2e_bin_hard', paidAt: daysAgo(45), gatewayMode: 'fake' } })
  await insertBooking({ id: BOOKINGS.binTombLive, userId: CUSTOMERS.binTomb.id,
    vehicleId: CUSTOMERS.binTomb.vehicleId, vendorId: VENDORS.binTomb.id,
    scheduledAt: daysAgo(44), createdAt: daysAgo(45), status: 'completed',
    items: [item(SERVICES.binTombWash)],
    payment: { status: 'paid', txnId: 'pay_LiveBinK1', paidAt: daysAgo(45), gatewayMode: 'live' } })
  await insertBooking({ id: BOOKINGS.binTombTest, userId: CUSTOMERS.binTomb.id,
    vehicleId: CUSTOMERS.binTomb.vehicleId, vendorId: VENDORS.binTomb.id,
    scheduledAt: daysAgo(42), createdAt: daysAgo(43), status: 'completed',
    items: [item(SERVICES.binTombWash)],
    payment: { status: 'paid', txnId: 'pay_e2e_bin_tomb', paidAt: daysAgo(43), gatewayMode: 'fake' } })

  // Abandoned unpaid, test mode, long expired: nothing could still land on it.
  await db.insert(bookingIntents).values({
    id: BOOKING_INTENTS.binAbandoned, userId: CUSTOMERS.binHard.id, vendorId: VENDORS.binHard.id,
    serviceId: SERVICES.binHardWash.id, vehicleId: CUSTOMERS.binHard.vehicleId,
    bookingType: 'dropin', serviceDurationMins: SERVICES.binHardWash.durationMins,
    amount: SERVICES.binHardWash.price, subtotalAmount: SERVICES.binHardWash.price,
    paymentMethod: 'online', gatewayMode: 'test', gatewayTxnId: 'order_TestBinG1',
    status: 'pending', scheduledAt: daysAgo(40), createdAt: daysAgo(41), expiresAt: daysAgo(41),
  })
  await db.insert(bookingIntentItems).values({
    intentId: BOOKING_INTENTS.binAbandoned, serviceId: SERVICES.binHardWash.id,
    name: SERVICES.binHardWash.name, amount: SERVICES.binHardWash.price,
    durationMins: SERVICES.binHardWash.durationMins, sortOrder: 0,
  })
}

// ─── complaints ─────────────────────────────────────────────────────────────

/**
 * The complaint journey's booking: a finished, paid job at MAIN, which
 * CUSTOMERS.complaints raises a complaint about from its Help sheet. After
 * the people, garages and services it names, like every booking.
 */
async function seedComplaintRows() {
  await insertBooking({ id: BOOKINGS.complaintDone, userId: CUSTOMERS.complaints.id,
    vehicleId: CUSTOMERS.complaints.vehicleId, scheduledAt: daysAgo(2), createdAt: daysAgo(3),
    status: 'completed', acceptedAt: daysAgo(3), startedAt: daysAgo(2), completedAt: daysAgo(2),
    items: [washItem],
    payment: { status: 'paid', txnId: 'pay_e2e_complaint_done', paidAt: daysAgo(3), gatewayMode: 'fake' } })
}

/**
 * The Statistics fixtures (specs/admin/statistics-api.spec.ts): see STATS for
 * each booking and the figures they add up to. All at VENDORS.stats, which no
 * customer list shows and nobody else books, so the spec can ask for that
 * garage alone and assert exact numbers.
 */
async function seedStatsRows() {
  const garage = VENDORS.stats.id
  const customer = CUSTOMERS.stats
  await db.insert(userVehicles).values({
    id: customer.vehicleId, userId: customer.id, make: 'Hyundai', model: 'Creta', color: 'Grey',
    licensePlate: 'TN09ST0001', vehicleType: 'suv', isDefault: true,
  })
  await db.insert(vendors).values({
    id: garage, ownerId: STAFF.narrowOwner.id, businessName: VENDORS.stats.name,
    phone: '9000004500', address: '1, Stats Street, Tambaram', city: 'Chennai', pincode: '600045',
    lat: ORIGIN.lat - 0.6, lng: ORIGIN.lng - 0.2, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    // Not verified: in no list a customer sees.
    isVerified: false, doorstepEnabled: false, dropinEnabled: true,
    slotIntervalMins: 30, status: 'pending',
  })
  await db.insert(services).values([
    { id: SERVICES.statsWash.id, vendorId: garage, name: SERVICES.statsWash.name,
      category: 'car_wash', pricingType: 'flat', price: SERVICES.statsWash.price,
      durationMins: SERVICES.statsWash.durationMins, isActive: true },
    { id: SERVICES.statsDetail.id, vendorId: garage, name: SERVICES.statsDetail.name,
      category: 'detailing', pricingType: 'flat', price: SERVICES.statsDetail.price,
      durationMins: SERVICES.statsDetail.durationMins, isActive: true },
    { id: SERVICES.statsInspect.id, vendorId: garage, name: SERVICES.statsInspect.name,
      category: 'scratch_removal', pricingType: 'on_inspection', price: SERVICES.statsInspect.price,
      durationMins: SERVICES.statsInspect.durationMins, isActive: true },
  ])
  // Ended and switched off, so nobody can type them at checkout: they exist
  // for the two bookings that used them.
  await db.insert(discounts).values([
    { id: STATS.promo.id, code: STATS.promo.code, description: '₹200 off, paid by Detlio',
      discountType: 'fixed', amountOff: '200.00', vendorId: garage, fundedBy: 'platform',
      startsAt: daysAgo(40), endsAt: daysAgo(1), isActive: false },
    { id: STATS.garageDiscount.id, code: STATS.garageDiscount.code,
      description: '₹400 off, paid by the garage', discountType: 'fixed', amountOff: '400.00',
      vendorId: garage, fundedBy: 'vendor', startsAt: daysAgo(40), endsAt: daysAgo(1), isActive: false },
  ])

  const line = (service: { id: string; name: string; price: string; durationMins: number }) => ({
    id: service.id, name: service.name, amount: service.price, durationMins: service.durationMins,
  })
  const wash = line(SERVICES.statsWash)
  const base = { userId: customer.id, vehicleId: customer.vehicleId, vendorId: garage }
  // Made at 11:00 IST that many days ago; the slot is 10:00 the next day.
  const madeOn = (days: number) => daysAheadAt(-days, 11)
  const slotAfter = (days: number) => daysAheadAt(1 - days, 10)
  const paid = (days: number, n: number) =>
    ({ status: 'paid' as const, txnId: `pay_e2e_stats_${n}`, paidAt: madeOn(days) })
  const refunded = (days: number, n: number) => ({
    status: 'refunded' as const, txnId: `pay_e2e_stats_${n}`, paidAt: madeOn(days),
    refund: { ref: `rfnd_E2ESTATS${String(n).padStart(4, '0')}`, at: madeOn(days - 1) },
  })

  // Before the range: received 1–20, one a day from 61 days ago, then 21
  // and 22 in the period the range is compared with.
  const before: Array<[number, number]> = [
    ...Array.from({ length: 20 }, (_, i): [number, number] => [i + 1, 61 - i]),
    [21, 20],
    [22, 18],
  ]
  for (const [n, days] of before) {
    const id = STATS.received(n)
    const common = { ...base, id, items: [wash], createdAt: madeOn(days), scheduledAt: slotAfter(days) }
    if (n === 3 || n === 7) {
      await insertBooking({ ...common, status: 'cancelled', payment: refunded(days, n),
        cancellation: { by: 'vendor', reason: 'Fully booked that day', at: madeOn(days) } })
    } else if (n === 12) {
      await insertBooking({ ...common, status: 'cancelled', payment: refunded(days, n),
        cancellation: { by: 'user', reason: 'Plans changed', at: madeOn(days) } })
    } else {
      await insertBooking({ ...common, status: 'completed', payment: paid(days, n) })
    }
  }
  await insertBooking({ ...base, id: STATS.testOld, items: [wash], createdAt: madeOn(50),
    scheduledAt: slotAfter(50), status: 'completed', markedTestAt: madeOn(49),
    payment: { status: 'paid', txnId: 'pay_e2e_stats_test_old', paidAt: madeOn(50), gatewayMode: 'fake' } })
  await insertBooking({ ...base, id: STATS.unpaidOld, items: [wash], createdAt: madeOn(45),
    scheduledAt: slotAfter(45), status: 'cancelled', payment: { status: 'pending' },
    cancellation: { by: 'user', reason: 'Booked by mistake', at: madeOn(45) } })

  // In the range: 23 to 32, one a day from 12 days ago.
  const inRange = (n: number) => ({
    ...base, id: STATS.received(n), createdAt: madeOn(35 - n), scheduledAt: slotAfter(35 - n),
  })
  for (const n of [23, 24, 25, 26]) {
    await insertBooking({ ...inRange(n), items: [wash], status: 'completed', payment: paid(35 - n, n) })
  }
  await insertBooking({ ...inRange(27), items: [line(SERVICES.statsDetail)], status: 'completed',
    discount: { id: STATS.promo.id, code: STATS.promo.code, amount: '200.00', fundedBy: 'platform' },
    payment: paid(8, 27) })
  await insertBooking({ ...inRange(28), items: [line(SERVICES.statsDetail)], status: 'completed',
    discount: { id: STATS.garageDiscount.id, code: STATS.garageDiscount.code, amount: '400.00',
      fundedBy: 'vendor' },
    payment: paid(7, 28) })
  await insertBooking({ ...inRange(29), items: [line(SERVICES.statsInspect)], status: 'completed',
    payment: paid(6, 29) })
  await db.insert(bookingCharges).values({
    id: STATS.bill, bookingId: STATS.received(29), kind: 'final_bill',
    totalAmount: '1500.00', paidBefore: '300.00', amountDue: '1200.00',
    lines: [{ description: 'Scratch repair, rear door', amount: '1500.00' }],
    status: 'paid', paidAt: madeOn(5), createdAt: madeOn(5), updatedAt: madeOn(5),
  })
  // A stray payment: ₹1,300 paid on an earlier bill just as the garage
  // replaced it with the one above, and refunded in full. It paid for
  // nothing, so neither it nor its refund changes what was collected.
  await db.insert(bookingCharges).values({
    id: STATS.strayBill, bookingId: STATS.received(29), kind: 'final_bill',
    totalAmount: '1600.00', paidBefore: '300.00', amountDue: '1300.00',
    lines: [{ description: 'Scratch repair, rear door and bumper', amount: '1600.00' }],
    status: 'cancelled', gatewayOrderId: 'order_e2e_stats_stray_bill',
    gatewayPaymentId: 'pay_e2e_stats_stray_bill', paidAt: madeOn(5),
    refundedAmount: '1300.00', refundRef: 'rfnd_E2ESTATSB001', refundedAt: madeOn(4),
    refundedBy: 'E2E seed', createdAt: madeOn(6), updatedAt: madeOn(5),
  })
  await db.insert(refundRecords).values({
    kind: 'bill', targetId: STATS.strayBill, bookingId: STATS.received(29), amount: '1300.00',
    refundedBefore: '0.00', refundRef: 'rfnd_E2ESTATSB001', recordedBy: 'E2E seed',
    recordedAt: madeOn(4),
  })
  await insertBooking({ ...inRange(30), items: [wash], status: 'cancelled', payment: paid(5, 30),
    cancellation: { by: 'admin', noShow: 'customer', reason: 'Customer did not turn up', at: madeOn(4) } })
  await insertBooking({ ...inRange(31), items: [wash], status: 'cancelled', payment: refunded(4, 31),
    cancellation: { by: 'vendor', reason: 'Fully booked that day', at: madeOn(4) } })
  // Moved by the customer: the old row cancelled with its payment still
  // paid, the new one carrying it, as a reschedule leaves them.
  await insertBooking({ ...inRange(32), items: [wash], status: 'cancelled', payment: paid(3, 32),
    cancellation: { by: 'user', reason: 'Rescheduled to a new slot by the customer', at: madeOn(2) } })
  // The slot is two days on by the seeding machine's UTC date: between 18:30
  // and 24:00 UTC that is still tomorrow in India, never today, so it stays
  // after the spec's range (which ends today, IST) whenever CI runs.
  await insertBooking({ ...base, id: STATS.movedTo, items: [wash], createdAt: madeOn(2),
    scheduledAt: daysAheadAt(2, 10), status: 'confirmed', rescheduledFromId: STATS.received(32),
    rescheduleCount: 1, payment: paid(3, 32) })
  await db.insert(bookingReschedules).values({
    originalBookingId: STATS.received(32), fromBookingId: STATS.received(32),
    toBookingId: STATS.movedTo, userId: customer.id, reason: 'seed',
  })
  await insertBooking({ ...base, id: STATS.testInRange, items: [wash], createdAt: madeOn(8),
    scheduledAt: slotAfter(8), status: 'completed', markedTestAt: madeOn(7),
    payment: { status: 'paid', txnId: 'pay_e2e_stats_test_new', paidAt: madeOn(8), gatewayMode: 'fake' } })
  await insertBooking({ ...base, id: STATS.unpaidInRange, items: [wash], createdAt: madeOn(7),
    scheduledAt: slotAfter(7), status: 'cancelled', payment: { status: 'pending' },
    cancellation: { by: 'user', reason: 'Booked by mistake', at: madeOn(7) } })

  await db.insert(reviews).values([
    { id: STATS.reviews[0], bookingId: STATS.received(23), userId: customer.id, vendorId: garage,
      rating: 5, comment: 'Spotless.', createdAt: madeOn(10) },
    { id: STATS.reviews[1], bookingId: STATS.received(24), userId: customer.id, vendorId: garage,
      rating: 4, createdAt: madeOn(10) },
  ])

  // Two checkouts that never became a booking: one abandoned, one paid for
  // a slot that had filled, and refunded.
  const checkout = {
    userId: customer.id, vendorId: garage, serviceId: wash.id, vehicleId: customer.vehicleId,
    bookingType: 'dropin' as const, scheduledAt: slotAfter(6), serviceDurationMins: wash.durationMins,
    amount: wash.amount, subtotalAmount: wash.amount, paymentMethod: 'online' as const,
    createdAt: madeOn(6), expiresAt: new Date(madeOn(6).getTime() + 30 * MINUTE),
  }
  await db.insert(bookingIntents).values([
    { ...checkout, id: STATS.abandonedCheckout, gatewayTxnId: 'order_e2e_stats_abandoned',
      status: 'pending' },
    { ...checkout, id: STATS.failedCheckout, gatewayTxnId: 'order_e2e_stats_failed',
      status: 'failed', paymentRef: 'pay_e2e_stats_failed', failureReason: 'slot_full',
      refundedAmount: wash.amount, refundRef: 'rfnd_E2ESTATSF001', refundedAt: madeOn(5),
      refundedBy: 'E2E seed' },
  ])
  await db.insert(bookingIntentItems).values(
    [STATS.abandonedCheckout, STATS.failedCheckout].map((intentId) => ({
      intentId, serviceId: wash.id, name: wash.name, amount: wash.amount,
      durationMins: wash.durationMins, sortOrder: 0,
    }))
  )
  await db.insert(refundRecords).values({
    kind: 'checkout', targetId: STATS.failedCheckout, bookingId: null, amount: wash.amount,
    refundedBefore: '0.00', refundRef: 'rfnd_E2ESTATSF001', recordedBy: 'E2E seed',
    recordedAt: madeOn(5),
  })
}

// ─── garage payouts ─────────────────────────────────────────────────────────

/**
 * The payouts spec's garage (VENDORS.payouts): its owner's seat, one ₹500
 * wash, a UPI id to pay to, and CUSTOMERS.payouts' three bookings — two
 * payable (₹1,000 in all, its first two bookings, so free of commission) and
 * one still to come. After the people it names, like every booking.
 */
async function seedPayoutRows() {
  const garage = VENDORS.payouts.id
  await db.insert(vendors).values({
    id: garage, ownerId: STAFF.payoutsOwner.id, businessName: VENDORS.payouts.name,
    phone: '9000004600', address: '1, Payout Lane, Porur', city: 'Chennai', pincode: '600116',
    lat: ORIGIN.lat - 0.85, lng: ORIGIN.lng - 0.15, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    // Not verified: in no list a customer sees.
    isVerified: false, doorstepEnabled: false, dropinEnabled: true,
    slotIntervalMins: 30, status: 'pending',
  })
  await db.insert(userMemberMapping).values({
    vendorId: garage, userId: STAFF.payoutsOwner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(vendorWorkingHours).values(hoursFor(garage, '06:00:00', '22:00:00'))
  await db.insert(services).values({
    id: SERVICES.payoutsWash.id, vendorId: garage, name: SERVICES.payoutsWash.name,
    category: 'car_wash', pricingType: 'flat', price: SERVICES.payoutsWash.price,
    durationMins: SERVICES.payoutsWash.durationMins, isActive: true,
  })
  await db.insert(vendorPayoutAccounts).values({
    vendorId: garage, accountName: 'Payouts Test Garage', upiId: 'payoutsgarage@okaxis',
    updatedBy: 'E2E seed',
  })

  const customer = CUSTOMERS.payouts
  const base = { userId: customer.id, vehicleId: customer.vehicleId, vendorId: garage }
  const wash = {
    id: SERVICES.payoutsWash.id, name: SERVICES.payoutsWash.name,
    amount: SERVICES.payoutsWash.price, durationMins: SERVICES.payoutsWash.durationMins,
  }
  await insertBooking({ ...base, id: BOOKINGS.payoutDone, items: [wash],
    createdAt: daysAgo(4), scheduledAt: daysAgo(2), status: 'completed',
    acceptedAt: daysAgo(4), startedAt: daysAgo(2), completedAt: daysAgo(2),
    payment: { status: 'paid', txnId: 'pay_e2e_payout_done', paidAt: daysAgo(4), gatewayMode: 'fake' } })
  await insertBooking({ ...base, id: BOOKINGS.payoutNoShow, items: [wash],
    createdAt: daysAgo(3), scheduledAt: daysAgo(1), status: 'cancelled', acceptedAt: daysAgo(3),
    cancellation: { by: 'admin', onBehalfOf: 'detlio', noShow: 'customer', reason: 'Customer did not turn up',
      at: hoursAgo(20) },
    payment: { status: 'paid', txnId: 'pay_e2e_payout_noshow', paidAt: daysAgo(3), gatewayMode: 'fake' } })
  await insertBooking({ ...base, id: BOOKINGS.payoutUpcoming, items: [wash],
    createdAt: daysAgo(2), scheduledAt: daysAheadAt(1, 10), status: 'confirmed', acceptedAt: daysAgo(2),
    payment: { status: 'paid', txnId: 'pay_e2e_payout_upcoming', paidAt: daysAgo(2), gatewayMode: 'fake' } })
}

// ─── customer reach, part 2 ─────────────────────────────────────────────────

/**
 * Requests (0062): two doorstep garages that cover 5 km and stop short of
 * REQ_HOME (VENDORS.reqFirst, reqSecond), open every day, and the request
 * customers, each with a sedan and a pinned home at REQ_HOME. Ids 4400–4499.
 */
async function seedRequestRows() {
  const owner = STAFF.requestOwner.id
  const garages = [
    { vendor: VENDORS.reqFirst, pin: REQ_PINS.first, phone: '9000004441', service: SERVICES.reqFirstWash },
    { vendor: VENDORS.reqSecond, pin: REQ_PINS.second, phone: '9000004442', service: SERVICES.reqSecondWash },
  ]
  for (const g of garages) {
    await db.insert(vendors).values({
      id: g.vendor.id, ownerId: owner, businessName: g.vendor.name,
      phone: g.phone, address: '5, Request Road', city: 'Salem', pincode: '636001',
      lat: g.pin.lat, lng: g.pin.lng, geoSource: 'map_pin', geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan', 'suv'],
      isVerified: true, dropinEnabled: false, doorstepEnabled: true, doorstepRadiusKm: 5,
      slotIntervalMins: 30, status: 'active', bays: 2,
    })
    await db.insert(userMemberMapping).values({
      vendorId: g.vendor.id, userId: owner, role: 'vendor_admin', status: 'active',
    })
    await db.insert(vendorWorkingHours).values(hoursFor(g.vendor.id, '06:00:00', '22:00:00'))
    await db.insert(services).values({
      id: g.service.id, vendorId: g.vendor.id, name: g.service.name,
      description: 'A full foam wash at your door.', category: 'car_wash', pricingType: 'flat',
      price: g.service.price, durationMins: g.service.durationMins, isActive: true,
    })
  }

  const people = [CUSTOMERS.request, CUSTOMERS.requestForward, CUSTOMERS.requestLapse, CUSTOMERS.requestLimit]
  for (const [i, c] of people.entries()) {
    await db.insert(userVehicles).values({
      id: c.vehicleId, userId: c.id, make: 'Honda', model: 'City', color: 'White',
      licensePlate: `TN30RQ000${i + 1}`, vehicleType: 'sedan', isDefault: true,
    })
    await db.insert(userAddresses).values({
      id: c.addressId, userId: c.id, label: 'Home', address: `${i + 1}, Request Street`, city: 'Salem',
      lat: REQ_HOME.lat, lng: REQ_HOME.lng, geoSource: 'map_pin', isDefault: true,
    })
  }
}

/**
 * The free wash (0062): Chromepet's list already full (AREA_WAITLIST, 50
 * accounts, positions 1–50 with the free wash); Ambattur's launch garage
 * (VENDORS.areaLaunch, pinned there, active but not verified, so not
 * listed) with CUSTOMERS.freeWashLaunch first on Ambattur's list; and
 * CUSTOMERS.referral's recommendation, linked to VENDORS.reqSecond, where
 * they completed a paid booking after it. Ids 4440–4599.
 */
async function seedAreaRows() {
  await db.insert(users).values(
    AREA_WAITLIST.map((w) => ({
      id: w.id, name: w.name, phone: w.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const,
    }))
  )
  const [full] = await db.select().from(zones).where(eq(zones.slug, FREE_WASH_AREAS.full.slug))
  const [launch] = await db.select().from(zones).where(eq(zones.slug, FREE_WASH_AREAS.launch.slug))
  if (!full || !launch) throw new Error('0062 zones missing: run the migrations first')
  await db.insert(zoneSignups).values(
    AREA_WAITLIST.map((w, i) => ({
      userId: w.id, zoneId: full.id, position: i + 1, freeWash: true, createdAt: daysAgo(3),
    }))
  )
  await db.insert(zoneSignups).values({
    userId: CUSTOMERS.freeWashLaunch.id, zoneId: launch.id, position: 1, freeWash: true, createdAt: daysAgo(2),
  })

  await db.insert(vendors).values({
    id: VENDORS.areaLaunch.id, ownerId: STAFF.requestOwner.id, businessName: VENDORS.areaLaunch.name,
    phone: '9000004443', address: '9, Launch Street, Ambattur', city: 'Chennai', pincode: '600053',
    lat: AREA_LAUNCH_PIN.lat, lng: AREA_LAUNCH_PIN.lng, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    isVerified: false, dropinEnabled: true, doorstepEnabled: false,
    slotIntervalMins: 30, status: 'active', bays: 2,
  })
  await db.insert(userMemberMapping).values({
    vendorId: VENDORS.areaLaunch.id, userId: STAFF.requestOwner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(vendorWorkingHours).values(hoursFor(VENDORS.areaLaunch.id, '06:00:00', '22:00:00'))
  await db.insert(services).values({
    id: SERVICES.areaLaunchWash.id, vendorId: VENDORS.areaLaunch.id, name: SERVICES.areaLaunchWash.name,
    description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
    price: SERVICES.areaLaunchWash.price, durationMins: SERVICES.areaLaunchWash.durationMins, isActive: true,
  })

  for (const [i, c] of [CUSTOMERS.freeWashSign, CUSTOMERS.freeWashLate, CUSTOMERS.freeWashLaunch, CUSTOMERS.referral].entries()) {
    await db.insert(userVehicles).values({
      id: c.vehicleId, userId: c.id, make: 'Maruti', model: 'Swift', color: 'Red',
      licensePlate: `TN22FW000${i + 1}`, vehicleType: 'hatchback', isDefault: true,
    })
  }

  // At reqSecond, not MAIN: MAIN's figures are other specs' to assert.
  await db.insert(garageRecommendations).values({
    id: REFERRAL_RECOMMENDATION, userId: CUSTOMERS.referral.id, name: VENDORS.reqSecond.name,
    phone: '9840000001', status: 'joined', vendorId: VENDORS.reqSecond.id,
    createdAt: daysAgo(10), updatedAt: daysAgo(10),
  })
  const reqSecondItem = {
    id: SERVICES.reqSecondWash.id, name: SERVICES.reqSecondWash.name,
    amount: SERVICES.reqSecondWash.price, durationMins: SERVICES.reqSecondWash.durationMins,
  }
  await insertBooking({
    id: REFERRAL_BOOKING, userId: CUSTOMERS.referral.id, vehicleId: CUSTOMERS.referral.vehicleId,
    vendorId: VENDORS.reqSecond.id, items: [reqSecondItem], status: 'completed',
    scheduledAt: daysAgo(2), createdAt: daysAgo(3), acceptedAt: daysAgo(3), startedAt: daysAgo(2), completedAt: daysAgo(2),
    payment: { status: 'paid', txnId: 'pay_e2e_referral', paidAt: daysAgo(3) },
  })
}

// ─── pickup & drop ──────────────────────────────────────────────────────────

/**
 * Customer reach (0062): five live garages around REACH_HERE for the garage
 * list's "never empty" pieces (REACH_PINS says where each is and what it
 * shows), and CUSTOMERS.guestExisting's one saved car, for the guest
 * checkout's "Use saved". Ids 4300–4399, phones 90000043xx. Nothing books
 * at these garages but the specs that read them never pay, so they stay as
 * seeded.
 */
async function seedReachRows() {
  const owner = STAFF.reachOwner.id
  const garages = [
    {
      vendor: VENDORS.reachFar, pin: REACH_PINS.far, phone: '9000004311', service: SERVICES.reachFarWash,
      dropin: true, doorstep: false, doorstepRadiusKm: null, pickupRadiusKm: 10,
    },
    {
      vendor: VENDORS.reachDoorstep, pin: REACH_PINS.doorstep, phone: '9000004312', service: SERVICES.reachDoorstepWash,
      dropin: false, doorstep: true, doorstepRadiusKm: 8, pickupRadiusKm: null,
    },
    {
      vendor: VENDORS.reachPickup, pin: REACH_PINS.pickup, phone: '9000004313', service: SERVICES.reachPickupWash,
      dropin: false, doorstep: false, doorstepRadiusKm: null, pickupRadiusKm: 8,
    },
    {
      vendor: VENDORS.reachOutsideDoorstep, pin: REACH_PINS.outsideDoorstep, phone: '9000004314',
      service: SERVICES.reachOutsideDoorstepWash,
      dropin: false, doorstep: true, doorstepRadiusKm: 5, pickupRadiusKm: null,
    },
    {
      vendor: VENDORS.reachOutsidePickup, pin: REACH_PINS.outsidePickup, phone: '9000004315',
      service: SERVICES.reachOutsidePickupWash,
      dropin: false, doorstep: false, doorstepRadiusKm: null, pickupRadiusKm: 8,
    },
  ]
  for (const g of garages) {
    const collects = g.pickupRadiusKm !== null
    await db.insert(vendors).values({
      id: g.vendor.id, ownerId: owner, businessName: g.vendor.name,
      phone: g.phone, address: '3, Reach Road', city: 'Pudukkottai', pincode: '622001',
      lat: g.pin.lat, lng: g.pin.lng, geoSource: 'map_pin', geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan', 'suv'],
      isVerified: true, dropinEnabled: g.dropin, doorstepEnabled: g.doorstep,
      doorstepRadiusKm: g.doorstepRadiusKm,
      ...(collects
        ? {
            pickup: 'yes' as const, pickupRadiusKm: g.pickupRadiusKm,
            pickupTermsAcceptedAt: daysAgo(1), pickupTermsAcceptedBy: 'admin: E2E seed',
          }
        : {}),
      slotIntervalMins: 30, status: 'active', bays: 2,
    })
    await db.insert(userMemberMapping).values({
      vendorId: g.vendor.id, userId: owner, role: 'vendor_admin', status: 'active',
    })
    await db.insert(vendorWorkingHours).values(hoursFor(g.vendor.id, '06:00:00', '22:00:00'))
    await db.insert(services).values({
      id: g.service.id, vendorId: g.vendor.id, name: g.service.name,
      description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
      price: g.service.price, durationMins: g.service.durationMins, isActive: true,
    })
  }

  await db.insert(userVehicles).values({
    id: CUSTOMERS.guestExisting.vehicleId, userId: CUSTOMERS.guestExisting.id, make: 'Tata', model: 'Nexon',
    color: 'Blue', licensePlate: 'TN43GE0001', vehicleType: 'suv', isDefault: true,
  })
}

/**
 * Pickup & drop (0037): VENDORS.pickup, on with the responsibility terms on
 * file (pickup 'yes' alone is not on), collecting within 8 km of PICKUP_PIN;
 * and CUSTOMERS.pickup, whose one car and pinned default address
 * (ADDRESSES.pickupHome, ~1.7 km away) are what a pickup booking needs.
 * After the people it names, like every garage seeded on its own.
 */
async function seedPickupRows() {
  const garage = VENDORS.pickup.id
  await db.insert(vendors).values({
    id: garage, ownerId: STAFF.pickupOwner.id, businessName: VENDORS.pickup.name,
    phone: '9000004800', address: '1, Pickup Road, Kelambakkam', city: 'Chennai', pincode: '603103',
    lat: PICKUP_PIN.lat, lng: PICKUP_PIN.lng, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    isVerified: true, doorstepEnabled: false, dropinEnabled: true,
    pickup: 'yes', pickupRadiusKm: 8,
    pickupTermsAcceptedAt: daysAgo(1), pickupTermsAcceptedBy: 'admin: E2E seed',
    slotIntervalMins: 30, status: 'active', bays: 5,
  })
  await db.insert(userMemberMapping).values({
    vendorId: garage, userId: STAFF.pickupOwner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(vendorWorkingHours).values(hoursFor(garage, '06:00:00', '22:00:00'))
  await db.insert(services).values({
    id: SERVICES.pickupWash.id, vendorId: garage, name: SERVICES.pickupWash.name,
    description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
    price: SERVICES.pickupWash.price, durationMins: SERVICES.pickupWash.durationMins, isActive: true,
  })

  await db.insert(userVehicles).values({
    id: CUSTOMERS.pickup.vehicleId, userId: CUSTOMERS.pickup.id, make: 'Tata', model: 'Altroz',
    color: 'Black', licensePlate: 'TN24PD0001', vehicleType: 'hatchback', isDefault: true,
  })
  await db.insert(userAddresses).values({
    id: ADDRESSES.pickupHome, userId: CUSTOMERS.pickup.id, label: PICKUP_HOME.label,
    address: PICKUP_HOME.address, city: 'Chennai',
    lat: PICKUP_HOME.lat, lng: PICKUP_HOME.lng, geoSource: 'map_pin', isDefault: true,
  })
}

/**
 * Garage documents (0043): VENDORS.documents with its owner's and an
 * operator's seat, hours and one service, and no documents yet (the spec
 * uploads them). Every id and phone is in the 2300–2399 / 90000023xx range
 * reserved for this feature. Garage before seats and services, as the
 * foreign keys need; the people are seeded with everyone else.
 */
async function seedDocumentRows() {
  const garage = VENDORS.documents.id
  await db.insert(vendors).values({
    id: garage, ownerId: STAFF.documentsOwner.id, businessName: VENDORS.documents.name,
    phone: '9000002300', address: '5, Document Lane, Chengalpattu', city: 'Chennai', pincode: '603002',
    lat: DOCUMENTS_PIN.lat, lng: DOCUMENTS_PIN.lng, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    isVerified: true, doorstepEnabled: false, dropinEnabled: true,
    slotIntervalMins: 30, status: 'active', bays: 1,
  })
  await db.insert(userMemberMapping).values([
    { vendorId: garage, userId: STAFF.documentsOwner.id, role: 'vendor_admin', status: 'active' },
    { vendorId: garage, userId: STAFF.documentsOperator.id, role: 'vendor_operator', status: 'active' },
  ])
  await db.insert(vendorWorkingHours).values(hoursFor(garage, '06:00:00', '22:00:00'))
  await db.insert(services).values({
    id: SERVICES.documentsWash.id, vendorId: garage, name: SERVICES.documentsWash.name,
    description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
    price: SERVICES.documentsWash.price, durationMins: SERVICES.documentsWash.durationMins, isActive: true,
  })
}

/**
 * Garage documents for a doorstep-only garage (no shop, so its shop photo is
 * optional): VENDORS.documentsDoorstep with its owner's seat and one service.
 * Pending and not verified so no customer list shows it. The 2300–2399 range.
 */
async function seedDocumentDoorstepRows() {
  const garage = VENDORS.documentsDoorstep.id
  await db.insert(vendors).values({
    id: garage, ownerId: STAFF.documentsDoorstepOwner.id, businessName: VENDORS.documentsDoorstep.name,
    phone: '9000002305', address: '6, Doorstep Lane, Chengalpattu', city: 'Chennai', pincode: '603002',
    lat: DOCUMENTS_PIN.lat + 0.02, lng: DOCUMENTS_PIN.lng, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    isVerified: false, doorstepEnabled: true, dropinEnabled: false, doorstepRadiusKm: 10,
    slotIntervalMins: 30, status: 'pending', bays: 1,
  })
  await db.insert(userMemberMapping).values({
    vendorId: garage, userId: STAFF.documentsDoorstepOwner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(vendorWorkingHours).values(hoursFor(garage, '06:00:00', '22:00:00'))
  await db.insert(services).values({
    id: SERVICES.documentsDoorstepWash.id, vendorId: garage, name: SERVICES.documentsDoorstepWash.name,
    description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
    price: SERVICES.documentsDoorstepWash.price, durationMins: SERVICES.documentsDoorstepWash.durationMins, isActive: true,
  })
}

/**
 * Browser notifications (0044): VENDORS.push with its owner's and an
 * operator's seat, pending and unverified so no customer sees it. Every id
 * and phone is in the 2400–2499 / 90000024xx range reserved for this
 * feature; the people are seeded with everyone else.
 */
async function seedPushRows() {
  const garage = VENDORS.push.id
  await db.insert(vendors).values({
    id: garage, ownerId: STAFF.pushOwner.id, businessName: VENDORS.push.name,
    phone: '9000002400', address: '7, Bell Street, Chengalpattu', city: 'Chennai', pincode: '603002',
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    isVerified: false, doorstepEnabled: false, dropinEnabled: true,
    slotIntervalMins: 30, status: 'pending', bays: 1,
  })
  await db.insert(userMemberMapping).values([
    { vendorId: garage, userId: STAFF.pushOwner.id, role: 'vendor_admin', status: 'active' },
    { vendorId: garage, userId: STAFF.pushOperator.id, role: 'vendor_operator', status: 'active' },
  ])
}

/**
 * Suggested times and extra work (0041), on a garage of their own so nothing
 * else books its bays: VENDORS.proposals with its owner's seat, hours and
 * one service, the three customers' cars, and their bookings. Every id and
 * phone is in the 2100–2199 / 90000021xx range reserved for this feature.
 * Garage before services before bookings, as the foreign keys need.
 */
async function seedProposalRows() {
  const garage = VENDORS.proposals.id
  await db.insert(vendors).values({
    id: garage, ownerId: STAFF.proposalsOwner.id, businessName: VENDORS.proposals.name,
    phone: '9000002100', address: '3, Proposal Street, Chengalpattu', city: 'Chennai', pincode: '603001',
    lat: PROPOSALS_PIN.lat, lng: PROPOSALS_PIN.lng, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    isVerified: true, doorstepEnabled: false, dropinEnabled: true,
    slotIntervalMins: 30, status: 'active', bays: 2,
  })
  await db.insert(userMemberMapping).values({
    vendorId: garage, userId: STAFF.proposalsOwner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(vendorWorkingHours).values(hoursFor(garage, '06:00:00', '22:00:00'))
  await db.insert(services).values({
    id: SERVICES.proposalsWash.id, vendorId: garage, name: SERVICES.proposalsWash.name,
    description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
    price: SERVICES.proposalsWash.price, durationMins: SERVICES.proposalsWash.durationMins, isActive: true,
  })

  const customers = [CUSTOMERS.proposalPicker, CUSTOMERS.proposalDecliner, CUSTOMERS.extraWorkPayer]
  await db.insert(userVehicles).values(
    customers.map((c, i) => ({
      id: c.vehicleId, userId: c.id, make: 'Maruti', model: 'Baleno', color: 'White',
      licensePlate: `TN21PX${String(i).padStart(4, '0')}`, vehicleType: 'hatchback' as const, isDefault: true,
    }))
  )

  const wash = {
    id: SERVICES.proposalsWash.id, name: SERVICES.proposalsWash.name,
    amount: SERVICES.proposalsWash.price, durationMins: SERVICES.proposalsWash.durationMins,
  }
  await insertBooking({
    id: BOOKINGS.proposalPick, userId: CUSTOMERS.proposalPicker.id, vendorId: garage,
    vehicleId: CUSTOMERS.proposalPicker.vehicleId, scheduledAt: tomorrowAt(10), status: 'pending',
    items: [wash], payment: { status: 'paid', txnId: 'pay_seed_proposal_pick', gatewayMode: 'fake' },
    createdAt: hoursAgo(1),
  })
  await insertBooking({
    id: BOOKINGS.proposalDecline, userId: CUSTOMERS.proposalDecliner.id, vendorId: garage,
    vehicleId: CUSTOMERS.proposalDecliner.vehicleId, scheduledAt: tomorrowAt(12), status: 'pending',
    items: [wash], payment: { status: 'paid', txnId: 'pay_seed_proposal_decline', gatewayMode: 'fake' },
    createdAt: hoursAgo(1),
  })
  await insertBooking({
    id: BOOKINGS.extraWorkJob, userId: CUSTOMERS.extraWorkPayer.id, vendorId: garage,
    vehicleId: CUSTOMERS.extraWorkPayer.vehicleId, scheduledAt: anHourAgo(), status: 'in_progress',
    items: [wash], payment: { status: 'paid', txnId: 'pay_seed_extra_work', gatewayMode: 'fake' },
    createdAt: daysAgo(1), acceptedAt: hoursAgo(3), startedAt: anHourAgo(),
  })
}

/**
 * The garage response deadline (0042), on garages of their own far from
 * every other: VENDORS.response with its owner's seat, hours and one wash,
 * and its neighbour VENDORS.responseOther (the suggestion), then the
 * customer's car and the overdue booking. Every id and phone is in the
 * 2200–2299 / 90000022xx range reserved for this feature. Garages before
 * services before the car before the booking, as the foreign keys need.
 */
async function seedResponseDeadlineRows() {
  const garages = [
    { vendor: VENDORS.response, pin: RESPONSE_PIN, phone: '9000002200', service: SERVICES.responseWash },
    { vendor: VENDORS.responseOther, pin: RESPONSE_OTHER_PIN, phone: '9000002210', service: SERVICES.responseOtherWash },
  ]
  for (const { vendor, pin, phone, service } of garages) {
    await db.insert(vendors).values({
      id: vendor.id, ownerId: STAFF.responseOwner.id, businessName: vendor.name,
      phone, address: '7, Deadline Road, Tindivanam', city: 'Chennai', pincode: '604001',
      lat: pin.lat, lng: pin.lng, geoSource: 'map_pin', geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan', 'suv'],
      isVerified: true, doorstepEnabled: false, dropinEnabled: true,
      slotIntervalMins: 30, status: 'active', bays: 1,
    })
    await db.insert(userMemberMapping).values({
      vendorId: vendor.id, userId: STAFF.responseOwner.id, role: 'vendor_admin', status: 'active',
    })
    await db.insert(vendorWorkingHours).values(hoursFor(vendor.id, '06:00:00', '22:00:00'))
    await db.insert(services).values({
      id: service.id, vendorId: vendor.id, name: service.name,
      description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
      price: service.price, durationMins: service.durationMins, isActive: true,
    })
  }

  const customer = CUSTOMERS.notAccepted
  await db.insert(userVehicles).values({
    id: customer.vehicleId, userId: customer.id, make: 'Hyundai', model: 'i20', color: 'Grey',
    licensePlate: 'TN22RD0001', vehicleType: 'hatchback', isDefault: true,
  })

  const paidAt = new Date(now.getTime() - 45 * MINUTE)
  await insertBooking({
    id: BOOKINGS.notAccepted, userId: customer.id, vendorId: VENDORS.response.id,
    vehicleId: customer.vehicleId, scheduledAt: tomorrowAt(15), status: 'pending',
    items: [{
      id: SERVICES.responseWash.id, name: SERVICES.responseWash.name,
      amount: SERVICES.responseWash.price, durationMins: SERVICES.responseWash.durationMins,
    }],
    payment: { status: 'paid', txnId: 'pay_seed_not_accepted', gatewayMode: 'fake', paidAt },
    createdAt: paidAt,
    // Due later: the spec makes it 15 minutes overdue itself, inside the
    // cron lock (apps/e2e/support/db.ts withCronLock), so another spec's
    // cron run can't cancel it first.
    respondBy: new Date(now.getTime() + 6 * 60 * MINUTE),
  })
}

/**
 * Job photo standards (0045): VENDORS.photos with its owner's seat, hours
 * and one wash, pending and unverified so no customer list shows it; the
 * customer's car; and BOOKINGS.photosJob, accepted, paid, not started. Every
 * id and phone is in the 2500–2599 / 90000025xx range reserved for this
 * feature. Garage before service before car before booking, as the foreign
 * keys need; the people are seeded with everyone else.
 */
async function seedPhotoStandardRows() {
  const garage = VENDORS.photos.id
  await db.insert(vendors).values({
    id: garage, ownerId: STAFF.photosOwner.id, businessName: VENDORS.photos.name,
    phone: '9000002500', address: '9, Shutter Street, Chengalpattu', city: 'Chennai', pincode: '603002',
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    isVerified: false, doorstepEnabled: false, dropinEnabled: true,
    slotIntervalMins: 30, status: 'pending', bays: 1,
  })
  await db.insert(userMemberMapping).values({
    vendorId: garage, userId: STAFF.photosOwner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(vendorWorkingHours).values(hoursFor(garage, '06:00:00', '22:00:00'))
  await db.insert(services).values({
    id: SERVICES.photosWash.id, vendorId: garage, name: SERVICES.photosWash.name,
    description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
    price: SERVICES.photosWash.price, durationMins: SERVICES.photosWash.durationMins, isActive: true,
  })

  const customer = CUSTOMERS.photos
  await db.insert(userVehicles).values({
    id: customer.vehicleId, userId: customer.id, make: 'Honda', model: 'Amaze', color: 'Blue',
    licensePlate: 'TN25PS0001', vehicleType: 'sedan', isDefault: true,
  })

  await insertBooking({
    id: BOOKINGS.photosJob, userId: customer.id, vendorId: garage,
    vehicleId: customer.vehicleId, scheduledAt: tomorrowAt(11), status: 'confirmed',
    items: [{
      id: SERVICES.photosWash.id, name: SERVICES.photosWash.name,
      amount: SERVICES.photosWash.price, durationMins: SERVICES.photosWash.durationMins,
    }],
    payment: { status: 'paid', txnId: 'pay_seed_photos_job', gatewayMode: 'fake' },
    createdAt: hoursAgo(2), acceptedAt: hoursAgo(1),
  })
}

/**
 * Car history and service reminders (0046): VENDORS.carHistory with its
 * owner's seat and two services (pending and unverified, so no customer sees
 * it), CUSTOMERS.carHistory's car, two completed paid jobs on it (a coating,
 * then a wash), a cancelled one, and the coating's maintenance-wash reminder
 * due in 3 days. The wash is more than 30 days before that, so it does not
 * answer the reminder. Every id and phone is in the 2600–2699 / 90000026xx
 * range reserved for this feature.
 */
async function seedCarHistoryRows() {
  const garage = VENDORS.carHistory.id
  const customer = CUSTOMERS.carHistory
  await db.insert(vendors).values({
    id: garage, ownerId: STAFF.carHistoryOwner.id, businessName: VENDORS.carHistory.name,
    phone: '9000002610', address: '9, History Lane, Chengalpattu', city: 'Chennai', pincode: '603003',
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    isVerified: false, doorstepEnabled: false, dropinEnabled: true,
    slotIntervalMins: 30, status: 'pending', bays: 1,
  })
  await db.insert(userMemberMapping).values({
    vendorId: garage, userId: STAFF.carHistoryOwner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(services).values([
    {
      id: SERVICES.carHistoryWash.id, vendorId: garage, name: SERVICES.carHistoryWash.name,
      description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
      price: SERVICES.carHistoryWash.price, durationMins: SERVICES.carHistoryWash.durationMins, isActive: true,
    },
    {
      id: SERVICES.carHistoryCoating.id, vendorId: garage, name: SERVICES.carHistoryCoating.name,
      description: 'A ceramic coating over a polished finish.', category: 'coating', pricingType: 'flat',
      price: SERVICES.carHistoryCoating.price, durationMins: SERVICES.carHistoryCoating.durationMins, isActive: true,
    },
  ])
  await db.insert(userVehicles).values({
    id: customer.vehicleId, userId: customer.id, make: 'Kia', model: 'Seltos', color: 'Black',
    licensePlate: 'TN26KH0001', vehicleType: 'suv', isDefault: true,
  })

  const item = (service: { id: string; name: string; price: string; durationMins: number }) => ({
    id: service.id, name: service.name, amount: service.price, durationMins: service.durationMins,
  })
  const done = (days: number) => ({
    scheduledAt: daysAgo(days), createdAt: daysAgo(days + 2),
    acceptedAt: daysAgo(days + 1), startedAt: daysAgo(days), completedAt: new Date(daysAgo(days).getTime() + 2 * HOUR),
  })
  await insertBooking({
    id: BOOKINGS.carHistoryCoating, userId: customer.id, vendorId: garage, vehicleId: customer.vehicleId,
    status: 'completed', items: [item(SERVICES.carHistoryCoating)],
    payment: { status: 'paid', txnId: 'pay_seed_history_coating', gatewayMode: 'fake', paidAt: daysAgo(89) },
    ...done(87),
  })
  await insertBooking({
    id: BOOKINGS.carHistoryWash, userId: customer.id, vendorId: garage, vehicleId: customer.vehicleId,
    status: 'completed', items: [item(SERVICES.carHistoryWash)],
    payment: { status: 'paid', txnId: 'pay_seed_history_wash', gatewayMode: 'fake', paidAt: daysAgo(42) },
    ...done(40),
  })
  await insertBooking({
    id: BOOKINGS.carHistoryCancelled, userId: customer.id, vendorId: garage, vehicleId: customer.vehicleId,
    scheduledAt: daysAgo(10), status: 'cancelled', items: [item(SERVICES.carHistoryWash)],
    createdAt: daysAgo(12),
    cancellation: { by: 'user', reason: 'Plans changed', at: daysAgo(11) },
  })
  await db.insert(vehicleServiceReminders).values({
    id: SERVICE_REMINDERS.carHistoryMaintenance, userId: customer.id, vehicleId: customer.vehicleId,
    kind: 'maintenance_wash', dueOn: istDate(3), sourceBookingId: BOOKINGS.carHistoryCoating,
  })
}

/**
 * "Notify me if a slot opens" (0047), on a garage of its own so nothing else
 * books its day: VENDORS.slotAlerts with its owner's seat, hours, one bay,
 * one job a day and one wash, the holder's car, and the booking that fills
 * the day two days ahead. Every id and phone is in the 2700–2799 /
 * 90000027xx range reserved for this feature. Garage before service before
 * the car before the booking, as the foreign keys need.
 */
async function seedSlotAlertRows() {
  const garage = VENDORS.slotAlerts.id
  await db.insert(vendors).values({
    id: garage, ownerId: STAFF.slotAlertsOwner.id, businessName: VENDORS.slotAlerts.name,
    phone: '9000002710', address: '9, Waiting Street, Chidambaram', city: 'Chennai', pincode: '608001',
    lat: SLOT_ALERTS_PIN.lat, lng: SLOT_ALERTS_PIN.lng, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    isVerified: true, doorstepEnabled: false, dropinEnabled: true,
    slotIntervalMins: 60, status: 'active', bays: 1, jobsPerDay: 1,
  })
  await db.insert(userMemberMapping).values({
    vendorId: garage, userId: STAFF.slotAlertsOwner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(vendorWorkingHours).values(hoursFor(garage, '06:00:00', '22:00:00'))
  const wash = SERVICES.slotAlertsWash
  await db.insert(services).values({
    id: wash.id, vendorId: garage, name: wash.name,
    description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
    price: wash.price, durationMins: wash.durationMins, isActive: true,
  })

  const holder = CUSTOMERS.slotHolder
  await db.insert(userVehicles).values({
    id: holder.vehicleId, userId: holder.id, make: 'Honda', model: 'Amaze', color: 'Blue',
    licensePlate: 'TN31SA0001', vehicleType: 'sedan', isDefault: true,
  })
  await insertBooking({
    id: BOOKINGS.slotAlertsHeld, userId: holder.id, vendorId: garage,
    vehicleId: holder.vehicleId, scheduledAt: daysAheadAt(2, 10), status: 'pending',
    items: [{ id: wash.id, name: wash.name, amount: wash.price, durationMins: wash.durationMins }],
    payment: { status: 'paid', txnId: 'pay_seed_slot_alerts_held', gatewayMode: 'fake' },
    createdAt: hoursAgo(1),
  })
}

/**
 * The Service History certificate (0053): VENDORS.certificate with its
 * owner's seat and two services (pending and unverified, so no customer sees
 * it), CUSTOMERS.certificate's car, two completed paid jobs on it (a polish,
 * then a wash) and a cancelled one. No share link is seeded: the spec makes
 * it. Every id and phone is in the 3300–3399 / 90000033xx range reserved for
 * this feature.
 */
async function seedCertificateRows() {
  const garage = VENDORS.certificate.id
  const customer = CUSTOMERS.certificate
  await db.insert(vendors).values({
    id: garage, ownerId: STAFF.certificateOwner.id, businessName: VENDORS.certificate.name,
    phone: '9000003310', address: '3, Record Street, Madurantakam', city: 'Chennai', pincode: '603306',
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    isVerified: false, doorstepEnabled: false, dropinEnabled: true,
    slotIntervalMins: 30, status: 'pending', bays: 1,
  })
  await db.insert(userMemberMapping).values({
    vendorId: garage, userId: STAFF.certificateOwner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(services).values([
    {
      id: SERVICES.certificateWash.id, vendorId: garage, name: SERVICES.certificateWash.name,
      description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
      price: SERVICES.certificateWash.price, durationMins: SERVICES.certificateWash.durationMins, isActive: true,
    },
    {
      id: SERVICES.certificatePolish.id, vendorId: garage, name: SERVICES.certificatePolish.name,
      description: 'A machine polish of the paintwork.', category: 'detailing', pricingType: 'flat',
      price: SERVICES.certificatePolish.price, durationMins: SERVICES.certificatePolish.durationMins, isActive: true,
    },
  ])
  await db.insert(userVehicles).values({
    id: customer.vehicleId, userId: customer.id, make: 'Maruti', model: 'Baleno', color: 'Blue',
    licensePlate: 'TN09AB3301', vehicleType: 'hatchback', isDefault: true,
  })

  const item = (service: { id: string; name: string; price: string; durationMins: number }) => ({
    id: service.id, name: service.name, amount: service.price, durationMins: service.durationMins,
  })
  const done = (days: number) => ({
    scheduledAt: daysAgo(days), createdAt: daysAgo(days + 2),
    acceptedAt: daysAgo(days + 1), startedAt: daysAgo(days), completedAt: new Date(daysAgo(days).getTime() + 2 * HOUR),
  })
  await insertBooking({
    id: BOOKINGS.certificatePolish, userId: customer.id, vendorId: garage, vehicleId: customer.vehicleId,
    status: 'completed', items: [item(SERVICES.certificatePolish)],
    payment: { status: 'paid', txnId: 'pay_seed_certificate_polish', gatewayMode: 'fake', paidAt: daysAgo(62) },
    ...done(60),
  })
  await insertBooking({
    id: BOOKINGS.certificateWash, userId: customer.id, vendorId: garage, vehicleId: customer.vehicleId,
    status: 'completed', items: [item(SERVICES.certificateWash)],
    payment: { status: 'paid', txnId: 'pay_seed_certificate_wash', gatewayMode: 'fake', paidAt: daysAgo(14) },
    ...done(12),
  })
  await insertBooking({
    id: BOOKINGS.certificateCancelled, userId: customer.id, vendorId: garage, vehicleId: customer.vehicleId,
    scheduledAt: daysAgo(5), status: 'cancelled', items: [item(SERVICES.certificateWash)],
    createdAt: daysAgo(7),
    cancellation: { by: 'user', reason: 'Plans changed', at: daysAgo(6) },
    })
}

/**
 * Contact windows: VENDORS.contact with its owner's seat, hours and one wash
 * (pending and unverified, so no customer list shows it), CUSTOMERS.contact's
 * car, and four paid washes there, one inside the window and three outside
 * (see BOOKINGS.contactSoon). Every id and phone is in the 3400–3499 /
 * 90000034xx range reserved for this feature.
 */
/**
 * The six-tap checkout (specs/users/checkout-six-taps.spec.ts): CUSTOMERS.sixTap
 * and one default car, so Home's Book a wash opens checkout with the car
 * chosen. Nothing else: the spec books MAIN's Express Wash itself.
 */
async function seedSixTapRows() {
  const customer = CUSTOMERS.sixTap
  await db.insert(userVehicles).values({
    id: customer.vehicleId, userId: customer.id, make: 'Hyundai', model: 'Venue', color: 'Grey',
    licensePlate: 'TN09ST4001', vehicleType: 'hatchback', isDefault: true,
  })
}

async function seedContactWindowRows() {
  const garage = VENDORS.contact.id
  const customer = CUSTOMERS.contact
  await db.insert(vendors).values({
    id: garage, ownerId: STAFF.contactOwner.id, businessName: VENDORS.contact.name,
    phone: CONTACT_GARAGE.phone, whatsapp: CONTACT_GARAGE.whatsapp,
    address: '3, Window Street, Adyar', city: 'Chennai', pincode: '600020',
    lat: 13.0067, lng: 80.2571,
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    isVerified: false, doorstepEnabled: true, dropinEnabled: true,
    slotIntervalMins: 30, status: 'pending', bays: 2,
  })
  await db.insert(userMemberMapping).values({
    vendorId: garage, userId: STAFF.contactOwner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(vendorWorkingHours).values(hoursFor(garage, '06:00:00', '22:00:00'))
  await db.insert(services).values({
    id: SERVICES.contactWash.id, vendorId: garage, name: SERVICES.contactWash.name,
    description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
    price: SERVICES.contactWash.price, durationMins: SERVICES.contactWash.durationMins, isActive: true,
  })
  await db.insert(userVehicles).values({
    id: customer.vehicleId, userId: customer.id, make: 'Hyundai', model: 'i20', color: 'White',
    licensePlate: 'TN07CW0001', vehicleType: 'hatchback', isDefault: true,
  })

  const items = [{
    id: SERVICES.contactWash.id, name: SERVICES.contactWash.name,
    amount: SERVICES.contactWash.price, durationMins: SERVICES.contactWash.durationMins,
  }]
  const common = { userId: customer.id, vendorId: garage, vehicleId: customer.vehicleId, items }

  // In an hour: inside the window, so both numbers show.
  await insertBooking({
    ...common, id: BOOKINGS.contactSoon, scheduledAt: insideCutoff(), status: 'confirmed',
    payment: { status: 'paid', txnId: 'pay_seed_contact_soon', gatewayMode: 'fake' },
    createdAt: daysAgo(1), acceptedAt: hoursAgo(20),
  })
  // Two days ahead: the numbers show 2 hours before.
  await insertBooking({
    ...common, id: BOOKINGS.contactLater, scheduledAt: daysAheadAt(2, 11), status: 'confirmed',
    payment: { status: 'paid', txnId: 'pay_seed_contact_later', gatewayMode: 'fake' },
    createdAt: daysAgo(1), acceptedAt: hoursAgo(20),
  })
  // Done three hours ago: the hour after has passed, so both are hidden.
  await insertBooking({
    ...common, id: BOOKINGS.contactDone, scheduledAt: hoursAgo(4), status: 'completed',
    payment: { status: 'paid', txnId: 'pay_seed_contact_done', gatewayMode: 'fake' },
    createdAt: daysAgo(2), acceptedAt: daysAgo(1), startedAt: hoursAgo(4), completedAt: hoursAgo(3),
  })
  // Pending, at the customer's door, tomorrow: the garage plans the route
  // from the address now, and calls from 2 hours before.
  await insertBooking({
    ...common, id: BOOKINGS.contactDoorstep, scheduledAt: tomorrowAt(15), status: 'pending',
    doorstep: { ...CONTACT_DOORSTEP },
    payment: { status: 'paid', txnId: 'pay_seed_contact_doorstep', gatewayMode: 'fake' },
    createdAt: hoursAgo(1),
  })
}

/**
 * The garage's Today view and job page (specs/vendors/today.spec.ts): one
 * garage of its own, five jobs, one in each list (see BOOKINGS.today*).
 * Ids 3900–3999 and phones 90000039xx only.
 */
async function seedTodayRows() {
  const garage = VENDORS.today.id
  const customer = CUSTOMERS.today
  await db.insert(vendors).values({
    id: garage,
    ownerId: STAFF.todayOwner.id,
    businessName: VENDORS.today.name,
    phone: '9000003910',
    address: '9, Today Street, Adyar',
    city: 'Chennai',
    pincode: '600020',
    lat: 13.0067,
    lng: 80.2571,
    vehicleTypes: ['hatchback', 'sedan', 'suv'],
    isVerified: false,
    doorstepEnabled: false,
    dropinEnabled: true,
    slotIntervalMins: 30,
    status: 'pending',
    bays: 2,
  })
  await db.insert(userMemberMapping).values({
    vendorId: garage,
    userId: STAFF.todayOwner.id,
    role: 'vendor_admin',
    status: 'active',
  })
  await db
    .insert(vendorWorkingHours)
    .values(hoursFor(garage, '06:00:00', '22:00:00'))
  await db.insert(services).values({
    id: SERVICES.todayWash.id,
    vendorId: garage,
    name: SERVICES.todayWash.name,
    description: 'An exterior foam wash and dry.',
    category: 'car_wash',
    pricingType: 'flat',
    price: SERVICES.todayWash.price,
    durationMins: SERVICES.todayWash.durationMins,
    isActive: true,
  })
  await db.insert(userVehicles).values({
    id: customer.vehicleId,
    userId: customer.id,
    make: 'Honda',
    model: 'City',
    color: 'Silver',
    licensePlate: 'TN01BQ5521',
    vehicleType: 'sedan',
    isDefault: true,
  })

  const items = [
    {
      id: SERVICES.todayWash.id,
      name: SERVICES.todayWash.name,
      amount: SERVICES.todayWash.price,
      durationMins: SERVICES.todayWash.durationMins,
    },
  ]
  const common = {
    userId: customer.id,
    vendorId: garage,
    vehicleId: customer.vehicleId,
    items,
  }

  await insertBooking({
    ...common,
    id: BOOKINGS.todayWorking,
    scheduledAt: hoursAgo(1),
    status: 'in_progress',
    payment: {
      status: 'paid',
      txnId: 'pay_seed_today_working',
      gatewayMode: 'fake',
    },
    createdAt: daysAgo(1),
    acceptedAt: hoursAgo(20),
    startedAt: hoursAgo(1),
  })
  await insertBooking({
    ...common,
    id: BOOKINGS.todayLate,
    scheduledAt: hoursAgo(1),
    status: 'confirmed',
    payment: {
      status: 'paid',
      txnId: 'pay_seed_today_late',
      gatewayMode: 'fake',
    },
    createdAt: daysAgo(1),
    acceptedAt: hoursAgo(20),
  })
  await insertBooking({
    ...common,
    id: BOOKINGS.todayAnswer,
    scheduledAt: daysAheadAt(2, 11),
    status: 'pending',
    payment: {
      status: 'paid',
      txnId: 'pay_seed_today_answer',
      gatewayMode: 'fake',
    },
    createdAt: hoursAgo(1),
  })
  // Three hours to answer: far enough that no run's cron reaches it.
  await db
    .update(bookings)
    .set({ respondBy: new Date(now.getTime() + 3 * HOUR) })
    .where(eq(bookings.id, BOOKINGS.todayAnswer))
  await insertBooking({
    ...common,
    id: BOOKINGS.todayLater,
    scheduledAt: daysAheadAt(4, 10),
    status: 'confirmed',
    payment: {
      status: 'paid',
      txnId: 'pay_seed_today_later',
      gatewayMode: 'fake',
    },
    createdAt: daysAgo(1),
    acceptedAt: hoursAgo(20),
  })
  await insertBooking({
    ...common,
    id: BOOKINGS.todayDone,
    scheduledAt: daysAgo(1),
    status: 'completed',
    payment: {
      status: 'paid',
      txnId: 'pay_seed_today_done',
      gatewayMode: 'fake',
    },
    createdAt: daysAgo(2),
    acceptedAt: daysAgo(2),
    startedAt: daysAgo(1),
    completedAt: daysAgo(1),
  })
}

/**
 * Personal admin logins (0058; ADMIN_LOGINS, ids 4100–4149): the panel's
 * own E2E session and the team-logins spec's logins. Hashed here, as the
 * panel would, so signing in checks a real hash.
 */
async function seedAdminLoginRows() {
  const longAgo = daysAgo(30)
  for (const login of Object.values(ADMIN_LOGINS)) {
    await db.insert(adminLogins).values({
      id: login.id,
      username: login.username,
      name: login.name,
      passwordHash: await hashPassword(login.password),
      status: login === ADMIN_LOGINS.off ? 'off' : 'active',
      // E2E Admin is the owner; nobody else is.
      isOwner: 'isOwner' in login && login.isOwner,
      phone: 'phone' in login ? login.phone : null,
      sessionsFrom: longAgo,
      createdByName: 'E2E seed',
      createdAt: longAgo,
      updatedAt: longAgo,
    })
  }
}

/**
 * Onboarding marks and collection lists (0059; VENDORS.marksA / marksB, ids
 * 4150–4199 and phones 90000041xx from 51 only): two live garages, each
 * missing exactly what VENDORS says, so the Missing keys are exact. Every
 * required document approved (documents are on in E2E) so "documents" is
 * never among them. No marks or lists are seeded: the specs make their own.
 * marksA is the newest of the three by a minute each, so the Garages list
 * (newest first) always puts it first: the marks UI spec's "Open next".
 */
async function seedMarksRows() {
  const pin = (n: number) => ({
    lat: ORIGIN.lat - 0.9 - n * 0.01, lng: ORIGIN.lng - 0.2,
    geoSource: 'map_pin' as const, geoConfirmedAt: now,
  })
  const garage = {
    city: 'Chennai', pincode: '600116', vehicleTypes: ['hatchback', 'sedan', 'suv'],
    slotIntervalMins: 30, status: 'active' as const, isVerified: true, whatsapp: null,
  }
  await db.insert(vendors).values([
    {
      ...garage, ...pin(0), id: VENDORS.marksA.id, ownerId: STAFF.marksAOwner.id,
      businessName: VENDORS.marksA.name, phone: STAFF.marksAOwner.phone,
      address: '1, Marks Road, Porur', bays: 2, logoUrl: null,
      doorstepEnabled: true, dropinEnabled: true, doorstepRadiusKm: null,
      createdAt: now,
    },
    {
      ...garage, ...pin(1), id: VENDORS.marksB.id, ownerId: STAFF.marksBOwner.id,
      businessName: VENDORS.marksB.name, phone: STAFF.marksBOwner.phone,
      address: '2, Marks Road, Porur', bays: null,
      logoUrl: `http://localhost:9000/detlio-e2e/vendors/${VENDORS.marksB.id}/logo/seed.png`,
      doorstepEnabled: false, dropinEnabled: true,
      onboardedByName: VENDORS.marksB.onboardedByName,
      createdAt: new Date(now.getTime() - MINUTE),
    },
    {
      ...garage, ...pin(2), id: VENDORS.marksC.id, ownerId: STAFF.marksCOwner.id,
      businessName: VENDORS.marksC.name, phone: STAFF.marksCOwner.phone,
      address: '3, Marks Road, Porur', bays: null,
      logoUrl: `http://localhost:9000/detlio-e2e/vendors/${VENDORS.marksC.id}/logo/seed.png`,
      doorstepEnabled: false, dropinEnabled: true,
      onboardedByName: VENDORS.marksC.onboardedByName,
      createdAt: new Date(now.getTime() - 2 * MINUTE),
    },
  ])
  await db.insert(userMemberMapping).values([
    { vendorId: VENDORS.marksA.id, userId: STAFF.marksAOwner.id, role: 'vendor_admin', status: 'active' },
    { vendorId: VENDORS.marksB.id, userId: STAFF.marksBOwner.id, role: 'vendor_admin', status: 'active' },
    { vendorId: VENDORS.marksC.id, userId: STAFF.marksCOwner.id, role: 'vendor_admin', status: 'active' },
  ])
  await db.insert(vendorWorkingHours).values([
    ...hoursFor(VENDORS.marksA.id, '06:00:00', '22:00:00'),
    ...hoursFor(VENDORS.marksB.id, '06:00:00', '22:00:00'),
    ...hoursFor(VENDORS.marksC.id, '06:00:00', '22:00:00'),
  ])
  const wash = (
    service: typeof SERVICES.marksAWash | typeof SERVICES.marksBWash | typeof SERVICES.marksCWash,
    vendorId: string
  ) => ({
    id: service.id, vendorId, name: service.name,
    description: 'An exterior foam wash and dry.', category: 'car_wash' as const,
    pricingType: 'flat' as const, price: service.price, durationMins: service.durationMins, isActive: true,
  })
  await db.insert(services).values([
    wash(SERVICES.marksAWash, VENDORS.marksA.id),
    wash(SERVICES.marksBWash, VENDORS.marksB.id),
    wash(SERVICES.marksCWash, VENDORS.marksC.id),
  ])
  // UPI is enough to be paid (lib/vendor-missing.ts payoutUsable).
  await db.insert(vendorPayoutAccounts).values([
    { vendorId: VENDORS.marksB.id, upiId: 'marksb@upi', updatedBy: 'E2E seed' },
    { vendorId: VENDORS.marksC.id, upiId: 'marksc@upi', updatedBy: 'E2E seed' },
  ])
  const approved = (vendorId: string) =>
    (['shop_photo', 'owner_id', 'bank_proof', 'agreement'] as const).map((type) => ({
      vendorId, type, status: 'approved' as const,
      uploadedBy: 'E2E seed', uploadedBySub: 'admin',
      reviewedBy: 'E2E seed', reviewedBySub: 'admin', reviewedAt: daysAgo(1),
    }))
  await db.insert(vendorDocuments).values([
    ...approved(VENDORS.marksA.id),
    ...approved(VENDORS.marksB.id),
    ...approved(VENDORS.marksC.id),
  ])
}

/**
 * The admin round (0064; ids 4200–4249, specs/admin/admin-round-*.spec.ts):
 * see VENDORS.roundA/roundB/roundDoorstep, SERVICES.round*, BOOKINGS.round*
 * and ROUND. Pinned far from every other garage, so no customer list or
 * other spec meets them.
 */
async function seedAdminRoundRows() {
  const pin = (n: number) => ({
    lat: ORIGIN.lat - 1.2 - n * 0.01, lng: ORIGIN.lng - 0.35,
    geoSource: 'map_pin' as const, geoConfirmedAt: now,
  })
  const garage = {
    city: 'Chennai', vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 2,
    slotIntervalMins: 30, whatsapp: null,
  }
  await db.insert(vendors).values([
    {
      ...garage, ...pin(0), id: VENDORS.roundA.id, ownerId: STAFF.roundAOwner.id,
      businessName: VENDORS.roundA.name, phone: STAFF.roundAOwner.phone,
      address: '1, Round Road, Kovalam', pincode: '603112',
      status: 'active', isVerified: true, doorstepEnabled: true, dropinEnabled: true,
      doorstepRadiusKm: 8, createdAt: daysAgo(3),
    },
    {
      ...garage, ...pin(1), id: VENDORS.roundB.id, ownerId: STAFF.roundAOwner.id,
      businessName: VENDORS.roundB.name, phone: STAFF.roundAOwner.phone,
      address: '2, Round Road, Kovalam', pincode: '603112',
      status: 'active', isVerified: true, doorstepEnabled: false, dropinEnabled: true,
      createdAt: daysAgo(4),
    },
    {
      // Doorstep only: no street address and no pincode, which it no longer
      // needs (0064).
      ...garage, ...pin(2), id: VENDORS.roundDoorstep.id, ownerId: STAFF.roundDoorstepOwner.id,
      businessName: VENDORS.roundDoorstep.name, phone: STAFF.roundDoorstepOwner.phone,
      address: '', pincode: '',
      status: 'pending', isVerified: false, doorstepEnabled: true, dropinEnabled: false,
      doorstepRadiusKm: 8, createdAt: daysAgo(5),
    },
  ])
  await db.insert(userMemberMapping).values([
    { vendorId: VENDORS.roundA.id, userId: STAFF.roundAOwner.id, role: 'vendor_admin', status: 'active' },
    { vendorId: VENDORS.roundB.id, userId: STAFF.roundAOwner.id, role: 'vendor_admin', status: 'active' },
    { vendorId: VENDORS.roundDoorstep.id, userId: STAFF.roundDoorstepOwner.id, role: 'vendor_admin', status: 'active' },
  ])
  await db.insert(vendorWorkingHours).values([
    ...hoursFor(VENDORS.roundA.id, '06:00:00', '22:00:00'),
    ...hoursFor(VENDORS.roundB.id, '06:00:00', '22:00:00'),
    ...hoursFor(VENDORS.roundDoorstep.id, '06:00:00', '22:00:00'),
  ])
  await db.insert(services).values([
    {
      id: SERVICES.roundWash.id, vendorId: VENDORS.roundA.id, name: SERVICES.roundWash.name,
      description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
      price: SERVICES.roundWash.price, durationMins: null, isActive: true,
    },
    {
      id: SERVICES.roundDetail.id, vendorId: VENDORS.roundA.id, name: SERVICES.roundDetail.name,
      description: 'Seats, mats and dashboard cleaned.', category: 'detailing', pricingType: 'flat',
      price: SERVICES.roundDetail.price, durationMins: SERVICES.roundDetail.durationMins,
      commissionRate: '6.00', isActive: true,
    },
    {
      id: SERVICES.roundDoorstepWash.id, vendorId: VENDORS.roundDoorstep.id,
      name: SERVICES.roundDoorstepWash.name, description: 'A foam wash at your home.',
      category: 'car_wash', pricingType: 'flat', price: SERVICES.roundDoorstepWash.price,
      durationMins: SERVICES.roundDoorstepWash.durationMins, isActive: true,
    },
    {
      id: SERVICES.roundBWash.id, vendorId: VENDORS.roundB.id, name: SERVICES.roundBWash.name,
      description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
      price: SERVICES.roundBWash.price, durationMins: SERVICES.roundBWash.durationMins, isActive: true,
    },
  ])

  // The bookings: a wash at its booking's own snapshot of 60 minutes (the
  // default its service now holds).
  const wash = { id: SERVICES.roundWash.id, name: SERVICES.roundWash.name, amount: SERVICES.roundWash.price, durationMins: 60 }
  const who = { userId: CUSTOMERS.adminRound.id, vehicleId: CUSTOMERS.adminRound.vehicleId, vendorId: VENDORS.roundA.id }
  await insertBooking({ id: BOOKINGS.roundSlot, ...who, scheduledAt: new Date(now.getTime() + 2 * 24 * HOUR),
    createdAt: daysAgo(1), status: 'confirmed', acceptedAt: daysAgo(1), items: [wash],
    payment: { status: 'paid', txnId: 'pay_e2e_round_slot', paidAt: daysAgo(1), gatewayMode: 'fake' } })
  await insertBooking({ id: BOOKINGS.roundDelete, ...who, scheduledAt: daysAgo(6), createdAt: daysAgo(7),
    status: 'completed', items: [wash], markedTestAt: daysAgo(6),
    payment: { status: 'paid', txnId: 'pay_e2e_round_delete', paidAt: daysAgo(7), gatewayMode: 'fake' } })
  await insertBooking({ id: BOOKINGS.roundLive, ...who, scheduledAt: daysAgo(8), createdAt: daysAgo(9),
    status: 'completed', items: [wash], markedTestAt: daysAgo(8),
    payment: { status: 'paid', txnId: 'pay_LiveRoundL1', paidAt: daysAgo(9), gatewayMode: 'live' } })
  await db.insert(bookingNotes).values({
    bookingId: BOOKINGS.roundDelete, author: 'E2E seed', body: 'Team test for the admin round.',
  })
  await db.insert(complaints).values({
    id: ROUND.complaint, userId: CUSTOMERS.adminRound.id,
    customerName: CUSTOMERS.adminRound.name, customerPhone: CUSTOMERS.adminRound.phone,
    bookingId: BOOKINGS.roundDelete, bookingRef: BOOKINGS.roundDelete.slice(0, 8).toUpperCase(),
    vendorId: VENDORS.roundA.id, garageName: VENDORS.roundA.name,
    category: 'other', message: 'Seeded: about a test booking.', source: 'phone', loggedBy: 'E2E seed',
  })

  // Marks: a checklist with one item answered, and one from before 0064
  // whose note holds the list.
  await db.insert(vendorOnboardingMarks).values([
    {
      id: ROUND.checklistMark, vendorId: VENDORS.roundA.id, kind: 'custom', label: 'New garage call',
      status: 'asked', askedAt: daysAgo(1), askedByName: 'E2E seed', createdByName: 'E2E seed',
      items: [
        { id: 'round-item-1', text: 'At-garage services?', done: true, answer: 'Yes: wash and polish',
          answeredBy: 'E2E seed', answeredAt: daysAgo(1).toISOString() },
        { id: 'round-item-2', text: 'Doorstep radius', done: false, answer: null, answeredBy: null, answeredAt: null },
        { id: 'round-item-3', text: 'Payout details', done: false, answer: null, answeredBy: null, answeredAt: null },
      ],
    },
    {
      id: ROUND.oldNoteMark, vendorId: VENDORS.roundA.id, kind: 'custom', label: 'Old call notes',
      note: 'Owner busy till 5\n- Check if they do doorstep\n- Ask about pickup', status: 'to_ask',
      createdByName: 'E2E seed',
    },
  ])
}

/**
 * Statistics → Behaviour's visits (0061): see BEHAVIOUR in e2e-ids.ts for
 * each group and the figures they add up to. Usage events only, plus the
 * team's customer, whose number is a team login's phone. The Test visit
 * leans on STATS.testInRange (CUSTOMERS.stats, made eight days ago at 11:00
 * IST), so it is timed around that.
 */
async function seedBehaviourRows() {
  await db.insert(users).values({
    id: BEHAVIOUR.teamCustomer.id,
    name: BEHAVIOUR.teamCustomer.name,
    phone: BEHAVIOUR.teamCustomer.phone,
    isCustomer: true,
    isVendorOwner: false,
    phoneVerified: true,
    status: 'active',
  })
  const props = (
    name: string,
    group: { channel: string },
    vendorId: string
  ): Record<string, string> => {
    switch (name) {
      case 'app_open':
        return { channel: group.channel }
      case 'garage_view':
      case 'service_sheet_open':
      case 'booking_start':
      case 'checkout_start':
      case 'pay_click':
      case 'pay_success':
        return { vendorId, mode: 'dropin' }
      default:
        return {}
    }
  }
  const rows: Array<typeof analyticsEvents.$inferInsert> = []
  let n = 0
  for (const group of Object.values(BEHAVIOUR.groups)) {
    const userId =
      'user' in group
        ? group.user === 'team'
          ? BEHAVIOUR.teamCustomer.id
          : CUSTOMERS.stats.id
        : null
    for (let v = 0; v < group.visits; v++) {
      n += 1
      const visitId = BEHAVIOUR.visit(n)
      // From 10:55 IST, a minute a step: the Test visit's booking (11:00)
      // falls inside it.
      const startAt = new Date(daysAheadAt(-group.daysAgo, 11).getTime() - 5 * 60_000 + v * 1000)
      group.steps.forEach((name, i) => {
        rows.push({
          name,
          visitId,
          userId,
          props: props(name, group, VENDORS.main.id),
          path: name === 'garage_view' ? '/garage/:id' : name === 'landing_view' || name === 'app_open' ? '/' : '/book/:id',
          device: group.device,
          appVersion: '0.3.0',
          occurredAt: new Date(startAt.getTime() + i * 60_000),
        })
      })
    }
  }
  await db.insert(analyticsEvents).values(rows)
}

/**
 * Coverage & leads (0064; ids 5000–5019, specs/admin/coverage-*.spec.ts):
 * see LEADS. In Pallikaranai, the zone 0062 seeded, a few hundred metres from
 * its centre so the zone rule puts them there.
 */
async function seedLeadRows() {
  const [pallikaranai] = await db.select().from(zones).where(eq(zones.slug, LEADS.zoneSlug))
  if (!pallikaranai) throw new Error('e2e seed: zone pallikaranai missing (migration 0062)')
  const near = (north: number, east: number) => ({
    lat: pallikaranai.lat + north / 111_320,
    lng: pallikaranai.lng + east / (111_320 * Math.cos((pallikaranai.lat * Math.PI) / 180)),
    pinSource: 'map' as const,
  })
  const base = { zoneId: pallikaranai.id, createdByName: 'E2E seed', source: 'manual' as const }
  await db.insert(leads).values([
    { ...base, ...near(150, 120), id: LEADS.toTarget.id, name: LEADS.toTarget.name, phone: LEADS.toTarget.phone,
      status: 'to_target', lastNote: 'Owner back on Monday', lastNoteBy: 'E2E seed', lastNoteAt: daysAgo(1) },
    { ...base, ...near(-200, 90), id: LEADS.notInterested.id, name: LEADS.notInterested.name,
      phone: LEADS.notInterested.phone, status: 'not_interested', notInterestedReason: LEADS.notInterested.reason,
      notInterestedOn: daysAgo(3).toISOString().slice(0, 10) },
    { ...base, ...near(80, -260), id: LEADS.onboard.id, name: LEADS.onboard.name, phone: LEADS.onboard.phone,
      mapsUrl: 'https://www.google.com/maps/@12.9356,80.2113,17z', status: 'to_target' },
    { ...base, id: LEADS.knownAqua.id, name: LEADS.knownAqua.name, phone: LEADS.knownAqua.phone, source: 'paste',
      status: 'to_target' },
  ])
}

/**
 * Coverage part 3 (0064; ids 5020–5099, specs/admin/coverage-demand.spec.ts
 * and requests.spec.ts): demand in Pallikaranai. See DEMAND for what each row
 * is for.
 */
async function seedDemandRows() {
  const [pallikaranai] = await db.select().from(zones).where(eq(zones.slug, LEADS.zoneSlug))
  if (!pallikaranai) throw new Error('e2e seed: zone pallikaranai missing (migration 0062)')
  const near = (north: number, east: number) => ({
    lat: pallikaranai.lat + north / 111_320,
    lng: pallikaranai.lng + east / (111_320 * Math.cos((pallikaranai.lat * Math.PI) / 180)),
  })

  // Twelve customers waiting, each holding the free wash (Pallikaranai is not live).
  await db.insert(users).values([
    ...DEMAND.waiting.map((w) => ({
      id: w.id, name: w.name, phone: w.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const,
    })),
    ...[DEMAND.requester, DEMAND.recommender].map((c) => ({
      id: c.id, name: c.name, phone: c.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const,
    })),
    ...[DEMAND.garages.one, DEMAND.garages.two].map((g) => ({
      id: g.ownerId, name: `${g.name} Owner`, phone: g.ownerPhone, isCustomer: false, isVendorOwner: true,
      phoneVerified: true, status: 'active' as const,
    })),
  ])
  await db.insert(zoneSignups).values(
    DEMAND.waiting.map((w, i) => ({
      userId: w.id, zoneId: pallikaranai.id, position: i + 1, freeWash: true, createdAt: daysAgo(5 - i / 10),
    }))
  )

  // The request garages: far outside every zone, not shown to customers.
  await db.insert(vendors).values(
    [DEMAND.garages.one, DEMAND.garages.two].map((g, i) => ({
      id: g.id, ownerId: g.ownerId, businessName: g.name, phone: g.phone,
      address: `${i + 1}, Demand Road`, city: 'Villupuram', pincode: '605602',
      lat: DEMAND.garagePin.lat + i * 0.01, lng: DEMAND.garagePin.lng, geoSource: 'map_pin' as const, geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan', 'suv'],
      isVerified: false, dropinEnabled: false, doorstepEnabled: true, doorstepRadiusKm: 5,
      slotIntervalMins: 30, status: 'active' as const, bays: 2,
    }))
  )
  await db.insert(userMemberMapping).values(
    [DEMAND.garages.one, DEMAND.garages.two].map((g) => ({
      vendorId: g.id, userId: g.ownerId, role: 'vendor_admin' as const, status: 'active' as const,
    }))
  )

  // Five requests from Pallikaranai (its centre), tomorrow morning.
  const home = near(100, 100)
  const tomorrow = new Date(now.getTime() + 24 * HOUR)
  const windowDate = tomorrow.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const windowStart = new Date(`${windowDate}T09:00:00+05:30`)
  const windowEnd = new Date(`${windowDate}T12:00:00+05:30`)
  const line = { serviceId: DEMAND.garages.one.id, name: DEMAND.service.name, category: 'car_wash', amount: DEMAND.service.amount, durationMins: 60 }
  const base = {
    userId: DEMAND.requester.id, bookingType: 'doorstep' as const, vehicleType: 'sedan' as const,
    lat: home.lat, lng: home.lng, zoneSlug: LEADS.zoneSlug,
    distanceKm: '160.0', coverKm: '5.0', outsideKm: '155.0',
    items: [line], subtotalAmount: DEMAND.service.amount, durationMins: 60,
    windowDate, windowPart: 'morning' as const, windowStart, windowEnd,
  }
  const r = DEMAND.requests
  await db.insert(bookingRequests).values([
    // Waiting 40 minutes for its first garage, 80 minutes left.
    { ...base, id: r.open, vendorId: DEMAND.garages.one.id, status: 'pending',
      respondBy: new Date(now.getTime() + 80 * MINUTE), createdAt: new Date(now.getTime() - 40 * MINUTE),
      updatedAt: new Date(now.getTime() - 40 * MINUTE) },
    // A yes with a ₹100 travel fee, waiting for the customer.
    { ...base, id: r.accepted, vendorId: DEMAND.garages.two.id, status: 'accepted', reply: 'accepted',
      repliedAt: new Date(now.getTime() - 20 * MINUTE), travelFee: '100.00',
      acceptedStartAt: new Date(windowStart.getTime() + HOUR), confirmBy: new Date(now.getTime() + 3 * HOUR),
      respondBy: new Date(now.getTime() + HOUR), createdAt: new Date(now.getTime() - 60 * MINUTE),
      updatedAt: new Date(now.getTime() - 20 * MINUTE) },
    // Passed on: the first garage couldn't...
    { ...base, id: r.failedFirst, vendorId: DEMAND.garages.one.id, status: 'forwarded', reply: 'declined',
      repliedAt: daysAgo(2), respondBy: daysAgo(2), closedAt: daysAgo(2), createdAt: daysAgo(2.1), updatedAt: daysAgo(2) },
    // ...and the second never answered.
    { ...base, id: r.failedSecond, vendorId: DEMAND.garages.two.id, rootRequestId: r.failedFirst,
      forwardedFromId: r.failedFirst, chainNo: 2, status: 'expired', respondBy: daysAgo(1.9), closedAt: daysAgo(1.9),
      customerToldAt: daysAgo(1.9), createdAt: daysAgo(2), updatedAt: daysAgo(1.9) },
    // Nobody answered.
    { ...base, id: r.expired, vendorId: DEMAND.garages.one.id, status: 'expired', respondBy: daysAgo(0.9),
      closedAt: daysAgo(0.9), customerToldAt: daysAgo(0.9), createdAt: daysAgo(1), updatedAt: daysAgo(0.9) },
  ])

  // The leads the recommendations meet.
  const leadBase = { zoneId: pallikaranai.id, createdByName: 'E2E seed', status: 'to_target' as const }
  await db.insert(leads).values([
    { ...leadBase, id: DEMAND.dupLead.id, name: DEMAND.dupLead.name, phone: DEMAND.dupLead.phone, source: 'manual' },
    { ...leadBase, id: DEMAND.onboardLead.id, name: DEMAND.onboardLead.name, phone: DEMAND.onboardLead.phone,
      source: 'customer', mapsUrl: 'https://www.google.com/maps/@12.9289,80.2128,17z',
      ...near(-180, -120), pinSource: 'maps_link' },
    { ...leadBase, id: DEMAND.googleLead.id, name: null, phone: null, source: 'google',
      ...near(220, -200), pinSource: 'google', googlePlaceId: DEMAND.googleLead.placeId,
      googleName: DEMAND.googleLead.googleName, googlePhone: DEMAND.googleLead.googlePhone,
      googleRating: '4.4', googleReviewCount: 31, googleFetchedAt: now },
  ])

  const rec = DEMAND.recommendations
  const recBase = { userId: DEMAND.recommender.id, zoneId: pallikaranai.id, status: 'new' as const }
  await db.insert(garageRecommendations).values([
    { ...recBase, id: rec.make.id, name: rec.make.name, phone: rec.make.phone, why: rec.make.why,
      mapsLink: DEMAND.makeLink, createdAt: daysAgo(1), updatedAt: daysAgo(1) },
    { ...recBase, id: rec.dup.id, name: rec.dup.name, phone: rec.dup.phone, why: rec.dup.why,
      createdAt: daysAgo(2), updatedAt: daysAgo(2) },
    { ...recBase, id: rec.anyway.id, name: rec.anyway.name, phone: rec.anyway.phone, why: rec.anyway.why,
      createdAt: daysAgo(3), updatedAt: daysAgo(3) },
    { ...recBase, id: rec.dismiss.id, name: rec.dismiss.name, phone: rec.dismiss.phone, why: rec.dismiss.why,
      createdAt: daysAgo(4), updatedAt: daysAgo(4) },
    { ...recBase, id: rec.onboard.id, name: rec.onboard.name, phone: rec.onboard.phone, why: rec.onboard.why,
      status: 'contacted', leadId: DEMAND.onboardLead.id, handledBy: 'E2E seed', handledAt: daysAgo(4),
      createdAt: daysAgo(5), updatedAt: daysAgo(4) },
    { ...recBase, id: rec.noZone.id, zoneId: null, name: rec.noZone.name, phone: rec.noZone.phone,
      why: rec.noZone.why, createdAt: daysAgo(1), updatedAt: daysAgo(1) },
  ])
}

/**
 * Trust & look (0063): the no-photo look and "What's included"
 * (specs/users/no-photo-look.spec.ts); see TRUST_LOOK for what each row is
 * for. Self-contained: its own owners, two garages far south-west beside
 * VENDORS.media, their services, one garage photo and two service pictures
 * (one AI, which customers must never get).
 */
async function seedTrustLookRows() {
  const pin = { lat: ORIGIN.lat - 0.66, lng: ORIGIN.lng - 0.16 }
  await db.insert(users).values(
    [TRUST_LOOK.plainOwner, TRUST_LOOK.photoOwner].map((owner) => ({
      id: owner.id, name: owner.name, phone: owner.phone,
      isCustomer: false, isVendorOwner: true, phoneVerified: true, status: 'active' as const,
    }))
  )
  await db.insert(vendors).values([
    {
      id: TRUST_LOOK.plain.id, ownerId: TRUST_LOOK.plainOwner.id, businessName: TRUST_LOOK.plain.name,
      phone: TRUST_LOOK.plain.phone, address: '4, Polish Street, Porur', city: 'Chennai', pincode: '600116',
      lat: pin.lat, lng: pin.lng, geoSource: 'map_pin', geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan', 'suv'],
      isVerified: true, doorstepEnabled: true, dropinEnabled: true,
      slotIntervalMins: 30, status: 'active',
    },
    {
      id: TRUST_LOOK.photo.id, ownerId: TRUST_LOOK.photoOwner.id, businessName: TRUST_LOOK.photo.name,
      phone: TRUST_LOOK.photo.phone, address: '5, Photo Street, Porur', city: 'Chennai', pincode: '600116',
      lat: pin.lat + 0.01, lng: pin.lng, geoSource: 'map_pin', geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan', 'suv'],
      isVerified: true, doorstepEnabled: false, dropinEnabled: true,
      slotIntervalMins: 30, status: 'active',
    },
  ])
  await db.insert(userMemberMapping).values([
    { vendorId: TRUST_LOOK.plain.id, userId: TRUST_LOOK.plainOwner.id, role: 'vendor_admin', status: 'active' },
    { vendorId: TRUST_LOOK.photo.id, userId: TRUST_LOOK.photoOwner.id, role: 'vendor_admin', status: 'active' },
  ])
  await db.insert(vendorWorkingHours).values([
    ...hoursFor(TRUST_LOOK.plain.id, '09:00:00', '18:00:00'),
    ...hoursFor(TRUST_LOOK.photo.id, '09:00:00', '18:00:00'),
  ])
  await db.insert(vendorPhotos).values({
    vendorId: TRUST_LOOK.photo.id, url: TRUST_LOOK.garagePhotoUrl, sortOrder: 0,
  })

  const s = TRUST_LOOK.services
  await db.insert(services).values(
    ([
      [s.points, TRUST_LOOK.plain.id, 'detailing',
        [s.points.intro, ...s.points.points.map((point) => `- ${point}`)].join('\n')],
      [s.bike, TRUST_LOOK.plain.id, 'others', s.bike.description],
      [s.aiOnly, TRUST_LOOK.plain.id, 'coating', null],
      [s.photo, TRUST_LOOK.plain.id, 'car_wash', null],
      [s.photoGarageWash, TRUST_LOOK.photo.id, 'car_wash', null],
    ] as const).map(([service, vendorId, category, description]) => ({
      id: service.id, vendorId, name: service.name, description, category,
      pricingType: 'flat' as const, price: service.price,
      durationMins: service.durationMins, isActive: true,
    }))
  )
  await db.insert(serviceImages).values([
    {
      id: TRUST_LOOK.media.ai.id, serviceId: s.aiOnly.id, url: TRUST_LOOK.media.ai.url,
      sortOrder: 0, kind: 'image', source: 'ai', uploadedBy: 'E2E Admin', consentConfirmedAt: now,
    },
    {
      id: TRUST_LOOK.media.photo.id, serviceId: s.photo.id, url: TRUST_LOOK.media.photo.url,
      sortOrder: 0, kind: 'image', source: 'upload', uploadedBy: 'garage', consentConfirmedAt: now,
    },
  ])
}

/**
 * Trust & look (0063): Bronze / Silver / Gold and the garage agreement
 * (specs/journeys/tiers-journey.spec.ts, agreement-journey.spec.ts); see
 * TIERS for what each row is for. Self-contained: its own owners, five
 * garages far north, agreement v1, the award garage's jobs and reviews.
 */
async function seedTierRows() {
  const pin = { lat: ORIGIN.lat + 0.62, lng: ORIGIN.lng - 0.12 }
  const garages = [TIERS.gold, TIERS.silver, TIERS.bronze, TIERS.fresh, TIERS.award] as const
  const owners = [TIERS.owners.gold, TIERS.owners.silver, TIERS.owners.bronze, TIERS.owners.fresh, TIERS.owners.award]
  await db.insert(users).values([
    ...owners.map((owner) => ({
      id: owner.id, name: owner.name, phone: owner.phone,
      isCustomer: false, isVendorOwner: true, phoneVerified: true, status: 'active' as const,
    })),
    {
      id: TIERS.reviewer.id, name: TIERS.reviewer.name, phone: TIERS.reviewer.phone,
      isCustomer: true, isVendorOwner: false, phoneVerified: true, status: 'active' as const,
    },
  ])
  await db.insert(userVehicles).values({
    id: TIERS.reviewer.vehicleId, userId: TIERS.reviewer.id, make: 'Kia', model: 'Seltos', color: 'Blue',
    licensePlate: 'TN09ZE4606', vehicleType: 'suv', isDefault: true,
  })
  await db.insert(vendors).values(
    garages.map((garage, i) => ({
      id: garage.id, ownerId: owners[i]!.id, businessName: garage.name,
      phone: `90000047${String(20 + i).padStart(2, '0')}`, address: `${i + 1}, Zeal Street, Ponneri`,
      city: 'Chennai', pincode: '601204',
      lat: pin.lat + i * 0.01, lng: pin.lng, geoSource: 'map_pin' as const, geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan', 'suv'],
      isVerified: true, doorstepEnabled: false, dropinEnabled: true,
      slotIntervalMins: 30, status: 'active' as const, bays: 2,
    }))
  )
  await db.insert(userMemberMapping).values(
    garages.map((garage, i) => ({
      vendorId: garage.id, userId: owners[i]!.id, role: 'vendor_admin' as const, status: 'active' as const,
    }))
  )
  await db.insert(vendorWorkingHours).values(garages.flatMap((garage) => hoursFor(garage.id, '08:00:00', '20:00:00')))
  await db.insert(services).values(
    garages.map((garage) => ({
      id: garage.serviceId, vendorId: garage.id, name: `${garage.name.split(' ')[1]} Foam Wash`,
      description: 'An exterior foam wash and dry.', category: 'car_wash' as const,
      pricingType: 'flat' as const, price: '499.00', durationMins: 60, isActive: true,
    }))
  )

  // Garage agreement v1, accepted by every garage but the fresh one.
  await db.insert(agreementVersions).values({
    id: TIERS.agreementV1.id, version: 1, fileKey: TIERS.agreementV1.key,
    fileUrl: `${process.env.R2_PUBLIC_BASE_URL ?? 'http://localhost:9000/detlio-e2e'}/${TIERS.agreementV1.key}`,
    sizeBytes: 1024, sha256: '0'.repeat(64), note: 'E2E seed', publishedAt: daysAgo(60), publishedBy: 'E2E seed', publishedBySub: 'seed',
  })
  await db.insert(agreementAcceptances).values(
    [TIERS.gold, TIERS.silver, TIERS.bronze, TIERS.award].map((garage) => ({
      vendorId: garage.id, versionId: TIERS.agreementV1.id, version: 1,
      userId: owners[garages.indexOf(garage)]!.id, acceptedByName: owners[garages.indexOf(garage)]!.name,
      acceptedAt: daysAgo(59), ipHash: null,
    }))
  )
  // Silver for gold and silver; Gold (Detlio Certified) for gold.
  await db.insert(vendorTierStandings).values(
    [TIERS.gold, TIERS.silver].map((garage) => ({
      vendorId: garage.id, silverAt: daysAgo(30), silverEligible: true, lastEvaluatedAt: daysAgo(1),
    }))
  )
  await db.insert(vendorCertifications).values({
    vendorId: TIERS.gold.id, certifiedAt: daysAgo(20), certifiedBy: 'E2E seed', certifiedBySub: 'seed',
    eligible: true, lastEvaluatedAt: daysAgo(1),
  })

  // The award garage meets every Gold standard but Detlio's check: its
  // documents approved, 20 jobs completed in the window (photos waived) and
  // 10 five-star reviews.
  await db.insert(vendorDocuments).values(
    (['shop_photo', 'owner_id', 'bank_proof'] as const).map((type) => ({
      vendorId: TIERS.award.id, type, status: 'approved' as const, uploadedBy: 'garage',
      uploadedBySub: TIERS.owners.award.id, reviewedBy: 'E2E seed', reviewedBySub: 'seed', reviewedAt: daysAgo(40),
    }))
  )
  const wash = { id: TIERS.award.serviceId, name: 'Award Foam Wash', amount: '499.00', durationMins: 60 }
  for (let n = 0; n < 20; n += 1) {
    const day = 3 + n * 2
    await insertBooking({
      id: TIERS.awardJob(n), userId: TIERS.reviewer.id, vehicleId: TIERS.reviewer.vehicleId,
      vendorId: TIERS.award.id, items: [wash], status: 'completed',
      createdAt: daysAgo(day + 1), scheduledAt: daysAgo(day), acceptedAt: daysAgo(day + 1),
      completedAt: daysAgo(day),
    })
  }
  await db
    .update(bookings)
    .set({ photosWaivedAt: daysAgo(2), photosWaivedBy: 'E2E seed', photosWaivedReason: 'E2E fixture: no photos needed' })
    .where(eq(bookings.vendorId, TIERS.award.id))
  await db.insert(reviews).values(
    Array.from({ length: 10 }, (_, n) => ({
      id: TIERS.awardReview(n), bookingId: TIERS.awardJob(n), userId: TIERS.reviewer.id,
      vendorId: TIERS.award.id, rating: 5, comment: 'Spotless.', createdAt: daysAgo(2 + n * 2),
    }))
  )
}

/**
 * Pre-iOS, part A (0065; ids 5400–5499): see PRE_IOS in e2e-ids.ts for what
 * each row is for. Pinned far from every other garage, so no customer list
 * or other spec meets them; its people are seeded here, not through
 * CUSTOMERS or STAFF.
 */
async function seedPreIosRows() {
  const P = PRE_IOS
  await db.insert(users).values([
    ...[P.customer, P.reporter].map((c) => ({
      id: c.id, name: c.name, phone: c.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const,
    })),
    ...[P.owner, P.otherOwner].map((o) => ({
      id: o.id, name: o.name, phone: o.phone, isCustomer: false, isVendorOwner: true,
      phoneVerified: true, status: 'active' as const,
    })),
  ])
  await db.insert(userVehicles).values(
    [P.customer, P.reporter].map((c, i) => ({
      id: c.vehicleId, userId: c.id, make: 'Hyundai', model: 'Creta', color: 'White',
      licensePlate: `TN54PR${String(i).padStart(4, '0')}`, vehicleType: 'hatchback' as const, isDefault: true,
    }))
  )

  const pin = (n: number) => ({
    lat: ORIGIN.lat - 1.5 - n * 0.01, lng: ORIGIN.lng - 0.4,
    geoSource: 'map_pin' as const, geoConfirmedAt: now,
  })
  const garage = {
    city: 'Chennai', vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 4, slotIntervalMins: 30,
    whatsapp: null, status: 'active' as const, isVerified: true, dropinEnabled: true, createdAt: daysAgo(30),
  }
  const garages = [P.garage, P.ratedGarage, P.adminGarage]
  await db.insert(vendors).values(
    garages.map((g, n) => ({
      ...garage, ...pin(n), id: g.id, ownerId: n === 0 ? P.owner.id : P.otherOwner.id, businessName: g.name,
      phone: n === 0 ? P.owner.phone : P.otherOwner.phone,
      address: `${n + 1}, PreiOS Road, Kovalam`, pincode: '603112',
      doorstepEnabled: n === 0, doorstepRadiusKm: n === 0 ? 8 : null,
    }))
  )
  await db.insert(userMemberMapping).values(
    garages.map((g, n) => ({
      vendorId: g.id, userId: n === 0 ? P.owner.id : P.otherOwner.id, role: 'vendor_admin' as const, status: 'active' as const,
    }))
  )
  await db.insert(vendorWorkingHours).values(garages.flatMap((g) => hoursFor(g.id, '06:00:00', '22:00:00')))
  await db.insert(services).values(
    garages.map((g) => ({
      id: g.serviceId, vendorId: g.id, name: `${g.name} Foam Wash`, description: 'An exterior foam wash and dry.',
      category: 'car_wash' as const, pricingType: 'flat' as const, price: '450.00', durationMins: 60, isActive: true,
    }))
  )
  // The garage's own drawn doorstep area: a small square around its pin.
  const at = pin(0)
  const ring = [
    [at.lng - 0.02, at.lat - 0.02], [at.lng + 0.02, at.lat - 0.02], [at.lng + 0.02, at.lat + 0.02],
    [at.lng - 0.02, at.lat + 0.02], [at.lng - 0.02, at.lat - 0.02],
  ]
  await db.execute(sql`
    UPDATE vendors
       SET doorstep_area = gis.ST_MakeValid(
             gis.ST_SetSRID(gis.ST_GeomFromGeoJSON(${JSON.stringify({ type: 'Polygon', coordinates: [ring] })}), 4326)
           )::gis.geography
     WHERE id = ${P.garage.id}
  `)
  // A holiday nine days out.
  const holiday = new Date(now.getTime() + 9 * 24 * HOUR).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  await db.insert(vendorClosures).values({ id: P.closure, vendorId: P.garage.id, date: holiday, reason: 'Diwali' })

  const wash = (g: { serviceId: string; name: string }) => ({
    id: g.serviceId, name: `${g.name} Foam Wash`, amount: '450.00', durationMins: 60,
  })
  const mine = { userId: P.customer.id, vehicleId: P.customer.vehicleId }
  const theirs = { userId: P.reporter.id, vehicleId: P.reporter.vehicleId }
  const done = (day: number) => ({
    scheduledAt: daysAgo(day), createdAt: daysAgo(day + 1), acceptedAt: daysAgo(day + 1), completedAt: daysAgo(day),
    status: 'completed' as const,
  })

  // ── Team tests: live money, all refunded ──
  const liveRefunded = (txn: string, day: number) => ({
    status: 'refunded' as const, txnId: txn, paidAt: daysAgo(day + 1), gatewayMode: 'live' as const,
    refund: { ref: `rfnd_${txn.slice(4)}`, at: daysAgo(day) },
  })
  await insertBooking({ ...mine, ...done(5), id: P.bookings.teamTest, vendorId: P.garage.id, items: [wash(P.garage)],
    markedTestAt: daysAgo(4), payment: liveRefunded('pay_LivePreIos1', 5) })
  await insertBooking({ ...mine, ...done(6), id: P.bookings.pilotTeamTest, vendorId: P.garage.id, items: [wash(P.garage)],
    markedTestAt: daysAgo(4), payment: liveRefunded('pay_LivePreIos2', 6) })
  // The two team tests' Razorpay refunds went through.
  await db.update(refundRecords).set({ source: 'admin', gatewayStatus: 'processed', settledAt: daysAgo(4) })
    .where(eq(refundRecords.bookingId, P.bookings.teamTest))
  // Their checkouts, holding the Razorpay order ids.
  const checkout = {
    vendorId: P.garage.id, serviceId: P.garage.serviceId, vehicleId: P.customer.vehicleId, userId: P.customer.id,
    bookingType: 'dropin' as const, serviceDurationMins: 60, amount: '450.00', subtotalAmount: '450.00',
    paymentMethod: 'online' as const, status: 'consumed' as const, gatewayMode: 'live' as const,
  }
  await db.insert(bookingIntents).values([
    { ...checkout, id: P.teamTestIntent, bookingId: P.bookings.teamTest, scheduledAt: daysAgo(5),
      gatewayTxnId: 'order_LivePreIos1', paymentRef: 'pay_LivePreIos1', createdAt: daysAgo(6), expiresAt: daysAgo(6) },
    { ...checkout, id: P.pilotIntent, bookingId: P.bookings.pilotTeamTest, scheduledAt: daysAgo(6),
      gatewayTxnId: 'order_LivePreIos2', paymentRef: 'pay_LivePreIos2', createdAt: daysAgo(7), expiresAt: daysAgo(7) },
  ])
  // What the team test left for the garage and the customer: a complaint, a
  // "book directly" report (a strike) and the visit request it came from.
  const teamRef = P.bookings.teamTest.slice(0, 8).toUpperCase()
  await db.insert(complaints).values({
    id: P.teamTestComplaint, userId: P.customer.id, customerName: P.customer.name, customerPhone: P.customer.phone,
    bookingId: P.bookings.teamTest, bookingRef: teamRef, vendorId: P.garage.id, garageName: P.garage.name,
    category: 'other', message: 'Seeded: about a team test booking.', source: 'phone', loggedBy: 'E2E seed',
  })
  await db.insert(bypassReports).values({
    id: P.teamTestBypass, userId: P.customer.id, bookingId: P.bookings.teamTest, rootBookingId: P.bookings.teamTest,
    bookingRef: teamRef, vendorId: P.garage.id, garageName: P.garage.name, kind: 'book_directly',
    status: 'confirmed', confirmedAt: daysAgo(3), confirmedBy: 'E2E seed',
  })
  const windowStart = daysAgo(5)
  await db.insert(bookingRequests).values({
    id: P.teamTestRequest, userId: P.customer.id, vendorId: P.garage.id, bookingType: 'doorstep',
    vehicleType: 'hatchback', lat: at.lat, lng: at.lng, zoneSlug: null, distanceKm: '9.0', coverKm: '8.0',
    outsideKm: '1.0', items: [{ serviceId: P.garage.serviceId, name: `${P.garage.name} Foam Wash`, category: 'car_wash', amount: '450.00', durationMins: 60 }],
    subtotalAmount: '450.00', durationMins: 60,
    windowDate: windowStart.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), windowPart: 'morning',
    windowStart, windowEnd: new Date(windowStart.getTime() + 3 * HOUR),
    status: 'converted', reply: 'accepted', repliedAt: daysAgo(40), travelFee: '0.00',
    acceptedStartAt: windowStart, confirmBy: daysAgo(39), respondBy: daysAgo(40), closedAt: daysAgo(39),
    bookingId: P.bookings.teamTest, createdAt: daysAgo(40), updatedAt: daysAgo(39),
  })

  // ── Reviews ──
  await insertBooking({ ...mine, ...done(10), id: P.bookings.reviewed, vendorId: P.garage.id, items: [wash(P.garage)],
    payment: { status: 'paid', txnId: 'pay_e2e_preios_reviewed', gatewayMode: 'fake' } })
  await insertBooking({ ...mine, ...done(9), id: P.bookings.damp, vendorId: P.garage.id, items: [wash(P.garage)],
    payment: { status: 'paid', txnId: 'pay_e2e_preios_damp', gatewayMode: 'fake' } })
  await insertBooking({ ...mine, ...done(8), id: P.bookings.testReview, vendorId: P.garage.id, items: [wash(P.garage)],
    markedTestAt: daysAgo(7), payment: { status: 'paid', txnId: 'pay_e2e_preios_test', gatewayMode: 'fake' } })
  for (const [n, id] of P.bookings.rated.entries()) {
    await insertBooking({ ...theirs, ...done(10 + n), id, vendorId: P.ratedGarage.id, items: [wash(P.ratedGarage)],
      payment: { status: 'paid', txnId: `pay_e2e_preios_rated_${n}`, gatewayMode: 'fake' } })
  }
  await insertBooking({ ...theirs, ...done(12), id: P.bookings.toHide, vendorId: P.adminGarage.id,
    items: [wash(P.adminGarage)], payment: { status: 'paid', txnId: 'pay_e2e_preios_hide', gatewayMode: 'fake' } })
  await insertBooking({ ...theirs, ...done(13), id: P.bookings.hidden, vendorId: P.adminGarage.id,
    items: [wash(P.adminGarage)], payment: { status: 'paid', txnId: 'pay_e2e_preios_hidden', gatewayMode: 'fake' } })
  await insertBooking({ ...theirs, ...done(14), id: P.bookings.adminTest, vendorId: P.adminGarage.id,
    items: [wash(P.adminGarage)], markedTestAt: daysAgo(13),
    payment: { status: 'paid', txnId: 'pay_e2e_preios_admin_test', gatewayMode: 'fake' } })
  await db.insert(reviews).values([
    { id: P.reviews.spotless, bookingId: P.bookings.reviewed, userId: P.customer.id, vendorId: P.garage.id,
      rating: 5, comment: 'Spotless finish, seeded.', tags: ['spotless_finish', 'on_time'], createdAt: daysAgo(10) },
    { id: P.reviews.damp, bookingId: P.bookings.damp, userId: P.customer.id, vendorId: P.garage.id,
      rating: 2, comment: 'Seats were still damp, seeded.', tags: ['damp_interior'], createdAt: daysAgo(9),
      reply: 'Sorry, we have fixed our drying step.', repliedAt: daysAgo(8) },
    { id: P.reviews.test, bookingId: P.bookings.testReview, userId: P.customer.id, vendorId: P.garage.id,
      rating: 5, comment: 'test test, seeded', createdAt: daysAgo(8) },
    ...P.reviews.rated.map((id, n) => ({
      id, bookingId: P.bookings.rated[n]!, userId: P.reporter.id, vendorId: P.ratedGarage.id,
      rating: n === 2 ? 4 : 5, comment: `Rated seeded ${n + 1}.`, createdAt: daysAgo(10 + n),
    })),
    { id: P.reviews.toHide, bookingId: P.bookings.toHide, userId: P.reporter.id, vendorId: P.adminGarage.id,
      rating: 1, comment: 'Rude staff, seeded.', tags: ['rude'], createdAt: daysAgo(12) },
    { id: P.reviews.hidden, bookingId: P.bookings.hidden, userId: P.reporter.id, vendorId: P.adminGarage.id,
      rating: 1, comment: 'Seeded abusive words.', createdAt: daysAgo(13),
      hiddenAt: daysAgo(2), hiddenBy: 'E2E seed', hiddenReason: 'Abusive language' },
    { id: P.reviews.adminTest, bookingId: P.bookings.adminTest, userId: P.reporter.id, vendorId: P.adminGarage.id,
      rating: 5, comment: 'Admin test review, seeded.', createdAt: daysAgo(14) },
  ])
  await db.insert(reviewReports).values({
    reviewId: P.reviews.hidden, reporter: 'garage', userId: P.otherOwner.id, vendorId: P.adminGarage.id,
    reason: 'Not our customer, seeded.',
  })

  // ── Booking page: the waiver, notes, extra work ──
  const upcoming = { scheduledAt: new Date(now.getTime() + 2 * 24 * HOUR), createdAt: daysAgo(1), acceptedAt: daysAgo(1),
    status: 'confirmed' as const }
  await insertBooking({ ...mine, ...upcoming, id: P.bookings.waived, vendorId: P.garage.id, items: [wash(P.garage)],
    payment: { status: 'paid', txnId: 'pay_e2e_preios_waived', gatewayMode: 'fake' } })
  await db.update(bookings).set({ photosWaivedAt: daysAgo(1), photosWaivedBy: 'E2E seed', photosWaivedReason: 'Seeded: phone died' })
    .where(eq(bookings.id, P.bookings.waived))
  await insertBooking({ ...mine, ...upcoming, id: P.bookings.extraWork, vendorId: P.garage.id, items: [wash(P.garage)],
    payment: { status: 'paid', txnId: 'pay_e2e_preios_extra', gatewayMode: 'fake' } })
  await db.insert(bookingCharges).values({
    id: P.extraWorkCharge, bookingId: P.bookings.extraWork, kind: 'extra_work',
    totalAmount: '300.00', paidBefore: '0.00', amountDue: '300.00',
    lines: [{ description: 'PreiOS wiper blades', amount: '300.00' }],
    status: 'due', createdAt: hoursAgo(3), updatedAt: hoursAgo(3),
  })

  // ── A complaint the team logged by phone ──
  await db.insert(complaints).values({
    id: P.complaint, userId: P.customer.id, customerName: P.customer.name, customerPhone: P.customer.phone,
    category: 'other', message: 'Seeded: logged against the wrong caller.', source: 'phone', loggedBy: 'E2E seed',
  })

  // ── Collection lists: one closed with something left, one open ──
  await db.insert(collectionLists).values([
    { id: P.collection.closedList, assigneeName: P.collection.assignee, createdByName: 'E2E seed',
      createdAt: daysAgo(3), closedAt: daysAgo(2) },
    { id: P.collection.openList, assigneeName: P.collection.assignee, createdByName: 'E2E seed', createdAt: daysAgo(1) },
  ])
  await db.insert(collectionItems).values([
    { id: P.collection.closedItem, listId: P.collection.closedList, vendorId: P.garage.id, kind: 'photos' },
    { id: P.collection.openItem, listId: P.collection.openList, vendorId: P.ratedGarage.id, kind: 'photos' },
  ])

  // ── A customer recommendation in no zone, dismissed ──
  await db.insert(garageRecommendations).values({
    id: P.dismissed.id, userId: P.reporter.id, zoneId: null, name: P.dismissed.name, phone: '9000005460',
    why: 'Seeded: they do great interiors', status: 'declined', handledBy: 'E2E seed', handledAt: daysAgo(1),
    createdAt: daysAgo(2),
  })

  // ── Documents: approved GST and ID (Detlio removes), a shop photo the garage sent (it removes) ──
  const docKey = (type: string, n: number) => `vendors/${P.garage.id}/documents/${type}/0b4f6c1e-2d3a-4c5b-8e9f-00000054${String(n).padStart(4, '0')}.pdf`
  const reviewed = { reviewedBy: 'E2E seed', reviewedBySub: 'seed', reviewedAt: daysAgo(5) }
  await db.insert(vendorDocuments).values([
    { id: P.documents.gst, vendorId: P.garage.id, type: 'gst_certificate', status: 'approved', uploadedBy: 'garage',
      uploadedBySub: P.owner.id, ...reviewed },
    { id: P.documents.ownerId, vendorId: P.garage.id, type: 'owner_id', status: 'approved', uploadedBy: 'garage',
      uploadedBySub: P.owner.id, ...reviewed },
    { id: P.documents.shopPhoto, vendorId: P.garage.id, type: 'shop_photo', status: 'pending', uploadedBy: 'garage',
      uploadedBySub: P.owner.id },
  ])
  await db.insert(vendorDocumentFiles).values([
    { id: P.documents.gstFile, documentId: P.documents.gst, side: 'front', storageKey: docKey('gst_certificate', 1),
      contentType: 'application/pdf', sizeBytes: 2048 },
    { id: P.documents.ownerIdFile, documentId: P.documents.ownerId, side: 'front', storageKey: docKey('owner_id', 2),
      contentType: 'application/pdf', sizeBytes: 2048 },
    { id: P.documents.shopPhotoFile, documentId: P.documents.shopPhoto, side: 'front', storageKey: docKey('shop_photo', 3),
      contentType: 'application/pdf', sizeBytes: 2048 },
  ])
}

/**
 * Garage add-ons (0068; ADD_ONS, ids 5800–5849, phones 90000058xx). A listed
 * garage of its own, far from every other fixture, so no other spec sees its
 * jobs or a new button at checkout.
 */
async function seedAddOnRows() {
  const A = ADD_ONS
  await db.insert(users).values([
    { id: A.customer.id, name: A.customer.name, phone: A.customer.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const },
    { id: A.owner.id, name: A.owner.name, phone: A.owner.phone, isCustomer: false, isVendorOwner: true,
      phoneVerified: true, status: 'active' as const },
  ])
  await db.insert(userVehicles).values({
    id: A.customer.vehicleId, userId: A.customer.id, make: 'Hyundai', model: 'Verna', color: 'White',
    licensePlate: 'TN58AD0001', vehicleType: 'sedan', isDefault: true,
  })
  const E = A.editGarage
  await db.insert(users).values({
    id: E.ownerId, name: 'Add-on Edit Owner', phone: E.ownerPhone, isCustomer: false, isVendorOwner: true,
    phoneVerified: true, status: 'active' as const,
  })
  for (const [garage, owner, phone, n] of [
    [A.garage, A.owner.id, A.owner.phone, 0],
    [E, E.ownerId, E.ownerPhone, 1],
  ] as const) {
    await db.insert(vendors).values({
      id: garage.id, ownerId: owner, businessName: garage.name, phone,
      address: `${n + 1}, Add-on Road, Kovalam`, city: 'Chennai', pincode: '603112',
      lat: ORIGIN.lat - 1.7 - n * 0.01, lng: ORIGIN.lng - 0.4, geoSource: 'map_pin', geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 4, slotIntervalMins: 30, whatsapp: null,
      status: 'active', isVerified: true, dropinEnabled: true, doorstepEnabled: false, createdAt: daysAgo(30),
    })
    await db.insert(userMemberMapping).values({
      vendorId: garage.id, userId: owner, role: 'vendor_admin', status: 'active',
    })
    await db.insert(vendorWorkingHours).values(hoursFor(garage.id, '06:00:00', '22:00:00'))
  }
  await db.insert(services).values([
    { id: E.serviceId, vendorId: E.id, name: E.serviceName, description: 'An exterior foam wash and dry.',
      category: 'car_wash', pricingType: 'flat', price: '499.00', durationMins: 60, isActive: true },
    { id: E.addOnId, vendorId: E.id, name: E.addOnName, category: 'others', isAddon: true, pricingType: 'per_vehicle',
      price: '99.00', priceHatchback: '99.00', priceSedan: '149.00', priceSuv: '199.00', durationMins: 20 },
  ])
  const addOn = { vendorId: A.garage.id, category: 'others' as const, isAddon: true }
  await db.insert(services).values([
    { id: A.foam.id, vendorId: A.garage.id, name: A.foam.name, description: 'An exterior foam wash and dry.',
      category: 'car_wash', pricingType: 'flat', price: '599.00', durationMins: A.foam.durationMins, isActive: true },
    { ...addOn, id: A.helmet.id, name: A.helmet.name, pricingType: 'flat', price: '99.00', durationMins: A.helmet.extraMins },
    { ...addOn, id: A.freshener.id, name: A.freshener.name, pricingType: 'flat', price: '49.00', durationMins: 0 },
    { ...addOn, id: A.oil.id, name: A.oil.name, pricingType: 'per_vehicle', price: '899.00', priceHatchback: '899.00',
      priceSedan: '999.00', priceSuv: '1199.00', durationMins: A.oil.extraMins },
    { ...addOn, id: A.retired.id, name: A.retired.name, pricingType: 'flat', price: '10.00', durationMins: 0, isActive: false },
  ])

  const items = [
    { id: A.foam.id, name: A.foam.name, amount: '599.00', durationMins: A.foam.durationMins },
    { id: A.helmet.id, name: A.helmet.name, amount: '99.00', durationMins: A.helmet.extraMins, isAddon: true },
    { id: A.freshener.id, name: A.freshener.name, amount: '49.00', durationMins: 0, isAddon: true },
  ]
  const common = { userId: A.customer.id, vehicleId: A.customer.vehicleId, vendorId: A.garage.id, items }
  await insertBooking({
    ...common, id: A.pending, scheduledAt: daysAheadAt(2, 11), status: 'pending', createdAt: hoursAgo(1),
    payment: { status: 'paid', txnId: 'pay_e2e_addons_pending', gatewayMode: 'fake' },
    // Three hours to answer: no run's cron reaches it (AUTO_CANCEL_UNANSWERED is on).
    respondBy: new Date(now.getTime() + 3 * HOUR),
  })
  await insertBooking({
    ...common, id: A.done, scheduledAt: daysAgo(3), status: 'completed', createdAt: daysAgo(4),
    acceptedAt: daysAgo(4), startedAt: daysAgo(3), completedAt: daysAgo(3),
    payment: { status: 'paid', txnId: 'pay_e2e_addons_done', gatewayMode: 'fake', paidAt: daysAgo(4) },
  })
}

/**
 * On inspection with no fee, and the approx price (0073; INSPECTION_NO_FEE,
 * ids 7400–7449, phones 90000074xx): see INSPECTION_NO_FEE. No bookings: the
 * journey makes its own.
 */
async function seedInspectionNoFeeRows() {
  const I = INSPECTION_NO_FEE
  await db.insert(users).values([
    { id: I.customer.id, name: I.customer.name, phone: I.customer.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const },
    { id: I.owner.id, name: I.owner.name, phone: I.owner.phone, isCustomer: false, isVendorOwner: true,
      phoneVerified: true, status: 'active' as const },
  ])
  await db.insert(userVehicles).values({
    id: I.customer.vehicleId, userId: I.customer.id, make: 'Honda', model: 'Amaze', color: 'Grey',
    licensePlate: 'TN58IN0073', vehicleType: 'sedan', isDefault: true,
  })
  await db.insert(vendors).values({
    id: I.garage.id, ownerId: I.owner.id, businessName: I.garage.name, phone: I.owner.phone,
    address: '73, Inspection Road, Kovalam', city: 'Chennai', pincode: '603112',
    lat: ORIGIN.lat - 1.8, lng: ORIGIN.lng - 0.4, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 4, slotIntervalMins: 30, whatsapp: null,
    status: 'active', isVerified: true, dropinEnabled: true, doorstepEnabled: false, createdAt: daysAgo(30),
  })
  await db.insert(userMemberMapping).values({
    vendorId: I.garage.id, userId: I.owner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(vendorWorkingHours).values(hoursFor(I.garage.id, '06:00:00', '22:00:00'))
  await db.insert(services).values([
    { id: I.noFee.id, vendorId: I.garage.id, name: I.noFee.name, description: 'We look under the car and quote the work.',
      category: 'others', pricingType: 'on_inspection', price: '0.00', durationMins: I.noFee.durationMins, isActive: true },
    { id: I.withFee.id, vendorId: I.garage.id, name: I.withFee.name, description: 'We check the paint and quote the work.',
      category: 'scratch_removal', pricingType: 'on_inspection', price: I.withFee.price, approxPrice: I.withFee.approxPrice,
      durationMins: I.withFee.durationMins, isActive: true },
  ])
}

/**
 * Car condition check at handover (CONDITION_CHECK, ids 7500–7549, phones
 * 90000075xx): see CONDITION_CHECK for what each job is for. Doorstep jobs
 * at the customer's door near the garage; the pickup job's codes are known
 * to the spec. No photos, checks or marks: the spec makes them through the
 * portal and the API.
 */
async function seedConditionCheckRows() {
  const C = CONDITION_CHECK
  await db.insert(users).values([
    { id: C.customer.id, name: C.customer.name, phone: C.customer.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const },
    { id: C.owner.id, name: C.owner.name, phone: C.owner.phone, isCustomer: false, isVendorOwner: true,
      phoneVerified: true, status: 'active' as const },
  ])
  await db.insert(userVehicles).values({
    id: C.customer.vehicleId, userId: C.customer.id, make: 'Hyundai', model: 'Creta', color: 'Silver',
    licensePlate: 'TN75CC0075', vehicleType: 'suv', isDefault: true,
  })
  const pin = { lat: ORIGIN.lat - 1.9, lng: ORIGIN.lng - 0.5 }
  await db.insert(vendors).values({
    id: C.garage.id, ownerId: C.owner.id, businessName: C.garage.name, phone: '9000007503',
    address: '75, Handover Street, Kovalam', city: 'Chennai', pincode: '603112',
    lat: pin.lat, lng: pin.lng, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 4, slotIntervalMins: 30,
    status: 'pending', isVerified: false, dropinEnabled: true, doorstepEnabled: true,
  })
  await db.insert(userMemberMapping).values({
    vendorId: C.garage.id, userId: C.owner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(vendorWorkingHours).values(hoursFor(C.garage.id, '06:00:00', '22:00:00'))
  await db.insert(services).values({
    id: C.wash.id, vendorId: C.garage.id, name: C.wash.name, description: 'An exterior foam wash and dry.',
    category: 'car_wash', pricingType: 'flat', price: C.wash.price, durationMins: C.wash.durationMins, isActive: true,
  })
  const door = { address: '12, Customer Lane, Kovalam', lat: pin.lat + 0.01, lng: pin.lng }
  const common = {
    userId: C.customer.id, vendorId: C.garage.id, vehicleId: C.customer.vehicleId, status: 'confirmed' as const,
    items: [{ id: C.wash.id, name: C.wash.name, amount: C.wash.price, durationMins: C.wash.durationMins }],
    createdAt: hoursAgo(3), acceptedAt: hoursAgo(2),
  }
  const jobs = [
    { id: C.walkRound, hour: 9, txn: 'pay_e2e_condition_walk' },
    { id: C.wrong, hour: 11, txn: 'pay_e2e_condition_wrong' },
    { id: C.newMark, hour: 13, txn: 'pay_e2e_condition_new' },
    { id: C.pickup, hour: 15, txn: 'pay_e2e_condition_pickup' },
  ]
  for (const job of jobs) {
    await insertBooking({
      ...common, id: job.id, scheduledAt: tomorrowAt(job.hour), doorstep: door,
      payment: { status: 'paid', txnId: job.txn, gatewayMode: 'fake' },
    })
  }
  await db.update(bookings).set({
    bookingType: 'pickup', pickupCode: C.pickupCode, deliveryCode: C.deliveryCode,
  }).where(eq(bookings.id, C.pickup))
}

/**
 * Repair & bodywork quotes (0076; REPAIR_QUOTES, ids 7550–7599, phones
 * 90000075xx, 50–99): see REPAIR_QUOTES. No requests: the journey sends its own.
 */
async function seedRepairQuoteRows() {
  const Q = REPAIR_QUOTES
  await db.insert(users).values([
    { id: Q.customer.id, name: Q.customer.name, phone: Q.customer.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const },
    ...[Q.owner, Q.secondOwner, Q.noInspectionOwner, Q.switchOwner].map((owner) => ({
      id: owner.id, name: owner.name, phone: owner.phone, isCustomer: false, isVendorOwner: true,
      phoneVerified: true, status: 'active' as const,
    })),
  ])
  await db.insert(userVehicles).values({
    id: Q.customer.vehicleId, userId: Q.customer.id, make: 'Maruti', model: 'Swift', color: 'White',
    licensePlate: 'TN09RQ0075', vehicleType: 'hatchback', isDefault: true,
  })
  const garage = (id: string, ownerId: string, businessName: string, phone: string, km: number, repairQuotesEnabled: boolean) => ({
    id, ownerId, businessName, phone, address: '75, Bodywork Lane, Mahabalipuram', city: 'Chennai', pincode: '603104',
    lat: Q.point.lat + km / 111, lng: Q.point.lng, geoSource: 'map_pin' as const, geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'] as Array<'hatchback' | 'sedan' | 'suv'>, bays: 4, slotIntervalMins: 30,
    whatsapp: null, status: 'active' as const, isVerified: true, dropinEnabled: true, doorstepEnabled: false,
    repairQuotesEnabled, createdAt: daysAgo(30),
  })
  await db.insert(vendors).values([
    garage(Q.garage.id, Q.owner.id, Q.garage.name, Q.owner.phone, 2, true),
    garage(Q.second.id, Q.secondOwner.id, Q.second.name, Q.secondOwner.phone, 3.5, true),
    garage(Q.noInspection.id, Q.noInspectionOwner.id, Q.noInspection.name, Q.noInspectionOwner.phone, 1, false),
    garage(Q.switchGarage.id, Q.switchOwner.id, Q.switchGarage.name, Q.switchOwner.phone, 110, true),
  ])
  await db.insert(userMemberMapping).values([
    { vendorId: Q.garage.id, userId: Q.owner.id, role: 'vendor_admin', status: 'active' },
    { vendorId: Q.second.id, userId: Q.secondOwner.id, role: 'vendor_admin', status: 'active' },
    { vendorId: Q.noInspection.id, userId: Q.noInspectionOwner.id, role: 'vendor_admin', status: 'active' },
    { vendorId: Q.switchGarage.id, userId: Q.switchOwner.id, role: 'vendor_admin', status: 'active' },
  ])
  // Open through midnight. 23:59 leaves the last minute shut, so a 4-hour
  // window started after 8 pm IST comes out a minute long.
  await db.insert(vendorWorkingHours).values([
    ...hoursFor(Q.garage.id, '00:00:00', '24:00:00'),
    ...hoursFor(Q.second.id, '00:00:00', '24:00:00'),
    ...hoursFor(Q.noInspection.id, '06:00:00', '22:00:00'),
    ...hoursFor(Q.switchGarage.id, '06:00:00', '22:00:00'),
  ])
  await db.insert(services).values([
    { id: Q.inspection.id, vendorId: Q.garage.id, name: Q.inspection.name, description: 'We look at the dent or scratch and quote the work.',
      category: 'scratch_removal', pricingType: 'on_inspection', price: '0.00', durationMins: Q.inspection.durationMins, isActive: true },
    { id: Q.secondInspection.id, vendorId: Q.second.id, name: Q.secondInspection.name, description: 'We check the body and quote the work.',
      category: 'scratch_removal', pricingType: 'on_inspection', price: '0.00', durationMins: Q.secondInspection.durationMins, isActive: true },
    { id: Q.noInspectionWash.id, vendorId: Q.noInspection.id, name: Q.noInspectionWash.name, description: 'An exterior foam wash.',
      category: 'car_wash', pricingType: 'flat', price: '499.00', durationMins: 60, isActive: true },
    { id: Q.switchInspection.id, vendorId: Q.switchGarage.id, name: Q.switchInspection.name, description: 'We look at the dent and quote.',
      category: 'scratch_removal', pricingType: 'on_inspection', price: '0.00', durationMins: Q.switchInspection.durationMins, isActive: true },
  ])
}

/**
 * Shine Score (0078; SHINE, ids 7600–7699, phones 90000076xx): see SHINE.
 * The scores are written as the scoring would have left them; nothing here
 * calls the AI.
 */
async function seedShineRows() {
  const S = SHINE
  await db.insert(users).values([
    { id: S.customer.id, name: S.customer.name, phone: S.customer.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const },
    { id: S.owner.id, name: S.owner.name, phone: S.owner.phone, isCustomer: false, isVendorOwner: true,
      phoneVerified: true, status: 'active' as const },
  ])
  await db.insert(userVehicles).values({
    id: S.customer.vehicleId, userId: S.customer.id, make: 'Maruti', model: 'Swift', color: 'Red',
    licensePlate: 'TN09SH0076', vehicleType: 'hatchback', isDefault: true,
  })
  await db.insert(vendors).values({
    id: S.garage.id, ownerId: S.owner.id, businessName: S.garage.name, phone: S.owner.phone,
    address: '76, Shine Road, Nagpur', city: 'Chennai', pincode: '600076',
    lat: S.garage.lat, lng: S.garage.lng, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 4, slotIntervalMins: 30, whatsapp: null,
    status: 'active', isVerified: true, dropinEnabled: true, doorstepEnabled: false, createdAt: daysAgo(30),
  })
  await db.insert(userMemberMapping).values({
    vendorId: S.garage.id, userId: S.owner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(vendorWorkingHours).values(hoursFor(S.garage.id, '06:00:00', '22:00:00'))
  await db.insert(services).values([
    { id: S.garage.full.id, vendorId: S.garage.id, name: S.garage.full.name,
      description: 'Foam wash outside, vacuum and wipe down inside.', category: 'car_wash', pricingType: 'flat',
      price: S.garage.full.price, durationMins: S.garage.full.durationMins, isActive: true },
    { id: S.garage.plain.id, vendorId: S.garage.id, name: S.garage.plain.name,
      description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
      price: S.garage.plain.price, durationMins: S.garage.plain.durationMins, isActive: true },
  ])

  const wash = { id: S.garage.full.id, name: S.garage.full.name, amount: S.garage.full.price, durationMins: 90 }
  const mine = { userId: S.customer.id, vehicleId: S.customer.vehicleId, vendorId: S.garage.id, items: [wash] }
  const done = (id: string, days: number, txn: string) =>
    insertBooking({
      ...mine, id, scheduledAt: daysAgo(days), status: 'completed', createdAt: daysAgo(days + 1),
      acceptedAt: daysAgo(days + 1), startedAt: daysAgo(days), completedAt: daysAgo(days),
      payment: { status: 'paid', txnId: txn, gatewayMode: 'fake', paidAt: daysAgo(days + 1) },
    })
  await done(S.bookings.done, 1, 'pay_e2e_shine_done')
  await done(S.bookings.lowFine, 2, 'pay_e2e_shine_low_fine')
  await done(S.bookings.lowFollow, 3, 'pay_e2e_shine_low_follow')

  // The garage's front and interior photos, before and after: the areas the scores are for.
  const photoRows = (bookingId: string, ids: readonly string[]) =>
    (
      [
        ['before', 'front'],
        ['before', 'interior'],
        ['after', 'front'],
        ['after', 'interior'],
      ] as const
    ).map(([stage, angle], i) => {
      const key = `vendors/${S.garage.id}/job-photos/${bookingId}/shine-${stage}-${angle}.jpg`
      return {
        id: ids[i]!, bookingId, stage, angle, storageKey: key, url: key,
        uploadedBy: S.owner.id, uploadedByRole: 'garage' as const,
      }
    })
  await db.insert(jobPhotos).values([
    ...photoRows(S.bookings.done, S.photos.done),
    ...photoRows(S.bookings.lowFine, S.photos.lowFine),
  ])

  const areas = ['front', 'dashboard', 'seats']
  await db.insert(shineJobScores).values([
    { id: S.scores.done, bookingId: S.bookings.done, vendorId: S.garage.id, status: 'scored', areas,
      beforeOverall: 46, afterOverall: 92,
      beforeScores: { front: 60, dashboard: 44, seats: 34 }, afterScores: { front: 92, dashboard: 90, seats: 94 },
      findings: [], reviewStatus: null, scoredAt: daysAgo(1) },
    { id: S.scores.lowFine, bookingId: S.bookings.lowFine, vendorId: S.garage.id, status: 'scored', areas,
      beforeOverall: 44, afterOverall: 48,
      beforeScores: { front: 50, dashboard: 44, seats: 38 }, afterScores: { front: 60, dashboard: 46, seats: 38 },
      findings: [{ text: 'Mats still muddy', area: 'seats' }, { text: 'Dust left on the dashboard', area: 'dashboard' }],
      reviewStatus: 'new', scoredAt: daysAgo(2) },
    { id: S.scores.lowFollow, bookingId: S.bookings.lowFollow, vendorId: S.garage.id, status: 'scored', areas,
      beforeOverall: 51, afterOverall: 57,
      beforeScores: { front: 56, dashboard: 50, seats: 47 }, afterScores: { front: 64, dashboard: 52, seats: 55 },
      findings: [{ text: 'Dust left on the dashboard', area: 'dashboard' }],
      reviewStatus: 'new', scoredAt: daysAgo(3) },
  ])
}

/**
 * The garage's Bookings calendar (CALENDAR, ids 6200–6249, phones
 * 90000062xx): see CALENDAR for what each row is for. Times are built from
 * India's date, not the seeding machine's, so "today" is the day the
 * calendar opens on even when the seed runs late at night in UTC.
 */
async function seedCalendarRows() {
  const C = CALENDAR
  const istAt = (offsetDays: number, clock: string) =>
    new Date(`${istDate(offsetDays)}T${clock}:00+05:30`)
  await db.insert(users).values([
    { id: C.owner.id, name: C.owner.name, phone: C.owner.phone, isCustomer: false, isVendorOwner: true,
      phoneVerified: true, status: 'active' as const },
    { id: C.customer.id, name: C.customer.name, phone: C.customer.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const },
  ])
  await db.insert(vendors).values({
    id: C.garage.id, ownerId: C.owner.id, businessName: C.garage.name, phone: '9000006205',
    address: '6, Calendar Street, Adyar', city: 'Chennai', pincode: '600020', lat: 13.0061, lng: 80.2565,
    vehicleTypes: ['hatchback', 'sedan', 'suv'], isVerified: false, doorstepEnabled: true, dropinEnabled: true,
    slotIntervalMins: 30, status: 'pending', bays: 2,
  })
  await db.insert(userMemberMapping).values({
    vendorId: C.garage.id, userId: C.owner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(vendorWorkingHours).values(hoursFor(C.garage.id, '09:00:00', '18:30:00'))
  await db.insert(vendorClosures).values({
    id: C.closure.id, vendorId: C.garage.id, date: istDate(C.closure.inDays), reason: C.closure.reason,
  })
  await db.insert(services).values({
    id: C.wash.id, vendorId: C.garage.id, name: C.wash.name, description: 'An exterior foam wash and dry.',
    category: 'car_wash', pricingType: 'flat', price: C.wash.price, durationMins: C.wash.durationMins, isActive: true,
  })
  await db.insert(userVehicles).values({
    id: C.customer.vehicleId, userId: C.customer.id, make: 'Maruti', model: 'Baleno', color: 'Blue',
    licensePlate: 'TN05BH4419', vehicleType: 'hatchback', isDefault: true,
  })

  const items = [{ id: C.wash.id, name: C.wash.name, amount: C.wash.price, durationMins: C.wash.durationMins }]
  const common = { userId: C.customer.id, vendorId: C.garage.id, vehicleId: C.customer.vehicleId, items }
  const paid = (txnId: string) => ({ status: 'paid' as const, txnId, gatewayMode: 'fake' as const })
  await insertBooking({
    ...common, id: C.todayDone, scheduledAt: istAt(0, '09:00'), status: 'completed', createdAt: daysAgo(2),
    acceptedAt: daysAgo(2), startedAt: istAt(0, '09:00'), completedAt: istAt(0, '10:00'),
    payment: paid('pay_e2e_calendar_done'),
  })
  await insertBooking({
    ...common, id: C.todayAccepted, scheduledAt: istAt(0, '15:00'), status: 'confirmed', createdAt: daysAgo(1),
    acceptedAt: daysAgo(1), payment: paid('pay_e2e_calendar_accepted'),
  })
  await insertBooking({
    ...common, id: C.todayRoad, scheduledAt: istAt(0, '12:00'), status: 'confirmed', createdAt: daysAgo(1),
    acceptedAt: daysAgo(1), payment: paid('pay_e2e_calendar_road'),
    doorstep: { address: '14, Beach Road, Besant Nagar', lat: 13.0002, lng: 80.2668 },
  })
  await insertBooking({
    ...common, id: C.tomorrowAnswer, scheduledAt: istAt(1, '11:00'), status: 'pending', createdAt: hoursAgo(1),
    payment: paid('pay_e2e_calendar_answer'),
    // Three hours to answer: no run's cron reaches it (AUTO_CANCEL_UNANSWERED is on).
    respondBy: new Date(now.getTime() + 3 * HOUR),
  })
  await insertBooking({
    ...common, id: C.tomorrowCancelled, scheduledAt: istAt(1, '16:00'), status: 'cancelled', createdAt: daysAgo(1),
    payment: { ...paid('pay_e2e_calendar_cancelled'), status: 'refunded', refund: { ref: 'rfnd_e2e_calendar', at: hoursAgo(2) } },
    cancellation: { by: 'user', reason: 'Plans changed', at: hoursAgo(3) },
  })
  await insertBooking({
    ...common, id: C.nextWeek, scheduledAt: istAt(7, '10:00'), status: 'confirmed', createdAt: daysAgo(1),
    acceptedAt: daysAgo(1), payment: paid('pay_e2e_calendar_next_week'),
  })
}

/**
 * Pre-iOS accounts round (0066; PREIOS, ids 5100–5199, phones 90000051xx):
 * its people, its two unverified garages far from every other fixture, and
 * the rows its specs act on (see PREIOS). Each spec acts on its own rows.
 */
async function seedPreiosRows() {
  const P = PREIOS
  const customers = [P.leaving, P.blocked, P.editor, P.withdrawer, P.customer]
  const staff = [
    P.owner, P.leaver, P.deleter, P.noGarage, P.closer, P.answerer, P.quitter,
    P.exitLeaver, P.exitDeleter, P.exitDeclined,
  ]
  await db.insert(users).values([
    ...customers.map((c) => ({
      id: c.id, name: c.name, phone: c.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const,
    })),
    // Garage logins: the flag lets each sign in to the portal (noGarage has no seat).
    ...staff.map((s) => ({
      id: s.id, name: s.name, phone: s.phone, isCustomer: false, isVendorOwner: true,
      phoneVerified: true, status: 'active' as const,
    })),
  ])

  for (const [garage, owner, offset, phone] of [
    [P.garage, P.owner, 0, '9000005130'],
    [P.closing, P.closer, 0.03125, '9000005131'],
    [P.quitting, P.quitter, 0.0625, '9000005134'],
  ] as const) {
    await db.insert(vendors).values({
      id: garage.id, ownerId: owner.id, businessName: garage.name,
      phone,
      address: '3, Preios Road, Villupuram', city: 'Villupuram', pincode: '605602',
      lat: P.pin.lat + offset, lng: P.pin.lng, geoSource: 'map_pin', geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan', 'suv'],
      isVerified: false, dropinEnabled: true, doorstepEnabled: true, doorstepRadiusKm: 10,
      pickup: 'yes', pickupRadiusKm: 10,
      pickupTermsAcceptedAt: daysAgo(5), pickupTermsAcceptedBy: 'admin: E2E seed',
      slotIntervalMins: 30, status: 'pending', bays: 3,
    })
    await db.insert(userMemberMapping).values({
      vendorId: garage.id, userId: owner.id, role: 'vendor_admin', status: 'active',
    })
    await db.insert(vendorWorkingHours).values(hoursFor(garage.id, '06:00:00', '22:00:00'))
    await db.insert(services).values({
      id: garage.serviceId, vendorId: garage.id,
      name: garage.id === P.garage.id ? P.garage.serviceName : `${garage.name} Foam Wash`,
      description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
      price: '499.00', durationMins: 60, isActive: true,
    })
  }
  await db.insert(userMemberMapping).values([
    { vendorId: P.garage.id, userId: P.leaver.id, role: 'vendor_operator', status: 'active' },
    { vendorId: P.garage.id, userId: P.deleter.id, role: 'vendor_operator', status: 'active' },
    { vendorId: P.garage.id, userId: P.answerer.id, role: 'vendor_operator', status: 'active' },
    { vendorId: P.quitting.id, userId: P.exitLeaver.id, role: 'vendor_operator', status: 'active' },
    { vendorId: P.quitting.id, userId: P.exitDeleter.id, role: 'vendor_operator', status: 'active' },
    { vendorId: P.quitting.id, userId: P.exitDeclined.id, role: 'vendor_operator', status: 'active' },
  ])
  // Staff requests (0084) waiting for the team, at `quitting`.
  await db.insert(accountExitRequests).values([
    { id: P.exitRequests.leave.id, userId: P.exitLeaver.id, vendorId: P.quitting.id, kind: 'leave',
      reason: P.exitRequests.leave.reason, createdAt: hoursAgo(5) },
    { id: P.exitRequests.delete.id, userId: P.exitDeleter.id, vendorId: P.quitting.id, kind: 'delete',
      reason: P.exitRequests.delete.reason, createdAt: hoursAgo(4) },
    { id: P.exitRequests.declined.id, userId: P.exitDeclined.id, vendorId: P.quitting.id, kind: 'leave',
      reason: P.exitRequests.declined.reason, createdAt: hoursAgo(3) },
  ])
  await db.insert(garageClosureRequests).values({
    id: P.closure.id, vendorId: P.closing.id, requestedBy: P.closer.id,
    requestedByName: P.closer.name, reason: P.closure.reason, status: 'open', createdAt: hoursAgo(3),
  })

  await db.insert(userVehicles).values([
    { id: P.leaving.vehicleId, userId: P.leaving.id, make: 'Hyundai', model: 'Creta', color: 'Red',
      licensePlate: P.leaving.plate, vehicleType: 'suv', isDefault: true },
    { id: P.leaving.spareVehicleId, userId: P.leaving.id, make: 'Maruti', model: 'Alto', color: 'White',
      licensePlate: 'TN05DL0002', vehicleType: 'hatchback', isDefault: false },
    { id: P.blocked.vehicleId, userId: P.blocked.id, make: 'Tata', model: 'Nexon', color: 'Blue',
      licensePlate: 'TN05DL0003', vehicleType: 'suv', isDefault: true },
    { id: P.editor.vehicleId, userId: P.editor.id, make: 'Honda', model: 'Amaze', color: null,
      licensePlate: 'TN05DL0004', vehicleType: 'sedan', isDefault: true },
    { id: P.withdrawer.vehicleId, userId: P.withdrawer.id, make: 'Kia', model: 'Sonet', color: 'Grey',
      licensePlate: 'TN05DL0005', vehicleType: 'suv', isDefault: true },
    { id: P.customer.vehicleId, userId: P.customer.id, make: 'Honda', model: 'City', color: 'Silver',
      licensePlate: 'TN05DL0006', vehicleType: 'sedan', isDefault: true },
  ])
  await db.insert(userAddresses).values([
    { id: P.leaving.addressId, userId: P.leaving.id, label: 'Home', address: '12, Leaving Lane, 605602',
      city: 'Villupuram', lat: P.pin.lat + 0.01, lng: P.pin.lng, geoSource: 'map_pin', isDefault: true },
    { id: P.editor.addressId, userId: P.editor.id, label: 'Home', address: '4, Editing Street, 605602',
      city: 'Villupuram', lat: P.pin.lat + 0.01, lng: P.pin.lng, geoSource: 'map_pin', isDefault: true },
    { id: P.customer.addressId, userId: P.customer.id, label: 'Home', address: '8, Customer Cross, 605602',
      city: 'Villupuram', lat: P.pin.lat + 0.01, lng: P.pin.lng, geoSource: 'map_pin', isDefault: true },
  ])

  const items = [{ id: P.garage.serviceId, name: P.garage.serviceName, amount: '499.00', durationMins: 60 }]
  const paid = (txn: string) => ({ status: 'paid' as const, txnId: txn, gatewayMode: 'fake' as const })

  // leaving: one completed doorstep job, reviewed; nothing open.
  await insertBooking({
    id: P.leavingDone, userId: P.leaving.id, vehicleId: P.leaving.vehicleId, vendorId: P.garage.id, items,
    scheduledAt: daysAgo(3), status: 'completed', createdAt: daysAgo(4), acceptedAt: daysAgo(4),
    startedAt: daysAgo(3), completedAt: daysAgo(3), payment: { ...paid('pay_e2e_preios_leaving'), paidAt: daysAgo(4) },
    doorstep: { address: '12, Leaving Lane, Villupuram', lat: P.pin.lat + 0.01, lng: P.pin.lng },
  })
  await db.insert(reviews).values({
    id: P.leavingReview, bookingId: P.leavingDone, userId: P.leaving.id, vendorId: P.garage.id,
    rating: 5, comment: 'Spotless, and on time.',
  })

  // blocked: a booking to come.
  await insertBooking({
    id: P.blockedOpen, userId: P.blocked.id, vehicleId: P.blocked.vehicleId, vendorId: P.garage.id, items,
    scheduledAt: daysAheadAt(2, 15), status: 'confirmed', createdAt: daysAgo(1), acceptedAt: daysAgo(1),
    payment: paid('pay_e2e_preios_blocked'),
  })

  // customer's jobs at the garage.
  const common = { userId: P.customer.id, vehicleId: P.customer.vehicleId, vendorId: P.garage.id, items }
  await insertBooking({
    ...common, id: P.cancelEarly, scheduledAt: daysAheadAt(3, 11), status: 'confirmed',
    createdAt: daysAgo(1), acceptedAt: hoursAgo(20), payment: paid('pay_e2e_preios_cancel_early'),
  })
  await insertBooking({
    ...common, id: P.cancelLate, scheduledAt: new Date(now.getTime() + 6 * HOUR), status: 'confirmed',
    createdAt: daysAgo(1), acceptedAt: hoursAgo(20), payment: paid('pay_e2e_preios_cancel_late'),
  })
  // Confirmed with no accepted_at, like a row from before 0028.
  await insertBooking({
    ...common, id: P.cancelOld, scheduledAt: daysAheadAt(4, 11), status: 'confirmed',
    createdAt: daysAgo(1), payment: paid('pay_e2e_preios_cancel_old'),
  })
  await insertBooking({
    ...common, id: P.accept, scheduledAt: daysAheadAt(2, 11), status: 'pending',
    createdAt: hoursAgo(1), payment: paid('pay_e2e_preios_accept'),
    // Three hours to answer: no run's cron reaches it (AUTO_CANCEL_UNANSWERED is on).
    respondBy: new Date(now.getTime() + 3 * HOUR),
  })
  await insertBooking({
    ...common, id: P.pickupFresh, scheduledAt: daysAheadAt(1, 16), status: 'confirmed',
    createdAt: daysAgo(1), acceptedAt: hoursAgo(20), payment: paid('pay_e2e_preios_pickup_fresh'),
  })
  await insertBooking({
    ...common, id: P.pickupOut, scheduledAt: hoursAgo(2), status: 'in_progress',
    createdAt: daysAgo(1), acceptedAt: hoursAgo(20), startedAt: hoursAgo(1), payment: paid('pay_e2e_preios_pickup_out'),
  })
  const pickupWhere = { address: '8, Customer Cross, Villupuram', lat: P.pin.lat + 0.01, lng: P.pin.lng }
  await db.update(bookings).set({
    bookingType: 'pickup', ...pickupWhere, pickupCode: P.pickupCode, deliveryCode: P.deliveryCode,
  }).where(eq(bookings.id, P.pickupFresh))
  await db.update(bookings).set({
    bookingType: 'pickup', ...pickupWhere, pickupCode: '1357', deliveryCode: '2468',
    pickedUpAt: hoursAgo(2), atGarageAt: hoursAgo(1.5),
  }).where(eq(bookings.id, P.pickupOut))
  await insertBooking({
    ...common, id: P.garageCancelled, scheduledAt: daysAheadAt(4, 11), status: 'cancelled',
    createdAt: daysAgo(2), acceptedAt: daysAgo(2),
    cancellation: { by: 'vendor', reason: 'Our washer broke down', at: hoursAgo(5) },
    payment: paid('pay_e2e_preios_garage_cancelled'),
  })
  await db.update(bookings).set({ garageCancelledAt: hoursAgo(5) }).where(eq(bookings.id, P.garageCancelled))

  // customer's request to the garage, accepted and not paid for.
  await db.insert(bookingRequests).values({
    id: P.request, userId: P.customer.id, vendorId: P.garage.id, chainNo: 1, bookingType: 'doorstep',
    vehicleId: P.customer.vehicleId, vehicleType: 'sedan', addressId: P.customer.addressId,
    lat: P.pin.lat + 0.12, lng: P.pin.lng, zoneSlug: null,
    distanceKm: '13.3', coverKm: '10.0', outsideKm: '3.3',
    items: [{ serviceId: P.garage.serviceId, name: P.garage.serviceName, category: 'car_wash', amount: '499.00', durationMins: 60 }],
    subtotalAmount: '499.00', durationMins: 60,
    windowDate: istDate(1), windowPart: 'morning', windowStart: tomorrowAt(9), windowEnd: tomorrowAt(12),
    status: 'accepted', respondBy: hoursAgo(1),
    reply: 'accepted', repliedAt: hoursAgo(1), repliedBy: P.owner.id,
    travelFee: '100.00', acceptedStartAt: tomorrowAt(10), confirmBy: new Date(now.getTime() + 20 * HOUR),
    createdAt: hoursAgo(2),
  })

  // ...and an earlier one the garage took back before it was paid for.
  await db.insert(bookingRequests).values({
    id: P.requestWithdrawn, userId: P.customer.id, vendorId: P.garage.id, chainNo: 1, bookingType: 'doorstep',
    vehicleId: P.customer.vehicleId, vehicleType: 'sedan', addressId: P.customer.addressId,
    lat: P.pin.lat + 0.12, lng: P.pin.lng, zoneSlug: null,
    distanceKm: '13.3', coverKm: '10.0', outsideKm: '3.3',
    items: [{ serviceId: P.garage.serviceId, name: P.garage.serviceName, category: 'car_wash', amount: '499.00', durationMins: 60 }],
    subtotalAmount: '499.00', durationMins: 60,
    windowDate: istDate(1), windowPart: 'afternoon', windowStart: tomorrowAt(14), windowEnd: tomorrowAt(17),
    status: 'cancelled', respondBy: hoursAgo(3),
    reply: 'accepted', repliedAt: hoursAgo(4), repliedBy: P.owner.id,
    travelFee: '0.00', acceptedStartAt: tomorrowAt(15), confirmBy: new Date(now.getTime() + 18 * HOUR),
    withdrawnAt: hoursAgo(1), closedAt: hoursAgo(1), customerToldAt: hoursAgo(1),
    createdAt: hoursAgo(5),
  })

  // withdrawer: an open complaint from the app, and Medavakkam's list.
  await db.insert(complaints).values({
    id: P.complaint, userId: P.withdrawer.id, customerName: P.withdrawer.name, customerPhone: P.withdrawer.phone,
    category: 'service_quality', message: 'The car still had dust on the bonnet after the wash.',
    status: 'open', source: 'app', receivedAt: hoursAgo(2), createdAt: hoursAgo(2),
  })
  const [area] = await db.select().from(zones).where(eq(zones.slug, P.area.slug))
  if (!area) throw new Error('0062 zones missing: run the migrations first')
  await db.insert(zoneSignups).values({
    userId: P.withdrawer.id, zoneId: area.id, position: 1, freeWash: true, pushOptIn: true, createdAt: daysAgo(1),
  })
}

/**
 * The owner deletes anything (10 Nov 2026; OWNER_DELETE, ids 7300–7399,
 * phones 90000073xx, bookings de1e69xx): a non-owner admin login and one to
 * delete, a listed one-bay garage far from every other fixture, its two
 * customers, and the rows the owner deletes (see OWNER_DELETE). Each spec
 * acts on its own rows only.
 */
async function seedOwnerDeleteRows() {
  const O = OWNER_DELETE
  const longAgo = daysAgo(30)
  for (const login of [O.teammate, O.doomedLogin]) {
    await db.insert(adminLogins).values({
      id: login.id, username: login.username, name: login.name,
      passwordHash: await hashPassword(login.password), status: 'active', isOwner: false,
      sessionsFrom: longAgo, createdByName: 'E2E seed', createdAt: longAgo, updatedAt: longAgo,
    })
  }
  await db.insert(users).values([
    { id: O.customer.id, name: O.customer.name, phone: O.customer.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const },
    { id: O.leaving.id, name: O.leaving.name, phone: O.leaving.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const },
    // A customer too, so the Customers page finds them: and refuses to delete them.
    { id: O.owner.id, name: O.owner.name, phone: O.owner.phone, isCustomer: true, isVendorOwner: true,
      phoneVerified: true, status: 'active' as const },
  ])
  await db.insert(userVehicles).values([
    { id: O.customer.vehicleId, userId: O.customer.id, make: 'Maruti', model: 'Baleno', color: 'Blue',
      licensePlate: 'TN09OD0001', vehicleType: 'hatchback', isDefault: true },
    { id: O.leaving.vehicleId, userId: O.leaving.id, make: 'Honda', model: 'City', color: 'Grey',
      licensePlate: 'TN09OD0002', vehicleType: 'sedan', isDefault: true },
  ])
  // One bay, so the live booking's hour is the only job it can take then.
  await db.insert(vendors).values({
    id: O.garage.id, ownerId: O.owner.id, businessName: O.garage.name, phone: O.owner.phone,
    address: '9, Owner Road, Kelambakkam', city: 'Chennai', pincode: '603103',
    lat: O.garage.lat, lng: O.garage.lng, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 1, slotIntervalMins: 30, whatsapp: null,
    status: 'active', isVerified: true, dropinEnabled: true, doorstepEnabled: false, createdAt: longAgo,
  })
  await db.insert(userMemberMapping).values({
    vendorId: O.garage.id, userId: O.owner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(vendorWorkingHours).values(hoursFor(O.garage.id, '06:00:00', '22:00:00'))
  await db.insert(services).values({
    id: O.garage.serviceId, vendorId: O.garage.id, name: O.garage.serviceName,
    description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
    price: '450.00', durationMins: 60, isActive: true,
  })
  await db.insert(discounts).values({
    id: O.discount.id, code: O.discount.code, description: '₹50 off, seeded for the owner delete',
    discountType: 'fixed', amountOff: '50.00', fundedBy: 'platform', startsAt: longAgo,
    endsAt: daysAheadAt(300, 10), isActive: true,
  })

  const wash = { id: O.garage.serviceId, name: O.garage.serviceName, amount: '450.00', durationMins: 60 }
  const mine = { userId: O.customer.id, vehicleId: O.customer.vehicleId, vendorId: O.garage.id, items: [wash] }
  await insertBooking({
    ...mine, id: O.bookings.live, scheduledAt: tomorrowAt(O.liveHour), status: 'confirmed',
    createdAt: hoursAgo(3), acceptedAt: hoursAgo(2),
    payment: { status: 'paid', txnId: 'pay_LiveOwnerDel1', gatewayMode: 'live', paidAt: hoursAgo(3) },
  })
  await insertBooking({
    ...mine, id: O.bookings.teammateLive, scheduledAt: daysAgo(3), status: 'completed', createdAt: daysAgo(4),
    acceptedAt: daysAgo(4), startedAt: daysAgo(3), completedAt: daysAgo(3), markedTestAt: daysAgo(1),
    payment: { status: 'paid', txnId: 'pay_LiveOwnerDel2', gatewayMode: 'live', paidAt: daysAgo(4) },
  })
  await insertBooking({
    ...mine, id: O.bookings.reviewed, scheduledAt: daysAgo(5), status: 'completed', createdAt: daysAgo(6),
    acceptedAt: daysAgo(6), startedAt: daysAgo(5), completedAt: daysAgo(5),
    payment: { status: 'paid', txnId: 'pay_e2e_ownerdel_reviewed', gatewayMode: 'fake', paidAt: daysAgo(6) },
  })
  await insertBooking({
    ...mine, id: O.bookings.discounted, scheduledAt: daysAgo(7), status: 'completed', createdAt: daysAgo(8),
    acceptedAt: daysAgo(8), startedAt: daysAgo(7), completedAt: daysAgo(7),
    discount: { id: O.discount.id, code: O.discount.code, amount: '50.00', fundedBy: 'platform' },
    payment: { status: 'paid', txnId: 'pay_e2e_ownerdel_discounted', gatewayMode: 'fake', paidAt: daysAgo(8) },
  })
  await insertBooking({
    userId: O.leaving.id, vehicleId: O.leaving.vehicleId, vendorId: O.garage.id, items: [wash],
    id: O.bookings.leavingOpen, scheduledAt: daysAheadAt(3, 15), status: 'pending', createdAt: hoursAgo(1),
    payment: { status: 'paid', txnId: 'pay_e2e_ownerdel_leaving', gatewayMode: 'fake', paidAt: hoursAgo(1) },
    // Three hours to answer: no run's cron reaches it (AUTO_CANCEL_UNANSWERED is on).
    respondBy: new Date(now.getTime() + 3 * HOUR),
  })

  const reviewedRef = O.bookings.reviewed.slice(0, 8).toUpperCase()
  await db.insert(reviews).values({
    id: O.review, bookingId: O.bookings.reviewed, userId: O.customer.id, vendorId: O.garage.id,
    rating: 2, comment: 'Seeded: the owner deletes this review.',
  })
  await db.insert(complaints).values({
    id: O.complaint, userId: O.customer.id, customerName: O.customer.name, customerPhone: O.customer.phone,
    bookingId: O.bookings.reviewed, bookingRef: reviewedRef, vendorId: O.garage.id, garageName: O.garage.name,
    category: 'other', message: 'Seeded: the owner deletes this complaint.', source: 'phone', loggedBy: 'E2E seed',
  })
  const keptRef = O.bookings.teammateLive.slice(0, 8).toUpperCase()
  await db.insert(reviews).values({
    id: O.keptReview, bookingId: O.bookings.teammateLive, userId: O.customer.id, vendorId: O.garage.id,
    rating: 5, comment: 'Seeded: nobody deletes this review.',
  })
  await db.insert(complaints).values({
    id: O.keptComplaint, userId: O.customer.id, customerName: O.customer.name, customerPhone: O.customer.phone,
    bookingId: O.bookings.teammateLive, bookingRef: keptRef, vendorId: O.garage.id, garageName: O.garage.name,
    category: 'other', message: 'Seeded: nobody deletes this complaint.', source: 'phone', loggedBy: 'E2E seed',
  })
  await db.insert(jobPhotos).values({
    id: O.jobPhoto, bookingId: O.bookings.reviewed, stage: 'after',
    storageKey: `vendors/${O.garage.id}/job-photos/${O.bookings.reviewed}/owner-delete.jpg`,
    url: `http://localhost:9000/detlio-e2e/vendors/${O.garage.id}/job-photos/${O.bookings.reviewed}/owner-delete.jpg`,
  })
  await db.insert(bypassReports).values({
    id: O.bypassReport, userId: O.customer.id, bookingId: O.bookings.reviewed, rootBookingId: O.bookings.reviewed,
    bookingRef: reviewedRef, vendorId: O.garage.id, garageName: O.garage.name, kind: 'book_directly', status: 'new',
  })
  // Scheduled a month out at this garage alone, so no Home shows it meanwhile.
  await db.insert(notices).values({
    id: O.notice, title: 'Owner delete notice', body: 'Seeded: the owner deletes this notice.',
    audience: 'with_booking_between', vendorId: O.garage.id,
    bookingFrom: daysAheadAt(30, 9), bookingTo: daysAheadAt(30, 18),
    startsAt: daysAheadAt(29, 9), endsAt: daysAheadAt(31, 9), createdBy: 'E2E seed',
  })
  await db.insert(gifts).values({
    id: O.gift, buyerId: O.customer.id, amount: '500.00', recipientName: 'Seeded friend', design: 'pearl',
    status: 'pending',
  })
  await db.insert(rewardChallenges).values({
    id: O.challenge.id, title: O.challenge.title, startDate: istDate(20), endDate: istDate(27), goalCount: 2,
    rewardKind: 'stamps', rewardStamps: 2, createdBy: 'E2E seed',
  })
  // A zone of its own, far from every pin, with both customers on its list.
  await db.insert(zones).values({
    id: O.zone.id, slug: O.zone.slug, name: O.zone.name, lat: O.zone.lat, lng: O.zone.lng, target: 3,
  })
  await db.insert(zoneSignups).values([
    { userId: O.customer.id, zoneId: O.zone.id, position: 1, freeWash: false, createdAt: daysAgo(2) },
    { userId: O.leaving.id, zoneId: O.zone.id, position: 2, freeWash: false, createdAt: daysAgo(1) },
  ])

  // Two redo claims. A redo booking deleted by Delete test booking leaves
  // its claim at redo_booked with no redo (ON DELETE SET NULL): that one the
  // owner may delete. The other's redo is still there.
  await insertBooking({
    ...mine, id: O.bookings.claimed, scheduledAt: daysAgo(10), status: 'completed', createdAt: daysAgo(11),
    acceptedAt: daysAgo(11), startedAt: daysAgo(10), completedAt: daysAgo(10),
    payment: { status: 'paid', txnId: 'pay_e2e_ownerdel_claimed', gatewayMode: 'fake', paidAt: daysAgo(11) },
  })
  await insertBooking({
    ...mine, id: O.bookings.claimedRedo, scheduledAt: daysAgo(12), status: 'completed', createdAt: daysAgo(13),
    acceptedAt: daysAgo(13), startedAt: daysAgo(12), completedAt: daysAgo(12),
    payment: { status: 'paid', txnId: 'pay_e2e_ownerdel_claimed_redo', gatewayMode: 'fake', paidAt: daysAgo(13) },
  })
  await insertBooking({
    ...mine, id: O.bookings.redo, scheduledAt: daysAgo(9), status: 'completed', createdAt: daysAgo(10),
    acceptedAt: daysAgo(10), startedAt: daysAgo(9), completedAt: daysAgo(9),
    payment: { status: 'paid', txnId: 'pay_e2e_ownerdel_redo', gatewayMode: 'fake', paidAt: daysAgo(10) },
  })
  const redoClaim = {
    userId: O.customer.id, vendorId: O.garage.id, issues: ['missed_spots' as const], status: 'redo_booked' as const,
    route: 'detlio' as const, routeReasons: ['first_booking' as const], decision: 'redo' as const,
    decidedBy: 'E2E seed', decidedAt: daysAgo(9), approvedAt: daysAgo(9), redoBookBy: daysAheadAt(5, 10),
  }
  await db.insert(guaranteeClaims).values([
    { ...redoClaim, id: O.claim, bookingId: O.bookings.claimed, redoBookingId: null },
    { ...redoClaim, id: O.claimWithRedo, bookingId: O.bookings.claimedRedo, redoBookingId: O.bookings.redo },
  ])

  // A printed batch, its codes derived and hashed under the secret the API
  // reads (COUPON_SECRET, else JWT_SECRET), as a batch made in the panel.
  const C = O.coupons
  const keys = couponKeys(env.couponSecret ?? env.jwtSecret)
  const codeRow = (id: string, seq: number) => {
    const code = deriveCouponCode(keys.codeKey, C.batchId, seq)
    return { id, batchId: C.batchId, seq, codeHash: couponCodeHash(keys.lookupKey, code), suffix: codeSuffix(code) }
  }
  await db.insert(couponBatches).values({
    id: C.batchId, name: C.name, location: 'E2E seed stand', kind: 'unique', reward: 'stamps', stamps: 2,
    validFrom: daysAgo(5), validUntil: daysAheadAt(60, 10), codeCount: 2, keyId: keys.keyId,
    createdByName: 'E2E seed', createdAt: daysAgo(5),
  })
  await db.insert(couponCodes).values([
    { ...codeRow(C.redeemedCode, 0), scanCount: 1, firstScannedAt: daysAgo(2), lastScannedAt: daysAgo(2),
      redeemedAt: daysAgo(2), redeemedBy: O.customer.id },
    codeRow(C.freeCode, 1),
  ])
  await db.insert(couponRedemptions).values({
    id: C.redemption, batchId: C.batchId, codeId: C.redeemedCode, codeKind: 'unique', userId: O.customer.id,
    kind: 'stamps', stamps: 2, channel: 'typed', createdAt: daysAgo(2),
  })
  await db.insert(rewardStamps).values({
    id: C.stamp, userId: O.customer.id, source: 'coupon', couponRedemptionId: C.redemption,
    earnedAt: daysAgo(2), expiresAt: daysAheadAt(300, 10),
  })

  // A test garage in the Bin with a payout, which the owner's Delete forever
  // erases completely (owner, 10 Nov 2026), payout and all. Its owner has no
  // other garage, so afterwards they have no garage-app login at all.
  const G = O.paidGarage
  await db.insert(users).values([
    { id: G.owner.id, name: G.owner.name, phone: G.owner.phone, isCustomer: false, isVendorOwner: true,
      phoneVerified: true, status: 'active' as const },
    { id: G.customer.id, name: G.customer.name, phone: G.customer.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const },
  ])
  await db.insert(userVehicles).values({
    id: G.customer.vehicleId, userId: G.customer.id, make: 'Hyundai', model: 'i20', color: 'White',
    licensePlate: 'TN09OD0003', vehicleType: 'hatchback', isDefault: true,
  })
  await db.insert(vendors).values({
    id: G.id, ownerId: G.owner.id, businessName: G.name, phone: G.owner.phone,
    address: '10, Owner Road, Kelambakkam', city: 'Chennai', pincode: '603103',
    lat: G.lat, lng: G.lng, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 1, slotIntervalMins: 30, whatsapp: null,
    status: 'active', isVerified: true, dropinEnabled: true, doorstepEnabled: false, createdAt: longAgo,
    deletedAt: daysAgo(1), deletedByName: 'E2E seed', deletedReason: 'Test garage with a payout',
  })
  await db.insert(userMemberMapping).values({
    vendorId: G.id, userId: G.owner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(services).values({
    id: G.serviceId, vendorId: G.id, name: 'Paid Garage Wash',
    description: 'An exterior foam wash and dry.', category: 'car_wash', pricingType: 'flat',
    price: '450.00', durationMins: 60, isActive: true,
  })
  const paidWash = { id: G.serviceId, name: 'Paid Garage Wash', amount: '450.00', durationMins: 60 }
  const theirs = { userId: G.customer.id, vehicleId: G.customer.vehicleId, vendorId: G.id, items: [paidWash] }
  await insertBooking({
    ...theirs, id: O.bookings.paidLive, scheduledAt: daysAgo(6), status: 'completed', createdAt: daysAgo(7),
    acceptedAt: daysAgo(7), startedAt: daysAgo(6), completedAt: daysAgo(6),
    payment: { status: 'paid', txnId: 'pay_LiveOwnerDel10', gatewayMode: 'live', paidAt: daysAgo(7) },
  })
  await insertBooking({
    ...theirs, id: O.bookings.paidFake, scheduledAt: daysAgo(5), status: 'completed', createdAt: daysAgo(6),
    acceptedAt: daysAgo(6), startedAt: daysAgo(5), completedAt: daysAgo(5),
    payment: { status: 'paid', txnId: 'pay_e2e_ownerdel_paid_fake', gatewayMode: 'fake', paidAt: daysAgo(6) },
  })
  await db.insert(vendorPayouts).values({
    id: G.payout.id, vendorId: G.id, amount: G.payout.amount, method: 'bank', reference: G.payout.reference,
    paidAt: daysAgo(3), coversFrom: daysAgo(7), coversUpTo: daysAgo(4), recordedBy: 'E2E seed',
    recordedBySub: 'admin', createdAt: daysAgo(3),
  })
  await db.insert(vendorPayoutItems).values(
    [O.bookings.paidLive, O.bookings.paidFake].map((bookingId, i) => ({
      id: G.payoutItems[i], payoutId: G.payout.id, bookingId, bookingRef: bookingId.slice(0, 8).toUpperCase(),
      kind: 'job' as const, payableFrom: daysAgo(5 - i), price: '450.00', detlioPromo: '0.00', garagePromo: '0.00',
      refunds: '0.00', commission: '0.00', freePosition: i + 1, garageShare: G.payout.lines[i],
      heldByGarage: '0.00', amount: G.payout.lines[i],
    }))
  )
}

/**
 * Cities, branches and "All over the city" (0069; CITIES, ids 6900–6949,
 * phones 90000069xx): far from Chennai and every other fixture, each spec
 * acting on its own garage. `wholeTown` is the one city seeded here (0069
 * seeds Chennai); the admin spec adds and removes `hillCity` itself.
 */
async function seedCityRows() {
  const C = CITIES
  const people = [
    { id: C.customer.id, name: C.customer.name, phone: C.customer.phone, isCustomer: true, isVendorOwner: false },
    { id: C.wholeCustomer.id, name: C.wholeCustomer.name, phone: C.wholeCustomer.phone, isCustomer: true, isVendorOwner: false },
    { id: C.hill.ownerId, name: 'Hilltown Owner', phone: C.hill.ownerPhone, isCustomer: false, isVendorOwner: true },
    { id: C.far.ownerId, name: 'Faraway Owner', phone: C.far.ownerPhone, isCustomer: false, isVendorOwner: true },
    { id: C.branch.ownerId, name: 'Revathi', phone: C.branch.ownerPhone, isCustomer: false, isVendorOwner: true },
    { id: C.whole.ownerId, name: 'Wholetown Owner', phone: C.whole.ownerPhone, isCustomer: false, isVendorOwner: true },
  ]
  await db.insert(users).values(people.map((p) => ({ ...p, phoneVerified: true, status: 'active' as const })))
  await db.insert(userVehicles).values([
    { id: C.customer.vehicleId, userId: C.customer.id, make: 'Maruti', model: 'Baleno', color: 'Blue',
      licensePlate: 'TN57CT0001', vehicleType: 'hatchback', isDefault: true },
    { id: C.wholeCustomer.vehicleId, userId: C.wholeCustomer.id, make: 'Tata', model: 'Nexon', color: 'Grey',
      licensePlate: 'TN59WT0001', vehicleType: 'suv', isDefault: true },
  ])
  await db.insert(userAddresses).values([
    { id: C.wholeCustomer.home.id, userId: C.wholeCustomer.id, label: 'Home', address: '4, Temple Street, Wholetown',
      city: 'Wholetown', lat: C.wholeCustomer.home.lat, lng: C.wholeCustomer.home.lng, geoSource: 'map_pin', isDefault: true },
    { id: C.wholeCustomer.away.id, userId: C.wholeCustomer.id, label: 'Farm', address: '9, Hill Road, Beyond',
      city: 'Beyond', lat: C.wholeCustomer.away.lat, lng: C.wholeCustomer.away.lng, geoSource: 'map_pin', isDefault: false },
  ])
  await db.insert(cities).values({
    id: C.wholeTown.id, name: C.wholeTown.name, lat: C.wholeTown.centre.lat, lng: C.wholeTown.centre.lng,
    reachKm: C.wholeTown.reachKm, customersSee: true,
  })

  const garage = (g: { id: string; name: string; ownerId: string; ownerPhone: string; pin: { lat: number; lng: number } }, town: string) => ({
    id: g.id, ownerId: g.ownerId, businessName: g.name, phone: g.ownerPhone,
    address: `1, Main Road, ${town}`, city: town, pincode: '624001',
    lat: g.pin.lat, lng: g.pin.lng, geoSource: 'map_pin' as const, geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 3, slotIntervalMins: 30, whatsapp: null,
    status: 'active' as const, isVerified: true, dropinEnabled: true, doorstepEnabled: false, createdAt: daysAgo(20),
  })
  await db.insert(vendors).values([
    garage(C.hill, 'Hilltown'),
    garage(C.far, 'Faraway'),
    // Pending and not shown, as a garage waiting for its branch might be:
    // the branch is what the spec makes. Pickup & drop signed, so the spec
    // sees the agreement follow the login.
    { ...garage(C.branch, 'Revathipuram'), status: 'pending', isVerified: false,
      pickup: 'yes', pickupRadiusKm: C.branch.pickupRadiusKm, pickupTermsAcceptedAt: daysAgo(10),
      pickupTermsAcceptedBy: 'admin: E2E Admin' },
    { ...garage(C.whole, 'Wholetown'), dropinEnabled: false, doorstepEnabled: true,
      doorstepRadiusKm: C.whole.radiusKm, doorstepWholeCity: true },
  ])
  for (const g of [C.hill, C.far, C.branch, C.whole]) {
    await db.insert(userMemberMapping).values({ vendorId: g.id, userId: g.ownerId, role: 'vendor_admin', status: 'active' })
    await db.insert(vendorWorkingHours).values(hoursFor(g.id, '06:00:00', '22:00:00'))
  }
  const wash = (id: string, vendorId: string, name: string, price: number, category: 'car_wash' | 'detailing' | 'coating' = 'car_wash') => ({
    id, vendorId, name, description: 'A careful job, done the same way each time.', category,
    pricingType: 'flat' as const, price: price.toFixed(2), durationMins: 60, isActive: true,
  })
  await db.insert(services).values([
    wash(C.hill.serviceId, C.hill.id, C.hill.serviceName, 499),
    wash(C.far.serviceId, C.far.id, 'Faraway Foam Wash', 399),
    wash(C.whole.serviceId, C.whole.id, 'Wholetown Doorstep Wash', 699),
    wash(C.branch.services[0].id, C.branch.id, C.branch.services[0].name, C.branch.services[0].price),
    wash(C.branch.services[1].id, C.branch.id, C.branch.services[1].name, C.branch.services[1].price, 'detailing'),
    wash(C.branch.services[2].id, C.branch.id, C.branch.services[2].name, C.branch.services[2].price, 'coating'),
  ])

  await insertBooking({
    id: C.hillBooking, userId: C.customer.id, vehicleId: C.customer.vehicleId, vendorId: C.hill.id,
    items: [{ id: C.hill.serviceId, name: C.hill.serviceName, amount: '499.00', durationMins: 60 }],
    scheduledAt: daysAheadAt(2, 11), status: 'confirmed', createdAt: daysAgo(1), acceptedAt: daysAgo(1),
    payment: { status: 'paid', txnId: 'pay_e2e_cities_hill', gatewayMode: 'fake' },
  })
}

/**
 * Customer cities (0070; CUSTOMER_CITIES, ids 7000–7009, phones 90000070xx):
 * E2E Smalltown, on for customers and not growing, with one listed
 * at-garage garage in it, far from every other fixture.
 */
async function seedCustomerCityRows() {
  const C = CUSTOMER_CITIES
  await db.insert(users).values({
    id: C.small.ownerId, name: 'Smalltown Owner', phone: C.small.ownerPhone,
    isCustomer: false, isVendorOwner: true, phoneVerified: true, status: 'active',
  })
  await db.insert(cities).values({
    id: C.smallTown.id, name: C.smallTown.name, lat: C.smallTown.centre.lat, lng: C.smallTown.centre.lng,
    reachKm: C.smallTown.reachKm, customersSee: true, growing: false,
  })
  // The city's trigger (0069) stores the garage's city from its pin.
  await db.insert(vendors).values({
    id: C.small.id, ownerId: C.small.ownerId, businessName: C.small.name, phone: C.small.ownerPhone,
    address: '2, Market Road, Smalltown', city: 'Smalltown', pincode: '413001',
    lat: C.small.pin.lat, lng: C.small.pin.lng, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 2, slotIntervalMins: 30, whatsapp: null,
    status: 'active', isVerified: true, dropinEnabled: true, doorstepEnabled: false, createdAt: daysAgo(15),
  })
  await db.insert(userMemberMapping).values({ vendorId: C.small.id, userId: C.small.ownerId, role: 'vendor_admin', status: 'active' })
  await db.insert(vendorWorkingHours).values(hoursFor(C.small.id, '06:00:00', '22:00:00'))
  await db.insert(services).values({
    id: C.small.serviceId, vendorId: C.small.id, name: C.small.serviceName,
    description: 'A careful job, done the same way each time.', category: 'car_wash',
    pricingType: 'flat', price: '449.00', durationMins: 60, isActive: true,
  })
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set')

  console.log('[e2e-seed] people…')
  await seedPeople()
  console.log('[e2e-seed] garages…')
  await seedVendorRows()
  console.log('[e2e-seed] services…')
  await seedServiceRows()
  console.log('[e2e-seed] membership…')
  await seedMembership()
  console.log('[e2e-seed] discounts…')
  await seedDiscountRows()
  console.log('[e2e-seed] bookings…')
  await seedBookingRows()
  await seedIntentRows()
  await exhaustDiscounts()
  console.log('[e2e-seed] home hub…')
  await seedHomeHubRows()
  console.log('[e2e-seed] doorstep reach…')
  await seedDoorstepReachRows()
  console.log('[e2e-seed] admin fixtures…')
  await seedAdminFixtureRows()
  console.log('[e2e-seed] test-data reset…')
  await seedDataResetRows()
  console.log('[e2e-seed] service media…')
  await seedServiceMediaRows()
  console.log('[e2e-seed] garage bin…')
  await seedGarageBinRows()
  console.log('[e2e-seed] complaints…')
  await seedComplaintRows()
  console.log('[e2e-seed] statistics…')
  await seedStatsRows()
  console.log('[e2e-seed] payouts…')
  await seedPayoutRows()
  console.log('[e2e-seed] pickup & drop…')
  await seedPickupRows()
  await seedReachRows()
  console.log('[e2e-seed] customer reach, part 2…')
  await seedRequestRows()
  await seedAreaRows()
  console.log('[e2e-seed] suggested times & extra work…')
  await seedProposalRows()
  console.log('[e2e-seed] garage response deadline…')
  await seedResponseDeadlineRows()
  console.log('[e2e-seed] garage documents…')
  await seedDocumentRows()
  await seedDocumentDoorstepRows()
  console.log('[e2e-seed] browser notifications…')
  await seedPushRows()
  console.log('[e2e-seed] job photo standards…')
  await seedPhotoStandardRows()
  console.log('[e2e-seed] car history…')
  await seedCarHistoryRows()
  console.log('[e2e-seed] slot alerts…')
  await seedSlotAlertRows()
  console.log('[e2e-seed] service history certificate…')
  await seedCertificateRows()
  console.log('[e2e-seed] contact windows…')
  await seedContactWindowRows()
  console.log('[e2e-seed] six-tap checkout…')
  await seedSixTapRows()
  await seedTodayRows()
  console.log('[e2e-seed] onboarding marks…')
  await seedMarksRows()
  console.log('[e2e-seed] admin logins…')
  await seedAdminLoginRows()
  console.log('[e2e-seed] admin round…')
  await seedAdminRoundRows()
  console.log('[e2e-seed] behaviour visits…')
  await seedBehaviourRows()
  await seedTrustLookRows()
  console.log('[e2e-seed] tiers and the garage agreement…')
  await seedTierRows()
  console.log('[e2e-seed] coverage leads…')
  await seedLeadRows()
  console.log('[e2e-seed] coverage demand…')
  await seedDemandRows()
  console.log('[e2e-seed] pre-iOS, part A…')
  await seedPreIosRows()
  console.log('[e2e-seed] pre-iOS accounts round…')
  await seedPreiosRows()
  console.log('[e2e-seed] garage add-ons…')
  await seedAddOnRows()
  console.log('[e2e-seed] the owner deletes anything…')
  await seedOwnerDeleteRows()
  console.log('[e2e-seed] cities, branches and all over the city…')
  await seedCityRows()
  await seedCustomerCityRows()
  console.log('[e2e-seed] garage bookings calendar…')
  await seedCalendarRows()
  console.log('[e2e-seed] inspection with no fee…')
  await seedInspectionNoFeeRows()
  console.log('[e2e-seed] car condition check…')
  await seedConditionCheckRows()
  console.log('[e2e-seed] repair quotes…')
  await seedRepairQuoteRows()
  console.log('[e2e-seed] off-app payment flags…')
  await seedOffAppFlagRows()
  console.log('[e2e-seed] shine score…')
  await seedShineRows()
  console.log('[e2e-seed] bring your garage…')
  await seedBringGarageRows()
  console.log('[e2e-seed] pickup fee…')
  await seedPickupFeeRows()
  console.log('[e2e-seed] service categories…')
  await seedServiceCategoryRows()
  console.log('[e2e-seed] garage backup…')
  await seedGarageBackupRows()
  console.log('[e2e-seed] branch groups…')
  await seedBranchGroupRows()
  console.log('[e2e-seed] service templates…')
  await seedServiceTemplateRows()
  console.log('[e2e-seed] luxury specialists…')
  await seedLuxuryRows()
  console.log('[e2e-seed] google rating for new garages…')
  await seedGoogleRatingRows()
  console.log('[e2e-seed] photo order…')
  await seedPhotoOrderRows()
  console.log('[e2e-seed] enquiries…')
  await seedEnquiryRows()
  console.log('[e2e-seed] online payment fee…')
  await seedOwnLinkRows()
  console.log('[e2e-seed] enquiry channels…')
  await seedChannelRows()
  console.log('[e2e-seed] enquiry channels screens…')
  await seedChannelUiRows()
  console.log('[e2e-seed] done')
  process.exit(0)
}

/**
 * Google rating for new garages and the d. mark (21 Nov 2026; ids
 * 8100–8149): see GOOGLE_RATINGS in e2e-ids.ts. Four garages pinned together
 * far from every other fixture, three of them with a lead holding a Google
 * listing (one read 3 days ago, one 40 days ago, one beside 5 counted Detlio
 * reviews) and one with none, for admin to link.
 */
async function seedGoogleRatingRows() {
  const G = GOOGLE_RATINGS
  await db.insert(users).values([
    { id: G.owner.id, name: G.owner.name, phone: G.owner.phone, isCustomer: false, isVendorOwner: true,
      phoneVerified: true, status: 'active' as const },
    { id: G.customer.id, name: G.customer.name, phone: G.customer.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const },
  ])
  await db.insert(userVehicles).values({
    id: G.customer.vehicleId, userId: G.customer.id, make: 'Hyundai', model: 'Creta', color: 'White',
    licensePlate: 'TN09GR8102', vehicleType: 'hatchback' as const, isDefault: true,
  })
  const garages = [G.newLinked, G.stale, G.rated, G.unlinked]
  await db.insert(vendors).values(
    garages.map((g, n) => ({
      id: g.id, ownerId: G.owner.id, businessName: g.name, phone: G.owner.phone, whatsapp: null,
      city: 'Chennai', vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 4, slotIntervalMins: 30,
      status: 'active' as const, isVerified: true, dropinEnabled: true, doorstepEnabled: false,
      address: `${n + 1}, Gratings Road`, pincode: '612001', createdAt: daysAgo(20),
      // A few hundred metres apart, the first nearest the customer standing at `pin`.
      lat: G.pin.lat + n * 0.003, lng: G.pin.lng, geoSource: 'map_pin' as const, geoConfirmedAt: now,
    }))
  )
  await db.insert(userMemberMapping).values(
    garages.map((g) => ({ vendorId: g.id, userId: G.owner.id, role: 'vendor_admin' as const, status: 'active' as const }))
  )
  await db.insert(vendorWorkingHours).values(garages.flatMap((g) => hoursFor(g.id, '06:00:00', '22:00:00')))
  await db.insert(services).values(
    garages.map((g) => ({
      id: g.serviceId, vendorId: g.id, name: `${g.name} Foam Wash`, description: 'An exterior foam wash and dry.',
      category: 'car_wash' as const, pricingType: 'flat' as const, price: '449.00', durationMins: 60, isActive: true,
    }))
  )
  // The leads holding each garage's Google listing (the team found them in
  // Coverage and onboarded them).
  const lead = (g: typeof G.newLinked | typeof G.stale | typeof G.rated, readDaysAgo: number) => ({
    id: g.leadId, name: g.name, phone: null, lat: G.pin.lat, lng: G.pin.lng, pinSource: 'map' as const,
    source: 'google' as const, status: 'onboarded' as const, vendorId: g.id, onboardedAt: daysAgo(19),
    googlePlaceId: g.placeId, googleName: g.name, googleAddress: 'Gratings Road', googleRating: g.google.rating,
    googleReviewCount: g.google.reviewCount, googleFetchedAt: daysAgo(readDaysAgo), createdByName: 'E2E seed',
  })
  await db.insert(leads).values([lead(G.newLinked, 3), lead(G.stale, 40), lead(G.rated, 3)])

  // Five counted Detlio reviews at `rated`: Detlio's own rating takes over.
  const wash = { id: G.rated.serviceId, name: `${G.rated.name} Foam Wash`, amount: '449.00', durationMins: 60 }
  for (const [n, bookingId] of G.rated.bookings.entries()) {
    await insertBooking({
      id: bookingId, userId: G.customer.id, vehicleId: G.customer.vehicleId, vendorId: G.rated.id, items: [wash],
      scheduledAt: daysAgo(10 + n), createdAt: daysAgo(11 + n), acceptedAt: daysAgo(11 + n), completedAt: daysAgo(10 + n),
      status: 'completed' as const, payment: { status: 'paid', txnId: `pay_e2e_gratings_${n}`, gatewayMode: 'fake' },
    })
  }
  await db.insert(reviews).values(
    G.rated.reviews.map((reviewId, n) => ({
      id: reviewId, bookingId: G.rated.bookings[n]!, userId: G.customer.id, vendorId: G.rated.id,
      rating: n === 0 ? 4 : 5, comment: `Gratings seeded ${n + 1}.`, createdAt: daysAgo(10 + n),
    }))
  )
}

/**
 * Bring your garage (BRING, ids 8400–8449): three customers, and three
 * earlier recommendations of the number a garage signs up with in the spec
 * (new, contacted by the team, dismissed). Nothing linked yet.
 */
async function seedBringGarageRows() {
  const B = BRING
  await db.insert(users).values(
    [B.customer, B.earlier, B.another].map((c) => ({
      id: c.id, name: c.name, phone: c.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const,
    }))
  )
  await db.insert(garageRecommendations).values([
    { id: B.recommendations.earlier, userId: B.earlier.id, name: B.garageName, phone: B.garagePhone,
      why: 'Careful with the interior', status: 'new', createdAt: daysAgo(10), updatedAt: daysAgo(10) },
    { id: B.recommendations.another, userId: B.another.id, name: 'Bring Car Spa', phone: B.garagePhone,
      status: 'contacted', handledBy: 'E2E Admin', handledAt: daysAgo(5), createdAt: daysAgo(8), updatedAt: daysAgo(5) },
    { id: B.recommendations.dismissed, userId: B.another.id, name: 'Bring Car Spa (old)', phone: B.garagePhone,
      status: 'declined', handledBy: 'E2E Admin', handledAt: daysAgo(6), createdAt: daysAgo(9), updatedAt: daysAgo(6) },
  ])
}

/**
 * Off-app payment flags (0077; OFF_APP_FLAGS, ids 7700–7749): two New
 * "Flagged by Detlio" entries, as the daily check writes them (no reporter,
 * no chain, no reward, masked evidence, one key each).
 */
async function seedOffAppFlagRows() {
  const F = OFF_APP_FLAGS
  const day = 24 * 60 * 60 * 1000
  await db.insert(bypassReports).values([
    {
      id: F.note, source: 'detlio', signal: 'contact_in_note', kind: 'gave_number', status: 'new',
      userId: null, bookingId: null, rootBookingId: null, bookingRef: null, vendorId: null, garageName: F.garageName,
      evidenceKey: 'contact_in_note:e2e-seed:bill_note:7700',
      evidence: {
        signal: 'contact_in_note', bookingId: F.note, bookingRef: 'E2E77000', where: 'bill_note',
        writtenAt: new Date(Date.now() - day).toISOString(),
        excerpt: `Sir next time call ${F.maskedNumber} directly, GPay flagcheck@okaxis, less price`,
        found: ['phone', 'upi'], confirmedByAi: false,
      },
      createdAt: new Date(Date.now() - day),
    },
    {
      id: F.regulars, source: 'detlio', signal: 'regulars_went_quiet', kind: 'other', status: 'new',
      userId: null, bookingId: null, rootBookingId: null, bookingRef: null, vendorId: null, garageName: F.garageName,
      evidenceKey: 'regulars_went_quiet:e2e-seed:7701',
      evidence: {
        signal: 'regulars_went_quiet', regulars: 14, stopped: 6, bookingElsewhere: 2, stoppedDays: 30, customers: [],
      },
      createdAt: new Date(Date.now() - 2 * day),
    },
  ])
}

/**
 * The pickup fee (0079; PICKUP_FEE, ids 7750–7799, phones 90000077xx,
 * 50–99): see PICKUP_FEE. Every garage is listed and open 6 am–10 pm; the
 * fees are written as the portal and admin would leave them.
 */
async function seedPickupFeeRows() {
  const P = PICKUP_FEE
  const garages = [P.velan, P.kumar, P.autokraft, P.free, P.locked, P.settings, P.limited, P.murugan]
  await db.insert(users).values([
    { id: P.customer.id, name: P.customer.name, phone: P.customer.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const },
    ...garages.map((g) => ({
      id: g.owner.id, name: g.owner.name, phone: g.owner.phone, isCustomer: false, isVendorOwner: true,
      phoneVerified: true, status: 'active' as const,
    })),
  ])
  await db.insert(userVehicles).values({
    id: P.customer.vehicleId, userId: P.customer.id, make: 'Maruti', model: 'Swift', color: 'Red',
    licensePlate: 'TN09PF0079', vehicleType: 'hatchback', isDefault: true,
  })
  await db.insert(userAddresses).values({
    id: P.customer.addressId, userId: P.customer.id, label: 'Home', address: '14, 2nd Main Rd, Saraswathipuram',
    city: 'Mysuru', lat: P.home.lat, lng: P.home.lng, geoSource: 'map_pin', isDefault: true,
  })
  // North of home by straight-line km, except Murugan (east), so no two share a pin.
  // 111.195 km a degree: the 6,371 km earth the distance maths uses, so the
  // straight-line km come out exactly as PICKUP_FEE says.
  const north = (km: number) => ({ lat: P.home.lat + km / 111.195, lng: P.home.lng })
  const east = (km: number) => ({ lat: P.home.lat, lng: P.home.lng + km / (111.195 * Math.cos((P.home.lat * Math.PI) / 180)) })
  const pickupOn = {
    pickup: 'yes' as const, pickupTermsAcceptedAt: daysAgo(20), pickupTermsAcceptedBy: 'admin: E2E seed',
  }
  const garage = (g: (typeof garages)[number], pin: { lat: number; lng: number }, extra: Record<string, unknown>) => ({
    id: g.garage.id, ownerId: g.owner.id, businessName: g.garage.name, phone: g.owner.phone,
    address: '79, Fee Street, Mysuru', city: 'Mysuru', pincode: '570009', lat: pin.lat, lng: pin.lng,
    geoSource: 'map_pin' as const, geoConfirmedAt: now, vehicleTypes: ['hatchback', 'sedan', 'suv'] as Array<'hatchback' | 'sedan' | 'suv'>,
    bays: 4, slotIntervalMins: 30, status: 'active' as const, isVerified: true, dropinEnabled: true,
    doorstepEnabled: false, createdAt: daysAgo(60), ...extra,
  })
  await db.insert(vendors).values([
    garage(P.velan, north(P.velan.garage.straightKm), { ...pickupOn, pickupFeeMode: 'distance', pickupFeeChangedAt: daysAgo(10) }),
    garage(P.kumar, north(P.kumar.garage.straightKm), {
      ...pickupOn, pickupFeeMode: 'distance', pickupFeePerKm: '20.00', pickupFeeWaitingSince: hoursAgo(2),
      pickupFeeChangedAt: hoursAgo(2),
    }),
    garage(P.autokraft, north(P.autokraft.garage.straightKm), {
      ...pickupOn, pickupRadiusKm: 15, pickupFeeMode: 'fixed', pickupFeeFixed: '250.00',
      pickupFeeWaitingSince: hoursAgo(20), pickupFeeChangedAt: hoursAgo(20),
    }),
    garage(P.free, north(P.free.garage.straightKm), { ...pickupOn }),
    garage(P.locked, north(P.locked.garage.straightKm), {
      ...pickupOn, pickupFeeMode: 'distance', pickupFeeSource: 'detlio',
      pickupFeeLockedAt: daysAgo(3), pickupFeeLockedBy: 'Detlio · E2E seed',
    }),
    garage(P.settings, north(P.settings.garage.straightKm), { ...pickupOn }),
    garage(P.limited, north(P.limited.garage.straightKm), {
      ...pickupOn,
      pickupFeeLimitPerKmMin: P.limited.limits.perKm.min.toFixed(2),
      pickupFeeLimitPerKmMax: P.limited.limits.perKm.max.toFixed(2),
      pickupFeeLimitMaxCharge: P.limited.limits.maxCharge.toFixed(2),
      pickupFeeLimitFixedMax: P.limited.limits.fixedMax.toFixed(2),
    }),
    garage(P.murugan, east(P.murugan.garage.straightKm), {}),
  ])
  await db.insert(userMemberMapping).values(
    garages.map((g) => ({ vendorId: g.garage.id, userId: g.owner.id, role: 'vendor_admin' as const, status: 'active' as const }))
  )
  await db.insert(vendorWorkingHours).values(garages.flatMap((g) => hoursFor(g.garage.id, '06:00:00', '22:00:00')))
  await db.insert(services).values(
    garages.map((g) => ({
      id: g.wash.id, vendorId: g.garage.id, name: g.wash.name, description: 'An exterior foam wash and dry.',
      category: 'car_wash' as const, pricingType: 'flat' as const, price: g.wash.price, durationMins: g.wash.durationMins,
      isActive: true,
    }))
  )
  const fee = (over: Record<string, unknown> = {}) => ({
    mode: 'free', fixed: null, freeKm: null, perKm: null, minCharge: null, maxCharge: null, ...over,
  })
  await db.insert(pickupFeeChanges).values([
    {
      vendorId: P.velan.garage.id, kind: 'fee' as const, byKind: 'garage' as const, byUserId: P.velan.owner.id,
      byName: `${P.velan.garage.name} (owner)`, before: fee(), after: fee({ mode: 'distance' }), status: 'live' as const,
      createdAt: daysAgo(10),
    },
    {
      id: P.kumar.waitingChange, vendorId: P.kumar.garage.id, kind: 'fee' as const, byKind: 'garage' as const,
      byUserId: P.kumar.owner.id, byName: `${P.kumar.garage.name} (owner)`, before: fee(),
      after: fee({ mode: 'distance', perKm: 20 }), status: 'waiting' as const, createdAt: hoursAgo(2),
    },
    {
      id: P.autokraft.waitingChange, vendorId: P.autokraft.garage.id, kind: 'fee' as const, byKind: 'garage' as const,
      byUserId: P.autokraft.owner.id, byName: `${P.autokraft.garage.name} (owner)`, before: fee(),
      after: fee({ mode: 'fixed', fixed: 250 }), status: 'waiting' as const, createdAt: hoursAgo(20),
    },
    {
      id: P.locked.lockChange, vendorId: P.locked.garage.id, kind: 'locked' as const, byKind: 'detlio' as const,
      byUserId: null, byName: 'Detlio · E2E seed', before: fee({ mode: 'distance' }), after: fee({ mode: 'distance' }), status: 'live' as const,
      createdAt: daysAgo(3),
    },
  ])
  // A paid, confirmed pickup tomorrow at Velan with its ₹99 fee locked on it.
  const v = P.velan
  await insertBooking({
    id: v.booking, userId: P.customer.id, vendorId: v.garage.id, vehicleId: P.customer.vehicleId, status: 'confirmed',
    items: [{ id: v.wash.id, name: v.wash.name, amount: v.wash.price, durationMins: v.wash.durationMins }],
    scheduledAt: tomorrowAt(10), createdAt: hoursAgo(3), acceptedAt: hoursAgo(2),
    doorstep: { address: '14, 2nd Main Rd, Saraswathipuram', lat: P.home.lat, lng: P.home.lng },
    payment: { status: 'paid', txnId: 'pay_e2e_pickup_fee_velan', gatewayMode: 'fake' },
  })
  const total = (Number(v.wash.price) + v.garage.fee).toFixed(2)
  await db.update(bookings).set({
    bookingType: 'pickup', pickupCode: '7790', deliveryCode: '7791',
    travelFee: v.garage.fee.toFixed(2), roadKm: v.garage.roadKm.toFixed(1),
    subtotalAmount: total, amount: total,
  }).where(eq(bookings.id, v.booking))
  await db.update(payments).set({ amount: total }).where(eq(payments.bookingId, v.booking))
}

main().catch((error) => {
  console.error('[e2e-seed] failed:', error)
  process.exit(1)
})

/**
 * Service categories (0080; SERVICE_CATEGORIES, ids 7800–7849, phones
 * 90000078xx, 40–49): see SERVICE_CATEGORIES. Listed, drop-in only, open
 * 6 am–10 pm every day.
 */
async function seedServiceCategoryRows() {
  const C = SERVICE_CATEGORIES
  await db.insert(users).values({
    id: C.owner.id, name: C.owner.name, phone: C.owner.phone, isCustomer: false, isVendorOwner: true,
    phoneVerified: true, status: 'active' as const,
  })
  await db.insert(vendors).values({
    id: C.garage.id, ownerId: C.owner.id, businessName: C.garage.name, phone: C.owner.phone,
    address: '80, Workshop Road, Kilpauk', city: 'Chennai', pincode: '600010',
    // ~5.4 km east of ORIGIN, in no zone: north of it (Perambur, 4 km) it took
    // coverage-demand's waiting requests and made Perambur's figures move.
    lat: ORIGIN.lat, lng: ORIGIN.lng + 0.05, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 4, slotIntervalMins: 30, status: 'active',
    isVerified: true, dropinEnabled: true, doorstepEnabled: false, createdAt: daysAgo(30),
  })
  await db.insert(userMemberMapping).values({
    vendorId: C.garage.id, userId: C.owner.id, role: 'vendor_admin' as const, status: 'active' as const,
  })
  await db.insert(vendorWorkingHours).values(hoursFor(C.garage.id, '06:00:00', '22:00:00'))
  const flat = (price: string) => ({ pricingType: 'flat' as const, price })
  const inspection = (price: string) => ({ pricingType: 'on_inspection' as const, price })
  await db.insert(services).values([
    { id: C.oil.id, vendorId: C.garage.id, name: C.oil.name, category: C.oil.category,
      description: 'Engine oil drained and refilled, and a new oil filter fitted.', pricingType: 'per_vehicle',
      price: '1199.00', priceHatchback: '1199.00', priceSedan: '1399.00', priceSuv: '1699.00', durationMins: 45 },
    { id: C.brakes.id, vendorId: C.garage.id, name: C.brakes.name, category: C.brakes.category,
      description: 'Worn front brake pads replaced and the brakes tested.', ...flat('1800.00'), durationMins: 60 },
    { id: C.clutch.id, vendorId: C.garage.id, name: C.clutch.name, category: C.clutch.category,
      ...inspection('499.00'), durationMins: 1440 },
    { id: C.bumper.id, vendorId: C.garage.id, name: C.bumper.name, category: C.bumper.category,
      pricingType: 'per_vehicle', price: '3500.00', priceHatchback: '3500.00', priceSedan: '3800.00',
      priceSuv: '4200.00', durationMins: 1440 },
    { id: C.alignment.id, vendorId: C.garage.id, name: C.alignment.name, category: C.alignment.category,
      ...flat('600.00'), durationMins: 45 },
    { id: C.bikeWash.id, vendorId: C.garage.id, name: C.bikeWash.name, category: C.bikeWash.category,
      ...flat('199.00'), durationMins: 30 },
    { id: C.battery.id, vendorId: C.garage.id, name: C.battery.name, category: C.battery.category,
      ...inspection('0.00'), durationMins: 60, categoryHintDismissedAt: daysAgo(2) },
  ])
}

/**
 * Back up all garages (GARAGE_BACKUP, ids 7850–7899, phones 90000078[5-9]x):
 * a garage not live yet, with the numbers the backup spec looks for.
 */
async function seedGarageBackupRows() {
  const B = GARAGE_BACKUP
  await db.insert(users).values({
    id: B.owner.id, name: B.owner.name, phone: B.owner.phone, isCustomer: false, isVendorOwner: true,
    phoneVerified: true, status: 'active' as const,
  })
  await db.insert(vendors).values({
    id: B.garage.id, ownerId: B.owner.id, businessName: B.garage.name, phone: B.garage.phone,
    whatsapp: B.garage.phone, address: '78, Backup Street, Kilpauk', city: 'Chennai', pincode: '600010',
    vehicleTypes: ['hatchback', 'sedan'], bays: 2, slotIntervalMins: 30, status: 'pending',
    isVerified: false, dropinEnabled: true, doorstepEnabled: false, createdAt: daysAgo(5),
    notes: `Owner's brother: ${B.noteNumber}`,
  })
  await db.insert(userMemberMapping).values({
    vendorId: B.garage.id, userId: B.owner.id, role: 'vendor_admin' as const, status: 'active' as const,
  })
  await db.insert(vendorPayoutAccounts).values({
    vendorId: B.garage.id, accountName: B.owner.name, accountNumber: B.bank.accountNumber, ifsc: B.bank.ifsc,
    upiId: B.bank.upiId, updatedBy: 'E2E seed',
  })
  await db.insert(garageCustomers).values({
    id: B.bookCustomer.id, vendorId: B.garage.id, name: B.bookCustomer.name, phone: B.bookCustomer.phone,
  })
}

/**
 * Branches (0081; BRANCH_GROUPS, ids 7900–7949, phones 90000079xx): one
 * owner's four garages in the "E2E Shine Spa" group (three listed, T. Nagar
 * added today and not shown) and a fifth in no group. Drop-in, open 6 am–10 pm.
 */
async function seedBranchGroupRows() {
  const B = BRANCH_GROUPS
  await db.insert(users).values({
    id: B.owner.id, name: B.owner.name, phone: B.owner.phone, isCustomer: false, isVendorOwner: true,
    phoneVerified: true, status: 'active' as const,
  })
  await db.insert(garageGroups).values({ id: B.group.id, name: B.group.name, createdAt: daysAgo(40) })
  const garage = (
    g: { id: string; name: string; pin: { lat: number; lng: number } },
    extra: Record<string, unknown>
  ) => ({
    id: g.id, ownerId: B.owner.id, businessName: g.name, phone: B.owner.phone,
    address: `79, Branch Road, ${g.name.split(' – ')[1] ?? 'Shirpur'}`, city: 'Shirpur', pincode: '425405',
    lat: g.pin.lat, lng: g.pin.lng, geoSource: 'map_pin' as const, geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'] as Array<'hatchback' | 'sedan' | 'suv'>, bays: 3,
    slotIntervalMins: 30, status: 'active' as const, isVerified: true, dropinEnabled: true, doorstepEnabled: false,
    ...extra,
  })
  await db.insert(vendors).values([
    garage(B.anna, { groupId: B.group.id, createdAt: daysAgo(40) }),
    garage(B.vel, { groupId: B.group.id, createdAt: daysAgo(30) }),
    garage(B.omr, { groupId: B.group.id, createdAt: daysAgo(20) }),
    garage(B.tnagar, { groupId: B.group.id, status: 'pending' as const, isVerified: false, createdAt: new Date() }),
    garage(B.lone, { status: 'pending' as const, isVerified: false, createdAt: daysAgo(60) }),
  ])
  const garages = [B.anna, B.vel, B.omr, B.tnagar, B.lone]
  await db.insert(userMemberMapping).values(
    garages.map((g) => ({ vendorId: g.id, userId: B.owner.id, role: 'vendor_admin' as const, status: 'active' as const }))
  )
  await db.insert(vendorWorkingHours).values(garages.flatMap((g) => hoursFor(g.id, '06:00:00', '22:00:00')))
  const wash = (id: string, vendorId: string, name: string, price: string, durationMins = 45) => ({
    id, vendorId, name, description: 'A careful job, done the same way each time.', category: 'car_wash' as const,
    pricingType: 'flat' as const, price, durationMins, isActive: true,
  })
  await db.insert(services).values([
    wash(B.foam.ids.anna, B.anna.id, B.foam.name, B.foam.price),
    wash(B.foam.ids.vel, B.vel.id, B.foam.name, B.foam.price),
    wash(B.foam.ids.omr, B.omr.id, B.foam.name, B.foam.omrPrice),
    wash(B.foam.ids.tnagar, B.tnagar.id, B.foam.name, B.foam.price),
    wash(B.bike.ids.anna, B.anna.id, B.bike.name, B.bike.price, 30),
    wash(B.bike.ids.vel, B.vel.id, B.bike.name, B.bike.price, 30),
    wash(B.full.id, B.vel.id, B.full.name, B.full.price, 60),
    wash(B.loneWash.id, B.lone.id, B.loneWash.name, B.loneWash.price),
  ])
}

/**
 * Service templates (0082; SERVICE_TEMPLATE_FIXTURES, ids 7950–7999, phones
 * 90000079[5-9]x): one Pending garage, not shown to customers, with the one
 * service the admin spec saves as a template. The templates themselves are
 * 0082's seed.
 */
async function seedServiceTemplateRows() {
  const T = SERVICE_TEMPLATE_FIXTURES
  await db.insert(users).values({
    id: T.owner.id, name: T.owner.name, phone: T.owner.phone, isCustomer: false, isVendorOwner: true,
    phoneVerified: true, status: 'active' as const,
  })
  await db.insert(vendors).values({
    id: T.garage.id, ownerId: T.owner.id, businessName: T.garage.name, phone: T.owner.phone,
    address: '95, Template Road', city: 'Shirpur', pincode: '425405',
    lat: T.garage.pin.lat, lng: T.garage.pin.lng, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 2, slotIntervalMins: 30, status: 'pending',
    isVerified: false, dropinEnabled: true, doorstepEnabled: false, createdAt: daysAgo(10),
  })
  await db.insert(userMemberMapping).values({
    vendorId: T.garage.id, userId: T.owner.id, role: 'vendor_admin' as const, status: 'active' as const,
  })
  await db.insert(vendorWorkingHours).values(hoursFor(T.garage.id, '06:00:00', '22:00:00'))
  await db.insert(services).values({
    id: T.rat.id, vendorId: T.garage.id, name: T.rat.name, category: 'others', description: T.rat.description,
    pricingType: 'flat', price: T.rat.price, durationMins: T.rat.durationMins,
  })
}

/**
 * Luxury car specialists (0083; LUXURY_FIXTURES, ids 8200–8249): three live
 * Silver garages far from every other fixture (applicant, approved, plain)
 * and a customer whose default car is a "Mercedes Benz". The approved
 * garage's badge and application are as Approve leaves them.
 */
async function seedLuxuryRows() {
  const L = LUXURY_FIXTURES
  const owners = [L.owners.applicant, L.owners.approved, L.owners.plain]
  const garages = [L.applicant, L.approved, L.plain]
  await db.insert(users).values([
    ...owners.map((owner) => ({
      id: owner.id, name: owner.name, phone: owner.phone,
      isCustomer: false, isVendorOwner: true, phoneVerified: true, status: 'active' as const,
    })),
    {
      id: L.customer.id, name: L.customer.name, phone: L.customer.phone,
      isCustomer: true, isVendorOwner: false, phoneVerified: true, status: 'active' as const,
    },
  ])
  await db.insert(userVehicles).values({
    id: L.customer.vehicleId, userId: L.customer.id, make: L.customer.make, model: L.customer.model,
    color: 'Black', licensePlate: L.customer.plate, vehicleType: 'sedan', isDefault: true,
  })
  await db.insert(vendors).values(
    garages.map((garage, i) => ({
      id: garage.id, ownerId: owners[i]!.id, businessName: garage.name,
      phone: `90000082${String(40 + i).padStart(2, '0')}`, address: `${i + 1}, Luxury Lane, Ahmedabad`,
      city: 'Ahmedabad', pincode: '380001',
      lat: L.pin.lat + i * 0.01, lng: L.pin.lng, geoSource: 'map_pin' as const, geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan', 'suv'] as Array<'hatchback' | 'sedan' | 'suv'>,
      isVerified: true, doorstepEnabled: false, dropinEnabled: true,
      slotIntervalMins: 30, status: 'active' as const, bays: 2, createdAt: daysAgo(60),
      ...(garage.id === L.approved.id
        ? { luxuryApprovedAt: daysAgo(9), luxuryApprovedBy: 'E2E seed', luxuryBrands: [...L.approved.brands] }
        : {}),
    }))
  )
  await db.insert(userMemberMapping).values(
    garages.map((garage, i) => ({
      vendorId: garage.id, userId: owners[i]!.id, role: 'vendor_admin' as const, status: 'active' as const,
    }))
  )
  await db.insert(vendorWorkingHours).values(garages.flatMap((garage) => hoursFor(garage.id, '08:00:00', '20:00:00')))
  await db.insert(services).values(
    garages.map((garage) => ({
      id: garage.serviceId, vendorId: garage.id, name: 'Ceramic coating, 3 years',
      description: 'Paint correction, 9H ceramic, glass and wheels.', category: 'coating' as const,
      pricingType: 'flat' as const, price: '24999.00', durationMins: 480, isActive: true,
    }))
  )
  // Silver for all three (the nightly run's row, as it leaves it).
  await db.insert(vendorTierStandings).values(
    garages.map((garage) => ({ vendorId: garage.id, silverAt: daysAgo(30), silverEligible: true, lastEvaluatedAt: daysAgo(1) }))
  )
  const base = process.env.R2_PUBLIC_BASE_URL ?? 'http://localhost:9000/detlio-e2e'
  await db.insert(luxuryApplications).values({
    id: L.approvedApplication.id, vendorId: L.approved.id, status: 'approved', brands: [...L.approved.brands],
    photos: [1, 2, 3].map((n) => ({
      url: `${base}/vendors/${L.approved.id}/luxury/00000000-0000-4000-8000-00000000823${n}.jpg`,
      caption: n === 1 ? 'BMW 5 Series' : null,
    })),
    coveredBay: true, products: 'Gtechniq Crystal Serum, XPEL Ultimate Plus PPF', staff: '2 detailers',
    decidedBy: 'E2E seed', decidedAt: daysAgo(9), sentAt: daysAgo(12), timesSent: 1, sentBy: L.owners.approved.id,
  })
}

/**
 * Garage photo order (PHOTO_ORDER, ids 8000–8049, phones 90000080xx): a
 * garage with three photos at sort_order 0, 1, 2 and its owner's seat.
 */
async function seedPhotoOrderRows() {
  const P = PHOTO_ORDER
  await db.insert(users).values({
    id: P.owner.id, name: P.owner.name, phone: P.owner.phone, isCustomer: false, isVendorOwner: true,
    phoneVerified: true, status: 'active' as const,
  })
  await db.insert(vendors).values({
    id: P.garage.id, ownerId: P.owner.id, businessName: P.garage.name, phone: P.owner.phone,
    address: '80, Gallery Road, Chennai', city: 'Chennai', pincode: '600080',
    lat: 13.08, lng: 80.08, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 2, slotIntervalMins: 30,
    status: 'active', isVerified: false, dropinEnabled: true, doorstepEnabled: false, createdAt: daysAgo(5),
  })
  await db.insert(userMemberMapping).values({
    vendorId: P.garage.id, userId: P.owner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(vendorPhotos).values(
    P.photos.map((photo, sortOrder) => ({ id: photo.id, vendorId: P.garage.id, url: photo.url, sortOrder }))
  )
}

/**
 * Enquiries (ENQUIRIES, ids 8500–8549, phones 90000085xx): a one-bay garage
 * open 08:00–20:00 every day, its owner and operator seats, a wash and a
 * ceramic coating, and a customer with a paid, finished Detlio booking here
 * ten days ago. The enquiries themselves are added by the specs.
 */
async function seedEnquiryRows() {
  const E = ENQUIRIES
  await db.insert(users).values([
    { id: E.owner.id, name: E.owner.name, phone: E.owner.phone, isCustomer: false, isVendorOwner: true,
      phoneVerified: true, status: 'active' as const },
    { id: E.operator.id, name: E.operator.name, phone: E.operator.phone, isCustomer: false, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const },
    { id: E.paidBefore.id, name: E.paidBefore.name, phone: E.paidBefore.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const },
  ])
  await db.insert(userVehicles).values({
    id: E.paidBefore.vehicleId, userId: E.paidBefore.id, make: 'Hyundai', model: 'Creta', color: 'White',
    licensePlate: 'TN09EQ8503', vehicleType: 'suv', isDefault: true,
  })
  await db.insert(vendors).values({
    id: E.garage.id, ownerId: E.owner.id, businessName: E.garage.name, phone: E.owner.phone,
    address: '85, Enquiry Street, Varanasi', city: 'Varanasi', pincode: '221001',
    lat: E.pin.lat, lng: E.pin.lng, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 1, slotIntervalMins: 30,
    status: 'active', isVerified: true, dropinEnabled: true, doorstepEnabled: false, createdAt: daysAgo(30),
    // In the Enquiries pilot (0089): every Enquiries route is a 404 for a garage that isn't.
    enquiriesEnabled: true,
  })
  await db.insert(userMemberMapping).values([
    { vendorId: E.garage.id, userId: E.owner.id, role: 'vendor_admin' as const, status: 'active' as const },
    { vendorId: E.garage.id, userId: E.operator.id, role: 'vendor_operator' as const, status: 'active' as const },
  ])
  await db.insert(vendorWorkingHours).values(hoursFor(E.garage.id, '08:00:00', '20:00:00'))
  await db.insert(services).values(
    [E.wash, E.ceramic].map((service) => ({
      id: service.id, vendorId: E.garage.id, name: service.name, description: 'An enquiries fixture service.',
      category: 'car_wash' as const, pricingType: 'flat' as const, price: service.price,
      durationMins: service.durationMins, isActive: true,
    }))
  )
  await insertBooking({
    id: E.paidBefore.booking, userId: E.paidBefore.id, vendorId: E.garage.id, vehicleId: E.paidBefore.vehicleId,
    status: 'completed',
    items: [{ id: E.wash.id, name: E.wash.name, amount: E.wash.price, durationMins: E.wash.durationMins }],
    scheduledAt: daysAgo(10), createdAt: daysAgo(11), acceptedAt: daysAgo(11), startedAt: daysAgo(10),
    completedAt: daysAgo(10),
    payment: { status: 'paid', txnId: 'pay_e2e_enquiries_paid_before', gatewayMode: 'fake', paidAt: daysAgo(11) },
  })
}

/**
 * Enquiries part B (CHANNELS, ids 8700–8799, phones 90000087xx): see
 * CHANNELS in e2e-ids.ts. Two garages in the Enquiries pilot, one open round
 * the clock and one closed every day, each with its owner and one service.
 * Their Instagram and WhatsApp are connected by the spec, through the fake.
 */
async function seedChannelRows() {
  const C = CHANNELS
  const shops = [C.open, C.closed]
  await db.insert(users).values(
    shops.map((shop) => ({
      id: shop.owner.id, name: shop.owner.name, phone: shop.owner.phone, isCustomer: false, isVendorOwner: true,
      phoneVerified: true, status: 'active' as const,
    }))
  )
  await db.insert(vendors).values(
    shops.map((shop, i) => ({
      id: shop.garage.id, ownerId: shop.owner.id, businessName: shop.garage.name, phone: shop.owner.phone,
      address: `87${i}, Channel Road, Guwahati`, city: 'Guwahati', pincode: '781001',
      lat: C.pin.lat + i * 0.01, lng: C.pin.lng, geoSource: 'map_pin' as const, geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 2, slotIntervalMins: 30,
      status: 'active' as const, isVerified: true, dropinEnabled: true, doorstepEnabled: false, createdAt: daysAgo(30),
      enquiriesEnabled: true,
    }))
  )
  await db.insert(userMemberMapping).values(
    shops.map((shop) => ({ vendorId: shop.garage.id, userId: shop.owner.id, role: 'vendor_admin' as const, status: 'active' as const }))
  )
  await db.insert(vendorWorkingHours).values([
    ...hoursFor(C.open.garage.id, '00:00:00', '23:59:00'),
    ...hoursFor(C.closed.garage.id, '09:00:00', '19:00:00').map((day) => ({ ...day, isClosed: true })),
  ])
  await db.insert(services).values(
    shops.map((shop) => ({
      id: shop.wash.id, vendorId: shop.garage.id, name: shop.wash.name, description: 'An enquiry channels fixture service.',
      category: 'car_wash' as const, pricingType: 'flat' as const, price: shop.wash.price,
      durationMins: shop.wash.durationMins, isActive: true,
    }))
  )
}

/**
 * Enquiries part B's screens (CHANNELS_UI, ids 8800–8899, phones
 * 90000088xx): see CHANNELS_UI in e2e-ids.ts. Two garages in the Enquiries
 * pilot, open round the clock: one with an owner and an operator seat for
 * the portal's screens, one whose pilot the admin switches.
 */
async function seedChannelUiRows() {
  const C = CHANNELS_UI
  const shops = [C.inbox, C.pilot]
  await db.insert(users).values([
    ...shops.map((shop) => ({
      id: shop.owner.id, name: shop.owner.name, phone: shop.owner.phone, isCustomer: false, isVendorOwner: true,
      phoneVerified: true, status: 'active' as const,
    })),
    { id: C.inbox.operator.id, name: C.inbox.operator.name, phone: C.inbox.operator.phone, isCustomer: false,
      isVendorOwner: false, phoneVerified: true, status: 'active' as const },
  ])
  await db.insert(vendors).values(
    shops.map((shop, i) => ({
      id: shop.garage.id, ownerId: shop.owner.id, businessName: shop.garage.name, phone: shop.owner.phone,
      address: `88${i}, Reply Road, Shillong`, city: 'Shillong', pincode: '793001',
      lat: C.pin.lat + i * 0.01, lng: C.pin.lng, geoSource: 'map_pin' as const, geoConfirmedAt: now,
      vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 2, slotIntervalMins: 30,
      status: 'active' as const, isVerified: true, dropinEnabled: true, doorstepEnabled: false, createdAt: daysAgo(30),
      enquiriesEnabled: true,
    }))
  )
  await db.insert(userMemberMapping).values([
    ...shops.map((shop) => ({ vendorId: shop.garage.id, userId: shop.owner.id, role: 'vendor_admin' as const, status: 'active' as const })),
    { vendorId: C.inbox.garage.id, userId: C.inbox.operator.id, role: 'vendor_operator' as const, status: 'active' as const },
  ])
  await db.insert(vendorWorkingHours).values(shops.flatMap((shop) => hoursFor(shop.garage.id, '00:00:00', '23:59:00')))
  await db.insert(services).values(
    shops.map((shop) => ({
      id: shop.wash.id, vendorId: shop.garage.id, name: shop.wash.name, description: 'An enquiry screens fixture service.',
      category: 'car_wash' as const, pricingType: 'flat' as const, price: shop.wash.price,
      durationMins: shop.wash.durationMins, isActive: true,
    }))
  )
}

/**
 * Online payment fee for a garage's own customers (OWN_LINK, ids 8600–8699,
 * phones 90000086xx): see OWN_LINK in e2e-ids.ts. The garage takes the
 * default rate (own_link_fee_bps null); its one booking is the Detlio
 * customer's, paid and finished a month ago, at commission.
 */
async function seedOwnLinkRows() {
  const O = OWN_LINK
  await db.insert(users).values([
    { id: O.owner.id, name: O.owner.name, phone: O.owner.phone, isCustomer: false, isVendorOwner: true,
      phoneVerified: true, status: 'active' as const },
    { id: O.own.id, name: O.own.name, phone: O.own.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const },
    { id: O.detlio.id, name: O.detlio.name, phone: O.detlio.phone, isCustomer: true, isVendorOwner: false,
      phoneVerified: true, status: 'active' as const },
  ])
  await db.insert(userVehicles).values([
    { id: O.own.vehicleId, userId: O.own.id, make: 'Toyota', model: 'Fortuner', color: 'White',
      licensePlate: 'TN86OL0086', vehicleType: 'suv', isDefault: true },
    { id: O.detlio.vehicleId, userId: O.detlio.id, make: 'Kia', model: 'Seltos', color: 'Red',
      licensePlate: 'TN86DC0086', vehicleType: 'suv', isDefault: true },
  ])
  await db.insert(vendors).values({
    id: O.garage.id, ownerId: O.owner.id, businessName: O.garage.name, phone: O.owner.phone,
    address: '86, Pay Link Road, Chennai', city: 'Chennai', pincode: '600086',
    lat: ORIGIN.lat - 2.0, lng: ORIGIN.lng - 0.6, geoSource: 'map_pin', geoConfirmedAt: now,
    vehicleTypes: ['hatchback', 'sedan', 'suv'], bays: 4, slotIntervalMins: 30,
    status: 'active', isVerified: true, dropinEnabled: true, doorstepEnabled: false, createdAt: daysAgo(60),
  })
  await db.insert(userMemberMapping).values({
    vendorId: O.garage.id, userId: O.owner.id, role: 'vendor_admin', status: 'active',
  })
  await db.insert(vendorWorkingHours).values(hoursFor(O.garage.id, '06:00:00', '22:00:00'))
  await db.insert(services).values({
    id: O.coating.id, vendorId: O.garage.id, name: O.coating.name, description: 'A full ceramic coat, two layers.',
    category: 'detailing', pricingType: 'flat', price: O.coating.price, durationMins: O.coating.durationMins,
    isActive: true,
  })
  await insertBooking({
    id: O.priorBooking, userId: O.detlio.id, vendorId: O.garage.id, vehicleId: O.detlio.vehicleId,
    scheduledAt: daysAgo(30), status: 'completed', completedAt: daysAgo(30), createdAt: daysAgo(31),
    items: [{ id: O.coating.id, name: O.coating.name, amount: O.coating.price, durationMins: O.coating.durationMins }],
    payment: { status: 'paid', txnId: 'pay_e2e_ownlink_prior', paidAt: daysAgo(31) },
  })
}
