import { relations, sql, type AnyColumn } from 'drizzle-orm'
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  decimal,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgSequence,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core'
import type { AnalyticsEventName, DeviceClass } from '../lib/analytics.js'
import type { BypassKind, BypassStatus, RewardStatus } from '../lib/bypass-reports.js'
import type { BypassSource, FlagEvidence, FlagSignal } from '../lib/off-app-flags.js'
import type { ComplaintCategory, ComplaintSource, ComplaintStatus } from '../lib/complaints.js'
import type { GatewayRefundStatus, RefundSource } from '../lib/refunds.js'
import type { ReviewTag } from '../lib/ratings.js'
import type {
  DocumentContentType,
  DocumentSide,
  DocumentStatus,
  DocumentType,
} from '../lib/vendor-documents.js'
import type { PushAudience, ScheduledPushKind } from '../lib/push.js'
import type { SlotAlertWindow } from '../lib/slot-alerts.js'
import type { RequestLine, RequestMode, RequestReply, RequestStatus, WindowPart } from '../lib/booking-requests.js'
import type { CouponKind, CouponReward, RedeemChannel } from '../lib/coupons.js'
import type { ChallengeBookingType, ChallengeCategory, ChallengeRewardKind } from '../lib/challenges.js'
import type { WrappedStats } from '../lib/wrapped.js'
import type { ArtSource, GarageRarity, PullForce, PullSource, SeriesStatus } from '../lib/garage.js'
import type {
  BadgeKey,
  NudgeKind,
  PerkKind,
  RewardLevel,
  RewardsSettings,
  ScratchOutcome,
  StampRefusal,
  StampSource,
  VoucherKind,
} from '../lib/rewards.js'
import type { ServiceReminderKind, ServiceReminderStatus } from '../lib/service-reminders.js'
import type { JobPhotoAngle, PhotoRole } from '../lib/job-photo-standards.js'
import type {
  ConditionAnswer,
  ConditionRead,
  DamageKind,
  MarkSource,
} from '../lib/condition-check.js'
import type { MarkChecklistItem } from '../lib/mark-checklist.js'
import type {
  EligibilitySnapshot,
  QualityCheckKind,
  QualityCheckResult,
  RevokeKind,
} from '../lib/certification.js'
import type { CreditEntryKind, GiftDesign, GiftStatus } from '../lib/gift-credit.js'
import type { LeadPinSource, LeadSource, LeadStatus } from '../lib/leads.js'
import type { RecommendationStatus } from '../lib/recommendations.js'
import type { Tier, TierSnapshot } from '../lib/tiers.js'
import type {
  ClaimDecision,
  ClaimRoute,
  ClaimStatus,
  CloseReason,
  GarageResponse,
  GuaranteeIssue,
  RouteReason,
} from '../lib/guarantee.js'

// ─── A note on the PostGIS `geo` columns ─────────────────────────────────────
//
// `vendors.geo` and `user_addresses.geo` exist in the database but are
// deliberately NOT declared below. They are `gis.geography(Point,4326)` columns
// GENERATED ALWAYS from lat/lng, with GiST indexes — see drizzle/0019_add_geo.sql,
// which is the source of truth for them.
//
// Leaving them undeclared is the safe default, not an oversight. Drizzle never
// writes a generated column, and every read of one goes through an explicit
// `sql` fragment that selects ST_Distance/ST_DWithin rather than the raw value.
// Declaring them would put them in the implicit SELECT list of every
// `findMany`, so the postgres driver would return an EWKB hex blob that then
// rides along in any API response built by spreading a row — which is exactly
// what the admin endpoints do. Nothing needs the raw geometry client-side.

// ─── Enums ───────────────────────────────────────────────────────────────────

/**
 * Who sees an offer on Home (discounts.home_audience). A text column with a
 * CHECK rather than a pgEnum; the rules for each are in lib/offers.ts.
 */
export const HOME_AUDIENCES = [
  'everyone',
  'new_customers',
  'booked_this_garage',
  'near_this_garage',
  'wash_due',
  'car_type',
] as const

export type HomeAudience = (typeof HOME_AUDIENCES)[number]

/**
 * Which Razorpay mode money was taken in (payments, booking_intents and
 * booking_charges `gateway_mode`, 0032): 'live' or 'test' from the key id the
 * order was opened with, 'fake' for an order the server minted itself under
 * E2E_FAKE_PAYMENTS. Null on rows from before 0032. Only the test-data reset
 * reads it; nothing may branch payment logic on it. A text column with a
 * CHECK, like home_audience.
 */
export const GATEWAY_MODES = ['live', 'test', 'fake'] as const

export type GatewayMode = (typeof GATEWAY_MODES)[number]

export const userStatusEnum = pgEnum('user_status', ['active', 'suspended'])

export const otpPurposeEnum = pgEnum('otp_purpose', [
  'login',
  'register',
  'vendor_onboard',
])

export const vehicleTypeEnum = pgEnum('vehicle_type', [
  'sedan',
  'suv',
  'hatchback',
])

export const vendorStatusEnum = pgEnum('vendor_status', [
  'pending',
  'active',
  'suspended',
  'archived',
])

export const vendorPickupEnum = pgEnum('vendor_pickup', [
  'yes',
  'nearby',
  'no',
])

// Where a set of coordinates came from, and therefore how much to trust it.
// 'unset' is the default and the honest answer for anything never pinned — no
// coordinate is ever guessed on a row's behalf (see plans/geo.md §7).
// 'geocoded' is unused today; it exists so a future bulk partner import can be
// told apart from a human-placed pin.
export const geoSourceEnum = pgEnum('geo_source', [
  'unset',
  'gps',
  'map_pin',
  'geocoded',
  'admin',
])

// 'package' is a shape, not a kind of work: a package row bundles other
// services of this vendor (see servicePackageItems). It lives in the same enum
// so a package books and filters like anything else, at the cost of a package
// not appearing under its members' categories — packages get their own chip.
// Listings that mean "plain services" must exclude it; the booking path must
// not, since a package occupies a slot like any other service.
export const serviceCategoryEnum = pgEnum('service_category', [
  'car_wash',
  'detailing',
  'coating',
  'scratch_removal',
  // The mechanical and body work (0080). Listed in the apps in the order of
  // packages/core/src/categories.ts, never this enum's.
  'general_service',
  'repairs',
  'dent_paint',
  'others',
  'package',
])

// How a service is priced. 'flat' = one price; 'per_vehicle' = a price per
// vehicle tier (hatchback/sedan/suv); 'on_inspection' = a firm vendor-set
// inspection fee, with the final work quoted after the vehicle is seen. All
// types carry a firm price and are prepaid online (Razorpay).
export const servicePricingTypeEnum = pgEnum('service_pricing_type', [
  'flat',
  'per_vehicle',
  'on_inspection',
])

// How the car and the work meet. 'pickup' (0037) is pickup & drop: the garage
// collects the car from the customer's address, does the work at the garage
// and brings it back (lib/pickup.ts). Labels and every rule keyed on the type
// live in lib/booking-types.ts.
export const bookingTypeEnum = pgEnum('booking_type', ['doorstep', 'dropin', 'pickup'])

export const bookingStatusEnum = pgEnum('booking_status', [
  'pending',
  'confirmed',
  'in_progress',
  'completed',
  'cancelled',
  // Set on a booking that was moved to a new slot via reschedule. The new
  // booking is a separate row; this one is retired and frees its slot.
  'rescheduled',
])

// Who cancelled a booking. 'vendor' means the vendor rejected/cancelled it,
// 'user' means the customer cancelled it, 'admin' means the Detlio ops team
// did it from the admin panel — see cancelledOnBehalfOfEnum for whose call it
// actually was.
export const cancelledByEnum = pgEnum('cancelled_by', ['user', 'vendor', 'admin'])

// Whose decision an admin cancellation records. Ops often cancels because a
// customer or a garage phoned in, and "cancelled by admin" alone would lose
// that. Set only when cancelled_by = 'admin' (a CHECK in 0026 holds it).
export const cancelledOnBehalfOfEnum = pgEnum('cancelled_on_behalf_of', [
  'customer',
  'garage',
  'detlio',
])

// Who failed to turn up for an accepted booking. The two have opposite money
// consequences: a customer no-show keeps the payment (the garage held the
// slot, and that is the published policy), a garage no-show is always
// refunded in full.
export const noShowPartyEnum = pgEnum('no_show_party', ['customer', 'garage'])

// New bookings always prepay online via Razorpay. 'cash' is retained only so
// historical (pre-online-only) bookings still read correctly.
export const paymentMethodEnum = pgEnum('payment_method', ['online', 'cash'])

export const paymentGatewayEnum = pgEnum('payment_gateway', ['razorpay'])

// A discount is either a percentage off the service price or a flat rupee
// amount off. Both are capped by the engine so at least ₹1 stays payable —
// Razorpay rejects a zero-value order.
export const discountTypeEnum = pgEnum('discount_type', [
  'percentage',
  'fixed',
])

// Who absorbs the discount. 'platform' (the default) means the garage is still
// paid the full pre-discount price and Detlio eats the difference; 'vendor'
// means the garage eats it. Snapshotted onto the booking at creation, so
// editing a live code never rewrites a finished job's payout.
export const discountFundedByEnum = pgEnum('discount_funded_by', [
  'platform',
  'vendor',
])

export const paymentStatusEnum = pgEnum('payment_status', [
  'pending',
  'paid',
  'failed',
  'refunded',
  'collected',
])

// Lifecycle of a booking intent — the priced, validated record of what a
// customer is about to buy, written *before* Razorpay opens. 'consumed' means
// the payment landed and the booking exists; 'failed' means the money was
// captured but the booking could not be written (see bookingIntents.bookingId
// and .failureReason), which is a manual-refund case.
export const bookingIntentStatusEnum = pgEnum('booking_intent_status', [
  'pending',
  'consumed',
  'failed',
])

// When a job photo was taken. 'before' is the car as it arrived, 'after' the
// work as it was handed back. They are the garage's evidence in a dispute, so
// the stage is part of the record, not a caption.
export const jobPhotoStageEnum = pgEnum('job_photo_stage', ['before', 'after'])

// What an extra charge on a booking is for: the final bill of an inspection
// job, or extra work the garage asked for mid-job and the customer approved by
// paying it in the app (0041, lib/extra-work.ts).
export const bookingChargeKindEnum = pgEnum('booking_charge_kind', ['final_bill', 'extra_work'])

/**
 * Why a charge stopped standing (booking_charges.cancel_reason, 0041): the
 * garage replaced an unpaid final bill, withdrew an unpaid extra-work
 * request, the customer declined one, or the booking was cancelled or moved
 * with it unpaid. Null on rows cancelled before 0041. A text column with a
 * CHECK, like home_audience.
 */
export const CHARGE_CANCEL_REASONS = ['replaced', 'withdrawn', 'declined', 'booking_closed'] as const

export type ChargeCancelReason = (typeof CHARGE_CANCEL_REASONS)[number]

/**
 * Where a garage's suggested times stand (booking_time_proposals.status,
 * 0041): open until the customer picks one ('accepted'), says none work
 * ('declined'), lets it run out ('expired'), or the garage takes it back
 * ('withdrawn'). 'closed' is one left behind by a booking that changed some
 * other way (the customer cancelled or moved it, or Detlio cancelled it).
 * Text + CHECK; the rules are lib/time-proposals.ts.
 */
export const TIME_PROPOSAL_STATUSES = ['open', 'accepted', 'declined', 'expired', 'withdrawn', 'closed'] as const

export type TimeProposalStatus = (typeof TIME_PROPOSAL_STATUSES)[number]

// Where a charge stands. 'due' waits for the customer to pay in the app;
// 'not_needed' is a bill that came to no more than they already paid, kept as
// the record of what the work cost; 'cancelled' is a bill the garage replaced
// before it was paid. 'paid' is final: a paid bill is never edited.
export const bookingChargeStatusEnum = pgEnum('booking_charge_status', [
  'due',
  'paid',
  'cancelled',
  'not_needed',
])

// Where refunded money had been taken: a booking's own payment, a checkout
// that became no booking, or a final bill. Names which table `target_id` in
// refund_records points into. See 0029.
export const refundKindEnum = pgEnum('refund_kind', ['booking', 'checkout', 'bill'])

// Who a team notice is for: every customer, or customers with a booking in a
// time window (optionally at one garage). See 0031.
export const noticeAudienceEnum = pgEnum('notice_audience', [
  'all',
  'with_booking_between',
])

// The single role vocabulary for the whole product. Values are namespaced by
// scope rather than by context, so a role name never means two different things
// depending on which row you found it in — there is deliberately no bare
// 'admin'. Which scope a value belongs to is a property of the row, enforced by
// the CHECK on userMemberMapping:
//   vendor_admin / vendor_operator ⇒ vendorId IS NOT NULL
//   user / super_admin             ⇒ vendorId IS NULL
export const memberRoleEnum = pgEnum('member_role', [
  'user',
  'super_admin',
  'vendor_admin',
  'vendor_operator',
])

// An enum rather than a boolean so 'revoked' or 'invited' can be added without
// a migration. Every read of the mapping table must filter on 'active' — miss
// it in one place and a suspended member still has access.
export const memberStatusEnum = pgEnum('member_status', [
  'active',
  'suspended',
])

// ─── Tables ──────────────────────────────────────────────────────────────────

/**
 * What was given back on money Detlio took. The same five columns on every
 * table money lands in — a booking's payment, a checkout that became no
 * booking, a final bill — because the refunds list reads them all the same
 * way (lib/refunds.ts). See 0029.
 *
 * `refundedAmount` adds up every refund recorded so far; the rest describe
 * the latest one. `refundRef` is the Razorpay refund id (rfnd_…), or null
 * when the money went back another way and `refundNote` says how.
 * `refundedBy` is a name, like booking_notes.author: the break-glass admin
 * login has no users row. A function, not a shared object, because drizzle
 * binds a column builder to the one table it is first used in.
 */
const refundColumns = () => ({
  refundedAmount: decimal('refunded_amount', { precision: 10, scale: 2 }),
  refundRef: varchar('refund_ref', { length: 64 }),
  refundedAt: timestamp('refunded_at', { withTimezone: true }),
  refundedBy: varchar('refunded_by', { length: 100 }),
  refundNote: text('refund_note'),
})

/**
 * The Razorpay mode column (see GATEWAY_MODES), with its CHECK. A function
 * for the same reason as refundColumns.
 */
const gatewayModeColumn = () => text('gateway_mode').$type<GatewayMode>()

const gatewayModeCheck = (name: string, column: AnyColumn) =>
  check(name, sql`${column} in ('live', 'test', 'fake')`)

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 255 }).notNull(),
    phone: varchar('phone', { length: 20 }).notNull().unique(),
    email: varchar('email', { length: 255 }),
    // Optional profile picture, stored in R2 like vendor logos.
    avatarUrl: varchar('avatar_url', { length: 2048 }),
    avatarStorageKey: varchar('avatar_storage_key', { length: 1024 }),
    phoneVerified: boolean('phone_verified').default(false).notNull(),
    isCustomer: boolean('is_customer').default(true).notNull(),
    isVendorOwner: boolean('is_vendor_owner').default(false).notNull(),
    // There is deliberately no `is_admin`. Nothing ever wrote it, but it was
    // copied into every OTP-issued session token and trusted by the admin gate —
    // a dormant second path into /admin that one UPDATE would have opened.
    // Platform admin now comes from an active `super_admin` row in
    // user_member_mapping, or from the env-credential break-glass token.
    status: userStatusEnum('status').default('active').notNull(),
    // When the customer last looked at Updates. Anything that happened after
    // it is unread and lights the bell on Home; null reads as the account's
    // own created_at. 0031 set it for every existing account, so the bell did
    // not light up for everyone on launch day.
    updatesSeenAt: timestamp('updates_seen_at', { withTimezone: true }),
    // The customer's two notification switches (0044, Profile →
    // Notifications), for every device they turned browser notifications on
    // for: news about their bookings, and the reminders before one. Both on
    // by default; a device that never subscribed gets nothing either way.
    pushBookingUpdates: boolean('push_booking_updates').default(true).notNull(),
    pushReminders: boolean('push_reminders').default(true).notNull(),
    // Detlio Rewards (0050): an optional birthday, month and day only (no
    // year), for the birthday voucher of the levels that have one. Both or
    // neither (CHECK). Set from the Rewards page.
    birthdayMonth: smallint('birthday_month'),
    birthdayDay: smallint('birthday_day'),
    // The customer deleted their account in the app (0066,
    // lib/account-deletion.ts): the row stays for the bookings and money
    // records that name it, the person is blanked and the phone freed (a
    // `deleted-` placeholder, CHECK). Every sign-in path refuses such a row.
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('users_phone_idx').on(table.phone),
    check('users_deleted_phone_check', sql`${table.deletedAt} is null or ${table.phone} like 'deleted-%'`),
    check(
      'users_birthday_check',
      sql`(${table.birthdayMonth} is null) = (${table.birthdayDay} is null) and (${table.birthdayMonth} is null or (${table.birthdayMonth} between 1 and 12 and ${table.birthdayDay} between 1 and 31))`
    ),
  ]
)

export const otpVerifications = pgTable(
  'otp_verifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    phone: varchar('phone', { length: 20 }).notNull(),
    // A keyed hash of the code (otpDigest, lib/otp.ts), never the code
    // itself; rows from before hashing hold the plain six digits.
    otpCode: varchar('otp_code', { length: 10 }).notNull(),
    purpose: otpPurposeEnum('purpose').notNull(),
    verified: boolean('verified').default(false).notNull(),
    attempts: integer('attempts').default(0).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('otp_verifications_phone_idx').on(table.phone),
    index('otp_verifications_expires_at_idx').on(table.expiresAt),
  ]
)

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(),
    revoked: boolean('revoked').default(false).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('refresh_tokens_user_id_idx').on(table.userId),
    index('refresh_tokens_token_hash_idx').on(table.tokenHash),
    index('refresh_tokens_expires_at_idx').on(table.expiresAt),
  ]
)

export const userAddresses = pgTable(
  'user_addresses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    label: varchar('label', { length: 100 }).notNull(),
    address: text('address').notNull(),
    city: varchar('city', { length: 100 }).notNull(),
    // Nullable since 0019. An address with text but no pin is a legitimate
    // state: it books a drop-in slot fine, and only needs coordinates when the
    // customer picks it for doorstep — which is where they get prompted.
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    geoSource: geoSourceEnum('geo_source').default('unset').notNull(),
    isDefault: boolean('is_default').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index('user_addresses_user_id_idx').on(table.userId)]
)

export const userVehicles = pgTable(
  'user_vehicles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    make: varchar('make', { length: 100 }).notNull(),
    model: varchar('model', { length: 100 }).notNull(),
    color: varchar('color', { length: 50 }),
    licensePlate: varchar('license_plate', { length: 20 }),
    vehicleType: vehicleTypeEnum('vehicle_type').notNull(),
    isDefault: boolean('is_default').default(false).notNull(),
    // Set when a customer removes a car that a booking or intent still points
    // at. Those FKs are ON DELETE RESTRICT so history can never lose the car it
    // was for, which made such a vehicle undeletable; archiving takes it out of
    // the customer's garage without touching what was already booked. A car
    // nothing references is still deleted outright.
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    // How often the customer wants this car washed, for the wash bar on Home:
    // 7, 10, 14, 21 or 30 days. Null is the default (lib/wash-status.ts: 14
    // days, 10 from 1 October to 31 December for the Chennai monsoon).
    washIntervalDays: smallint('wash_interval_days'),
  },
  (table) => [
    index('user_vehicles_user_id_idx').on(table.userId),
    check(
      'user_vehicles_wash_interval_check',
      sql`${table.washIntervalDays} is null or ${table.washIntervalDays} in (7, 10, 14, 21, 30)`
    ),
  ]
)

export const vendors = pgTable(
  'vendors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    businessName: varchar('business_name', { length: 255 }).notNull(),
    logoUrl: varchar('logo_url', { length: 2048 }),
    logoStorageKey: varchar('logo_storage_key', { length: 1024 }),
    phone: varchar('phone', { length: 20 }).notNull(),
    address: text('address').notNull(),
    city: varchar('city', { length: 100 }).notNull(),
    pincode: varchar('pincode', { length: 10 }).notNull().default(''),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    geoSource: geoSourceEnum('geo_source').default('unset').notNull(),
    // Stamped when an admin confirms the pin on a map. A vendor cannot be
    // verified without coordinates, and listings already require is_verified —
    // which is what keeps pin-less garages out of customer-facing results
    // without any special case in the listing query.
    geoConfirmedAt: timestamp('geo_confirmed_at', { withTimezone: true }),
    whatsapp: varchar('whatsapp', { length: 20 }),
    email: varchar('email', { length: 255 }),
    yearsInOperation: varchar('years_in_operation', { length: 20 }),
    mapsUrl: varchar('maps_url', { length: 2048 }),
    // Pickup & drop (0037): the garage collects the car from the customer and
    // brings it back. On is `pickup` 'yes' (a legacy 'nearby' reads as yes)
    // AND the responsibility terms accepted — see isPickupOffered in
    // lib/pickup.ts and PICKUP_OFFERED in vendors.predicates.ts. 'yes' set at
    // onboarding before 0037, with no terms on file, is not on.
    pickup: vendorPickupEnum('pickup'),
    // How far it collects from, measured from the pin. Null is the default,
    // DEFAULT_PICKUP_RADIUS_KM (10 km), as for doorstep.
    pickupRadiusKm: real('pickup_radius_km'),
    // The garage's tick when pickup was last turned on: "We are responsible
    // for the customer's car from pickup until it is returned". `by` is a
    // name: the garage member who ticked it in the portal, or the admin who
    // recorded the signed agreement ("admin: <name>").
    pickupTermsAcceptedAt: timestamp('pickup_terms_accepted_at', {
      withTimezone: true,
    }),
    pickupTermsAcceptedBy: varchar('pickup_terms_accepted_by', { length: 120 }),
    // How far this garage will travel to a customer for doorstep work.
    // Deliberately separate from pickupRadiusKm, which is pickup-and-drop of the
    // vehicle. The doorstep listing asks "who will come to me", so this is the
    // vendor's number, not a radius the customer chooses.
    doorstepRadiusKm: doublePrecision('doorstep_radius_km'),
    bays: integer('bays'),
    jobsPerDay: integer('jobs_per_day'),
    vehicleTypes: text('vehicle_types').array().notNull().default([]),
    notes: text('notes'),
    isVerified: boolean('is_verified').default(false).notNull(),
    doorstepEnabled: boolean('doorstep_enabled').default(false).notNull(),
    dropinEnabled: boolean('dropin_enabled').default(false).notNull(),
    slotIntervalMins: integer('slot_interval_mins').default(30).notNull(),
    status: vendorStatusEnum('status').default('pending').notNull(),
    // Set while the garage has stopped taking new bookings — the owner (or
    // Detlio ops) flipped "Pause new bookings". Distinct from `status`: a
    // paused garage is still live, its page still loads and its existing
    // bookings carry on; it just drops out of the lists and refuses checkout.
    // Null is "taking bookings". See 0027.
    bookingsPausedAt: timestamp('bookings_paused_at', { withTimezone: true }),
    bookingsPausedReason: varchar('bookings_paused_reason', { length: 200 }),
    // The Bin (0034). Set when admin moved the garage there: off the app for
    // customers and for its own team, everything else about it untouched, so
    // Restore brings back exactly what was there. "In the Bin" is
    // `deletedAt IS NOT NULL`, read through vendors.predicates.ts. Distinct
    // from status 'archived', which only hides it from customers.
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    // The name typed by whoever moved it (the shared admin login cannot say),
    // and why, if they said. The full record is in admin_audit_log.
    deletedByName: varchar('deleted_by_name', { length: 100 }),
    deletedReason: varchar('deleted_reason', { length: 200 }),
    // Set when it was deleted forever but kept as a tombstone, because real
    // money on it is kept: only its name and address remain, for receipts.
    // A garage with nothing kept is deleted outright instead.
    purgedAt: timestamp('purged_at', { withTimezone: true }),
    // The last weekly "finish your profile" push to the owner (0092,
    // lib/profile-nudge.ts): at most one every 7 days. Null: never sent.
    profileNudgeSentAt: timestamp('profile_nudge_sent_at', { withTimezone: true }),
    // When a run last read its checklist, sent or not (0092): runs read the
    // longest-unchecked first, so complete garages can't stall a batch.
    profileNudgeCheckedAt: timestamp('profile_nudge_checked_at', { withTimezone: true }),
    // Who on the team brought the garage in (0059). Set by hand in admin,
    // never filled in automatically: whoever adds the garage may not be the
    // one who onboarded it. Usually a team login's name, or free text.
    onboardedByName: varchar('onboarded_by_name', { length: 100 }),
    // The team's own colour for the garage on the Garages list (0064):
    // green "All confirmed", amber "A few to confirm", red "Needs details",
    // blue "Call back" (with an optional day), or none. Set by hand only;
    // the names are team-wide (admin_settings 'colour_names').
    colourTag: text('colour_tag').$type<'green' | 'amber' | 'red' | 'blue'>(),
    colourTagCallOn: date('colour_tag_call_on', { mode: 'string' }),
    colourTagSetBy: varchar('colour_tag_set_by', { length: 100 }),
    colourTagSetAt: timestamp('colour_tag_set_at', { withTimezone: true }),
    // Admin hid this garage's tier medal from customers (0063), during a
    // complaint, say. The garage still sees its own tier. Internal: never on
    // a public payload.
    tierHidden: boolean('tier_hidden').default(false).notNull(),
    // Cities (0069). "Show this garage anyway": admin keeps this garage in
    // front of customers while its city (or Other towns) is switched off,
    // say the one garage Detlio has already checked in a new town. Off by
    // default, so a city's switch decides. See lib/cities.ts.
    showWhenCityOff: boolean('show_when_city_off').default(false).notNull(),
    // "All over <city>" for doorstep and for pickup & drop (0069): the garage
    // comes to any address inside its city's reach, measured from the city's
    // centre, instead of its own radius. One with no city keeps to its radius.
    doorstepWholeCity: boolean('doorstep_whole_city').default(false).notNull(),
    pickupWholeCity: boolean('pickup_whole_city').default(false).notNull(),
    // Repair & bodywork quotes (0076): admin's "Takes repair & bodywork
    // quotes". Only garages with it on are asked (lib/repair-quotes.ts).
    repairQuotesEnabled: boolean('repair_quotes_enabled').default(false).notNull(),
    // The pickup fee (0079, lib/pickup-fee-maths.ts). 'free' (the default, as
    // before), 'fixed' (`pickupFeeFixed` for any pickup) or 'distance' (the
    // four numbers; a null one is Detlio's suggestion). `pickupFeeWaitingSince`:
    // a fee above Detlio's suggestion not checked yet — customers see Detlio's
    // fee meanwhile. `pickupFeeLocked*`: admin's "Who sets this garage's
    // fee: Detlio" (the stored fee applies as Detlio left it; the garage can't
    // change it). `pickupFeeSource`: who set the stored fee ('detlio' may go
    // past the garage limits, up to the hard caps). `pickupFeeChangedAt`: the
    // garage's own last change (once in 7 days; Detlio's never touch it).
    // `pickupFeeLimit*` / `pickupFeeNeedsApproval`: admin's overrides of the
    // garage limits for this garage, null for Detlio's default.
    // Every change is a pickup_fee_changes row.
    pickupFeeMode: text('pickup_fee_mode').$type<'free' | 'fixed' | 'distance'>().default('free').notNull(),
    pickupFeeFixed: decimal('pickup_fee_fixed', { precision: 10, scale: 2 }),
    pickupFeeFreeKm: decimal('pickup_fee_free_km', { precision: 4, scale: 1 }),
    pickupFeePerKm: decimal('pickup_fee_per_km', { precision: 10, scale: 2 }),
    pickupFeeMin: decimal('pickup_fee_min', { precision: 10, scale: 2 }),
    pickupFeeMax: decimal('pickup_fee_max', { precision: 10, scale: 2 }),
    pickupFeeWaitingSince: timestamp('pickup_fee_waiting_since', { withTimezone: true }),
    pickupFeeLockedAt: timestamp('pickup_fee_locked_at', { withTimezone: true }),
    pickupFeeLockedBy: varchar('pickup_fee_locked_by', { length: 100 }),
    pickupFeeChangedAt: timestamp('pickup_fee_changed_at', { withTimezone: true }),
    pickupFeeSource: text('pickup_fee_source').$type<'garage' | 'detlio'>().default('garage').notNull(),
    pickupFeeLimitFreeKmMin: decimal('pickup_fee_limit_free_km_min', { precision: 4, scale: 1 }),
    pickupFeeLimitFreeKmMax: decimal('pickup_fee_limit_free_km_max', { precision: 4, scale: 1 }),
    pickupFeeLimitPerKmMin: decimal('pickup_fee_limit_per_km_min', { precision: 10, scale: 2 }),
    pickupFeeLimitPerKmMax: decimal('pickup_fee_limit_per_km_max', { precision: 10, scale: 2 }),
    pickupFeeLimitMinChargeMin: decimal('pickup_fee_limit_min_charge_min', { precision: 10, scale: 2 }),
    pickupFeeLimitMinChargeMax: decimal('pickup_fee_limit_min_charge_max', { precision: 10, scale: 2 }),
    pickupFeeLimitMaxCharge: decimal('pickup_fee_limit_max_charge', { precision: 10, scale: 2 }),
    pickupFeeLimitFixedMax: decimal('pickup_fee_limit_fixed_max', { precision: 10, scale: 2 }),
    pickupFeeLimitAskRaisePct: smallint('pickup_fee_limit_ask_raise_pct'),
    pickupFeeLimitChangeDays: smallint('pickup_fee_limit_change_days'),
    pickupFeeNeedsApproval: boolean('pickup_fee_needs_approval'),
    // The garage's city (0069), NULL for Other towns. Written only by the
    // database: a trigger sets it on every write that touches lat, lng or
    // city, and any change to `cities` recomputes every garage, both by
    // lib/cities.ts cityOfGarage's rule (drizzle/0069_cities_reach.sql). Never
    // set it from code; read it.
    cityId: uuid('city_id').references(() => cities.id, { onDelete: 'set null' }),
    // The branch group (0081): the business this garage is one branch of, or
    // NULL for none. Written by "Add a branch" and admin's Link / Remove from
    // group (modules/branch-groups); never backfilled.
    groupId: uuid('group_id').references(() => garageGroups.id, { onDelete: 'set null' }),
    // Luxury car specialists (0083): the badge the Detlio team approved, who
    // approved it and the brands customers see (copied from the application,
    // editable by the team). Cleared by Remove badge. Customers see it only
    // while the garage also holds Silver or Gold (lib/luxury.ts luxuryShown,
    // LUXURY_SPECIALIST in vendors.predicates.ts). Internal: never on a public
    // payload but as `luxury: { brands }`.
    luxuryApprovedAt: timestamp('luxury_approved_at', { withTimezone: true }),
    luxuryApprovedBy: varchar('luxury_approved_by', { length: 100 }),
    luxuryBrands: text('luxury_brands').array(),
    // The online payment fee on bookings this garage's own customers make
    // through a Detlio pay link (0087, lib/own-link.ts), in basis points
    // (300 = 3%), 0–1000. Null: OWN_LINK_FEE_DEFAULT_BPS. Admin sets it
    // (audited, 'own_link_fee_changed'). Internal: never on a public payload.
    ownLinkFeeBps: integer('own_link_fee_bps'),
    // Enquiries' pilot switch (0089): admin turns the inbox on per garage
    // (audited, 'enquiries_switched'), on top of ENQUIRIES=on. Internal.
    enquiriesEnabled: boolean('enquiries_enabled').default(false).notNull(),
    // The garage's "Detlio reads my messages" switch (0089): the AI fills an
    // enquiry's details from its messages and drafts replies. On by default.
    enquiryAiEnabled: boolean('enquiry_ai_enabled').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('vendors_owner_id_idx').on(table.ownerId),
    check(
      'vendors_own_link_fee_bps_check',
      sql`${table.ownLinkFeeBps} is null or (${table.ownLinkFeeBps} >= 0 and ${table.ownLinkFeeBps} <= 1000)`
    ),
    check(
      'vendors_pickup_fee_check',
      sql`${table.pickupFeeMode} in ('free', 'fixed', 'distance')
        and (${table.pickupFeeMode} <> 'fixed' or (${table.pickupFeeFixed} is not null and ${table.pickupFeeFixed} >= 1))
        and (${table.pickupFeeFixed} is null or (${table.pickupFeeFixed} >= 0 and ${table.pickupFeeFixed} <= 299))
        and (${table.pickupFeeFreeKm} is null or (${table.pickupFeeFreeKm} >= 0 and ${table.pickupFeeFreeKm} <= 5))
        and (${table.pickupFeePerKm} is null or (${table.pickupFeePerKm} >= 5 and ${table.pickupFeePerKm} <= 30))
        and (${table.pickupFeeMin} is null or (${table.pickupFeeMin} >= 49 and ${table.pickupFeeMin} <= 149))
        and (${table.pickupFeeMax} is null or (${table.pickupFeeMax} >= 1 and ${table.pickupFeeMax} <= 599))
        and ((${table.pickupFeeLockedAt} is null) = (${table.pickupFeeLockedBy} is null))
        and ${table.pickupFeeSource} in ('garage', 'detlio')`
    ),
    check(
      'vendors_pickup_fee_limits_check',
      sql`(${table.pickupFeeLimitFreeKmMin} is null) = (${table.pickupFeeLimitFreeKmMax} is null)
        and (${table.pickupFeeLimitPerKmMin} is null) = (${table.pickupFeeLimitPerKmMax} is null)
        and (${table.pickupFeeLimitMinChargeMin} is null) = (${table.pickupFeeLimitMinChargeMax} is null)
        and (${table.pickupFeeLimitFreeKmMin} is null or (${table.pickupFeeLimitFreeKmMin} >= 0
          and ${table.pickupFeeLimitFreeKmMin} <= ${table.pickupFeeLimitFreeKmMax} and ${table.pickupFeeLimitFreeKmMax} <= 5))
        and (${table.pickupFeeLimitPerKmMin} is null or (${table.pickupFeeLimitPerKmMin} >= 5
          and ${table.pickupFeeLimitPerKmMin} <= ${table.pickupFeeLimitPerKmMax} and ${table.pickupFeeLimitPerKmMax} <= 30))
        and (${table.pickupFeeLimitMinChargeMin} is null or (${table.pickupFeeLimitMinChargeMin} >= 49
          and ${table.pickupFeeLimitMinChargeMin} <= ${table.pickupFeeLimitMinChargeMax} and ${table.pickupFeeLimitMinChargeMax} <= 149))
        and (${table.pickupFeeLimitMaxCharge} is null or (${table.pickupFeeLimitMaxCharge} >= 1 and ${table.pickupFeeLimitMaxCharge} <= 599))
        and (${table.pickupFeeLimitFixedMax} is null or (${table.pickupFeeLimitFixedMax} >= 1 and ${table.pickupFeeLimitFixedMax} <= 299))
        and (${table.pickupFeeLimitAskRaisePct} is null or (${table.pickupFeeLimitAskRaisePct} >= 0 and ${table.pickupFeeLimitAskRaisePct} <= 50))
        and (${table.pickupFeeLimitChangeDays} is null or (${table.pickupFeeLimitChangeDays} >= 1 and ${table.pickupFeeLimitChangeDays} <= 30))`
    ),
    check(
      'vendors_colour_tag_check',
      sql`${table.colourTag} is null or ${table.colourTag} in ('green', 'amber', 'red', 'blue')`
    ),
    check(
      'vendors_colour_tag_call_on_check',
      sql`${table.colourTagCallOn} is null or ${table.colourTag} = 'blue'`
    ),
    index('vendors_status_idx').on(table.status),
    index('vendors_city_id_idx').on(table.cityId),
    index('vendors_group_id_idx')
      .on(table.groupId)
      .where(sql`${table.groupId} is not null`),
    index('vendors_deleted_at_idx')
      .on(table.deletedAt)
      .where(sql`${table.deletedAt} is not null`),
    index('vendors_luxury_approved_idx')
      .on(table.luxuryApprovedAt)
      .where(sql`${table.luxuryApprovedAt} is not null`),
    // Only a garage in the Bin can be deleted forever.
    check(
      'vendors_purged_in_bin_check',
      sql`${table.purgedAt} is null or ${table.deletedAt} is not null`
    ),
    // The GiST indexes on `geo` live in drizzle/0019_add_geo.sql alongside the
    // column itself; see the note at the top of this file.
  ]
)

// Who can act, where, and with what power. One table for both scopes — a
// garage seat and a Detlio staff grant are the same insert against the same
// index, so there is one resolver, one status filter and one revocation path
// instead of two of each.
//
// `vendorId` is null exactly when the row is platform-scoped. The absence of a
// row *is* the 'user' role: baseline accounts are never materialized, because
// 'user' confers nothing a row-less account does not already have.
export const userMemberMapping = pgTable(
  'user_member_mapping',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Null = platform-scoped (super_admin), meaning every company.
    vendorId: uuid('vendor_id').references(() => vendors.id, {
      onDelete: 'cascade',
    }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: memberRoleEnum('role').notNull(),
    status: memberStatusEnum('status').default('active').notNull(),
    addedBy: uuid('added_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    // One role per person per company.
    uniqueIndex('user_member_mapping_vendor_user_key').on(
      table.vendorId,
      table.userId
    ),
    // The composite above does not cover platform rows: Postgres treats NULLs
    // as distinct, so (NULL, user_x) could be inserted repeatedly. This partial
    // index is what makes "one platform role per person" true.
    uniqueIndex('user_member_mapping_platform_user_key')
      .on(table.userId)
      .where(sql`${table.vendorId} is null`),
    index('user_member_mapping_user_id_idx').on(table.userId),
    index('user_member_mapping_vendor_id_idx').on(table.vendorId),
    // Without this, ('vendor_operator', NULL) is representable — a company seat
    // that silently applies to every company. That is the single worst row this
    // schema can hold and it is one typo away in any insert path, so it belongs
    // in the database rather than in a service-layer validation.
    check(
      'user_member_mapping_scope_check',
      sql`(
        (${table.role} in ('vendor_admin', 'vendor_operator') and ${table.vendorId} is not null)
        or
        (${table.role} in ('user', 'super_admin') and ${table.vendorId} is null)
      )`
    ),
  ]
)

// Append-only record of Detlio staff acting inside a customer's company. It is
// the only control on that access — a super_admin resolves as vendor_admin, so
// they can change a garage's prices and read its earnings — which is why it is
// written by the middleware on every such request, never by a handler that
// could forget.
export const internalAccessLog = pgTable(
  'internal_access_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    method: varchar('method', { length: 10 }).notNull(),
    endpoint: varchar('endpoint', { length: 512 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('internal_access_log_user_id_idx').on(table.userId),
    index('internal_access_log_vendor_id_idx').on(table.vendorId),
    index('internal_access_log_created_at_idx').on(table.createdAt),
  ]
)

export const vendorWorkingHours = pgTable(
  'vendor_working_hours',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    dayOfWeek: integer('day_of_week').notNull(),
    openTime: time('open_time').notNull(),
    closeTime: time('close_time').notNull(),
    isClosed: boolean('is_closed').default(false).notNull(),
  },
  (table) => [
    index('vendor_working_hours_vendor_id_idx').on(table.vendorId),
    uniqueIndex('vendor_working_hours_vendor_day_idx').on(
      table.vendorId,
      table.dayOfWeek
    ),
  ]
)

// Single days a garage is shut on top of its weekly off days: a festival, a
// family function, a day the power is out. A date here offers no slots and
// refuses checkout, exactly like a weekly closed day.
//
// `date` is the garage's calendar day in IST — the same day key the slot
// picker and the booking checks use (see getDateKeyFromScheduledAt). Adding
// one never touches bookings already on that day: the garage is shown them
// and sorts them out with the customers.
export const vendorClosures = pgTable(
  'vendor_closures',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    reason: varchar('reason', { length: 200 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('vendor_closures_vendor_date_key').on(
      table.vendorId,
      table.date
    ),
  ]
)

export const vendorServiceAreas = pgTable(
  'vendor_service_areas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    areaName: varchar('area_name', { length: 255 }).notNull(),
    pincode: varchar('pincode', { length: 10 }).notNull(),
    radiusKm: real('radius_km'),
  },
  (table) => [index('vendor_service_areas_vendor_id_idx').on(table.vendorId)]
)

export const vendorPhotos = pgTable(
  'vendor_photos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    url: varchar('url', { length: 2048 }).notNull(),
    storageKey: varchar('storage_key', { length: 1024 }),
    sortOrder: integer('sort_order').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index('vendor_photos_vendor_id_idx').on(table.vendorId)]
)

export const services = pgTable(
  'services',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 255 }).notNull(),
    description: text('description'),
    category: serviceCategoryEnum('category').notNull(),
    pricingType: servicePricingTypeEnum('pricing_type')
      .default('flat')
      .notNull(),
    // Base/display price. For 'flat'/'on_inspection' the fixed price, for
    // 'per_vehicle' the cheapest tier (denormalized so the "from ₹X" listing
    // math keeps working).
    price: decimal('price', { precision: 10, scale: 2 }).notNull(),
    // Per-vehicle tier prices, used only when pricingType = 'per_vehicle'.
    priceHatchback: decimal('price_hatchback', { precision: 10, scale: 2 }),
    priceSedan: decimal('price_sedan', { precision: 10, scale: 2 }),
    priceSuv: decimal('price_suv', { precision: 10, scale: 2 }),
    // On inspection only (0073): the garage's optional rough price for the
    // job, shown to customers as a guide and never charged or read by any
    // money rule. Null when none, and on every other pricing type. An
    // on-inspection service's `price` is its inspection fee, 0 for none.
    approxPrice: decimal('approx_price', { precision: 10, scale: 2 }),
    // The top of that rough price as a range (0090, P-09): "Approx
    // ₹1,500–₹4,000". Rupees like approx_price; null is no range. Above
    // approx_price, and only with one. A guide only, never charged.
    approxPriceMax: decimal('approx_price_max', { precision: 10, scale: 2 }),
    // Optional since 0064: null blocks the default 60 minutes in the slot
    // calendar. Read it only through effectiveDurationMins
    // (lib/service-duration.ts); a booking's own snapshot is never null.
    durationMins: integer('duration_mins'),
    // An optional commission percent (0–50) for this service (0064), used by
    // Statistics instead of its category's rate. Null is the category rate.
    // Reporting only: payouts keep the category rates (lib/commission.ts).
    commissionRate: decimal('commission_rate', { precision: 5, scale: 2 }),
    isActive: boolean('is_active').default(true).notNull(),
    // Set when a service bookings name is deleted: it stays switched off,
    // for those bookings to read, and is listed nowhere again. A service
    // never booked is deleted outright instead. See 0060.
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    // An add-on (0068): a small extra that goes with any of the garage's
    // services and is never booked alone. Every read that means "a service"
    // filters it out; its category is always 'others', never shown, and it is
    // never priced on inspection (services_addon_shape_check). See lib/add-ons.ts.
    isAddon: boolean('is_addon').default(false).notNull(),
    // When admin turned down the "Looks like Repairs · Move" hint on this
    // service in Others ("Not this", 0080): never suggested again. Null is
    // never turned down. Read by admin only.
    categoryHintDismissedAt: timestamp('category_hint_dismissed_at', { withTimezone: true }),
  },
  (table) => [
    index('services_vendor_id_idx').on(table.vendorId),
    index('services_category_idx').on(table.category),
    index('services_vendor_addon_idx').on(table.vendorId).where(sql`${table.isAddon}`),
    check(
      'services_addon_shape_check',
      sql`not ${table.isAddon} or (${table.category} = 'others' and ${table.pricingType} <> 'on_inspection')`
    ),
    check('services_approx_price_check', sql`${table.approxPrice} is null or ${table.approxPrice} > 0`),
    check(
      'services_approx_price_max_check',
      sql`${table.approxPriceMax} is null or ${table.approxPrice} is null or ${table.approxPriceMax} > ${table.approxPrice}`
    ),
    check(
      'services_approx_price_max_needs_min_check',
      sql`${table.approxPriceMax} is null or ${table.approxPrice} is not null`
    ),
    check(
      'services_commission_rate_check',
      sql`${table.commissionRate} is null or (${table.commissionRate} >= 0 and ${table.commissionRate} <= 50)`
    ),
  ]
)

// Photos and videos of the work a service produces, shown on the garage page
// (a thumbnail on the service card, the media area in its details sheet).
// Named for what it first held; since 0033 a row is a photo (`kind = 'image'`,
// an R2 object) or a video (`kind = 'video'`, an H.264 MP4 and a JPEG poster
// in the same public bucket).
// At most R2_MAX_IMAGES_PER_SERVICE photos and one video per service, checked
// in the service layer under a row lock on the service (lib/service-media.ts,
// modules/service-media) rather than by a constraint, so the limits can move
// without a migration. Cascade-deleted with the service; the R2 objects and
// Stream videos behind the rows are removed best-effort alongside.
//
// `source = 'ai'` is a picture made with AI by admin: shown in the editors
// only, never to customers (toPublicMedia). `consent_confirmed_at` is when the privacy tick ("no number
// plates or faces can be read, or the owner agreed") was given, and
// `uploaded_by` who added it (an admin's name, or 'garage'). Neither is ever
// in a customer-facing response.
export const SERVICE_MEDIA_KINDS = ['image', 'video'] as const
export type ServiceMediaKind = (typeof SERVICE_MEDIA_KINDS)[number]
export const SERVICE_MEDIA_SOURCES = ['upload', 'ai'] as const
export type ServiceMediaSource = (typeof SERVICE_MEDIA_SOURCES)[number]
export const VIDEO_STATUSES = ['processing', 'ready', 'error'] as const
export type VideoStatus = (typeof VIDEO_STATUSES)[number]

export const serviceImages = pgTable(
  'service_images',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'cascade' }),
    // A photo's public R2 URL, or a video's MP4 on the same bucket.
    url: varchar('url', { length: 2048 }).notNull(),
    storageKey: varchar('storage_key', { length: 1024 }),
    sortOrder: integer('sort_order').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    kind: text('kind').$type<ServiceMediaKind>().default('image').notNull(),
    source: text('source').$type<ServiceMediaSource>().default('upload').notNull(),
    consentConfirmedAt: timestamp('consent_confirmed_at', { withTimezone: true }),
    uploadedBy: varchar('uploaded_by', { length: 100 }),
    videoUid: varchar('video_uid', { length: 64 }),
    videoStatus: text('video_status').$type<VideoStatus>(),
    videoError: varchar('video_error', { length: 200 }),
    durationSecs: integer('duration_secs'),
    posterUrl: varchar('poster_url', { length: 2048 }),
  },
  (table) => [
    index('service_images_service_id_idx').on(table.serviceId),
    uniqueIndex('service_images_video_uid_idx')
      .on(table.videoUid)
      .where(sql`${table.videoUid} IS NOT NULL`),
    check('service_images_kind_check', sql`${table.kind} in ('image', 'video')`),
    check('service_images_source_check', sql`${table.source} in ('upload', 'ai')`),
    check(
      'service_images_video_status_check',
      sql`${table.videoStatus} in ('processing', 'ready', 'error')`
    ),
  ]
)

// Composition of a package. `packageId` is a services row with
// category = 'package'; `serviceId` is one of the plain services it bundles.
// Members are restrict-deleted so a package can never silently lose contents,
// and the package's own price is independent — the members are read only to
// itemize the contents and compute savings against their current prices.
export const servicePackageItems = pgTable(
  'service_package_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    packageId: uuid('package_id')
      .notNull()
      .references(() => services.id, { onDelete: 'cascade' }),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'restrict' }),
    sortOrder: integer('sort_order').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('service_package_items_package_id_idx').on(table.packageId),
    index('service_package_items_service_id_idx').on(table.serviceId),
    uniqueIndex('service_package_items_package_service_key').on(
      table.packageId,
      table.serviceId
    ),
  ]
)

export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    // Deprecated in favour of `booking_items`, and nullable so it can be
    // dropped without another schema change. Still written with the first
    // item so every existing reader keeps working; see 0024.
    serviceId: uuid('service_id').references(() => services.id, {
      onDelete: 'restrict',
    }),
    vehicleId: uuid('vehicle_id')
      .notNull()
      .references(() => userVehicles.id, { onDelete: 'restrict' }),
    bookingType: bookingTypeEnum('booking_type').notNull(),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
    // The sum of the items' durations, snapshot at write time. The overlap
    // check reads this rather than joining `services`, so a vendor editing a
    // duration cannot move an existing booking's window.
    durationMins: integer('duration_mins').notNull(),
    status: bookingStatusEnum('status').default('pending').notNull(),
    // `amount` is what the customer is actually charged — payments.amount, the
    // Razorpay order and the "Pay Now" button all read it. The pre-discount
    // figure lives in `subtotalAmount`, and the invariant is
    //   amount = subtotalAmount - discountAmount.
    amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
    subtotalAmount: decimal('subtotal_amount', {
      precision: 10,
      scale: 2,
    }).notNull(),
    discountAmount: decimal('discount_amount', { precision: 10, scale: 2 })
      .default('0.00')
      .notNull(),
    discountId: uuid('discount_id').references(() => discounts.id, {
      onDelete: 'set null',
    }),
    // Snapshots taken at booking time. The code is denormalized so the receipt
    // and the admin booking list need no join; the funding is denormalized so
    // an admin editing the code later cannot retroactively change what this
    // garage was owed.
    discountCode: varchar('discount_code', { length: 40 }),
    discountFundedBy: discountFundedByEnum('discount_funded_by'),
    paymentMethod: paymentMethodEnum('payment_method').notNull(),
    lat: real('lat'),
    lng: real('lng'),
    address: text('address'),
    cancelledBy: cancelledByEnum('cancelled_by'),
    cancellationReason: text('cancellation_reason'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    // Only on an admin cancellation: whose call it was. See the enum.
    cancelledOnBehalfOf: cancelledOnBehalfOfEnum('cancelled_on_behalf_of'),
    // Set when ops marks an accepted booking as a no-show, which also cancels
    // it. Null on every other booking, cancelled or not.
    noShow: noShowPartyEnum('no_show'),
    noShowMarkedAt: timestamp('no_show_marked_at', { withTimezone: true }),
    // Reschedule chain. `originalBookingId` points to the first booking in the
    // chain (null on the original itself); every reschedule shares the same
    // root. `rescheduleCount` is that booking's position in the chain (0 for
    // the original, 1 for the first reschedule, ...), mirroring the count of
    // booking_reschedules rows for the chain.
    originalBookingId: uuid('original_booking_id'),
    rescheduledFromId: uuid('rescheduled_from_id'),
    rescheduleCount: integer('reschedule_count').default(0).notNull(),
    // Which *person* moved the job, not which company. With a team, "who
    // accepted this?" is otherwise unanswerable, and backfilling it later is
    // impossible. Written by the vendor action handlers from the authenticated
    // user; null on every booking that predates the team model.
    acceptedBy: uuid('accepted_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    completedBy: uuid('completed_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    // When each step of the job happened, written by the same conditional
    // update that moves the status (see 0028). Null on bookings that never
    // reached the step, and on every booking from before the column existed —
    // an old job has no recorded time rather than a made-up one.
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    // Pickup & drop (0037). Only a 'pickup' booking has any of these (CHECK).
    // The handover steps, each written by the conditional update that takes
    // it (lib/pickup.ts pickupStepRefusal): Picked up and At garage while the
    // booking is confirmed, then the normal work (in progress), then Out for
    // delivery and Delivered, which completes it.
    pickedUpAt: timestamp('picked_up_at', { withTimezone: true }),
    atGarageAt: timestamp('at_garage_at', { withTimezone: true }),
    outForDeliveryAt: timestamp('out_for_delivery_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    // The customer's 4-digit handover codes, made by the server when the
    // booking is written. The garage types the pickup code to take the car
    // and the delivery code to hand it back; only the customer's own booking
    // payload carries them — never the garage's, never admin's. Plain, not
    // hashed, because the customer's app has to show them. Wrong tries are
    // counted, and at MAX_CODE_ATTEMPTS the step needs Detlio (an admin
    // override, which records who).
    pickupCode: varchar('pickup_code', { length: 4 }),
    deliveryCode: varchar('delivery_code', { length: 4 }),
    pickupCodeAttempts: smallint('pickup_code_attempts').default(0).notNull(),
    deliveryCodeAttempts: smallint('delivery_code_attempts').default(0).notNull(),
    // Set when Detlio confirmed a code step in admin because the customer
    // could not give the code: the admin's name, like booking_notes.author.
    pickupOverrideBy: varchar('pickup_override_by', { length: 100 }),
    deliveryOverrideBy: varchar('delivery_override_by', { length: 100 }),
    // The customer closed the "Rate your wash" card on Home without rating.
    // Only hides the prompt: they can still review from the booking.
    reviewPromptDismissedAt: timestamp('review_prompt_dismissed_at', {
      withTimezone: true,
    }),
    // Marked "Test" by ops (0032): left out of the pilot numbers, and
    // deletable through the test-data reset's dry run. Set on every booking
    // of the reschedule chain at once, and copied onto the booking a
    // reschedule writes. Display and stats only: it never changes slots,
    // refunds or receipts. `markedTestBy` is a name, like booking_notes.author.
    markedTestAt: timestamp('marked_test_at', { withTimezone: true }),
    markedTestBy: varchar('marked_test_by', { length: 100 }),
    // The garage's deadline to answer (0042, lib/response-deadline.ts): set
    // when the booking becomes paid and pending (the payment landing, or the
    // customer's reschedule back to pending), from GARAGE_RESPONSE_MINUTES of
    // its opening hours, never later than an hour before the slot (with a
    // 15-minute floor from payment). Null on every booking from before 0042,
    // on unpaid ones and on a time the garage suggested itself: no deadline,
    // never backfilled.
    respondBy: timestamp('respond_by', { withTimezone: true }),
    // Set only by the pending-digest cron's auto-cancel (AUTO_CANCEL_UNANSWERED)
    // when the garage did not answer by `respondBy`: the booking was cancelled
    // as the garage's ('vendor'), refunded in full, "Not accepted in time".
    // Its own column, not the reason text, so admin, the garage, the customer
    // and the morning roll-up tell it apart from a garage pressing Reject.
    responseMissedAt: timestamp('response_missed_at', { withTimezone: true }),
    // Detlio waived the photo standard on this booking (0045): Start and
    // Complete no longer wait for the garage's photos. The admin's typed
    // name and the reason, like the Bin's; all three or none (CHECK).
    photosWaivedAt: timestamp('photos_waived_at', { withTimezone: true }),
    photosWaivedBy: varchar('photos_waived_by', { length: 100 }),
    photosWaivedReason: varchar('photos_waived_reason', { length: 500 }),
    // Detlio Guarantee (0051, lib/guarantee.ts). A free redo of an earlier
    // job: a ₹0 booking written through the ordinary slot rule so it holds
    // the garage's room, which earns the garage nothing, Detlio no
    // commission, takes no receipt number and is left out of Statistics.
    // The claim it answers names it (guarantee_claims.redo_booking_id).
    guaranteeRedo: boolean('guarantee_redo').default(false).notNull(),
    // Detlio approved a refund instead of a redo on this completed booking
    // (0051): lib/refunds.ts then owes its payment back like a cancelled
    // one's, and the garage earns nothing on it (a payout already made comes
    // back as a negative line). Set once, by the decision (CHECK: completed
    // bookings only, never a redo).
    guaranteeRefundAt: timestamp('guarantee_refund_at', { withTimezone: true }),
    // An accepted request's travel fee (customer reach, 0062): ₹0, ₹100 or
    // ₹200, its own line on the receipt, part of `subtotal_amount` and kept
    // whole by the garage (no commission, no promo comes off it). 0 on every
    // other booking; a reschedule carries it.
    travelFee: decimal('travel_fee', { precision: 10, scale: 2 }).default('0').notNull(),
    // The pickup fee (0079) rides in `travelFee` on a pickup booking: the
    // garage's live fee for this address, locked here at booking time (or an
    // accepted Ask for pickup's). `roadKm` is the road km it was worked out
    // on. `convenienceFee` is Detlio's own fee (₹0 while off), inside the
    // subtotal like the travel fee, never the garage's (lib/payouts.ts).
    roadKm: decimal('road_km', { precision: 5, scale: 1 }),
    convenienceFee: decimal('convenience_fee', { precision: 10, scale: 2 }).default('0').notNull(),
    // The garage cancelled this booking after accepting it, before the job
    // started (0066, lib/garage-cancel.ts). Within 24 hours of the slot it
    // counts as a missed booking in the tier metrics; earlier, like a
    // decline. CHECK: a garage-side cancellation of an accepted booking.
    garageCancelledAt: timestamp('garage_cancelled_at', { withTimezone: true }),
    // Which fee Detlio takes on this booking (0087, lib/own-link.ts), a
    // snapshot never recomputed from a later setting: 'commission' (the
    // category rates and the free 25, lib/commission.ts) or 'own_link', the
    // garage's own customer who paid through its Detlio pay link, charged
    // the online payment fee at `feeRateBps` (basis points) instead. A
    // reschedule carries both. `ownLinkId` is the link's id, on the booking
    // it paid for only (unique: a link pays for one booking).
    feeKind: text('fee_kind').$type<BookingFeeKind>().default('commission').notNull(),
    feeRateBps: integer('fee_rate_bps'),
    ownLinkId: varchar('own_link_id', { length: 32 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check('bookings_travel_fee_check', sql`${table.travelFee} >= 0 and ${table.travelFee} <= 599`),
    check(
      'bookings_fee_check',
      sql`(${table.feeKind} = 'commission' and ${table.feeRateBps} is null and ${table.ownLinkId} is null)
        or (${table.feeKind} = 'own_link' and ${table.feeRateBps} >= 0 and ${table.feeRateBps} <= 1000)`
    ),
    uniqueIndex('bookings_own_link_id_key').on(table.ownLinkId),
    check('bookings_convenience_fee_check', sql`${table.convenienceFee} >= 0 and ${table.convenienceFee} <= 99`),
    check(
      'bookings_garage_cancelled_check',
      sql`${table.garageCancelledAt} is null or (${table.status}::text = 'cancelled' and ${table.cancelledBy}::text = 'vendor' and ${table.acceptedAt} is not null)`
    ),
    index('bookings_garage_cancelled_at_idx')
      .on(table.vendorId, table.garageCancelledAt)
      .where(sql`${table.garageCancelledAt} is not null`),
    index('bookings_user_id_idx').on(table.userId),
    // Home and Updates read one customer's bookings, newest first, on every
    // open.
    index('bookings_user_scheduled_at_idx').on(
      table.userId,
      table.scheduledAt.desc()
    ),
    index('bookings_vendor_id_idx').on(table.vendorId),
    index('bookings_vendor_scheduled_at_idx').on(
      table.vendorId,
      table.scheduledAt
    ),
    index('bookings_status_idx').on(table.status),
    index('bookings_original_booking_id_idx').on(table.originalBookingId),
    // Finds the booking a cancelled one was moved to: a moved booking's payment
    // went with it, so the refunds list must not count it as owed. See 0029.
    index('bookings_rescheduled_from_id_idx').on(table.rescheduledFromId),
    index('bookings_discount_id_idx').on(table.discountId),
    index('bookings_marked_test_at_idx')
      .on(table.markedTestAt)
      .where(sql`${table.markedTestAt} is not null`),
    // An on-behalf-of or a no-show without an admin cancellation would be a
    // record of something nobody did. See 0026 for why the comparison is on
    // ::text.
    check(
      'bookings_cancelled_on_behalf_of_admin_check',
      sql`${table.cancelledOnBehalfOf} is null or ${table.cancelledBy}::text = 'admin'`
    ),
    check(
      'bookings_no_show_admin_check',
      sql`${table.noShow} is null or ${table.cancelledBy}::text = 'admin'`
    ),
    // Handover steps and codes belong to pickup & drop only (0037; ::text
    // for the same reason as above: 'pickup' is added in the same file).
    check(
      'bookings_pickup_fields_check',
      sql`${table.bookingType}::text = 'pickup' or (${table.pickupCode} is null and ${table.deliveryCode} is null and ${table.pickedUpAt} is null and ${table.atGarageAt} is null and ${table.outForDeliveryAt} is null and ${table.deliveredAt} is null)`
    ),
    // The pending-digest sweep reads paid pending bookings by their deadline
    // (0042); the morning roll-up counts yesterday's auto-cancels.
    index('bookings_respond_by_pending_idx')
      .on(table.respondBy)
      .where(sql`${table.status} = 'pending' and ${table.respondBy} is not null`),
    index('bookings_response_missed_at_idx')
      .on(table.responseMissedAt)
      .where(sql`${table.responseMissedAt} is not null`),
    // Only the auto-cancel sets it, and it cancels as the garage (0042).
    check(
      'bookings_response_missed_check',
      sql`${table.responseMissedAt} is null or (${table.status}::text = 'cancelled' and ${table.cancelledBy}::text = 'vendor' and ${table.respondBy} is not null)`
    ),
    check(
      'bookings_photos_waived_check',
      sql`(${table.photosWaivedAt} is null and ${table.photosWaivedBy} is null and ${table.photosWaivedReason} is null) or (${table.photosWaivedAt} is not null and ${table.photosWaivedBy} is not null and ${table.photosWaivedReason} is not null)`
    ),
    check(
      'bookings_guarantee_refund_check',
      sql`${table.guaranteeRefundAt} is null or (${table.status}::text = 'completed' and not ${table.guaranteeRedo})`
    ),
    check(
      'bookings_handover_codes_check',
      sql`(${table.pickupCode} is null or ${table.pickupCode} ~ '^[0-9]{4}$') and (${table.deliveryCode} is null or ${table.deliveryCode} ~ '^[0-9]{4}$')`
    ),
  ]
)

// The ops team's own notes on a booking: complaints, calls made, what was
// agreed. Internal only — no customer or garage payload ever includes them.
//
// `author` is a name, not a user id: the break-glass admin login has no users
// row, and a note has to say who wrote it either way.
export const bookingNotes = pgTable(
  'booking_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    author: varchar('author', { length: 100 }).notNull(),
    body: text('body').notNull(),
    // 0065: 'typed' by a person (POST /admin/bookings/:id/notes), or
    // 'system', written by an action (cancel, waive, mark Test…). Only a
    // typed note can be edited or deleted, by the session that typed it
    // (`authorSub`), within 24 hours. Every note from before 0065 is system.
    kind: text('kind').$type<'typed' | 'system'>().default('system').notNull(),
    authorSub: varchar('author_sub', { length: 100 }),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('booking_notes_booking_id_created_at_idx').on(
      table.bookingId,
      table.createdAt
    ),
    check(
      'booking_notes_kind_check',
      sql`${table.kind} in ('typed', 'system') and (${table.kind} = 'system' or ${table.authorSub} is not null) and (${table.editedAt} is null or ${table.kind} = 'typed')`
    ),
  ]
)

// Photos a garage takes of a job: the car before the work and after it. They
// are evidence if a customer later disputes what was done, so a row is never
// edited — a wrong photo is removed and another taken — and the garage can
// only add or remove them for a week after the job is finished (see
// lib/job-records.ts for the rules).
//
// `storage_key` is the object in R2, under vendors/<vendorId>/job-photos/
// <bookingId>/, which is how the API knows a key it is handed belongs to this
// booking. `uploaded_by` is the person, not the company, for the same reason
// as bookings.accepted_by.
export const jobPhotos = pgTable(
  'job_photos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    stage: jobPhotoStageEnum('stage').notNull(),
    storageKey: text('storage_key').notNull(),
    url: text('url').notNull(),
    uploadedBy: uuid('uploaded_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    // Whose photo it is (0045): the garage's (every row before 0045) or the
    // customer's own record of the car. Only the garage's count toward the
    // photo standard (lib/job-photo-standards.ts).
    uploadedByRole: text('uploaded_by_role').$type<PhotoRole>().default('garage').notNull(),
    // The guided angle it was taken from (0045), or null for an extra photo.
    // The car condition check (0075) adds the four corners.
    angle: text('angle').$type<JobPhotoAngle>(),
    // Whether Detlio's AI has looked at it for the car condition check
    // (0075): 'done' (its marks are in condition_marks) or 'failed' (the
    // photo stands without marks); null while it has not, or for a photo the
    // check does not read.
    conditionRead: text('condition_read').$type<ConditionRead>(),
    conditionReadAt: timestamp('condition_read_at', { withTimezone: true }),
    // Where the garage's photo came from (0084): 'camera', 'gallery', or
    // null (before 0084, and clients that do not say). A gallery photo
    // carries when its camera says it was taken and its camera stamp, so the
    // same photo cannot be used twice (lib/gallery-photo.ts).
    source: text('source').$type<'camera' | 'gallery'>(),
    takenAt: timestamp('taken_at', { withTimezone: true }),
    fingerprint: varchar('fingerprint', { length: 200 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    // Every read is "this booking's photos, by stage, oldest first", and the
    // per-stage cap counts the same rows.
    index('job_photos_booking_stage_created_at_idx').on(
      table.bookingId,
      table.stage,
      table.createdAt
    ),
    // The gates and the per-side caps count one side's photos of a stage
    // (0045); photo compliance counts the garage's per job.
    index('job_photos_booking_role_stage_idx').on(
      table.bookingId,
      table.uploadedByRole,
      table.stage
    ),
    check('job_photos_uploaded_by_role_check', sql`${table.uploadedByRole} in ('garage', 'customer')`),
    check(
      'job_photos_angle_check',
      sql`${table.angle} is null or ${table.angle} in ('front', 'back', 'left', 'right', 'interior', 'front_left', 'front_right', 'back_left', 'back_right')`
    ),
    check(
      'job_photos_condition_read_check',
      sql`(${table.conditionRead} is null and ${table.conditionReadAt} is null) or (${table.conditionRead} in ('done', 'failed') and ${table.conditionReadAt} is not null)`
    ),
  ]
)

// The car condition check at handover (0075, behind CONDITION_CHECK_ENABLED;
// lib/condition-check.ts). One row per booking once the garage has sent its
// before check to the customer: when, by whom, and the customer's answer
// ("Looks right", or "Something's wrong" with a note the garage and the team
// read). The marks themselves are condition_marks.
export const conditionChecks = pgTable(
  'condition_checks',
  {
    bookingId: uuid('booking_id')
      .primaryKey()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull(),
    sentBy: uuid('sent_by').references(() => users.id, { onDelete: 'set null' }),
    customerAnswer: text('customer_answer').$type<ConditionAnswer>(),
    customerAnsweredAt: timestamp('customer_answered_at', { withTimezone: true }),
    customerAnsweredBy: uuid('customer_answered_by').references(() => users.id, { onDelete: 'set null' }),
    customerNote: varchar('customer_note', { length: 500 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'condition_checks_answer_check',
      sql`(${table.customerAnswer} is null and ${table.customerAnsweredAt} is null and ${table.customerNote} is null) or (${table.customerAnswer} = 'looks_right' and ${table.customerAnsweredAt} is not null and ${table.customerNote} is null) or (${table.customerAnswer} = 'something_wrong' and ${table.customerAnsweredAt} is not null and ${table.customerNote} is not null and char_length(btrim(${table.customerNote})) > 0)`
    ),
  ]
)

// A mark on a job photo (0075): a scratch, dent, crack or paint chip already
// there before the job (stage 'before', Detlio's AI or the garage's own), or
// a possible new one the after photo shows that its before photo of the same
// angle did not (stage 'after', `compared_photo_id`). The box is 0-1 from
// the photo's top left; a mark the garage added has none. A removed mark is
// kept for the record; the customer never sees it.
export const conditionMarks = pgTable(
  'condition_marks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    photoId: uuid('photo_id')
      .notNull()
      .references(() => jobPhotos.id, { onDelete: 'cascade' }),
    comparedPhotoId: uuid('compared_photo_id').references(() => jobPhotos.id, { onDelete: 'set null' }),
    stage: text('stage').$type<'before' | 'after'>().notNull(),
    kind: text('kind').$type<DamageKind>().notNull(),
    part: varchar('part', { length: 60 }).notNull(),
    boxX: real('box_x'),
    boxY: real('box_y'),
    boxW: real('box_w'),
    boxH: real('box_h'),
    source: text('source').$type<MarkSource>().notNull(),
    unsure: boolean('unsure').default(false).notNull(),
    removedAt: timestamp('removed_at', { withTimezone: true }),
    garageAnswer: text('garage_answer').$type<'was_there'>(),
    garageAnsweredAt: timestamp('garage_answered_at', { withTimezone: true }),
    customerAnswer: text('customer_answer').$type<'already_there'>(),
    customerAnsweredAt: timestamp('customer_answered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('condition_marks_booking_idx').on(table.bookingId),
    index('condition_marks_photo_idx').on(table.photoId),
    check('condition_marks_stage_check', sql`${table.stage} in ('before', 'after')`),
    check(
      'condition_marks_kind_check',
      sql`${table.kind} in ('scratch', 'dent', 'crack', 'paint_chip', 'other')`
    ),
    check('condition_marks_source_check', sql`${table.source} in ('ai', 'garage')`),
    check('condition_marks_part_check', sql`char_length(btrim(${table.part})) between 1 and 60`),
    check(
      'condition_marks_box_check',
      sql`(${table.boxX} is null and ${table.boxY} is null and ${table.boxW} is null and ${table.boxH} is null) or (${table.boxX} between 0 and 1 and ${table.boxY} between 0 and 1 and ${table.boxW} > 0 and ${table.boxW} <= 1 and ${table.boxH} > 0 and ${table.boxH} <= 1)`
    ),
    check(
      'condition_marks_garage_answer_check',
      sql`(${table.garageAnswer} is null and ${table.garageAnsweredAt} is null) or (${table.garageAnswer} = 'was_there' and ${table.garageAnsweredAt} is not null and ${table.stage} = 'after')`
    ),
    check(
      'condition_marks_customer_answer_check',
      sql`(${table.customerAnswer} is null and ${table.customerAnsweredAt} is null) or (${table.customerAnswer} = 'already_there' and ${table.customerAnsweredAt} is not null and ${table.stage} = 'after')`
    ),
  ]
)

// Money asked of the customer after checkout. Today that is only the final
// bill of an inspection job: the customer prepaid the inspection fee, the
// garage looked at the car and did the work, and this is what it came to.
//
// The figures are snapshots, written once. `paid_before` is what the booking
// already covered toward the bill when it was raised: its price before any
// promo discount, once its payment landed (creditAtBooking in
// lib/final-bill.ts), so a discount is never charged back. `amount_due` is
// max(0, total_amount − paid_before), what is left to pay in the app. A bill
// that comes to no more than that is 'not_needed': there is nothing to pay
// and nothing is refunded (the inspection fee is the minimum), but the record
// of what the work cost is kept.
//
// A garage can replace an unpaid bill: the old row is cancelled and a new one
// written, so the history of what the customer was shown survives. At most
// one bill per booking is ever live (partial unique index below). The
// Razorpay ids are unique because they are how the webhook finds the bill
// when the app never comes back to confirm it.
export const bookingCharges = pgTable(
  'booking_charges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    kind: bookingChargeKindEnum('kind').notNull(),
    totalAmount: decimal('total_amount', { precision: 10, scale: 2 }).notNull(),
    paidBefore: decimal('paid_before', { precision: 10, scale: 2 }).notNull(),
    amountDue: decimal('amount_due', { precision: 10, scale: 2 }).notNull(),
    // [{ description, amount }], as the garage typed them. Amounts are decimal
    // strings, like every other money column.
    lines: jsonb('lines')
      .$type<Array<{ description: string; amount: string }>>()
      .notNull(),
    note: text('note'),
    status: bookingChargeStatusEnum('status').notNull(),
    gatewayOrderId: varchar('gateway_order_id', { length: 255 }).unique(),
    gatewayPaymentId: varchar('gateway_payment_id', { length: 255 }).unique(),
    // The Razorpay mode of the bill's order (see GATEWAY_MODES), from 0032.
    gatewayMode: gatewayModeColumn(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    // Extra work only (0041): up to three photos of what the garage found,
    // uploaded into the booking's job-photos folder. Empty on a final bill.
    photos: jsonb('photos')
      .$type<Array<{ storageKey: string; url: string }>>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    // When and why it stopped standing (0041; see CHARGE_CANCEL_REASONS).
    // Null on rows that never did, and on ones cancelled before 0041.
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: text('cancel_reason').$type<ChargeCancelReason>(),
    // Money given back on this bill: a paid bill on a booking that was then
    // cancelled, or a payment that landed on a replaced or withdrawn bill.
    // The bill's status is left as it is — it records what happened to the
    // bill, and the refund is recorded beside it.
    ...refundColumns(),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('booking_charges_booking_id_idx').on(table.bookingId),
    // One live final bill per booking. Replacing one cancels the old row in
    // the same transaction, so two garage members raising a bill at once
    // cannot both succeed.
    uniqueIndex('booking_charges_one_live_final_bill')
      .on(table.bookingId)
      .where(sql`${table.kind} = 'final_bill' and ${table.status} <> 'cancelled'`),
    gatewayModeCheck('booking_charges_gateway_mode_check', table.gatewayMode),
    check(
      'booking_charges_cancel_reason_check',
      sql`${table.cancelReason} is null or (${table.status} = 'cancelled' and ${table.cancelReason} in ('replaced', 'withdrawn', 'declined', 'booking_closed'))`
    ),
    // At most three photos, and only on extra work (::text: 'extra_work' is
    // added in the same migration).
    check(
      'booking_charges_photos_check',
      sql`jsonb_typeof(${table.photos}) = 'array' and jsonb_array_length(${table.photos}) <= 3 and (${table.kind}::text = 'extra_work' or jsonb_array_length(${table.photos}) = 0)`
    ),
  ]
)

// The services a booking was actually sold, one row each.
//
// Name, price and duration are snapshots, not joins: a vendor renaming or
// repricing a service afterwards must not change what a past booking says it
// charged. `amount` is the pre-discount line price — the discount is resolved
// against the order total and lives on the booking, so the lines always sum to
// `bookings.subtotal_amount`.
export const bookingItems = pgTable(
  'booking_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 255 }).notNull(),
    amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
    durationMins: integer('duration_mins').notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    // Snapshot of services.is_addon (0068): an add-on stays marked on this
    // booking and its receipt whatever later happens to the service.
    isAddon: boolean('is_addon').default(false).notNull(),
    // Snapshot of services.category (0080): the category the service had
    // when it was booked, which payouts, commission and Statistics charge.
    // Moving a service to another category later never re-prices its past
    // bookings. Null (a row written before 0080's code) reads as the
    // service's category now. bookedCategory (bookings.repository) fills it.
    category: serviceCategoryEnum('category'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('booking_items_booking_id_idx').on(table.bookingId),
    index('booking_items_service_id_idx').on(table.serviceId),
    // A service appears at most once per booking. There is no quantity
    // concept: two coats of polish is a different service, not the same one
    // twice.
    uniqueIndex('booking_items_booking_service_key').on(
      table.bookingId,
      table.serviceId
    ),
  ]
)

// One row per successful reschedule. This is the source of truth for the
// "max 2 reschedules" cap: the count for a chain equals the number of rows
// whose originalBookingId matches the chain root.
export const bookingReschedules = pgTable(
  'booking_reschedules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    originalBookingId: uuid('original_booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    fromBookingId: uuid('from_booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    toBookingId: uuid('to_booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    reason: text('reason'),
    // Set when the move was the customer picking one of the garage's
    // suggested times (0041). Such a move is the garage's doing, so it does
    // not count toward the customer's two reschedules.
    proposalId: uuid('proposal_id').references(() => bookingTimeProposals.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('booking_reschedules_original_idx').on(table.originalBookingId),
  ]
)

// Other times a garage suggested instead of declining a booking (0041).
//
// On a pending, paid booking the garage can offer one to three of its own
// free slots for the same job. The customer picks one, which moves the
// booking there through the reschedule path, already accepted; or says none
// work, which cancels it as the garage's decline with a full refund. Left
// unanswered, it expires at `expires_at` (the earliest option less its
// booking type's notice, or 12 hours, whichever is sooner) and the booking is
// cancelled the same way by the pending-digest cron. Rules in
// lib/time-proposals.ts.
//
// `slots` are ISO start times, soonest first. One open proposal per booking
// (partial unique index). `result_booking_id` is the booking a pick moved
// to. The row cascades with its booking, so the test-data reset and
// account deletion take it with the chain.
export const bookingTimeProposals = pgTable(
  'booking_time_proposals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    slots: jsonb('slots').$type<string[]>().notNull(),
    note: varchar('note', { length: 200 }),
    status: text('status').$type<TimeProposalStatus>().default('open').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    // The person at the garage who suggested them, like accepted_by.
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    chosenSlot: timestamp('chosen_slot', { withTimezone: true }),
    resultBookingId: uuid('result_booking_id').references(() => bookings.id, {
      onDelete: 'set null',
    }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('booking_time_proposals_booking_id_idx').on(table.bookingId),
    uniqueIndex('booking_time_proposals_one_open')
      .on(table.bookingId)
      .where(sql`${table.status} = 'open'`),
    // The cron's sweep reads open ones by when they run out.
    index('booking_time_proposals_open_expires_idx')
      .on(table.expiresAt)
      .where(sql`${table.status} = 'open'`),
    check(
      'booking_time_proposals_status_check',
      sql`${table.status} in ('open', 'accepted', 'declined', 'expired', 'withdrawn', 'closed')`
    ),
    check(
      'booking_time_proposals_slots_check',
      sql`jsonb_typeof(${table.slots}) = 'array' and jsonb_array_length(${table.slots}) between 1 and 3`
    ),
    check(
      'booking_time_proposals_resolved_check',
      sql`(${table.status} = 'open') = (${table.resolvedAt} is null)`
    ),
    check(
      'booking_time_proposals_chosen_check',
      sql`(${table.status} = 'accepted') = (${table.chosenSlot} is not null)`
    ),
  ]
)

// An admin-created promo code. Every discount requires the customer to type
// its code — there are no automatic, code-less discounts, and a booking can
// carry at most one code (see discountRedemptions.bookingId).
//
// The effect columns are nullable because only one kind applies at a time;
// which one is required is enforced by check constraints in the migration and
// by the create/update Zod schemas.
export const discounts = pgTable(
  'discounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: varchar('code', { length: 40 }).notNull(),
    description: text('description'),
    discountType: discountTypeEnum('discount_type').notNull(),
    // 20.00 = 20%. Capped at 99 so a booking always has ≥ ₹1 left to charge.
    percentOff: decimal('percent_off', { precision: 5, scale: 2 }),
    amountOff: decimal('amount_off', { precision: 10, scale: 2 }),
    // Ceiling on a percentage effect; null = uncapped.
    maxDiscountAmount: decimal('max_discount_amount', {
      precision: 10,
      scale: 2,
    }),
    minOrderAmount: decimal('min_order_amount', { precision: 10, scale: 2 }),
    // null = unlimited on both limits; 1 = once per customer.
    perUserLimit: integer('per_user_limit'),
    totalUsageLimit: integer('total_usage_limit'),
    // null = valid at every garage.
    vendorId: uuid('vendor_id').references(() => vendors.id, {
      onDelete: 'cascade',
    }),
    fundedBy: discountFundedByEnum('funded_by').default('platform').notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    // Off switch that preserves history — prefer it over delete.
    isActive: boolean('is_active').default(true).notNull(),
    // ─── Offers on Home (0031) ───────────────────────────────────────────────
    // An admin can show a code as an offer card on the customer Home. The
    // card's title is `homeTitle`; everything else on it (cap, code, end
    // date) is generated from the columns above, so it can never misstate a
    // limit. Shown only with an end date. See lib/offers.ts.
    showOnHome: boolean('show_on_home').default(false).notNull(),
    homeTitle: varchar('home_title', { length: 40 }),
    // 0 Normal, 1 High, 2 Top. Higher shows first.
    homePriority: smallint('home_priority').default(0).notNull(),
    // Who SEES the offer on Home — never who may use the code at checkout.
    // Anything but 'everyone' is ignored, and refused on save, while the
    // HOME_OFFER_TARGETING switch is off. Text with a CHECK, not an enum,
    // so a new audience needs no ALTER TYPE.
    homeAudience: text('home_audience')
      .$type<HomeAudience>()
      .default('everyone')
      .notNull(),
    // 'near_this_garage' only: how many km from the garage counts as near.
    homeAudienceRadiusKm: smallint('home_audience_radius_km'),
    // 'car_type' only: which car types see it.
    homeAudienceVehicleTypes: text('home_audience_vehicle_types')
      .array()
      .$type<Array<'hatchback' | 'sedan' | 'suv'>>(),
    // Detlio Rewards (0050): 'reward' for a customer's own reward voucher
    // (reward_vouchers names it), 'admin' for every code the team makes. A
    // reward code is Detlio-funded, fixed ₹ off, once, for one customer, at
    // every garage and never on Home (discounts_reward_shape_check); admin's
    // Discounts page never lists one, and resolveDiscount lets only its owner
    // use it, only while REWARDS_ENABLED is on.
    //
    // Printed coupons (0056): 'coupon' for the personal voucher a coupon
    // becomes (coupon_redemptions names it): Detlio-funded, once, for one
    // customer, never on Home (discounts_coupon_shape_check); it may be a %
    // off, name a garage, and be limited to one service type
    // (`service_category`, null on every other code). resolveDiscount lets
    // only its owner use it, whatever REWARDS_ENABLED says.
    //
    // A zone's free wash (customer reach, 0062): 'free_wash', the code a
    // sign-up among a zone's first 50 is issued on launch day (zone_signups
    // names it): Detlio-funded, fixed ₹ off (up to ₹499), once, for one
    // customer, car washes only, ending 30 days after the launch
    // (discounts_free_wash_shape_check). resolveDiscount lets only its owner
    // use it, off the dearest car-wash line alone.
    source: text('source').$type<'admin' | 'reward' | 'coupon' | 'free_wash'>().default('admin').notNull(),
    serviceCategory: serviceCategoryEnum('service_category'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check('discounts_source_check', sql`${table.source} in ('admin', 'reward', 'coupon', 'free_wash')`),
    check(
      'discounts_free_wash_shape_check',
      sql`${table.source} <> 'free_wash' or (${table.fundedBy} = 'platform' and ${table.vendorId} is null and not ${table.showOnHome} and ${table.discountType} = 'fixed' and ${table.totalUsageLimit} = 1 and ${table.perUserLimit} = 1 and ${table.endsAt} is not null and ${table.serviceCategory} = 'car_wash')`
    ),
    check(
      'discounts_coupon_shape_check',
      sql`${table.source} <> 'coupon' or (${table.fundedBy} = 'platform' and not ${table.showOnHome} and ${table.totalUsageLimit} = 1 and ${table.perUserLimit} = 1 and ${table.endsAt} is not null)`
    ),
    check('discounts_service_category_check', sql`${table.serviceCategory} is null or ${table.source} in ('coupon', 'free_wash')`),
    check(
      'discounts_reward_shape_check',
      sql`${table.source} <> 'reward' or (${table.fundedBy} = 'platform' and ${table.vendorId} is null and not ${table.showOnHome} and ${table.discountType} = 'fixed' and ${table.totalUsageLimit} = 1 and ${table.perUserLimit} = 1 and ${table.endsAt} is not null)`
    ),
    // The case-insensitive unique index on lower(code) lives in the migration:
    // drizzle cannot express a functional index here. Do not add a plain
    // unique() to `code` — it would disagree with the database.
    index('discounts_is_active_idx').on(table.isActive),
    index('discounts_vendor_id_idx').on(table.vendorId),
    index('discounts_on_home_idx')
      .on(table.endsAt)
      .where(sql`${table.showOnHome} and ${table.isActive}`),
    check(
      'discounts_home_fields_check',
      sql`not ${table.showOnHome} or (char_length(btrim(coalesce(${table.homeTitle}, ''))) between 3 and 40 and ${table.endsAt} is not null)`
    ),
    check(
      'discounts_home_priority_check',
      sql`${table.homePriority} between 0 and 2`
    ),
    // The garage audiences need a garage; the radius belongs to
    // 'near_this_garage' alone and the car types to 'car_type' alone.
    check(
      'discounts_home_audience_check',
      sql`${table.homeAudience} in ('everyone', 'new_customers', 'booked_this_garage', 'near_this_garage', 'wash_due', 'car_type')
        and (${table.homeAudience} not in ('booked_this_garage', 'near_this_garage') or ${table.vendorId} is not null)
        and ((${table.homeAudience} = 'near_this_garage') = (${table.homeAudienceRadiusKm} is not null))
        and (${table.homeAudienceRadiusKm} is null or ${table.homeAudienceRadiusKm} between 1 and 50)
        and ((${table.homeAudience} = 'car_type') = (${table.homeAudienceVehicleTypes} is not null))
        and (${table.homeAudienceVehicleTypes} is null or (cardinality(${table.homeAudienceVehicleTypes}) >= 1 and ${table.homeAudienceVehicleTypes} <@ array['hatchback', 'sedan', 'suv']::text[]))`
    ),
  ]
)

// Append-only audit: one row per booking that used a code. The unique
// bookingId is what enforces "one code per booking", and the RESTRICT on
// discountId is what stops a redeemed code being deleted out from under it.
export const discountRedemptions = pgTable(
  'discount_redemptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    discountId: uuid('discount_id')
      .notNull()
      .references(() => discounts.id, { onDelete: 'restrict' }),
    bookingId: uuid('booking_id')
      .notNull()
      .unique()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 40 }).notNull(),
    discountAmount: decimal('discount_amount', {
      precision: 10,
      scale: 2,
    }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('discount_redemptions_discount_id_idx').on(table.discountId),
    index('discount_redemptions_user_discount_idx').on(
      table.userId,
      table.discountId
    ),
  ]
)

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .unique()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    gateway: paymentGatewayEnum('gateway').notNull(),
    gatewayTxnId: varchar('gateway_txn_id', { length: 255 }),
    // The Razorpay mode of the order this was paid through (see
    // GATEWAY_MODES), from 0032. A reschedule copies it with the payment.
    gatewayMode: gatewayModeColumn(),
    amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
    currency: varchar('currency', { length: 3 }).default('INR').notNull(),
    status: paymentStatusEnum('status').default('pending').notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    // Gift a wash (0049): the part of the booking paid with Detlio credit.
    // `amount` above is only what came through Razorpay (0.00 when credit
    // paid it all, with no gateway ids), so every refund rule, which works on
    // `amount`, only ever sends back money Razorpay holds; the two together
    // are bookings.amount. The credit part goes back to the customer's
    // credit, never as cash, when the booking's money is owed back
    // (`credit_returned_at`, with a `refund` entry in gift_credit_entries).
    // A reschedule copies `credit_amount` with the payment.
    creditAmount: decimal('credit_amount', { precision: 10, scale: 2 }).default('0.00').notNull(),
    creditReturnedAt: timestamp('credit_returned_at', { withTimezone: true }),
    // A full refund also moves `status` to 'refunded'; a part refund leaves
    // it 'paid'. A reschedule copies the payment to the new booking but never
    // these: a moved booking is not refunded, its payment goes with it.
    ...refundColumns(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('payments_booking_id_idx').on(table.bookingId),
    index('payments_status_idx').on(table.status),
    gatewayModeCheck('payments_gateway_mode_check', table.gatewayMode),
    // The pending-digest cron's sweep: credit still to give back (0049).
    index('payments_credit_unreturned_idx')
      .on(table.bookingId)
      .where(sql`${table.creditAmount} > 0 and ${table.creditReturnedAt} is null`),
    check('payments_credit_amount_check', sql`${table.creditAmount} >= 0`),
    check(
      'payments_credit_returned_check',
      sql`${table.creditReturnedAt} is null or ${table.creditAmount} > 0`
    ),
  ]
)

// A booking that has been validated and priced but not yet paid for.
//
// Bookings used to be written before Razorpay opened, so abandoning the
// checkout sheet left a live request in front of the garage, a held promo code
// and a vehicle lock that blocked the customer's own retry. The intent holds
// none of those: it is inert until the money lands, at which point
// `confirmIntent` turns it into a booking + a paid payment in one transaction.
//
// Every priced figure is snapshotted here rather than recomputed at capture
// time, so a vendor editing a price or duration mid-checkout cannot change what
// the customer already agreed to pay.
export const bookingIntents = pgTable(
  'booking_intents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'restrict' }),
    vehicleId: uuid('vehicle_id')
      .notNull()
      .references(() => userVehicles.id, { onDelete: 'restrict' }),
    bookingType: bookingTypeEnum('booking_type').notNull(),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
    serviceDurationMins: integer('service_duration_mins').notNull(),
    // What the Razorpay order is for. With Detlio credit (0049) that is the
    // price after any promo less `credit_amount`; the booking it becomes
    // costs the two together. A failed checkout owes back only this part:
    // credit is spent when the booking is written, never before.
    amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
    creditAmount: decimal('credit_amount', { precision: 10, scale: 2 }).default('0.00').notNull(),
    // An accepted request's travel fee and the request (0062); 0 and null
    // for every other checkout. Part of `subtotal_amount`, as on the booking.
    travelFee: decimal('travel_fee', { precision: 10, scale: 2 }).default('0').notNull(),
    // The pickup fee's road km and Detlio's convenience fee (0079), as on the booking.
    roadKm: decimal('road_km', { precision: 5, scale: 1 }),
    convenienceFee: decimal('convenience_fee', { precision: 10, scale: 2 }).default('0').notNull(),
    requestId: uuid('request_id').references((): AnyPgColumn => bookingRequests.id, { onDelete: 'set null' }),
    subtotalAmount: decimal('subtotal_amount', {
      precision: 10,
      scale: 2,
    }).notNull(),
    discountAmount: decimal('discount_amount', { precision: 10, scale: 2 })
      .default('0.00')
      .notNull(),
    discountId: uuid('discount_id').references(() => discounts.id, {
      onDelete: 'set null',
    }),
    discountCode: varchar('discount_code', { length: 40 }),
    discountFundedBy: discountFundedByEnum('discount_funded_by'),
    paymentMethod: paymentMethodEnum('payment_method').notNull(),
    lat: real('lat'),
    lng: real('lng'),
    address: text('address'),
    // The Razorpay order id. Unique because it is how the webhook finds this
    // intent when the client never comes back to confirm it.
    gatewayTxnId: varchar('gateway_txn_id', { length: 255 }).unique(),
    // The Razorpay mode of that order (see GATEWAY_MODES), from 0032. Copied
    // onto the payment when the intent becomes a booking.
    gatewayMode: gatewayModeColumn(),
    status: bookingIntentStatusEnum('status').default('pending').notNull(),
    // Set when the intent is consumed. Its presence *is* the idempotency
    // record: the client callback and the webhook both confirm, and whichever
    // arrives second returns this booking instead of creating a second one.
    bookingId: uuid('booking_id').references(() => bookings.id, {
      onDelete: 'set null',
    }),
    // Only set on 'failed': the captured Razorpay payment awaiting a manual
    // refund, and why the booking could not be written.
    paymentRef: varchar('payment_ref', { length: 255 }),
    failureReason: varchar('failure_reason', { length: 255 }),
    // The refund of that captured payment, once ops has done it. The intent
    // stays 'failed': that is what happened to the checkout.
    ...refundColumns(),
    // An unpaid intent past this point is dead. Nothing needs to collect them —
    // they hold no resource — so expiry is enforced on read, not by a job.
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    // The fee the booking will carry (0087), decided when checkout opened:
    // 'own_link' with the rate and the pay link's id, or 'commission'.
    ownLinkId: varchar('own_link_id', { length: 32 }),
    feeKind: text('fee_kind').$type<BookingFeeKind>().default('commission').notNull(),
    feeRateBps: integer('fee_rate_bps'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('booking_intents_user_id_idx').on(table.userId),
    check(
      'booking_intents_fee_check',
      sql`(${table.feeKind} = 'commission' and ${table.feeRateBps} is null and ${table.ownLinkId} is null)
        or (${table.feeKind} = 'own_link' and ${table.feeRateBps} >= 0 and ${table.feeRateBps} <= 1000 and ${table.ownLinkId} is not null)`
    ),
    index('booking_intents_status_idx').on(table.status),
    gatewayModeCheck('booking_intents_gateway_mode_check', table.gatewayMode),
    check('booking_intents_credit_amount_check', sql`${table.creditAmount} >= 0`),
    check('booking_intents_travel_fee_check', sql`${table.travelFee} >= 0 and ${table.travelFee} <= 599`),
    check('booking_intents_convenience_fee_check', sql`${table.convenienceFee} >= 0 and ${table.convenienceFee} <= 99`),
    index('booking_intents_request_id_idx').on(table.requestId).where(sql`${table.requestId} is not null`),
  ]
)

// Every refund ops records, one row each. The refund columns on payments,
// booking_intents and booking_charges carry the running total and the latest
// refund, which is what the lists read; a later part refund overwrites the
// latest one there. This keeps all of them, so a Razorpay refund id is
// checked against every refund ever recorded, not only the latest on each
// row — and the unique index makes that hold under two people at once.
//
// `target_id` is the booking's id for its payment, the checkout's, or the
// bill's, as `kind` says (no FK: it points into one of three tables).
// `refunded_before` is the running total this refund was recorded against.
// One refund per starting total is what the conditional write on the money
// row already guarantees; the second unique index holds it here too, so a
// retried request can never leave two records of one refund.
export const refundRecords = pgTable(
  'refund_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: refundKindEnum('kind').notNull(),
    targetId: uuid('target_id').notNull(),
    // Null for a checkout: there is no booking.
    bookingId: uuid('booking_id').references(() => bookings.id, {
      onDelete: 'cascade',
    }),
    amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
    refundedBefore: decimal('refunded_before', { precision: 10, scale: 2 }).notNull(),
    refundRef: varchar('refund_ref', { length: 64 }),
    refundNote: text('refund_note'),
    recordedBy: varchar('recorded_by', { length: 100 }).notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    // How it came to be recorded (0036): 'recorded' by ops after doing it by
    // hand (Mark refunded), 'razorpay' found on the payment in Razorpay with
    // no record here, or sent by the app itself, 'admin' (Refund now) or
    // 'auto' (AUTO_REFUNDS). See RefundSource in lib/refunds.ts.
    source: text('source').$type<RefundSource>().default('recorded').notNull(),
    // Where Razorpay says it stands: pending until its refund.processed or
    // refund.failed webhook; null when nobody asked. A failed row moved no
    // money: the money row's total was put back, and every reader of the
    // history leaves it out (STANDING_REFUND in refunds.repository).
    gatewayStatus: text('gateway_status').$type<GatewayRefundStatus>(),
    settledAt: timestamp('settled_at', { withTimezone: true }),
    failureReason: varchar('failure_reason', { length: 300 }),
  },
  (table) => [
    uniqueIndex('refund_records_refund_ref_key').on(table.refundRef),
    // A booking's refunds, for the Updates feed.
    index('refund_records_booking_id_idx').on(table.bookingId),
    // A failed refund put the running total back, so the retry starts from
    // the same total: failed rows are left out of this one.
    uniqueIndex('refund_records_kind_target_before_key')
      .on(table.kind, table.targetId, table.refundedBefore)
      .where(sql`${table.gatewayStatus} IS DISTINCT FROM 'failed'`),
    // The automatic mode's daily cap adds up the day's automatic refunds.
    index('refund_records_auto_recorded_at_idx')
      .on(table.recordedAt)
      .where(sql`${table.source} = 'auto'`),
    check('refund_records_amount_check', sql`${table.amount} > 0`),
    check(
      'refund_records_source_check',
      sql`${table.source} in ('recorded', 'razorpay', 'admin', 'auto')`
    ),
    check(
      'refund_records_gateway_status_check',
      sql`${table.gatewayStatus} in ('pending', 'processed', 'failed')`
    ),
    // A pending or processed refund is a real Razorpay refund with its id;
    // only one Razorpay refused outright has none.
    check(
      'refund_records_gateway_ref_check',
      sql`${table.gatewayStatus} IS NULL OR ${table.gatewayStatus} = 'failed' OR ${table.refundRef} IS NOT NULL`
    ),
  ]
)

// The IST days the automatic mode's daily cap (AUTO_REFUND_DAILY_CAP_INR)
// was reached (0036). Written once a day, by whichever automatic refund
// found the cap reached first: that row is what stops automatic refunds for
// the rest of the day and what sends the team its one alert about it.
export const autoRefundCapDays = pgTable('auto_refund_cap_days', {
  day: date('day').primaryKey(),
  reachedAt: timestamp('reached_at', { withTimezone: true }).defaultNow().notNull(),
  capAmount: decimal('cap_amount', { precision: 10, scale: 2 }).notNull(),
  sentAmount: decimal('sent_amount', { precision: 10, scale: 2 }).notNull(),
})

// The customer's receipt numbers: "DTL/26-27/000123", consecutive within each
// Indian financial year (see formatReceiptSerial in lib/receipts.ts). The
// consumer rules ask for a consecutive serial unique for the year, so a number
// is issued once and kept for good: never reused, never renumbered, even if
// the booking is later cancelled or refunded (the receipt then shows that).
//
// One per reschedule chain, keyed by the chain's first booking: a reschedule
// carries the same payment to a new booking, and the receipt (on whichever
// booking is current) is still for that one payment. `issued_at` is when the
// payment first went through; its financial year is the number's.
//
// Issued by allocateReceiptNumber (bookings.repository.ts) in the same
// transaction as the payment going through, from receipt_counters below. A
// final bill paid later is on the same receipt and takes no number of its
// own. 0030 numbered the receipts that already existed.
export const receiptNumbers = pgTable(
  'receipt_numbers',
  {
    rootBookingId: uuid('root_booking_id')
      .primaryKey()
      .references(() => bookings.id),
    financialYear: text('financial_year').notNull(),
    seq: integer('seq').notNull(),
    number: text('number').notNull().unique(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique('receipt_numbers_financial_year_seq_key').on(
      table.financialYear,
      table.seq
    ),
    check('receipt_numbers_seq_check', sql`${table.seq} > 0`),
    // Sixteen characters is the most the consumer rules allow.
    check(
      'receipt_numbers_number_length_check',
      sql`char_length(${table.number}) <= 16`
    ),
  ]
)

// The last serial issued in each financial year. A counter row rather than a
// Postgres SEQUENCE because a sequence never gives a number back: a rolled-back
// payment would leave a gap in the series. Bumped with UPDATE … RETURNING
// inside the payment's transaction, so a rollback returns the number too; the
// row lock that takes is the last lock in every transaction (see the lock
// order in bookings.repository.ts).
export const receiptCounters = pgTable('receipt_counters', {
  financialYear: text('financial_year').primaryKey(),
  lastSeq: integer('last_seq').notNull(),
})

// One row per destructive admin action, written in the same transaction as
// the action (see 0032). Today that is only the test-data reset. Append-only:
// a trigger refuses UPDATE and DELETE. Deliberately no foreign keys, because
// the rows it describes are the ones the action deletes. `detail` names
// bookings, customers and garages by id and reference, never by phone.
// `actorName` is who did it: since 0058 the signed-in admin's own name (the
// shared env login signs as 'admin'); before that, the name the person typed.
// `actorSub` is the session: 'admin', 'admin:<admin_logins.id>' or a user id.
export const adminAuditLog = pgTable(
  'admin_audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    action: text('action').notNull(),
    actorSub: text('actor_sub').notNull(),
    actorName: varchar('actor_name', { length: 100 }).notNull(),
    summary: jsonb('summary').notNull(),
    detail: jsonb('detail').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index('admin_audit_log_created_at_idx').on(table.createdAt)]
)

// A personal admin login (0058): the owner, Raga and each ops person signs in
// with their own, and the panel signs every action with `name`. Never the
// password, only its scrypt hash (lib/passwords.ts). A session minted before
// `sessionsFrom` is refused, so turning a login off or resetting its password
// signs that person out everywhere. The env-credential login has no row: it
// stays as the bootstrap and break-glass door. Changes are in admin_audit_log.
export const adminLogins = pgTable(
  'admin_logins',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    username: varchar('username', { length: 40 }).notNull(),
    name: varchar('name', { length: 60 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    status: text('status').$type<'active' | 'off'>().default('active').notNull(),
    sessionsFrom: timestamp('sessions_from', { withTimezone: true }).defaultNow().notNull(),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdByName: varchar('created_by_name', { length: 100 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    // The one login that runs the team (owner decision): only it adds
    // logins, resets other people's passwords and turns logins on or off.
    isOwner: boolean('is_owner').default(false).notNull(),
    // Optional (0059), set on Settings → Team logins: only for "Also send on
    // WhatsApp" when a collection list goes to this person.
    phone: varchar('phone', { length: 15 }),
  },
  (table) => [
    uniqueIndex('admin_logins_username_idx').on(table.username),
    // At most one owner, and never off, so the owner cannot be locked out.
    uniqueIndex('admin_logins_one_owner_idx').on(table.isOwner).where(sql`${table.isOwner}`),
    check('admin_logins_owner_active_check', sql`NOT ${table.isOwner} OR ${table.status} = 'active'`),
    // One person per name: many records keep only the name.
    uniqueIndex('admin_logins_name_idx').on(sql`lower(${table.name})`),
    check('admin_logins_username_check', sql`${table.username} ~ '^[a-z0-9][a-z0-9._-]{2,39}$'`),
    check(
      'admin_logins_name_check',
      sql`char_length(btrim(${table.name})) >= 2 AND ${table.name} !~ '[\\r\\n\\t]'`
    ),
    check('admin_logins_status_check', sql`${table.status} IN ('active', 'off')`),
    check('admin_logins_password_hash_check', sql`${table.passwordHash} LIKE 'scrypt$%'`),
  ]
)

// A team note on a garage's onboarding (0059): something to ask the owner
// for and where that stands, To ask → Asked → Received. `kind` is a missing
// key (lib/vendor-missing.ts, twin packages/core/src/onboarding-marks.ts:
// 'photos', 'payout'…) or 'custom', which needs its own `label`. A garage
// has at most one open mark of each missing key (a partial unique index);
// custom marks are free. The Missing tags themselves are worked out from
// the garage's data and never stored. A tombstone deletes the marks, as
// notes can hold personal details.
export const vendorOnboardingMarks = pgTable(
  'vendor_onboarding_marks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    label: varchar('label', { length: 60 }),
    note: text('note'),
    // The mark's checklist (0064): what to find out, each with its answer and
    // who answered it when. See lib/mark-checklist.ts.
    items: jsonb('items').$type<MarkChecklistItem[]>().default([]).notNull(),
    status: text('status').$type<'to_ask' | 'asked' | 'received'>().default('to_ask').notNull(),
    askedAt: timestamp('asked_at', { withTimezone: true }),
    askedByName: varchar('asked_by_name', { length: 100 }),
    receivedAt: timestamp('received_at', { withTimezone: true }),
    createdByName: varchar('created_by_name', { length: 100 }).notNull(),
    updatedByName: varchar('updated_by_name', { length: 100 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('vendor_onboarding_marks_vendor_id_idx').on(table.vendorId),
    // One open mark per garage and missing key: a second "Ask for photos"
    // is 409 MARK_EXISTS. Received ones are history and may repeat.
    uniqueIndex('vendor_onboarding_marks_open_kind_idx')
      .on(table.vendorId, table.kind)
      .where(sql`${table.kind} <> 'custom' AND ${table.status} <> 'received'`),
    check('vendor_onboarding_marks_status_check', sql`${table.status} IN ('to_ask', 'asked', 'received')`),
    check('vendor_onboarding_marks_asked_check', sql`${table.status} <> 'asked' OR ${table.askedAt} IS NOT NULL`),
    check(
      'vendor_onboarding_marks_label_check',
      sql`${table.kind} <> 'custom' OR (${table.label} IS NOT NULL AND char_length(btrim(${table.label})) > 0)`
    ),
    check('vendor_onboarding_marks_note_check', sql`${table.note} IS NULL OR char_length(${table.note}) <= 500`),
    check(
      'vendor_onboarding_marks_items_check',
      sql`jsonb_typeof(${table.items}) = 'array' AND jsonb_array_length(${table.items}) <= 30`
    ),
  ]
)

// Team-wide admin settings (0064), one row per key: the Garages list's
// onboarding target ('garage_target') and the colour tags' names
// ('colour_names'). Shapes and defaults in lib/admin-settings.ts. Cities
// (0069) added 'other_towns_visible', `{ visible }` for garages in no city
// (lib/cities.ts parseOtherTownsVisible; absent is shown). The pickup fee
// (0079) added 'pickup_fee': Detlio's formula, the garages' limits and the
// convenience fee (lib/pickup-fee-maths.ts parsePickupFeeSettings).
export const adminSettings = pgTable(
  'admin_settings',
  {
    key: text('key').$type<'garage_target' | 'colour_names' | 'other_towns_visible' | 'pickup_fee'>().primaryKey(),
    value: jsonb('value').$type<Record<string, unknown>>().notNull(),
    updatedByName: varchar('updated_by_name', { length: 100 }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'admin_settings_key_check',
      sql`${table.key} in ('garage_target', 'colour_names', 'other_towns_visible', 'pickup_fee')`
    ),
    check('admin_settings_value_check', sql`jsonb_typeof(${table.value}) = 'object'`),
  ]
)

// One business, several garages (0081, "Branches"): the group a garage is a
// branch of (vendors.group_id). Named after the first garage's business name
// without its area ("Shine Auto Spa – Anna Nagar" → "Shine Auto Spa",
// lib/branch-groups.ts groupNameOf). Each branch stays a whole garage; the
// group is for the Branches card, changing services and prices at every
// branch at once, and the customers' "Also at" and "1 of 3 … branches".
export const garageGroups = pgTable(
  'garage_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 255 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [check('garage_groups_name_check', sql`length(btrim(${table.name})) > 0`)]
)

export type GarageGroup = typeof garageGroups.$inferSelect

// The cities Detlio serves (0069), with the owner's switch "Customers see
// garages here". A garage's city is the city whose reach (straight-line km
// from the centre) holds its pin, the nearest centre if several do, or for a
// garage with no pin the city its own city field names (lib/cities.ts
// cityOfGarage). The database stores it in vendors.city_id and keeps it
// right with triggers: any insert, update or delete here recomputes every
// garage. `centre` (a generated geography of lat/lng) exists in the database
// only, like vendors.geo. Seeded with Chennai, on.
// The name is unique in any case (a lower(btrim(name)) index in the
// migration); "Madras" is refused while Chennai exists (cities.service).
export const cities = pgTable(
  'cities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 100 }).notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    reachKm: integer('reach_km').default(50).notNull(),
    customersSee: boolean('customers_see').default(true).notNull(),
    // "Growing here" (0070): the owner is actively bringing garages to this
    // city, so its customers see the free-wash card and that more garages
    // are joining. Off for a city with just a partner garage, where saying
    // more are coming would be a promise nobody made. Chennai is on.
    growing: boolean('growing').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('cities_name_key').on(sql`lower(btrim(${table.name}))`),
    check('cities_reach_km_check', sql`${table.reachKm} between 1 and 300`),
    check('cities_centre_check', sql`${table.lat} between -90 and 90 and ${table.lng} between -180 and 180`),
  ]
)

// A list of things a teammate is to collect from garages (0059, "Send to
// team"): one per collector, with a due date and a note. `assigneeName` is
// kept as well as the login, so the list still says who after a login goes.
// Open until `closedAt`, or until every item is collected or cleared.
// `telegramSentAt` is set only when the ops-alerts post went out.
export const collectionLists = pgTable(
  'collection_lists',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assigneeLoginId: uuid('assignee_login_id').references(() => adminLogins.id, { onDelete: 'set null' }),
    assigneeName: varchar('assignee_name', { length: 100 }).notNull(),
    dueOn: date('due_on', { mode: 'string' }),
    note: text('note'),
    createdByName: varchar('created_by_name', { length: 100 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    telegramSentAt: timestamp('telegram_sent_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (table) => [
    index('collection_lists_assignee_login_id_idx').on(table.assigneeLoginId),
    check('collection_lists_note_check', sql`${table.note} IS NULL OR char_length(${table.note}) <= 500`),
  ]
)

// One thing to collect from one garage on a list (0059). `kind` is a missing
// key or 'custom'. "Cleared" is never stored: an item is cleared once the
// garage's live missing keys no longer hold its kind.
export const collectionItems = pgTable(
  'collection_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    listId: uuid('list_id')
      .notNull()
      .references(() => collectionLists.id, { onDelete: 'cascade' }),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    label: varchar('label', { length: 80 }),
    status: text('status').$type<'to_collect' | 'collected'>().default('to_collect').notNull(),
    collectedAt: timestamp('collected_at', { withTimezone: true }),
    collectedByName: varchar('collected_by_name', { length: 100 }),
    note: text('note'),
  },
  (table) => [
    index('collection_items_list_id_idx').on(table.listId),
    index('collection_items_vendor_id_idx').on(table.vendorId),
    // Each thing once per garage on a list.
    uniqueIndex('collection_items_list_vendor_kind_idx').on(table.listId, table.vendorId, table.kind),
    check('collection_items_status_check', sql`${table.status} IN ('to_collect', 'collected')`),
    check(
      'collection_items_collected_check',
      sql`${table.status} <> 'collected' OR ${table.collectedAt} IS NOT NULL`
    ),
    check('collection_items_note_check', sql`${table.note} IS NULL OR char_length(${table.note}) <= 500`),
  ]
)

// A receipt number issued on test data that the reset then deleted, in a
// financial year that also has real receipts (see 0032). The number is never
// given out again (the year's counter is left alone) and stays on record
// here, so the year's series is complete without renumbering anything. A
// year whose receipts were all test data restarts instead: its numbers,
// voids and counter go, and the next receipt is 000001.
//
// `rootBookingId` has no foreign key: the booking is gone.
export const receiptNumberVoids = pgTable(
  'receipt_number_voids',
  {
    financialYear: text('financial_year').notNull(),
    seq: integer('seq').notNull(),
    number: text('number').notNull().unique(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull(),
    rootBookingId: uuid('root_booking_id').notNull(),
    voidedAt: timestamp('voided_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    reason: text('reason').notNull(),
    auditId: uuid('audit_id')
      .notNull()
      .references(() => adminAuditLog.id, { onDelete: 'restrict' }),
  },
  (table) => [
    primaryKey({ name: 'receipt_number_voids_pkey', columns: [table.financialYear, table.seq] }),
    check('receipt_number_voids_seq_check', sql`${table.seq} > 0`),
    check(
      'receipt_number_voids_number_length_check',
      sql`char_length(${table.number}) <= 16`
    ),
  ]
)

// A real payment on a Test-marked booking the team deleted as a team test
// (0065, lib/data-reset.ts): written in the delete's transaction, one row per
// payment, before the booking's rows go. Only ever for money every rupee of
// which was refunded. The booking is gone, so nothing here references it;
// `auditId` is the delete's admin_audit_log row. Append-only (a trigger
// refuses UPDATE and DELETE). Nothing shows it on screen; admin can download
// it as CSV from Start pilot clean.
export const deletedTestPayments = pgTable(
  'deleted_test_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    rootBookingId: uuid('root_booking_id').notNull(),
    bookingReference: varchar('booking_reference', { length: 8 }).notNull(),
    bookingIds: uuid('booking_ids').array().notNull(),
    // 'payout' (0071): a garage payout's line on a booking the owner deleted;
    // the payout stays on record, or goes with its garage (Delete forever).
    kind: text('kind').$type<'booking' | 'final_bill' | 'extra_work' | 'payout'>().notNull(),
    chargeId: uuid('charge_id'),
    razorpayPaymentId: varchar('razorpay_payment_id', { length: 255 }),
    razorpayOrderId: varchar('razorpay_order_id', { length: 255 }),
    gatewayMode: text('gateway_mode').$type<'live' | 'test' | 'fake'>(),
    amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
    refundedAmount: decimal('refunded_amount', { precision: 10, scale: 2 }).notNull(),
    refunds: jsonb('refunds')
      .$type<
        Array<{
          refundRef: string | null
          amount: string
          source: string
          gatewayStatus: string | null
          recordedBy: string
          recordedAt: string
        }>
      >()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    receiptNumber: varchar('receipt_number', { length: 20 }),
    vendorId: uuid('vendor_id'),
    garageName: varchar('garage_name', { length: 255 }),
    customerId: uuid('customer_id'),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    bookedAt: timestamp('booked_at', { withTimezone: true }).notNull(),
    reason: varchar('reason', { length: 300 }).notNull(),
    deletedByName: varchar('deleted_by_name', { length: 100 }).notNull(),
    deletedBySub: varchar('deleted_by_sub', { length: 100 }).notNull(),
    auditId: uuid('audit_id')
      .notNull()
      .references(() => adminAuditLog.id, { onDelete: 'restrict' }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }).defaultNow().notNull(),
    // The owner's delete (0071): where the money stands (every row before it
    // is 'refunded'), a line for the record, the Detlio credit that went back
    // to the customer, and the payout a 'paid_out' line was on (no FK).
    state: text('state')
      .$type<'refunded' | 'not_refunded' | 'refund_pending' | 'credit_returned' | 'paid_out'>()
      .default('refunded')
      .notNull(),
    note: varchar('note', { length: 300 }),
    creditReturned: decimal('credit_returned', { precision: 10, scale: 2 }).default('0').notNull(),
    vendorPayoutId: uuid('vendor_payout_id'),
  },
  (table) => [
    index('deleted_test_payments_deleted_at_idx').on(table.deletedAt),
    index('deleted_test_payments_payment_idx')
      .on(table.razorpayPaymentId)
      .where(sql`${table.razorpayPaymentId} is not null`),
    check('deleted_test_payments_kind_check', sql`${table.kind} in ('booking', 'final_bill', 'extra_work', 'payout')`),
    check(
      'deleted_test_payments_state_check',
      sql`${table.state} in ('refunded', 'not_refunded', 'refund_pending', 'credit_returned', 'paid_out')`
    ),
    check(
      'deleted_test_payments_payout_check',
      sql`(${table.kind} = 'payout') = (${table.state} = 'paid_out') and (${table.kind} <> 'payout' or ${table.vendorPayoutId} is not null)`
    ),
    check(
      'deleted_test_payments_gateway_mode_check',
      sql`${table.gatewayMode} is null or ${table.gatewayMode} in ('live', 'test', 'fake')`
    ),
    check(
      'deleted_test_payments_amount_check',
      sql`${table.refundedAmount} >= 0 and ${table.creditReturned} >= 0 and case when ${table.kind} = 'payout' then ${table.amount} <> 0 else ${table.amount} >= 0 and (${table.amount} > 0 or ${table.creditReturned} > 0) and (${table.state} <> 'refunded' or ${table.refundedAmount} >= ${table.amount}) end`
    ),
    check('deleted_test_payments_reason_check', sql`char_length(btrim(${table.reason})) >= 3`),
    check('deleted_test_payments_refunds_check', sql`jsonb_typeof(${table.refunds}) = 'array'`),
  ]
)

// The same lines as booking_items, held against an unpaid intent. Copied
// verbatim into booking_items by `consumeIntent`, so what the customer saw in
// the Razorpay sheet is what the booking ends up recording.
export const bookingIntentItems = pgTable(
  'booking_intent_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    intentId: uuid('intent_id')
      .notNull()
      .references(() => bookingIntents.id, { onDelete: 'cascade' }),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 255 }).notNull(),
    amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
    durationMins: integer('duration_mins').notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    isAddon: boolean('is_addon').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('booking_intent_items_intent_id_idx').on(table.intentId),
    uniqueIndex('booking_intent_items_intent_service_key').on(
      table.intentId,
      table.serviceId
    ),
  ]
)

export const reviews = pgTable(
  'reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .unique()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    rating: integer('rating').notNull(),
    comment: text('comment'),
    // 0065 (lib/ratings.ts): tags from a fixed list, good ones for 4-5 stars
    // and problems for 1-3 (CHECK).
    tags: text('tags').array().$type<ReviewTag[]>().default(sql`'{}'::text[]`).notNull(),
    // The garage's one public reply, editable for 24 hours from `repliedAt`.
    reply: varchar('reply', { length: 1000 }),
    repliedAt: timestamp('replied_at', { withTimezone: true }),
    replyUpdatedAt: timestamp('reply_updated_at', { withTimezone: true }),
    repliedBy: uuid('replied_by').references(() => users.id, { onDelete: 'set null' }),
    // Admin hid it (abusive, fake, the wrong garage): out of every score and
    // list, kept in the record. All three or none (CHECK); Show again clears
    // them and both moves are in admin_audit_log.
    hiddenAt: timestamp('hidden_at', { withTimezone: true }),
    hiddenBy: varchar('hidden_by', { length: 100 }),
    hiddenReason: varchar('hidden_reason', { length: 300 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('reviews_vendor_id_idx').on(table.vendorId),
    index('reviews_user_id_idx').on(table.userId),
    check(
      'reviews_tags_check',
      sql`cardinality(${table.tags}) <= 8 and ((${table.rating} >= 4 and ${table.tags} <@ array['on_time', 'spotless_finish', 'friendly', 'good_value']::text[]) or (${table.rating} <= 3 and ${table.tags} <@ array['missed_spots', 'late', 'damp_interior', 'rude']::text[]))`
    ),
    check(
      'reviews_reply_check',
      sql`(${table.reply} is null) = (${table.repliedAt} is null) and (${table.reply} is null or char_length(btrim(${table.reply})) >= 1) and (${table.replyUpdatedAt} is null or ${table.repliedAt} is not null)`
    ),
    check(
      'reviews_hidden_check',
      sql`(${table.hiddenAt} is null and ${table.hiddenBy} is null and ${table.hiddenReason} is null) or (${table.hiddenAt} is not null and ${table.hiddenBy} is not null and ${table.hiddenReason} is not null)`
    ),
  ]
)

// A review reported to the team (0065) by a customer (any signed-in account)
// or by the garage it is about, with a reason. Admin reads them on the
// garage's Reviews section; the team is told on Telegram. One per person and
// review, and one per garage and review.
export const reviewReports = pgTable(
  'review_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reviewId: uuid('review_id')
      .notNull()
      .references(() => reviews.id, { onDelete: 'cascade' }),
    reporter: text('reporter').$type<'customer' | 'garage'>().notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    // The garage that reported it, for a garage's report.
    vendorId: uuid('vendor_id').references(() => vendors.id, { onDelete: 'cascade' }),
    reason: varchar('reason', { length: 500 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('review_reports_review_id_idx').on(table.reviewId),
    uniqueIndex('review_reports_user_key')
      .on(table.reviewId, table.userId)
      .where(sql`${table.reporter} = 'customer' and ${table.userId} is not null`),
    uniqueIndex('review_reports_garage_key')
      .on(table.reviewId, table.vendorId)
      .where(sql`${table.reporter} = 'garage'`),
    check(
      'review_reports_reporter_check',
      sql`${table.reporter} in ('customer', 'garage') and ((${table.reporter} = 'garage') = (${table.vendorId} is not null))`
    ),
    check('review_reports_reason_check', sql`char_length(btrim(${table.reason})) between 3 and 500`),
  ]
)

// A short message from the Detlio team on the customer's Home and Updates:
// "Slot may move: rain". To every customer ('all'), or to customers with an
// upcoming booking between `bookingFrom` and `bookingTo` (optionally at one
// garage). Live while `isActive` and now is in [startsAt, endsAt). Never
// deleted: "End now" sets `endsAt` on a live one and clears `isActive` on a
// scheduled one (lib/notices.ts). Not the legal change-notice channel.
//
// `createdBy` is a name, like booking_notes.author: the break-glass admin
// login has no users row. The CHECKs are in 0031_home_hub.sql.
export const notices = pgTable(
  'notices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: varchar('title', { length: 60 }).notNull(),
    body: varchar('body', { length: 200 }).notNull(),
    linkUrl: varchar('link_url', { length: 2048 }),
    linkLabel: varchar('link_label', { length: 30 }),
    audience: noticeAudienceEnum('audience').default('all').notNull(),
    vendorId: uuid('vendor_id').references(() => vendors.id, {
      onDelete: 'cascade',
    }),
    bookingFrom: timestamp('booking_from', { withTimezone: true }),
    bookingTo: timestamp('booking_to', { withTimezone: true }),
    startsAt: timestamp('starts_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: varchar('created_by', { length: 100 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('notices_live_idx')
      .on(table.startsAt, table.endsAt)
      .where(sql`${table.isActive}`),
    check('notices_window_check', sql`${table.endsAt} > ${table.startsAt}`),
    check(
      'notices_audience_check',
      sql`(${table.audience} = 'all' and ${table.bookingFrom} is null and ${table.bookingTo} is null and ${table.vendorId} is null) or (${table.audience} = 'with_booking_between' and ${table.bookingFrom} is not null and ${table.bookingTo} is not null and ${table.bookingTo} > ${table.bookingFrom})`
    ),
    check(
      'notices_link_pair_check',
      sql`(${table.linkUrl} is null) = (${table.linkLabel} is null)`
    ),
    check(
      'notices_link_url_check',
      sql`${table.linkUrl} is null or (${table.linkUrl} ~ '^(https://[^/]|/([^/]|$))' and strpos(${table.linkUrl}, chr(92)) = 0 and ${table.linkUrl} !~ '[[:space:]]')`
    ),
  ]
)

// A customer's × on a notice, kept on the server so it holds on every device.
export const noticeDismissals = pgTable(
  'notice_dismissals',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    noticeId: uuid('notice_id')
      .notNull()
      .references(() => notices.id, { onDelete: 'cascade' }),
    dismissedAt: timestamp('dismissed_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({
      name: 'notice_dismissals_pkey',
      columns: [table.userId, table.noticeId],
    }),
  ]
)

// A customer's × on an offer: hidden from their Home for good. The code itself
// still works at checkout.
export const offerDismissals = pgTable(
  'offer_dismissals',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    discountId: uuid('discount_id')
      .notNull()
      .references(() => discounts.id, { onDelete: 'cascade' }),
    dismissedAt: timestamp('dismissed_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({
      name: 'offer_dismissals_pkey',
      columns: [table.userId, table.discountId],
    }),
  ]
)

/**
 * The complaint's number (C-000123 as printed). A sequence, so customers
 * complaining at the same moment never wait on each other; a rolled-back
 * insert leaves a gap, which a complaint number can live with (a receipt
 * number cannot: see receiptCounters). Owned by complaints.number.
 */
export const complaintNumberSeq = pgSequence('complaint_number_seq', {
  startWith: 1,
  maxValue: 2147483647,
})

// A customer's complaint, with its number and the response clock: acknowledge
// within 24 hours, resolve within 7 days of `createdAt` (lib/complaints.ts).
// Raised from a booking's Help sheet (booking and garage attached, always the
// customer's own booking) or from the Contact page (neither).
//
// Nothing it points at can take it with it: the account, the booking and the
// garage each set their column to null when deleted, and the snapshot
// columns (name, phone, booking reference, garage name) keep what it was
// about. `resolutionNote` is what the customer reads; `adminNote` is the
// team's and never leaves admin. The CHECKs are in 0035_complaints.sql.
export const complaints = pgTable(
  'complaints',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: integer('number')
      .notNull()
      .default(sql`nextval('complaint_number_seq')`),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    customerName: varchar('customer_name', { length: 255 }).notNull(),
    customerPhone: varchar('customer_phone', { length: 20 }).notNull(),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    bookingRef: varchar('booking_ref', { length: 8 }),
    vendorId: uuid('vendor_id').references(() => vendors.id, { onDelete: 'set null' }),
    garageName: varchar('garage_name', { length: 255 }),
    category: text('category').$type<ComplaintCategory>().notNull(),
    message: varchar('message', { length: 1000 }).notNull(),
    status: text('status')
      .$type<ComplaintStatus>()
      .default('open')
      .notNull(),
    resolutionNote: varchar('resolution_note', { length: 1000 }),
    adminNote: varchar('admin_note', { length: 2000 }),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
    acknowledgedBy: varchar('acknowledged_by', { length: 100 }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolvedBy: varchar('resolved_by', { length: 100 }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedBy: varchar('closed_by', { length: 100 }),
    // Where it came from (0039): 'app' when the customer raised it, else how
    // the team heard it (phone, WhatsApp, email, in person, other).
    source: text('source').$type<ComplaintSource>().default('app').notNull(),
    // When Detlio received it: the clock starts here. The moment it was made
    // for an app complaint; up to 7 days back for one the team logs.
    receivedAt: timestamp('received_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    // The name the team member typed when logging it; null for 'app'.
    loggedBy: varchar('logged_by', { length: 100 }),
    // "Logged in error" (0065): a complaint the team logged by mistake. It
    // stays in the record and leaves every count (tiers, the admin list's
    // open and overdue, the customer's list). Team-logged only (CHECK); undo
    // clears all three.
    errorMarkedAt: timestamp('error_marked_at', { withTimezone: true }),
    errorMarkedBy: varchar('error_marked_by', { length: 100 }),
    errorReason: varchar('error_reason', { length: 300 }),
    // The customer withdrew it before anyone answered (0066): closed like a
    // close, and left out of every count. CHECK: only on a closed one.
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique('complaints_number_unique').on(table.number),
    check(
      'complaints_withdrawn_check',
      sql`${table.withdrawnAt} is null or (${table.status} = 'closed' and ${table.closedAt} is not null)`
    ),
    index('complaints_status_created_at_idx').on(table.status, table.createdAt),
    index('complaints_status_received_at_idx').on(table.status, table.receivedAt),
    index('complaints_created_at_idx').on(table.createdAt),
    index('complaints_user_id_created_at_idx').on(table.userId, table.createdAt),
    index('complaints_booking_id_idx')
      .on(table.bookingId)
      .where(sql`${table.bookingId} is not null`),
    index('complaints_vendor_id_idx')
      .on(table.vendorId)
      .where(sql`${table.vendorId} is not null`),
    check('complaints_number_check', sql`${table.number} > 0`),
    check(
      'complaints_category_check',
      sql`${table.category} in ('payment_or_refund', 'service_quality', 'garage_no_show', 'damage', 'app_problem', 'other')`
    ),
    check(
      'complaints_status_check',
      sql`${table.status} in ('open', 'acknowledged', 'resolved', 'closed')`
    ),
    check('complaints_message_check', sql`char_length(btrim(${table.message})) > 0`),
    check(
      'complaints_acknowledged_check',
      sql`(${table.status} = 'open') = (${table.acknowledgedAt} is null)`
    ),
    check(
      'complaints_resolved_check',
      sql`${table.status} <> 'resolved' or (${table.resolvedAt} is not null and ${table.resolutionNote} is not null and char_length(btrim(${table.resolutionNote})) > 0)`
    ),
    check(
      'complaints_resolved_at_check',
      sql`${table.resolvedAt} is null or ${table.status} in ('resolved', 'closed')`
    ),
    check(
      'complaints_closed_check',
      sql`(${table.status} = 'closed') = (${table.closedAt} is not null)`
    ),
    check(
      'complaints_source_check',
      sql`${table.source} in ('app', 'phone', 'whatsapp', 'email', 'in_person', 'other')`
    ),
    check(
      'complaints_logged_by_check',
      sql`(${table.source} = 'app') = (${table.loggedBy} is null) and (${table.loggedBy} is null or char_length(btrim(${table.loggedBy})) > 0)`
    ),
    check('complaints_received_at_check', sql`${table.receivedAt} <= ${table.createdAt}`),
    check(
      'complaints_logged_in_error_check',
      sql`(${table.errorMarkedAt} is null and ${table.errorMarkedBy} is null and ${table.errorReason} is null) or (${table.errorMarkedAt} is not null and ${table.errorMarkedBy} is not null and ${table.errorReason} is not null and ${table.source} <> 'app')`
    ),
  ]
)

// The garages a customer saved with the heart (0039). Personal data: only
// the customer reads it (GET /users/me/favourites). Both keys cascade, so
// deleting the account or the garage takes the rows with it; the pilot reset
// never touches it (it is not test data).
export const userFavouriteVendors = pgTable(
  'user_favourite_vendors',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({
      name: 'user_favourite_vendors_pkey',
      columns: [table.userId, table.vendorId],
    }),
    index('user_favourite_vendors_vendor_id_idx').on(table.vendorId),
  ]
)

// A transfer Detlio made to a garage, by bank or UPI, recorded from admin's
// Payouts (0038). `coversFrom`–`coversUpTo` are the bookings it paid: every
// one that was payable when it was recorded. What it paid, booking by
// booking, is vendorPayoutItems. The CHECKs are in 0038_garage_payouts.sql.
export type PayoutMethod = 'bank' | 'upi' | 'other'

export const vendorPayouts = pgTable(
  'vendor_payouts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict' }),
    amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
    method: text('method').$type<PayoutMethod>().notNull(),
    reference: varchar('reference', { length: 80 }).notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true }).notNull(),
    coversFrom: timestamp('covers_from', { withTimezone: true }).notNull(),
    coversUpTo: timestamp('covers_up_to', { withTimezone: true }).notNull(),
    note: varchar('note', { length: 500 }),
    recordedBy: varchar('recorded_by', { length: 100 }).notNull(),
    recordedBySub: varchar('recorded_by_sub', { length: 100 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('vendor_payouts_vendor_id_reference_key').on(table.vendorId, table.reference),
    index('vendor_payouts_vendor_id_paid_at_idx').on(table.vendorId, table.paidAt),
    check('vendor_payouts_amount_check', sql`${table.amount} > 0`),
    check('vendor_payouts_method_check', sql`${table.method} in ('bank', 'upi', 'other')`),
  ]
)

// What one payout paid on one booking (a reschedule chain, keyed by its
// first booking), with the figures it was paid on, so a statement never
// changes after the money has gone. A booking's balance is what it earns now
// less the `amount`s already paid on it (lib/payouts.ts): never paid twice,
// and a refund after a payout comes off the next one. RESTRICT on the
// booking: the reset and Delete forever remove an item only with its payout.
export type PayoutItemKind = 'job' | 'customer_no_show' | 'none'

/**
 * Which fee Detlio takes on a booking (0087): its commission, or the online
 * payment fee on a garage's own customer who paid through its pay link.
 */
export type BookingFeeKind = 'commission' | 'own_link'

export const vendorPayoutItems = pgTable(
  'vendor_payout_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    payoutId: uuid('payout_id')
      .notNull()
      .references(() => vendorPayouts.id, { onDelete: 'cascade' }),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    bookingRef: varchar('booking_ref', { length: 8 }).notNull(),
    kind: text('kind').$type<PayoutItemKind>().notNull(),
    payableFrom: timestamp('payable_from', { withTimezone: true }).notNull(),
    price: decimal('price', { precision: 10, scale: 2 }).notNull(),
    detlioPromo: decimal('detlio_promo', { precision: 10, scale: 2 }).notNull(),
    garagePromo: decimal('garage_promo', { precision: 10, scale: 2 }).notNull(),
    refunds: decimal('refunds', { precision: 10, scale: 2 }).notNull(),
    commission: decimal('commission', { precision: 10, scale: 2 }).notNull(),
    freePosition: smallint('free_position'),
    garageShare: decimal('garage_share', { precision: 10, scale: 2 }).notNull(),
    heldByGarage: decimal('held_by_garage', { precision: 10, scale: 2 }).notNull(),
    amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
    // Which fee `commission` holds (0087): Detlio's commission, or the online
    // payment fee on a garage's own customer's pay-link booking.
    feeKind: text('fee_kind').$type<BookingFeeKind>().default('commission').notNull(),
  },
  (table) => [
    unique('vendor_payout_items_payout_id_booking_id_key').on(table.payoutId, table.bookingId),
    check('vendor_payout_items_fee_kind_check', sql`${table.feeKind} in ('commission', 'own_link')`),
    index('vendor_payout_items_booking_id_idx').on(table.bookingId),
    check('vendor_payout_items_amount_check', sql`${table.amount} <> 0`),
    check('vendor_payout_items_kind_check', sql`${table.kind} in ('job', 'customer_no_show', 'none')`),
  ]
)

// Where a garage's money goes (0038): a bank account (number and IFSC
// together) and/or a UPI id. Admin-only: no garage or customer payload ever
// carries it, and lists show it masked (lib/payouts.ts maskAccount).
export const vendorPayoutAccounts = pgTable('vendor_payout_accounts', {
  vendorId: uuid('vendor_id')
    .primaryKey()
    .references(() => vendors.id, { onDelete: 'cascade' }),
  accountName: varchar('account_name', { length: 100 }),
  accountNumber: varchar('account_number', { length: 18 }),
  ifsc: varchar('ifsc', { length: 11 }),
  upiId: varchar('upi_id', { length: 100 }),
  updatedBy: varchar('updated_by', { length: 100 }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

// Garage documents (0043, lib/vendor-documents.ts, modules/vendor-documents):
// one row per garage per type, the current upload and where its review
// stands. Re-uploading replaces the row's files (the old objects are deleted
// from the private bucket after the commit; no history of ID or bank proof
// is kept), bumps `version` and puts it back to pending. A review must name
// the version the admin opened. The files are in vendor_document_files.
// Never on a public or customer payload; customers get one boolean,
// `documentsVerified`. The CHECKs are in 0043_garage_documents.sql.
export const vendorDocuments = pgTable(
  'vendor_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    type: text('type').$type<DocumentType>().notNull(),
    status: text('status').$type<DocumentStatus>().notNull().default('pending'),
    version: integer('version').notNull().default(1),
    // Trade licence only (CHECK).
    expiresOn: date('expires_on'),
    // 'garage', or the name the admin typed when uploading on its behalf.
    uploadedBy: varchar('uploaded_by', { length: 100 }).notNull(),
    // The session that uploaded it: a user id, or 'admin' for the shared login.
    uploadedBySub: varchar('uploaded_by_sub', { length: 100 }).notNull(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).defaultNow().notNull(),
    // The admin's typed name, as the Bin records it.
    reviewedBy: varchar('reviewed_by', { length: 100 }),
    reviewedBySub: varchar('reviewed_by_sub', { length: 100 }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    // Shown to the garage. Required exactly when rejected (CHECK).
    rejectionReason: varchar('rejection_reason', { length: 300 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('vendor_documents_vendor_id_type_key').on(table.vendorId, table.type),
    index('vendor_documents_pending_idx')
      .on(table.vendorId)
      .where(sql`${table.status} = 'pending'`),
    check(
      'vendor_documents_type_check',
      sql`${table.type} in ('shop_photo', 'owner_id', 'bank_proof', 'agreement', 'gst_certificate', 'trade_licence')`
    ),
    check('vendor_documents_status_check', sql`${table.status} in ('pending', 'approved', 'rejected')`),
  ]
)

// A document's files in the private bucket: its front, and a back when it
// has one. Cascades with its document; the objects are removed by the API
// after the commit, best effort.
export const vendorDocumentFiles = pgTable(
  'vendor_document_files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => vendorDocuments.id, { onDelete: 'cascade' }),
    side: text('side').$type<DocumentSide>().notNull(),
    storageKey: varchar('storage_key', { length: 512 }).notNull(),
    contentType: text('content_type').$type<DocumentContentType>().notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('vendor_document_files_document_id_side_key').on(table.documentId, table.side),
    uniqueIndex('vendor_document_files_storage_key_key').on(table.storageKey),
    check('vendor_document_files_side_check', sql`${table.side} in ('front', 'back')`),
  ]
)

// Detlio Certified (0048, lib/certification.ts, modules/certification).
// Each mystery visit or inspection Detlio made of a garage: the IST date of
// the visit, who checked, pass or fail, and notes (required on a fail, CHECK).
// The latest check of the last 6 months must be a pass to certify. Internal:
// customers never see a check, and the garage sees only whether and when it
// passed. Cascades with the garage. The CHECKs are in 0048_detlio_certified.sql.
export const vendorQualityChecks = pgTable(
  'vendor_quality_checks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    checkedOn: date('checked_on').notNull(),
    kind: text('kind').$type<QualityCheckKind>().notNull(),
    checkerName: varchar('checker_name', { length: 100 }).notNull(),
    result: text('result').$type<QualityCheckResult>().notNull(),
    notes: varchar('notes', { length: 1000 }),
    // The admin's typed name, as the Bin records it; the session in *_sub.
    recordedBy: varchar('recorded_by', { length: 100 }).notNull(),
    recordedBySub: varchar('recorded_by_sub', { length: 100 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('vendor_quality_checks_vendor_id_checked_on_idx').on(table.vendorId, table.checkedOn.desc()),
    check('vendor_quality_checks_kind_check', sql`${table.kind} in ('mystery_visit', 'inspection')`),
    check('vendor_quality_checks_result_check', sql`${table.result} in ('pass', 'fail')`),
  ]
)

// A garage's certification (0048): one row per garage evaluated or certified.
// Certified = `certified_at` set and `revoked_at` null (isCertified, SQL twin
// CERTIFIED_GARAGE in vendors.predicates.ts); Certify again clears the
// revocation. `eligible`/`eligibility`/`last_evaluated_at` are the last
// evaluation (nightly, or Certify), for the admin list; `ineligible_since`
// starts a certified garage's 14 days. History lives in admin_audit_log.
export const vendorCertifications = pgTable(
  'vendor_certifications',
  {
    vendorId: uuid('vendor_id')
      .primaryKey()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    certifiedAt: timestamp('certified_at', { withTimezone: true }),
    certifiedBy: varchar('certified_by', { length: 100 }),
    certifiedBySub: varchar('certified_by_sub', { length: 100 }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    // The admin's typed name, or AUTOMATIC_ACTOR for a lapse.
    revokedBy: varchar('revoked_by', { length: 100 }),
    revokedBySub: varchar('revoked_by_sub', { length: 100 }),
    revokedReason: varchar('revoked_reason', { length: 300 }),
    revokeKind: text('revoke_kind').$type<RevokeKind>(),
    eligible: boolean('eligible').default(false).notNull(),
    eligibility: jsonb('eligibility').$type<EligibilitySnapshot>(),
    lastEvaluatedAt: timestamp('last_evaluated_at', { withTimezone: true }),
    ineligibleSince: timestamp('ineligible_since', { withTimezone: true }),
    eligibleAlertedAt: timestamp('eligible_alerted_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('vendor_certifications_certified_idx')
      .on(table.vendorId)
      .where(sql`${table.certifiedAt} is not null and ${table.revokedAt} is null`),
    check('vendor_certifications_revoke_kind_check', sql`${table.revokeKind} is null or ${table.revokeKind} in ('revoked', 'lapsed')`),
  ]
)

// The Detlio garage agreement (0063, lib/agreements.ts, modules/agreements):
// each version admin published, a PDF in the public R2 bucket under
// `agreements/`. The highest `version` is the one garages are asked to
// accept. Never deleted: acceptances point at them (RESTRICT). CHECKs on the
// key, size and name are in 0063_trust_look.sql.
export const agreementVersions = pgTable(
  'agreement_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    version: integer('version').notNull(),
    fileKey: varchar('file_key', { length: 300 }).notNull(),
    fileUrl: varchar('file_url', { length: 600 }).notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256: varchar('sha256', { length: 64 }).notNull(),
    note: varchar('note', { length: 300 }),
    publishedAt: timestamp('published_at', { withTimezone: true }).defaultNow().notNull(),
    publishedBy: varchar('published_by', { length: 100 }).notNull(),
    publishedBySub: varchar('published_by_sub', { length: 100 }).notNull(),
  },
  (table) => [
    uniqueIndex('agreement_versions_version_key').on(table.version),
    uniqueIndex('agreement_versions_file_key_key').on(table.fileKey),
    check('agreement_versions_version_check', sql`${table.version} >= 1`),
  ]
)

// A garage's owner seat agreed to a version (0063): who (the user, and their
// name as it was), when, and a keyed hash of the IP address, never the
// address. One per garage and version. Kept while the garage row exists (a
// tombstone included); deleting the user only clears `userId`.
export const agreementAcceptances = pgTable(
  'agreement_acceptances',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    versionId: uuid('version_id')
      .notNull()
      .references(() => agreementVersions.id, { onDelete: 'restrict' }),
    version: integer('version').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    acceptedByName: varchar('accepted_by_name', { length: 120 }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }).defaultNow().notNull(),
    ipHash: varchar('ip_hash', { length: 64 }),
  },
  (table) => [
    uniqueIndex('agreement_acceptances_vendor_version_key').on(table.vendorId, table.versionId),
    index('agreement_acceptances_vendor_idx').on(table.vendorId, table.version),
    index('agreement_acceptances_version_idx').on(table.versionId),
  ]
)

// Whether customers see each tier's medal (0063, admin Settings → Tiers).
// One row per tier, seeded all on; a missing row reads as on
// (lib/tiers.ts DEFAULT_TIER_SWITCHES). Garages always see their own tier.
export const tierSwitches = pgTable(
  'tier_switches',
  {
    tier: text('tier').$type<Tier>().primaryKey(),
    shown: boolean('shown').default(true).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: varchar('updated_by', { length: 100 }),
  },
  (table) => [check('tier_switches_tier_check', sql`${table.tier} in ('bronze', 'silver', 'gold')`)]
)

// Silver (0063, lib/tiers.ts): given and taken by the nightly run. `silverAt`
// while the garage holds it; `silverShortSince` starts its 14 days when it
// falls short (CHECK: only while held); the last evaluation for admin.
// Bronze is never stored (worked out from agreement_acceptances); Gold is
// vendor_certifications.
export const vendorTierStandings = pgTable(
  'vendor_tier_standings',
  {
    vendorId: uuid('vendor_id')
      .primaryKey()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    silverAt: timestamp('silver_at', { withTimezone: true }),
    silverShortSince: timestamp('silver_short_since', { withTimezone: true }),
    silverLostAt: timestamp('silver_lost_at', { withTimezone: true }),
    silverEligible: boolean('silver_eligible').default(false).notNull(),
    evaluation: jsonb('evaluation').$type<TierSnapshot>(),
    lastEvaluatedAt: timestamp('last_evaluated_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('vendor_tier_standings_silver_idx')
      .on(table.vendorId)
      .where(sql`${table.silverAt} is not null`),
    check(
      'vendor_tier_standings_short_check',
      sql`${table.silverShortSince} is null or ${table.silverAt} is not null`
    ),
  ]
)

// Browser notifications (0044, lib/push.ts, modules/push): one row per
// browser that turned them on. `endpoint` is the push service's URL for that
// browser (FCM, Mozilla, Apple, Windows; checked against an allow-list before
// it is stored or sent to) and, with the two keys, what web-push needs to
// encrypt a message only that browser can read. A device identifier, never
// logged. `audience` says which app it came from: a customer's (detlio.com)
// or a garage seat's (vendor.detlio.com, with the garage it was turned on
// for, from resolveTenant). A garage subscription is only sent to while its
// user still holds an active seat there and the garage is not in the Bin;
// the user's or the garage's deletion removes it. Removed when the push
// service answers 404/410 (the browser dropped it) or the person turns it
// off. The CHECKs are in 0044_push_notifications.sql.
export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    endpoint: varchar('endpoint', { length: 1024 }).notNull(),
    p256dh: varchar('p256dh', { length: 200 }).notNull(),
    auth: varchar('auth', { length: 100 }).notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    audience: text('audience').$type<PushAudience>().notNull(),
    // Garage subscriptions only (CHECK): the garage the seat turned it on for.
    vendorId: uuid('vendor_id').references(() => vendors.id, { onDelete: 'cascade' }),
    // "Chrome on Android": shown on the Notifications screen, never the raw
    // user agent.
    deviceLabel: varchar('device_label', { length: 60 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
    // Failed sends in a row (not 404/410, which remove the row at once).
    failureCount: integer('failure_count').default(0).notNull(),
  },
  (table) => [
    uniqueIndex('push_subscriptions_endpoint_key').on(table.endpoint),
    index('push_subscriptions_user_id_idx').on(table.userId),
    index('push_subscriptions_vendor_id_idx')
      .on(table.vendorId)
      .where(sql`${table.vendorId} is not null`),
    check('push_subscriptions_audience_check', sql`${table.audience} in ('customer', 'garage')`),
    check(
      'push_subscriptions_vendor_check',
      sql`(${table.audience} = 'garage') = (${table.vendorId} is not null)`
    ),
  ]
)

// Phones that turned notifications on in the native apps (0067), beside
// push_subscriptions (browsers), which stays as it is. `token` is the Expo
// push token the app got from Expo (`ExponentPushToken[...]`, lib/expo-push.ts):
// a device identifier, never logged. Scoped exactly as subscriptions are:
// `audience` is the app it came from, and a garage's row names the garage the
// seat turned it on for (CHECK). Removed when the person turns it off, when
// Expo says the token is dead (DeviceNotRegistered), after repeated failed
// sends, and with the account. The CHECKs are in 0067_push_devices.sql.
export const pushDevices = pgTable(
  'push_devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    token: varchar('token', { length: 200 }).notNull(),
    platform: text('platform').$type<'ios' | 'android'>().notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    audience: text('audience').$type<PushAudience>().notNull(),
    vendorId: uuid('vendor_id').references(() => vendors.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
    // Failed sends in a row (not DeviceNotRegistered, which removes the row at once).
    failureCount: integer('failure_count').default(0).notNull(),
    // 0086: true when the app said, as it registered this token, that it has
    // the garage app's "New bookings" channel and ring sound
    // (lib/expo-push.ts). Null (an app from before it, or the customer app):
    // never sent there, because Android hides a notification for a channel
    // the app has not made. Set again on every registration.
    ringChannel: boolean('ring_channel'),
  },
  (table) => [
    uniqueIndex('push_devices_token_key').on(table.token),
    index('push_devices_user_id_idx').on(table.userId),
    index('push_devices_vendor_id_idx')
      .on(table.vendorId)
      .where(sql`${table.vendorId} is not null`),
    check('push_devices_platform_check', sql`${table.platform} in ('ios', 'android')`),
    check('push_devices_audience_check', sql`${table.audience} in ('customer', 'garage')`),
    check('push_devices_vendor_check', sql`(${table.audience} = 'garage') = (${table.vendorId} is not null)`),
    check('push_devices_failure_count_check', sql`${table.failureCount} >= 0`),
  ]
)

// The scheduled notifications already sent (0044): a customer's reminder
// the evening before and an hour before, a garage's "accept within 10 min".
// One row per booking per kind (unique), claimed before the send, so a cron
// run that overlaps another sends nothing twice. Cascades with the booking.
export const notificationSends = pgTable(
  'notification_sends',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<ScheduledPushKind>().notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('notification_sends_booking_id_kind_key').on(table.bookingId, table.kind),
    check(
      'notification_sends_kind_check',
      sql`${table.kind} in ('day_before', 'hour_before', 'respond_soon')`
    ),
  ]
)

// Coating and detailing follow-ups for a customer's car (0046,
// lib/service-reminders.ts): a maintenance wash 3 months and a coating check
// 12 months after a coating, another detailing 6 months after a detailing.
// Written when the job completes, one per job per kind (unique), dated from
// its IST completion date. `status` leaves 'open' exactly once (CHECK):
// dismissed by the customer, done when a booking answered it, or superseded
// by a newer job of the same kind. `snoozed_until` moves the due date in
// force; `notified_on` is the date the browser notification went for, the
// cron's claim (one per due date in force). Cascades with the customer, the
// car (a car with bookings is archived, never deleted, so its reminders
// stay and are not shown) and the job that scheduled it; the booking that
// answered one is only a link (SET NULL).
export const vehicleServiceReminders = pgTable(
  'vehicle_service_reminders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    vehicleId: uuid('vehicle_id')
      .notNull()
      .references(() => userVehicles.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<ServiceReminderKind>().notNull(),
    dueOn: date('due_on', { mode: 'string' }).notNull(),
    sourceBookingId: uuid('source_booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    status: text('status').$type<ServiceReminderStatus>().default('open').notNull(),
    snoozedUntil: date('snoozed_until', { mode: 'string' }),
    notifiedOn: date('notified_on', { mode: 'string' }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    doneBookingId: uuid('done_booking_id').references(() => bookings.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique('vehicle_service_reminders_source_kind_key').on(table.sourceBookingId, table.kind),
    // A car's open reminders: its page, Home and each completion.
    index('vehicle_service_reminders_open_vehicle_idx')
      .on(table.vehicleId)
      .where(sql`${table.status} = 'open'`),
    // The cron's due-date runs.
    index('vehicle_service_reminders_open_due_idx')
      .on(table.dueOn)
      .where(sql`${table.status} = 'open'`),
    index('vehicle_service_reminders_user_id_idx').on(table.userId),
    check(
      'vehicle_service_reminders_kind_check',
      sql`${table.kind} in ('maintenance_wash', 'coating_check', 'detailing_repeat')`
    ),
    check(
      'vehicle_service_reminders_status_check',
      sql`${table.status} in ('open', 'dismissed', 'done', 'superseded')`
    ),
    check(
      'vehicle_service_reminders_closed_check',
      sql`(${table.status} = 'open') = (${table.closedAt} is null)`
    ),
  ]
)

// "Notify me if a slot opens" (0047): a customer waiting for a time at one
// garage on one IST date, for a job of `duration_mins` of this booking type,
// in a part of the day (`time_window`). Re-checked with the slot list's own
// rule whenever that garage frees capacity on that date (lib/slot-alerts.ts);
// `notified_at` / `notified_slot_at` record the once it was told (the
// earliest matching time then), which Updates reads. Waiting = not notified
// and `expires_at` (the end of the date) still ahead. One waiting alert per
// customer, garage and date (partial unique index). Cascades with the
// customer and the garage. The CHECKs are in 0047_slot_alerts.sql.
export const slotAlerts = pgTable(
  'slot_alerts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    timeWindow: text('time_window').$type<SlotAlertWindow>().default('any').notNull(),
    bookingType: bookingTypeEnum('booking_type').notNull(),
    // The services' total, as the picker added them up when it was set.
    durationMins: integer('duration_mins').notNull(),
    // For the link only (checkout with the same services); no FK.
    serviceIds: uuid('service_ids').array().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    notifiedAt: timestamp('notified_at', { withTimezone: true }),
    notifiedSlotAt: timestamp('notified_slot_at', { withTimezone: true }),
    // When the cron's safety-net sweep last looked, so it goes round fairly.
    lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('slot_alerts_waiting_key')
      .on(table.userId, table.vendorId, table.date)
      .where(sql`${table.notifiedAt} is null`),
    index('slot_alerts_garage_day_idx')
      .on(table.vendorId, table.date)
      .where(sql`${table.notifiedAt} is null`),
    index('slot_alerts_user_id_idx').on(table.userId),
    index('slot_alerts_expires_at_idx').on(table.expiresAt),
    check(
      'slot_alerts_time_window_check',
      sql`${table.timeWindow} in ('any', 'morning', 'afternoon', 'evening')`
    ),
  ]
)

// ─── Gift a wash (0049) ──────────────────────────────────────────────────────
//
// A Detlio gift a customer bought for someone, and the Detlio credit it
// becomes once redeemed. Rules in lib/gift-credit.ts; behind GIFTS_ENABLED.
// The CHECKs are in 0049_gift_credit.sql.

// The gift purchases' reference, "G-000123": a SEQUENCE like complaints',
// so buyers never wait on each other; a rolled-back purchase leaves a gap.
// Not a receipt number: a gift is a prepaid voucher, not a service supplied
// (the open GST/receipt question is in apps/users/lib/legal/gifts.ts).
export const giftNumberSeq = pgSequence('gift_number_seq', {
  startWith: 1,
  increment: 1,
  minValue: 1,
  cache: 1,
})

// One row per gift bought. `pending` while its Razorpay order is open,
// `paid` once the money landed (it can then be redeemed until `expires_at`),
// `redeemed` once someone turned it into credit, or `cancelled` by the team
// (refunded by hand). Only the code's SHA-256 is kept (`code_hash`, null
// until the buyer first asks for the link); the code itself is shown once.
// The buyer and the redeemer are RESTRICT: a gift is a money record, so
// deleting the account (0066) waits while it holds credit or an unredeemed gift.
export const gifts = pgTable(
  'gifts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: integer('number')
      .default(sql`nextval('gift_number_seq')`)
      .notNull(),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
    recipientName: varchar('recipient_name', { length: 60 }).notNull(),
    message: varchar('message', { length: 200 }),
    design: text('design').$type<GiftDesign>().notNull(),
    status: text('status').$type<GiftStatus>().default('pending').notNull(),
    codeHash: varchar('code_hash', { length: 64 }),
    // How many links the buyer has made; each new one ends the last.
    linksIssued: integer('links_issued').default(0).notNull(),
    gatewayOrderId: varchar('gateway_order_id', { length: 255 }),
    gatewayPaymentId: varchar('gateway_payment_id', { length: 255 }),
    gatewayMode: gatewayModeColumn(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    redeemedBy: uuid('redeemed_by').references(() => users.id, { onDelete: 'restrict' }),
    redeemedAt: timestamp('redeemed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: varchar('cancelled_by', { length: 100 }),
    cancelReason: varchar('cancel_reason', { length: 300 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('gifts_number_key').on(table.number),
    uniqueIndex('gifts_code_hash_key').on(table.codeHash),
    uniqueIndex('gifts_gateway_order_id_key').on(table.gatewayOrderId),
    uniqueIndex('gifts_gateway_payment_id_key').on(table.gatewayPaymentId),
    index('gifts_buyer_id_created_at_idx').on(table.buyerId, table.createdAt),
    index('gifts_redeemed_by_idx').on(table.redeemedBy),
    index('gifts_status_idx').on(table.status),
    gatewayModeCheck('gifts_gateway_mode_check', table.gatewayMode),
    check('gifts_status_check', sql`${table.status} in ('pending', 'paid', 'redeemed', 'cancelled')`),
    check('gifts_design_check', sql`${table.design} in ('shine', 'midnight', 'fresh', 'pearl', 'birthday', 'diwali', 'thank_you')`),
    check('gifts_amount_check', sql`${table.amount} >= 300 and ${table.amount} <= 5000`),
  ]
)

// The Detlio credit ledger. A lot is a positive row with an expiry (a
// redeemed gift, credit given back from a cancelled booking, or a team
// adjustment); a draw is a negative row naming its lot (a booking paid with
// credit, one row per lot; a negative adjustment; an expiry writing off a
// lot's remainder). Append-only in practice: nothing updates or deletes a
// row. `booking_id` is the reschedule chain's first booking (SET NULL, so
// the ledger outlives anything); `user_id` is RESTRICT, like gifts.
export const giftCreditEntries = pgTable(
  'gift_credit_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    kind: text('kind').$type<CreditEntryKind>().notNull(),
    // Signed: positive for a lot, negative for a draw.
    amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
    lotId: uuid('lot_id'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    giftId: uuid('gift_id').references(() => gifts.id, { onDelete: 'restrict' }),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    // A team adjustment's reason and the name typed, as the Bin records it.
    reason: varchar('reason', { length: 300 }),
    actorName: varchar('actor_name', { length: 100 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('gift_credit_entries_user_id_idx').on(table.userId, table.createdAt),
    index('gift_credit_entries_lot_id_idx').on(table.lotId),
    index('gift_credit_entries_booking_id_idx').on(table.bookingId),
    // A gift becomes credit once; a booking's credit comes back once.
    uniqueIndex('gift_credit_entries_redeem_gift_key')
      .on(table.giftId)
      .where(sql`${table.kind} = 'redeem'`),
    uniqueIndex('gift_credit_entries_refund_booking_key')
      .on(table.bookingId)
      .where(sql`${table.kind} = 'refund'`),
    check(
      'gift_credit_entries_kind_check',
      sql`${table.kind} in ('redeem', 'debit', 'refund', 'expiry', 'adjustment', 'report_reward', 'referral_reward')`
    ),
  ]
)

// Wrong gift codes tried (0049), to rate limit guessing: per signed-in
// customer and per network address (hashed, never the address itself).
// Right codes are not recorded. The pending-digest cron clears rows older
// than a day.
export const giftCodeAttempts = pgTable(
  'gift_code_attempts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    ipKey: varchar('ip_key', { length: 32 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('gift_code_attempts_user_id_idx').on(table.userId, table.createdAt),
    index('gift_code_attempts_ip_key_idx').on(table.ipKey, table.createdAt),
  ]
)

// ─── Printed coupons (0056, lib/coupons.ts) ──────────────────────────────────

/**
 * A batch of printed coupons: a campaign, where it is given out (the
 * location tag every redemption is attributed to), unique codes or one
 * shared code, the reward and its conditions, the IST days it runs, and
 * void. The codes themselves are never stored (coupon_codes keeps a keyed
 * hash); `key_id` names the secret they were derived under, so a reprint
 * under another secret is refused rather than printing dead codes.
 */
export const couponBatches = pgTable(
  'coupon_batches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 80 }).notNull(),
    location: varchar('location', { length: 120 }).notNull(),
    kind: text('kind').$type<CouponKind>().notNull(),
    reward: text('reward').$type<CouponReward>().notNull(),
    amountOff: decimal('amount_off', { precision: 10, scale: 2 }),
    percentOff: decimal('percent_off', { precision: 5, scale: 2 }),
    maxDiscount: decimal('max_discount', { precision: 10, scale: 2 }),
    stamps: smallint('stamps'),
    minOrderAmount: decimal('min_order_amount', { precision: 10, scale: 2 }),
    vendorId: uuid('vendor_id').references(() => vendors.id, { onDelete: 'cascade' }),
    serviceCategory: serviceCategoryEnum('service_category'),
    newCustomersOnly: boolean('new_customers_only').default(false).notNull(),
    validFrom: timestamp('valid_from', { withTimezone: true }).notNull(),
    validUntil: timestamp('valid_until', { withTimezone: true }).notNull(),
    codeCount: integer('code_count').notNull(),
    maxRedemptions: integer('max_redemptions'),
    keyId: varchar('key_id', { length: 16 }).notNull(),
    createdByName: varchar('created_by_name', { length: 100 }).notNull(),
    createdBySub: varchar('created_by_sub', { length: 255 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    voidedBy: varchar('voided_by', { length: 100 }),
    voidReason: varchar('void_reason', { length: 300 }),
  },
  (table) => [
    index('coupon_batches_created_at_idx').on(table.createdAt),
    index('coupon_batches_vendor_id_idx').on(table.vendorId),
    check(
      'coupon_batches_kind_check',
      sql`(${table.kind} = 'unique' and ${table.codeCount} between 1 and 5000 and ${table.maxRedemptions} is null) or (${table.kind} = 'shared' and ${table.codeCount} = 1 and (${table.maxRedemptions} is null or ${table.maxRedemptions} between 1 and 100000))`
    ),
    check(
      'coupon_batches_reward_check',
      sql`(${table.reward} = 'amount' and ${table.amountOff} > 0 and ${table.percentOff} is null and ${table.maxDiscount} is null and ${table.stamps} is null) or (${table.reward} = 'percent' and ${table.amountOff} is null and ${table.percentOff} > 0 and ${table.percentOff} <= 90 and ${table.maxDiscount} > 0 and ${table.stamps} is null) or (${table.reward} = 'free_wash' and ${table.amountOff} > 0 and ${table.percentOff} is null and ${table.maxDiscount} is null and ${table.stamps} is null and ${table.serviceCategory} = 'car_wash') or (${table.reward} = 'stamps' and ${table.amountOff} is null and ${table.percentOff} is null and ${table.maxDiscount} is null and ${table.stamps} between 1 and 5 and ${table.minOrderAmount} is null and ${table.vendorId} is null and ${table.serviceCategory} is null)`
    ),
    check(
      'coupon_batches_amounts_check',
      sql`(${table.amountOff} is null or ${table.amountOff} <= 2000) and (${table.maxDiscount} is null or ${table.maxDiscount} <= 2000) and (${table.minOrderAmount} is null or (${table.minOrderAmount} > 0 and ${table.minOrderAmount} <= 10000))`
    ),
    check('coupon_batches_window_check', sql`${table.validUntil} > ${table.validFrom}`),
    check(
      'coupon_batches_name_check',
      sql`char_length(btrim(${table.name})) >= 3 and char_length(btrim(${table.location})) >= 3 and char_length(btrim(${table.createdByName})) >= 2`
    ),
    check(
      'coupon_batches_void_check',
      sql`(${table.voidedAt} is null) = (${table.voidedBy} is null) and (${table.voidedAt} is null) = (${table.voidReason} is null)`
    ),
  ]
)

/**
 * One printed code. Only its keyed hash (unique across batches) and last
 * four characters are kept; `seq` and `variant` re-derive it for a reprint.
 * Scans are the /c page opened; a unique code names who redeemed it.
 */
export const couponCodes = pgTable(
  'coupon_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => couponBatches.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    variant: smallint('variant').default(0).notNull(),
    codeHash: varchar('code_hash', { length: 64 }).notNull(),
    suffix: varchar('suffix', { length: 4 }).notNull(),
    scanCount: integer('scan_count').default(0).notNull(),
    firstScannedAt: timestamp('first_scanned_at', { withTimezone: true }),
    lastScannedAt: timestamp('last_scanned_at', { withTimezone: true }),
    redeemedAt: timestamp('redeemed_at', { withTimezone: true }),
    redeemedBy: uuid('redeemed_by').references(() => users.id, { onDelete: 'set null' }),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    voidedBy: varchar('voided_by', { length: 100 }),
    voidReason: varchar('void_reason', { length: 300 }),
  },
  (table) => [
    uniqueIndex('coupon_codes_code_hash_key').on(table.codeHash),
    uniqueIndex('coupon_codes_batch_seq_key').on(table.batchId, table.seq),
    check('coupon_codes_hash_check', sql`char_length(${table.codeHash}) = 64`),
    check('coupon_codes_seq_check', sql`${table.seq} >= 0 and ${table.variant} between 0 and 20`),
    check('coupon_codes_redeemed_check', sql`${table.redeemedBy} is null or ${table.redeemedAt} is not null`),
    check('coupon_codes_scans_check', sql`${table.scanCount} >= 0 and (${table.scanCount} = 0) = (${table.firstScannedAt} is null)`),
    check(
      'coupon_codes_void_check',
      sql`(${table.voidedAt} is null) = (${table.voidedBy} is null) and (${table.voidedAt} is null) = (${table.voidReason} is null)`
    ),
  ]
)

/**
 * A customer adding a code: once per customer per code, once ever for a
 * unique code. A voucher names its `discounts` row (source 'coupon'); bonus
 * stamps say how many. Cancelled when the team voids the code or batch
 * before the voucher was spent.
 */
export const couponRedemptions = pgTable(
  'coupon_redemptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => couponBatches.id, { onDelete: 'cascade' }),
    codeId: uuid('code_id')
      .notNull()
      .references(() => couponCodes.id, { onDelete: 'cascade' }),
    codeKind: text('code_kind').$type<CouponKind>().notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    kind: text('kind').$type<'voucher' | 'stamps'>().notNull(),
    discountId: uuid('discount_id').references(() => discounts.id, { onDelete: 'set null' }),
    stamps: smallint('stamps'),
    channel: text('channel').$type<RedeemChannel>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: varchar('cancelled_by', { length: 100 }),
    cancelReason: varchar('cancel_reason', { length: 300 }),
  },
  (table) => [
    uniqueIndex('coupon_redemptions_code_user_key').on(table.codeId, table.userId),
    uniqueIndex('coupon_redemptions_unique_code_key').on(table.codeId).where(sql`${table.codeKind} = 'unique'`),
    uniqueIndex('coupon_redemptions_discount_id_key').on(table.discountId),
    index('coupon_redemptions_batch_id_idx').on(table.batchId, table.createdAt),
    index('coupon_redemptions_user_id_idx').on(table.userId, table.createdAt),
    check('coupon_redemptions_code_kind_check', sql`${table.codeKind} in ('unique', 'shared')`),
    check(
      'coupon_redemptions_kind_check',
      sql`(${table.kind} = 'voucher' and ${table.stamps} is null) or (${table.kind} = 'stamps' and ${table.discountId} is null and ${table.stamps} between 1 and 5)`
    ),
    check('coupon_redemptions_channel_check', sql`${table.channel} in ('link', 'typed', 'camera')`),
    check(
      'coupon_redemptions_cancelled_check',
      sql`(${table.cancelledAt} is null) = (${table.cancelledBy} is null) and (${table.cancelledAt} is null) = (${table.cancelReason} is null)`
    ),
  ]
)

/** A wrong coupon code: per customer and per hashed network address, for the hourly limits. */
export const couponCodeAttempts = pgTable(
  'coupon_code_attempts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    ipKey: varchar('ip_key', { length: 32 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('coupon_code_attempts_user_id_idx').on(table.userId, table.createdAt),
    index('coupon_code_attempts_ip_key_idx').on(table.ipKey, table.createdAt),
    index('coupon_code_attempts_created_at_idx').on(table.createdAt),
  ]
)

// "Did the garage ask you to book directly?" (0052, lib/bypass-reports.ts):
// a customer's report that a garage tried to take them off Detlio. One per
// reschedule chain (`root_booking_id`). Customer, booking and garage are SET
// NULL with the reference and garage name kept, so an account deletion, the
// reset or Delete forever keep the report. Never shown to a garage. A
// confirmed one is a strike against its garage for 180 days, and may earn
// the customer ₹100 of Detlio credit, once per garage (`reward_status`; the
// ledger row is `reward_entry_id`).
export const bypassReports = pgTable(
  'bypass_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    rootBookingId: uuid('root_booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    // Null only on a Detlio flag about a garage rather than one booking (0077).
    bookingRef: varchar('booking_ref', { length: 8 }),
    vendorId: uuid('vendor_id').references(() => vendors.id, { onDelete: 'set null' }),
    garageName: varchar('garage_name', { length: 255 }).notNull(),
    kind: text('kind').$type<BypassKind>().notNull(),
    // Off-app payment flags (0077, lib/off-app-flags.ts): 'customer' for a
    // customer's report, 'detlio' for Detlio's own check ("Flagged by
    // Detlio"), which has a signal, its evidence (masked) and a key that
    // keeps one flag per piece of evidence; no reporter, chain or reward.
    source: text('source').$type<BypassSource>().default('customer').notNull(),
    signal: text('signal').$type<FlagSignal>(),
    evidence: jsonb('evidence').$type<FlagEvidence>(),
    evidenceKey: varchar('evidence_key', { length: 200 }),
    note: varchar('note', { length: 500 }),
    status: text('status').$type<BypassStatus>().default('new').notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    confirmedBy: varchar('confirmed_by', { length: 100 }),
    dismissedAt: timestamp('dismissed_at', { withTimezone: true }),
    dismissedBy: varchar('dismissed_by', { length: 100 }),
    dismissedReason: varchar('dismissed_reason', { length: 300 }),
    rewardStatus: text('reward_status').$type<RewardStatus>().default('none').notNull(),
    rewardEntryId: uuid('reward_entry_id').references(() => giftCreditEntries.id, { onDelete: 'restrict' }),
    rewardGrantedAt: timestamp('reward_granted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('bypass_reports_reward_entry_id_unique').on(table.rewardEntryId),
    uniqueIndex('bypass_reports_root_booking_key').on(table.rootBookingId),
    uniqueIndex('bypass_reports_reward_once_key')
      .on(table.userId, table.vendorId)
      .where(sql`${table.rewardStatus} in ('owed', 'granted')`),
    index('bypass_reports_status_created_at_idx').on(table.status, table.createdAt),
    index('bypass_reports_user_id_created_at_idx').on(table.userId, table.createdAt),
    index('bypass_reports_vendor_confirmed_idx')
      .on(table.vendorId, table.confirmedAt)
      .where(sql`${table.status} = 'confirmed'`),
    index('bypass_reports_reward_owed_idx')
      .on(table.confirmedAt)
      .where(sql`${table.rewardStatus} = 'owed'`),
    check(
      'bypass_reports_kind_check',
      sql`${table.kind} in ('book_directly', 'lower_price', 'pay_directly', 'gave_number', 'pickup_money', 'other')`
    ),
    check('bypass_reports_status_check', sql`${table.status} in ('new', 'confirmed', 'dismissed')`),
    check('bypass_reports_note_check', sql`${table.note} is null or char_length(btrim(${table.note})) > 0`),
    check(
      'bypass_reports_confirmed_check',
      sql`(${table.status} = 'confirmed') = (${table.confirmedAt} is not null and ${table.confirmedBy} is not null)`
    ),
    check(
      'bypass_reports_dismissed_check',
      sql`(${table.status} = 'dismissed') = (${table.dismissedAt} is not null and ${table.dismissedBy} is not null and ${table.dismissedReason} is not null)`
    ),
    check('bypass_reports_reward_status_check', sql`${table.rewardStatus} in ('none', 'owed', 'granted')`),
    uniqueIndex('bypass_reports_evidence_key').on(table.evidenceKey).where(sql`${table.evidenceKey} is not null`),
    index('bypass_reports_source_status_idx').on(table.source, table.status, table.createdAt),
    check('bypass_reports_source_check', sql`${table.source} in ('customer', 'detlio')`),
    check(
      'bypass_reports_flag_check',
      sql`(${table.source} = 'customer' and ${table.signal} is null and ${table.evidence} is null and ${table.evidenceKey} is null and ${table.bookingRef} is not null) or (${table.source} = 'detlio' and ${table.signal} in ('contact_in_note', 'regulars_went_quiet', 'cancelled_after_inspection') and ${table.evidence} is not null and ${table.evidenceKey} is not null and ${table.userId} is null and ${table.rootBookingId} is null and ${table.rewardStatus} = 'none')`
    ),
    check(
      'bypass_reports_reward_confirmed_check',
      sql`${table.rewardStatus} = 'none' or ${table.status} = 'confirmed'`
    ),
    check(
      'bypass_reports_reward_granted_check',
      sql`(${table.rewardStatus} = 'granted') = (${table.rewardEntryId} is not null and ${table.rewardGrantedAt} is not null)`
    ),
  ]
)

// ─── Detlio Rewards (0050) ───────────────────────────────────────────────────
//
// The Shine Card, scratch cards, streaks, levels and Invite a friend, behind
// REWARDS_ENABLED. Rules and every number in lib/rewards.ts (REWARDS_RULES).
// Everything cascades with the customer, and every row about a booking with
// that booking (the pilot reset, Delete forever).

/**
 * Each completed booking chain, judged once for a stamp: earned, or why not.
 * `revoked_at` when the chain was marked Test or money went back after it
 * earned (the stamp is taken back if still on the card). One stamp per car
 * per IST day (partial unique index).
 */
export const rewardBookings = pgTable(
  'reward_bookings',
  {
    rootBookingId: uuid('root_booking_id')
      .primaryKey()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    vehicleId: uuid('vehicle_id')
      .notNull()
      .references(() => userVehicles.id, { onDelete: 'cascade' }),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    completedAt: timestamp('completed_at', { withTimezone: true }).notNull(),
    istDay: date('ist_day').notNull(),
    eligibleAmount: decimal('eligible_amount', { precision: 10, scale: 2 }).notNull(),
    discountPercent: smallint('discount_percent').default(0).notNull(),
    earned: boolean('earned').notNull(),
    refusal: text('refusal').$type<StampRefusal>(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokeReason: text('revoke_reason').$type<'test' | 'refunded'>(),
    judgedAt: timestamp('judged_at', { withTimezone: true }).defaultNow().notNull(),
    // 0054: when the chain was counted for badges and challenges (claimed once).
    extrasAt: timestamp('extras_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('reward_bookings_car_day_key').on(table.vehicleId, table.istDay).where(sql`${table.earned}`),
    index('reward_bookings_user_id_idx').on(table.userId, table.completedAt),
    index('reward_bookings_earned_idx')
      .on(table.userId, table.completedAt)
      .where(sql`${table.earned} and ${table.revokedAt} is null`),
    index('reward_bookings_extras_idx')
      .on(table.judgedAt)
      .where(sql`${table.earned} and ${table.revokedAt} is null and ${table.extrasAt} is null`),
    check(
      'reward_bookings_refusal_check',
      // 'free_redo' added by 0051 (Detlio Guarantee).
      sql`${table.refusal} in ('not_completed', 'not_paid_online', 'refunded', 'test', 'under_minimum', 'same_day_car', 'free_redo')`
    ),
    check('reward_bookings_earned_check', sql`${table.earned} = (${table.refusal} is null)`),
    check(
      'reward_bookings_revoked_check',
      sql`(${table.revokedAt} is null) = (${table.revokeReason} is null) and (${table.revokedAt} is null or ${table.earned}) and (${table.revokeReason} is null or ${table.revokeReason} in ('test', 'refunded'))`
    ),
    check('reward_bookings_discount_percent_check', sql`${table.discountPercent} between 0 and 100`),
  ]
)

/**
 * A customer's reward voucher. It IS a promo code (`discount_id`, a
 * `discounts` row with source 'reward'): checkout, DISCOUNT_HELD, receipts,
 * commission and payouts treat it as a Detlio-funded promo. Spent, given
 * back and lapsed are read from that row's redemptions and `ends_at`.
 */
export const rewardVouchers = pgTable(
  'reward_vouchers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<VoucherKind>().notNull(),
    amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
    discountId: uuid('discount_id')
      .notNull()
      .references(() => discounts.id, { onDelete: 'restrict' }),
    // The level a Shine Card or perk voucher was issued at.
    level: text('level').$type<RewardLevel>(),
    // The booking that earned it, where one did (a full card's last stamp,
    // a scratch card's, an invite's first booking): admin's timeline.
    sourceBookingId: uuid('source_booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    issuedAt: timestamp('issued_at', { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    reason: varchar('reason', { length: 300 }),
    actorName: varchar('actor_name', { length: 100 }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: varchar('cancelled_by', { length: 100 }),
    cancelReason: varchar('cancel_reason', { length: 300 }),
  },
  (table) => [
    uniqueIndex('reward_vouchers_discount_id_key').on(table.discountId),
    index('reward_vouchers_user_id_idx').on(table.userId, table.issuedAt),
    index('reward_vouchers_issued_at_idx').on(table.issuedAt),
    index('reward_vouchers_expires_at_idx').on(table.expiresAt).where(sql`${table.cancelledAt} is null`),
    check(
      'reward_vouchers_kind_check',
      sql`${table.kind} in ('shine', 'scratch', 'free_wash', 'referral', 'birthday', 'annual_detailing', 'adjustment', 'challenge', 'garage_row')`
    ),
    check(
      'reward_vouchers_level_check',
      sql`${table.level} is null or ${table.level} in ('member', 'silver', 'gold', 'platinum', 'diamond', 'icon')`
    ),
    check('reward_vouchers_amount_check', sql`${table.amount} > 0 and ${table.amount} <= 5000`),
    check('reward_vouchers_expiry_check', sql`${table.expiresAt} > ${table.issuedAt}`),
    check(
      'reward_vouchers_adjustment_check',
      sql`${table.kind} <> 'adjustment' or (${table.reason} is not null and ${table.actorName} is not null)`
    ),
    check(
      'reward_vouchers_cancelled_check',
      sql`(${table.cancelledAt} is null) = (${table.cancelledBy} is null) and (${table.cancelledAt} is null) = (${table.cancelReason} is null)`
    ),
  ]
)

/**
 * One scratch card per stamp-earning chain. The prize is drawn when the
 * card is made, never by the app; past the monthly cap a money prize is a
 * bonus stamp instead (`fell_back`). Scratching applies it.
 */
export const rewardScratchCards = pgTable(
  'reward_scratch_cards',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rootBookingId: uuid('root_booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    outcome: text('outcome').$type<ScratchOutcome>().notNull(),
    prizeAmount: decimal('prize_amount', { precision: 10, scale: 2 }),
    drawnOutcome: text('drawn_outcome').$type<ScratchOutcome>().notNull(),
    fellBack: boolean('fell_back').default(false).notNull(),
    // The level whose odds drew it.
    level: text('level').$type<RewardLevel>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    scratchedAt: timestamp('scratched_at', { withTimezone: true }),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    voucherId: uuid('voucher_id').references(() => rewardVouchers.id, { onDelete: 'set null' }),
  },
  (table) => [
    uniqueIndex('reward_scratch_cards_root_booking_key').on(table.rootBookingId),
    index('reward_scratch_cards_user_id_idx').on(table.userId, table.createdAt),
    index('reward_scratch_cards_created_at_idx').on(table.createdAt),
    check(
      'reward_scratch_cards_outcome_check',
      sql`${table.outcome} in ('small_off', 'medium_off', 'big_off', 'bonus_stamp', 'free_wash', 'garage_card') and ${table.drawnOutcome} in ('small_off', 'medium_off', 'big_off', 'bonus_stamp', 'free_wash', 'garage_card')`
    ),
    check('reward_scratch_cards_prize_check', sql`(${table.outcome} in ('bonus_stamp', 'garage_card')) = (${table.prizeAmount} is null)`),
    check(
      'reward_scratch_cards_fell_back_check',
      sql`not ${table.fellBack} or (${table.outcome} = 'bonus_stamp' and ${table.drawnOutcome} <> 'bonus_stamp')`
    ),
    check('reward_scratch_cards_voucher_check', sql`${table.voucherId} is null or ${table.scratchedAt} is not null`),
    check('reward_scratch_cards_level_check', sql`${table.level} in ('member', 'silver', 'gold', 'platinum', 'diamond', 'icon')`),
  ]
)

/**
 * The Shine Card's stamps. On the card while `voucher_id` and `voided_at`
 * are null and `expires_at` is ahead; five on the card become a voucher.
 */
export const rewardStamps = pgTable(
  'reward_stamps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    source: text('source').$type<StampSource>().notNull(),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'cascade' }),
    scratchCardId: uuid('scratch_card_id').references(() => rewardScratchCards.id, { onDelete: 'cascade' }),
    streakMonth: varchar('streak_month', { length: 7 }),
    earnedAt: timestamp('earned_at', { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    voucherId: uuid('voucher_id').references(() => rewardVouchers.id, { onDelete: 'set null' }),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    voidReason: varchar('void_reason', { length: 300 }),
    reason: varchar('reason', { length: 300 }),
    actorName: varchar('actor_name', { length: 100 }),
    // 0054: a badge's bonus stamps, and a challenge's prize or "double stamps".
    badgeAwardId: uuid('badge_award_id').references(() => rewardBadgeAwards.id, { onDelete: 'cascade' }),
    challengeId: uuid('challenge_id').references(() => rewardChallenges.id, { onDelete: 'cascade' }),
    // 0056: a printed coupon's bonus stamps.
    couponRedemptionId: uuid('coupon_redemption_id').references(() => couponRedemptions.id, { onDelete: 'cascade' }),
    // 0057: the Detlio Garage's bonus stamps (duplicates, or a row past the budget).
    garagePullId: uuid('garage_pull_id').references((): AnyPgColumn => garagePulls.id, { onDelete: 'cascade' }),
  },
  (table) => [
    uniqueIndex('reward_stamps_booking_key').on(table.bookingId).where(sql`${table.source} = 'booking'`),
    uniqueIndex('reward_stamps_scratch_card_key').on(table.scratchCardId).where(sql`${table.source} = 'scratch'`),
    uniqueIndex('reward_stamps_streak_key').on(table.userId, table.streakMonth).where(sql`${table.source} = 'streak'`),
    index('reward_stamps_user_id_idx').on(table.userId, table.earnedAt),
    index('reward_stamps_on_card_idx')
      .on(table.expiresAt)
      .where(sql`${table.voucherId} is null and ${table.voidedAt} is null`),
    index('reward_stamps_badge_award_idx').on(table.badgeAwardId).where(sql`${table.badgeAwardId} is not null`),
    index('reward_stamps_challenge_idx').on(table.challengeId).where(sql`${table.challengeId} is not null`),
    index('reward_stamps_coupon_redemption_idx').on(table.couponRedemptionId).where(sql`${table.source} = 'coupon'`),
    index('reward_stamps_garage_pull_idx').on(table.garagePullId).where(sql`${table.source} = 'garage'`),
    check(
      'reward_stamps_source_check',
      sql`${table.source} in ('booking', 'scratch', 'streak', 'adjustment', 'badge', 'challenge', 'coupon', 'garage')`
    ),
    check(
      'reward_stamps_source_fields_check',
      sql`(${table.source} = 'booking') = (${table.bookingId} is not null) and (${table.source} = 'scratch') = (${table.scratchCardId} is not null) and (${table.source} = 'streak') = (${table.streakMonth} is not null) and (${table.source} = 'badge') = (${table.badgeAwardId} is not null) and (${table.source} = 'challenge') = (${table.challengeId} is not null) and (${table.source} = 'coupon') = (${table.couponRedemptionId} is not null) and (${table.source} = 'garage') = (${table.garagePullId} is not null) and (${table.source} <> 'adjustment' or (${table.reason} is not null and ${table.actorName} is not null))`
    ),
    check(
      'reward_stamps_voided_check',
      sql`(${table.voidedAt} is null) = (${table.voidReason} is null) and (${table.voidedAt} is null or ${table.voucherId} is null)`
    ),
    check('reward_stamps_expiry_check', sql`${table.expiresAt} > ${table.earnedAt}`),
  ]
)

/** A customer no-show, once per chain: one level off for 12 months. */
export const rewardLevelDrops = pgTable(
  'reward_level_drops',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rootBookingId: uuid('root_booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    fromLevel: text('from_level').$type<RewardLevel>().notNull(),
    toLevel: text('to_level').$type<RewardLevel>().notNull(),
    droppedAt: timestamp('dropped_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('reward_level_drops_root_booking_key').on(table.rootBookingId),
    index('reward_level_drops_user_id_idx').on(table.userId, table.droppedAt),
    check(
      'reward_level_drops_levels_check',
      sql`${table.fromLevel} in ('member', 'silver', 'gold', 'platinum', 'diamond', 'icon') and ${table.toLevel} in ('member', 'silver', 'gold', 'platinum', 'diamond', 'icon')`
    ),
  ]
)

/** A level's birthday or annual detailing voucher: once per customer per IST calendar year each. */
export const rewardPerks = pgTable(
  'reward_perks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<PerkKind>().notNull(),
    year: smallint('year').notNull(),
    level: text('level').$type<RewardLevel>().notNull(),
    voucherId: uuid('voucher_id').references(() => rewardVouchers.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('reward_perks_user_kind_year_key').on(table.userId, table.kind, table.year),
    check('reward_perks_kind_check', sql`${table.kind} in ('birthday', 'annual_detailing')`),
    check('reward_perks_level_check', sql`${table.level} in ('member', 'silver', 'gold', 'platinum', 'diamond', 'icon')`),
    check('reward_perks_year_check', sql`${table.year} between 2026 and 2200`),
  ]
)

/** An invite page opened: the inviter and when, nothing about the visitor (the admin's funnel). */
export const rewardInviteOpens = pgTable(
  'reward_invite_opens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    referrerId: uuid('referrer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    openedAt: timestamp('opened_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('reward_invite_opens_opened_at_idx').on(table.openedAt)]
)

/**
 * Every number of the programme, versioned: each admin save is a new row
 * (the latest is in force) with the typed name; version 1 is the defaults
 * (DEFAULT_REWARDS_SETTINGS). Read through rewardsSettings.current(),
 * cached briefly. Changes apply going forward only.
 */
export const rewardSettings = pgTable(
  'reward_settings',
  {
    version: integer('version').primaryKey(),
    settings: jsonb('settings').$type<RewardsSettings>().notNull(),
    actorName: varchar('actor_name', { length: 100 }).notNull(),
    actorSub: varchar('actor_sub', { length: 255 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('reward_settings_version_check', sql`${table.version} >= 1`),
    check('reward_settings_object_check', sql`jsonb_typeof(${table.settings}) = 'object'`),
  ]
)

/** Each customer's invite code, made when they first ask for their link. */
export const rewardReferralCodes = pgTable(
  'reward_referral_codes',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 8 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('reward_referral_codes_code_key').on(table.code),
    check('reward_referral_codes_code_check', sql`${table.code} ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$'`),
  ]
)

/**
 * An invite a new customer took up. Settled once, when their first
 * stamp-earning booking completes: both rewarded, or refused (their car is
 * one of the inviter's). The phone is kept only as a keyed hash, so a number
 * is rewarded once even after the account is deleted (`referee_id` SET NULL).
 */
export const rewardReferrals = pgTable(
  'reward_referrals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    referrerId: uuid('referrer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    refereeId: uuid('referee_id').references(() => users.id, { onDelete: 'set null' }),
    refereePhoneHash: varchar('referee_phone_hash', { length: 64 }).notNull(),
    inviteOpenedAt: timestamp('invite_opened_at', { withTimezone: true }).notNull(),
    claimedAt: timestamp('claimed_at', { withTimezone: true }).defaultNow().notNull(),
    status: text('status').$type<'pending' | 'rewarded' | 'refused'>().default('pending').notNull(),
    refusal: text('refusal').$type<'same_car'>(),
    rootBookingId: uuid('root_booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    settledAt: timestamp('settled_at', { withTimezone: true }),
    referrerVoucherId: uuid('referrer_voucher_id').references(() => rewardVouchers.id, { onDelete: 'set null' }),
    refereeVoucherId: uuid('referee_voucher_id').references(() => rewardVouchers.id, { onDelete: 'set null' }),
  },
  (table) => [
    uniqueIndex('reward_referrals_referee_id_key').on(table.refereeId),
    uniqueIndex('reward_referrals_phone_hash_key').on(table.refereePhoneHash),
    index('reward_referrals_referrer_id_idx').on(table.referrerId, table.settledAt),
    check('reward_referrals_status_check', sql`${table.status} in ('pending', 'rewarded', 'refused')`),
    check(
      'reward_referrals_refusal_check',
      sql`(${table.status} = 'refused') = (${table.refusal} is not null) and (${table.refusal} is null or ${table.refusal} in ('same_car'))`
    ),
    check('reward_referrals_settled_check', sql`(${table.status} = 'pending') = (${table.settledAt} is null)`),
    check('reward_referrals_self_check', sql`${table.refereeId} is null or ${table.refereeId} <> ${table.referrerId}`),
  ]
)

/** A habit nudge sent: one per subject, at most one per customer per 3 days. Updates shows its words. */
export const rewardNudges = pgTable(
  'reward_nudges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<NudgeKind>().notNull(),
    subjectKey: varchar('subject_key', { length: 120 }).notNull(),
    title: varchar('title', { length: 120 }).notNull(),
    body: varchar('body', { length: 200 }).notNull(),
    linkUrl: varchar('link_url', { length: 200 }).notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('reward_nudges_subject_key').on(table.userId, table.kind, table.subjectKey),
    index('reward_nudges_user_id_idx').on(table.userId, table.sentAt),
    check(
      'reward_nudges_kind_check',
      sql`${table.kind} in ('expiring', 'one_away', 'wash_due', 'badge', 'challenge_start', 'challenge_one_left', 'challenge_won', 'wrapped', 'garage_card', 'garage_row', 'garage_series')`
    ),
    check('reward_nudges_link_check', sql`${table.linkUrl} ~ '^/[A-Za-z0-9/_?=&.-]*$'`),
  ]
)

/** The IST months whose rewards issued reached the cap: one ops alert each. */
export const rewardCapMonths = pgTable(
  'reward_cap_months',
  {
    month: varchar('month', { length: 7 }).primaryKey(),
    reachedAt: timestamp('reached_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [check('reward_cap_months_month_check', sql`${table.month} ~ '^[0-9]{4}-[0-9]{2}$'`)]
)

// ─── Detlio Rewards extras: achievements, challenges, Wrapped (0054) ─────────
//
// On top of Detlio Rewards, behind the same switches. Rules in
// lib/achievements.ts, lib/challenges.ts and lib/wrapped.ts; module
// modules/reward-extras. Everything about a customer cascades with them.

/**
 * A team challenge ("3 washes in Diwali week = double stamps"): a draft
 * until published, live over its IST dates (both included) unless ended
 * early. Never deleted. The reward's fields match its kind (CHECK); a ₹
 * prize always caps its winners.
 */
export const rewardChallenges = pgTable(
  'reward_challenges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: varchar('title', { length: 60 }).notNull(),
    description: varchar('description', { length: 200 }),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    goalCount: smallint('goal_count').notNull(),
    category: text('category').$type<ChallengeCategory>(),
    bookingType: text('booking_type').$type<ChallengeBookingType>(),
    rewardKind: text('reward_kind').$type<ChallengeRewardKind>().notNull(),
    rewardStamps: smallint('reward_stamps'),
    rewardAmount: decimal('reward_amount', { precision: 10, scale: 2 }),
    rewardMultiplier: smallint('reward_multiplier'),
    // 0057: Garage cards won (1–5).
    rewardCards: smallint('reward_cards'),
    audienceMinLevel: text('audience_min_level').$type<RewardLevel>(),
    maxWinners: integer('max_winners'),
    createdBy: varchar('created_by', { length: 100 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    publishedBy: varchar('published_by', { length: 100 }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    endedBy: varchar('ended_by', { length: 100 }),
  },
  (table) => [
    index('reward_challenges_window_idx').on(table.endDate, table.startDate).where(sql`${table.publishedAt} is not null`),
    check('reward_challenges_dates_check', sql`${table.endDate} >= ${table.startDate} and ${table.endDate} - ${table.startDate} < 92`),
    check('reward_challenges_goal_check', sql`${table.goalCount} between 1 and 20`),
    check(
      'reward_challenges_category_check',
      sql`${table.category} is null or ${table.category} in ('car_wash', 'detailing', 'coating', 'scratch_removal', 'general_service', 'repairs', 'dent_paint', 'others', 'package')`
    ),
    check('reward_challenges_booking_type_check', sql`${table.bookingType} is null or ${table.bookingType} in ('dropin', 'doorstep', 'pickup')`),
    check(
      'reward_challenges_reward_check',
      sql`${table.rewardKind} in ('stamps', 'voucher', 'multiplier', 'badge', 'garage_cards') and (${table.rewardKind} = 'stamps') = (${table.rewardStamps} is not null) and (${table.rewardKind} = 'voucher') = (${table.rewardAmount} is not null) and (${table.rewardKind} = 'multiplier') = (${table.rewardMultiplier} is not null) and (${table.rewardKind} = 'garage_cards') = (${table.rewardCards} is not null) and (${table.rewardCards} is null or ${table.rewardCards} between 1 and 5) and (${table.rewardStamps} is null or ${table.rewardStamps} between 1 and 10) and (${table.rewardAmount} is null or (${table.rewardAmount} > 0 and ${table.rewardAmount} <= 2000)) and (${table.rewardMultiplier} is null or ${table.rewardMultiplier} between 2 and 3) and (${table.rewardKind} <> 'voucher' or ${table.maxWinners} is not null)`
    ),
    check(
      'reward_challenges_audience_check',
      sql`${table.audienceMinLevel} is null or ${table.audienceMinLevel} in ('member', 'silver', 'gold', 'platinum', 'diamond', 'icon')`
    ),
    check('reward_challenges_max_winners_check', sql`${table.maxWinners} is null or ${table.maxWinners} between 1 and 100000`),
    check('reward_challenges_published_check', sql`(${table.publishedAt} is null) = (${table.publishedBy} is null)`),
    check(
      'reward_challenges_ended_check',
      sql`(${table.endedAt} is null) = (${table.endedBy} is null) and (${table.endedAt} is null or ${table.publishedAt} is not null)`
    ),
  ]
)

/**
 * A badge a customer earned: once each (partial unique indexes), a
 * challenge's own badge naming its challenge. `seen_at` once the app
 * showed its celebration.
 */
export const rewardBadgeAwards = pgTable(
  'reward_badge_awards',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    badgeKey: text('badge_key').$type<BadgeKey | 'challenge'>().notNull(),
    challengeId: uuid('challenge_id').references(() => rewardChallenges.id, { onDelete: 'cascade' }),
    rootBookingId: uuid('root_booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    bonusStamps: smallint('bonus_stamps').default(0).notNull(),
    earnedAt: timestamp('earned_at', { withTimezone: true }).defaultNow().notNull(),
    seenAt: timestamp('seen_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('reward_badge_awards_user_badge_key').on(table.userId, table.badgeKey).where(sql`${table.challengeId} is null`),
    uniqueIndex('reward_badge_awards_user_challenge_key').on(table.userId, table.challengeId).where(sql`${table.challengeId} is not null`),
    index('reward_badge_awards_earned_at_idx').on(table.earnedAt),
    check(
      'reward_badge_awards_key_check',
      sql`${table.badgeKey} in ('first_shine', 'washes_5', 'washes_25', 'washes_50', 'washes_100', 'streak_3', 'streak_6', 'streak_12', 'monsoon_shine', 'early_bird', 'night_owl', 'explorer', 'loyal_regular', 'pickup_pro', 'doorstep_devotee', 'reviewer', 'ambassador', 'detailing_devotee', 'coating_club', 'challenge', 'garage_legend')`
    ),
    check('reward_badge_awards_challenge_check', sql`(${table.badgeKey} = 'challenge') = (${table.challengeId} is not null)`),
    check('reward_badge_awards_bonus_check', sql`${table.bonusStamps} between 0 and 10`),
  ]
)

/** A booking counted toward a challenge, once; `extra_stamps` what "double stamps" gave it. */
export const rewardChallengeBookings = pgTable(
  'reward_challenge_bookings',
  {
    challengeId: uuid('challenge_id')
      .notNull()
      .references(() => rewardChallenges.id, { onDelete: 'cascade' }),
    rootBookingId: uuid('root_booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    countedAt: timestamp('counted_at', { withTimezone: true }).defaultNow().notNull(),
    extraStamps: smallint('extra_stamps').default(0).notNull(),
  },
  (table) => [
    primaryKey({ name: 'reward_challenge_bookings_pk', columns: [table.challengeId, table.rootBookingId] }),
    index('reward_challenge_bookings_user_idx').on(table.userId, table.challengeId),
    check('reward_challenge_bookings_extra_check', sql`${table.extraStamps} between 0 and 2`),
  ]
)

/** A challenge's winner, once each, with what was given. Counted under the challenge's lock against `max_winners`. */
export const rewardChallengeWinners = pgTable(
  'reward_challenge_winners',
  {
    challengeId: uuid('challenge_id')
      .notNull()
      .references(() => rewardChallenges.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    wonAt: timestamp('won_at', { withTimezone: true }).defaultNow().notNull(),
    rootBookingId: uuid('root_booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    voucherId: uuid('voucher_id').references(() => rewardVouchers.id, { onDelete: 'set null' }),
    bonusStamps: smallint('bonus_stamps').default(0).notNull(),
    badgeAwardId: uuid('badge_award_id').references(() => rewardBadgeAwards.id, { onDelete: 'set null' }),
  },
  (table) => [
    primaryKey({ name: 'reward_challenge_winners_pk', columns: [table.challengeId, table.userId] }),
    index('reward_challenge_winners_user_idx').on(table.userId),
    check('reward_challenge_winners_bonus_check', sql`${table.bonusStamps} between 0 and 200`),
  ]
)

/** The nightly badge pass's place: when each customer was last checked. */
export const rewardBadgeChecks = pgTable('reward_badge_checks', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  checkedAt: timestamp('checked_at', { withTimezone: true }).notNull(),
})

/** A customer-year's Wrapped: the stats (cached) and how often it was opened and shared. */
export const rewardWrapped = pgTable(
  'reward_wrapped',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    year: smallint('year').notNull(),
    stats: jsonb('stats').$type<WrappedStats>().notNull(),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull(),
    openedCount: integer('opened_count').default(0).notNull(),
    firstOpenedAt: timestamp('first_opened_at', { withTimezone: true }),
    sharedCount: integer('shared_count').default(0).notNull(),
  },
  (table) => [
    primaryKey({ name: 'reward_wrapped_pk', columns: [table.userId, table.year] }),
    index('reward_wrapped_year_idx').on(table.year),
    check('reward_wrapped_year_check', sql`${table.year} between 2026 and 2200`),
    check('reward_wrapped_stats_check', sql`jsonb_typeof(${table.stats}) = 'object'`),
    check('reward_wrapped_counts_check', sql`${table.openedCount} >= 0 and ${table.sharedCount} >= 0`),
  ]
)

// ─── The Detlio Garage (0057) ────────────────────────────────────────────────
//
// Supercar photo cards earned by booking, on top of Detlio Rewards and
// behind its switches plus the Garage's own. Rules in lib/garage.ts, module
// modules/garage. Everything about a customer cascades with them; a pull
// about a booking cascades with it.

/** A series of cards: draft, live (pulls draw from it) or ended. Never deleted. */
export const garageSeries = pgTable(
  'garage_series',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: smallint('number').notNull(),
    name: varchar('name', { length: 40 }).notNull(),
    status: text('status').$type<SeriesStatus>().default('draft').notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: varchar('updated_by', { length: 100 }),
  },
  (table) => [
    uniqueIndex('garage_series_number_key').on(table.number),
    check('garage_series_number_check', sql`${table.number} between 1 and 999`),
    check('garage_series_status_check', sql`${table.status} in ('draft', 'live', 'ended')`),
    check('garage_series_window_check', sql`${table.startsAt} is null or ${table.endsAt} is null or ${table.endsAt} > ${table.startsAt}`),
  ]
)

/**
 * A card of a series, numbered 1–40 (rows of five): an invented name, its
 * rarity, and its photo by id in the card photo pool (the licensed photos
 * the premium cards use; never a URL), with the photo's colour and setting
 * and a line. `upload` art (a public R2 URL under garage/series-<n>/) is for
 * a future series with its own pictures.
 */
export const garageCars = pgTable(
  'garage_cars',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    seriesId: uuid('series_id')
      .notNull()
      .references(() => garageSeries.id, { onDelete: 'restrict' }),
    number: smallint('number').notNull(),
    name: varchar('name', { length: 28 }).notNull(),
    rarity: text('rarity').$type<GarageRarity>().notNull(),
    photoId: varchar('photo_id', { length: 60 }).notNull(),
    colour: varchar('colour', { length: 24 }).notNull(),
    setting: varchar('setting', { length: 24 }).notNull(),
    lore: varchar('lore', { length: 110 }).notNull(),
    enabled: boolean('enabled').default(true).notNull(),
    artSource: text('art_source').$type<ArtSource>().default('photo').notNull(),
    artUrl: text('art_url'),
    artUpdatedAt: timestamp('art_updated_at', { withTimezone: true }),
    artUpdatedBy: varchar('art_updated_by', { length: 100 }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: varchar('updated_by', { length: 100 }),
  },
  (table) => [
    uniqueIndex('garage_cars_series_number_key').on(table.seriesId, table.number),
    check('garage_cars_number_check', sql`${table.number} between 1 and 40`),
    check('garage_cars_rarity_check', sql`${table.rarity} in ('common', 'rare', 'epic', 'legendary')`),
    check('garage_cars_photo_id_check', sql`${table.photoId} ~ '^[a-z0-9-]{2,60}$'`),
    check('garage_cars_art_source_check', sql`${table.artSource} in ('photo', 'upload')`),
    check('garage_cars_art_url_check', sql`(${table.artSource} = 'upload') = (${table.artUrl} is not null)`),
  ]
)

/** Every card a customer got: one per stamp-earning chain, one per scratch card. */
export const garagePulls = pgTable(
  'garage_pulls',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    seriesId: uuid('series_id')
      .notNull()
      .references(() => garageSeries.id, { onDelete: 'restrict' }),
    carId: uuid('car_id')
      .notNull()
      .references(() => garageCars.id, { onDelete: 'restrict' }),
    rarity: text('rarity').$type<GarageRarity>().notNull(),
    source: text('source').$type<PullSource>().notNull(),
    rootBookingId: uuid('root_booking_id').references(() => bookings.id, { onDelete: 'cascade' }),
    scratchCardId: uuid('scratch_card_id').references(() => rewardScratchCards.id, { onDelete: 'cascade' }),
    challengeId: uuid('challenge_id').references(() => rewardChallenges.id, { onDelete: 'cascade' }),
    badgeAwardId: uuid('badge_award_id').references(() => rewardBadgeAwards.id, { onDelete: 'cascade' }),
    actorName: varchar('actor_name', { length: 100 }),
    reason: varchar('reason', { length: 300 }),
    forced: text('forced').$type<PullForce>(),
    wasDuplicate: boolean('was_duplicate').default(false).notNull(),
    convertedAt: timestamp('converted_at', { withTimezone: true }),
    pulledAt: timestamp('pulled_at', { withTimezone: true }).defaultNow().notNull(),
    seenAt: timestamp('seen_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('garage_pulls_booking_key').on(table.rootBookingId).where(sql`${table.source} = 'booking'`),
    uniqueIndex('garage_pulls_scratch_card_key').on(table.scratchCardId).where(sql`${table.source} = 'scratch'`),
    index('garage_pulls_user_idx').on(table.userId, table.seriesId, table.pulledAt),
    index('garage_pulls_pulled_at_idx').on(table.pulledAt),
    index('garage_pulls_unseen_idx').on(table.userId).where(sql`${table.seenAt} is null`),
    index('garage_pulls_duplicates_idx').on(table.userId).where(sql`${table.wasDuplicate} and ${table.convertedAt} is null`),
    check('garage_pulls_rarity_check', sql`${table.rarity} in ('common', 'rare', 'epic', 'legendary')`),
    check('garage_pulls_source_check', sql`${table.source} in ('booking', 'scratch', 'challenge', 'badge', 'admin')`),
    check(
      'garage_pulls_source_fields_check',
      sql`(${table.source} <> 'booking' or ${table.rootBookingId} is not null) and (${table.source} = 'scratch') = (${table.scratchCardId} is not null) and (${table.source} = 'challenge') = (${table.challengeId} is not null) and (${table.source} = 'badge') = (${table.badgeAwardId} is not null) and (${table.source} = 'admin') = (${table.actorName} is not null) and (${table.source} <> 'admin' or ${table.reason} is not null)`
    ),
    check('garage_pulls_forced_check', sql`${table.forced} is null or ${table.forced} in ('pity_rare', 'pity_legendary')`),
    check('garage_pulls_converted_check', sql`${table.convertedAt} is null or ${table.wasDuplicate}`),
  ]
)

/** What a customer owns: a count per car (kept in step with pulls by a trigger when one is deleted). */
export const garageCollections = pgTable(
  'garage_collections',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    carId: uuid('car_id')
      .notNull()
      .references(() => garageCars.id, { onDelete: 'restrict' }),
    seriesId: uuid('series_id')
      .notNull()
      .references(() => garageSeries.id, { onDelete: 'restrict' }),
    count: integer('count').notNull(),
    firstPulledAt: timestamp('first_pulled_at', { withTimezone: true }).notNull(),
    lastPulledAt: timestamp('last_pulled_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ name: 'garage_collections_pk', columns: [table.userId, table.carId] }),
    index('garage_collections_series_idx').on(table.seriesId, table.userId),
    check('garage_collections_count_check', sql`${table.count} >= 1`),
  ]
)

/** A row of five finished: its voucher, or the bonus stamps past the budget. Once per customer. */
export const garageRowCompletions = pgTable(
  'garage_row_completions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    seriesId: uuid('series_id')
      .notNull()
      .references(() => garageSeries.id, { onDelete: 'restrict' }),
    row: smallint('row').notNull(),
    pullId: uuid('pull_id').references(() => garagePulls.id, { onDelete: 'set null' }),
    voucherId: uuid('voucher_id').references(() => rewardVouchers.id, { onDelete: 'set null' }),
    fallbackStamps: smallint('fallback_stamps').default(0).notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('garage_row_completions_key').on(table.userId, table.seriesId, table.row),
    index('garage_row_completions_completed_at_idx').on(table.completedAt),
    check('garage_row_completions_row_check', sql`${table.row} between 1 and 8`),
    check('garage_row_completions_fallback_check', sql`${table.fallbackStamps} between 0 and 5`),
  ]
)

/** A whole series collected: the Garage Legend badge, and the hook for any future prize. */
export const garageSeriesCompletions = pgTable(
  'garage_series_completions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    seriesId: uuid('series_id')
      .notNull()
      .references(() => garageSeries.id, { onDelete: 'restrict' }),
    pullId: uuid('pull_id').references(() => garagePulls.id, { onDelete: 'set null' }),
    badgeAwardId: uuid('badge_award_id').references(() => rewardBadgeAwards.id, { onDelete: 'set null' }),
    completedAt: timestamp('completed_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('garage_series_completions_key').on(table.userId, table.seriesId)]
)

// Cached geocoding responses, keyed "{provider}:{op}:{normalised-input}". Lives
// in Postgres rather than process memory because the API is serverless — an
// in-process cache would be cold on most requests and would multiply by
// instance count, which is the opposite of what a free-tier budget wants.
// TTL is applied on read against createdAt; see geo.repository.ts.
export const geoCache = pgTable(
  'geo_cache',
  {
    cacheKey: varchar('cache_key', { length: 512 }).primaryKey(),
    payload: jsonb('payload').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index('geo_cache_created_at_idx').on(table.createdAt)]
)

// First-party usage events for admin's Funnel (0040, lib/analytics.ts): an
// allow-listed name, an anonymous visit id kept in the browser tab's
// sessionStorage (null on the API's own booking_paid/booking_cancelled), the
// signed-in customer only when signed in, allow-listed props, the path
// without its query or ids, and a device class from the window's width.
// Kept 180 days. The CHECKs are in 0040_analytics_events.sql.
export const analyticsEvents = pgTable(
  'analytics_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    occurredAt: timestamp('occurred_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    name: text('name').$type<AnalyticsEventName>().notNull(),
    visitId: uuid('visit_id'),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    props: jsonb('props').$type<Record<string, string | number>>().default({}).notNull(),
    path: varchar('path', { length: 200 }),
    device: text('device').$type<DeviceClass>(),
    appVersion: varchar('app_version', { length: 32 }),
  },
  (table) => [
    index('analytics_events_name_occurred_at_idx').on(table.name, table.occurredAt),
    index('analytics_events_occurred_at_idx').on(table.occurredAt),
    index('analytics_events_user_id_idx')
      .on(table.userId)
      .where(sql`${table.userId} is not null`),
    // 0061: a visit's events (Behaviour, and attaching an account on sign-in).
    index('analytics_events_visit_id_idx')
      .on(table.visitId)
      .where(sql`${table.visitId} is not null`),
    check(
      'analytics_events_name_check',
      sql`${table.name} in ('app_open', 'home_view', 'garage_list_view', 'search', 'map_view', 'garage_view', 'service_add', 'checkout_start', 'slot_select', 'address_select', 'pay_click', 'booking_paid', 'booking_cancelled', 'review_submit', 'complaint_submit', 'help_view', 'favourite_add', 'favourite_remove', 'coupon_scan', 'coupon_redeem', 'landing_view', 'garage_card_seen', 'area_pick', 'mode_switch', 'service_sheet_open', 'booking_start', 'otp_sent', 'pay_success', 'pay_failed', 'request_sent', 'free_wash_claim', 'banner_view', 'banner_close')`
    ),
    check(
      'analytics_events_device_check',
      sql`${table.device} is null or ${table.device} in ('phone', 'tablet', 'desktop')`
    ),
    check(
      'analytics_events_props_check',
      sql`jsonb_typeof(${table.props}) = 'object' and ${table.props} - array['vendorId', 'mode', 'category', 'serviceCount', 'amountBucket', 'source', 'step', 'queryLength', 'cancelledBy', 'medium', 'campaign', 'referrer', 'channel', 'area', 'banner']::text[] = '{}'::jsonb`
    ),
    check(
      'analytics_events_visit_check',
      sql`(${table.name} in ('booking_paid', 'booking_cancelled')) = (${table.visitId} is null)`
    ),
  ]
)

// ─── Detlio Guarantee (0051) ─────────────────────────────────────────────────
//
// A customer's claim for a free redo of a completed job, with the photos of
// the problem they took in the app. Rules in lib/guarantee.ts; behind
// GUARANTEE_ENABLED. One claim per booking. The CHECKs are in
// 0051_detlio_guarantee.sql.
//
// The claim goes with its booking (CASCADE): the test-data reset and Delete
// forever take it, and its photos' objects, with the chain. The redo booking
// it points at is SET NULL, so a reset that takes only the redo leaves the
// claim to be picked up again (lib/guarantee.ts nextClaimMove).
export const guaranteeClaims = pgTable(
  'guarantee_claims',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    issues: text('issues').array().$type<GuaranteeIssue[]>().notNull(),
    otherText: varchar('other_text', { length: 300 }),
    status: text('status').$type<ClaimStatus>().notNull(),
    route: text('route').$type<ClaimRoute>().notNull(),
    routeReasons: text('route_reasons').array().$type<RouteReason[]>().notNull(),
    // The garage's answer (route 'garage'): by when, what, its note, who.
    garageRespondBy: timestamp('garage_respond_by', { withTimezone: true }),
    garageResponse: text('garage_response').$type<GarageResponse>(),
    garageNote: varchar('garage_note', { length: 500 }),
    garageRespondedAt: timestamp('garage_responded_at', { withTimezone: true }),
    garageRespondedBy: uuid('garage_responded_by').references(() => users.id, { onDelete: 'set null' }),
    // Detlio's 24-hour target once the claim is with Detlio.
    detlioDecideBy: timestamp('detlio_decide_by', { withTimezone: true }),
    // Detlio's decision: the typed name, like the Bin's, and the reason the
    // customer reads when it is not approved. `adminNote` never leaves admin.
    decision: text('decision').$type<ClaimDecision>(),
    decidedBy: varchar('decided_by', { length: 100 }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decisionReason: varchar('decision_reason', { length: 500 }),
    adminNote: varchar('admin_note', { length: 1000 }),
    // When it was approved (a redo or a refund, by anyone): the limit and
    // Detlio Certified's quality figure count from here.
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    redoBookBy: timestamp('redo_book_by', { withTimezone: true }),
    redoBookingId: uuid('redo_booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closeReason: text('close_reason').$type<CloseReason>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('guarantee_claims_booking_id_key').on(table.bookingId),
    index('guarantee_claims_user_id_created_at_idx').on(table.userId, table.createdAt),
    index('guarantee_claims_vendor_id_created_at_idx').on(table.vendorId, table.createdAt),
    index('guarantee_claims_status_idx').on(table.status),
    index('guarantee_claims_redo_booking_id_idx')
      .on(table.redoBookingId)
      .where(sql`${table.redoBookingId} is not null`),
  ]
)

// The customer's photos of the problem, taken in the app (0051). The key is
// under the job's own folder (vendors/<vendorId>/job-photos/<bookingId>/
// guarantee/), so the reset and Delete forever remove the objects with the
// job's photos.
export const guaranteeClaimPhotos = pgTable(
  'guarantee_claim_photos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    claimId: uuid('claim_id')
      .notNull()
      .references(() => guaranteeClaims.id, { onDelete: 'cascade' }),
    storageKey: text('storage_key').notNull(),
    url: text('url').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('guarantee_claim_photos_storage_key_key').on(table.storageKey),
    index('guarantee_claim_photos_claim_id_idx').on(table.claimId),
  ]
)

// ─── Detlio Service History certificate (0053) ───────────────────────────────

// A customer's share links for a car's Service History certificate
// (lib/service-history-certificate.ts, modules/certificates). The public page
// /verify/<token> finds a link by `token_hash` (SHA-256 of the token; the
// token itself is never stored). A link works while `revoked_at` is null and
// `expires_at` (optional) is ahead; a car has at most one link not revoked
// (partial unique index), and making a new one revokes the old in the same
// transaction. `view_count` / `last_viewed_at` count successful public
// lookups. Cascades with the car and the customer.
export const vehicleCertificateLinks = pgTable(
  'vehicle_certificate_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    vehicleId: uuid('vehicle_id')
      .notNull()
      .references(() => userVehicles.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    includePhotos: boolean('include_photos').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastViewedAt: timestamp('last_viewed_at', { withTimezone: true }),
    viewCount: integer('view_count').default(0).notNull(),
  },
  (table) => [
    uniqueIndex('vehicle_certificate_links_token_hash_idx').on(table.tokenHash),
    uniqueIndex('vehicle_certificate_links_one_live_idx')
      .on(table.vehicleId)
      .where(sql`${table.revokedAt} is null`),
    index('vehicle_certificate_links_user_id_idx').on(table.userId),
    check('vehicle_certificate_links_token_hash_check', sql`char_length(${table.tokenHash}) = 64`),
    check('vehicle_certificate_links_view_count_check', sql`${table.viewCount} >= 0`),
    check(
      'vehicle_certificate_links_expiry_check',
      sql`${table.expiresAt} is null or ${table.expiresAt} > ${table.createdAt}`
    ),
  ]
)

// ─── Relations ───────────────────────────────────────────────────────────────

export const usersRelations = relations(users, ({ many }) => ({
  refreshTokens: many(refreshTokens),
  addresses: many(userAddresses),
  vehicles: many(userVehicles),
  ownedVendors: many(vendors),
  memberships: many(userMemberMapping, { relationName: 'memberUser' }),
  bookings: many(bookings),
  reviews: many(reviews),
}))

export const userMemberMappingRelations = relations(
  userMemberMapping,
  ({ one }) => ({
    vendor: one(vendors, {
      fields: [userMemberMapping.vendorId],
      references: [vendors.id],
    }),
    // Both sides point at `users`, so each needs an explicit relationName.
    user: one(users, {
      fields: [userMemberMapping.userId],
      references: [users.id],
      relationName: 'memberUser',
    }),
    addedByUser: one(users, {
      fields: [userMemberMapping.addedBy],
      references: [users.id],
      relationName: 'memberAddedBy',
    }),
  })
)

export const refreshTokensRelations = relations(refreshTokens, ({ one }) => ({
  user: one(users, {
    fields: [refreshTokens.userId],
    references: [users.id],
  }),
}))

export const userAddressesRelations = relations(userAddresses, ({ one }) => ({
  user: one(users, {
    fields: [userAddresses.userId],
    references: [users.id],
  }),
}))

export const userVehiclesRelations = relations(
  userVehicles,
  ({ one, many }) => ({
    user: one(users, {
      fields: [userVehicles.userId],
      references: [users.id],
    }),
    bookings: many(bookings),
  })
)

export const vendorsRelations = relations(vendors, ({ one, many }) => ({
  owner: one(users, {
    fields: [vendors.ownerId],
    references: [users.id],
  }),
  members: many(userMemberMapping),
  workingHours: many(vendorWorkingHours),
  closures: many(vendorClosures),
  serviceAreas: many(vendorServiceAreas),
  photos: many(vendorPhotos),
  services: many(services),
  bookings: many(bookings),
  reviews: many(reviews),
}))

export const vendorWorkingHoursRelations = relations(
  vendorWorkingHours,
  ({ one }) => ({
    vendor: one(vendors, {
      fields: [vendorWorkingHours.vendorId],
      references: [vendors.id],
    }),
  })
)

export const vendorClosuresRelations = relations(vendorClosures, ({ one }) => ({
  vendor: one(vendors, {
    fields: [vendorClosures.vendorId],
    references: [vendors.id],
  }),
}))

export const vendorServiceAreasRelations = relations(
  vendorServiceAreas,
  ({ one }) => ({
    vendor: one(vendors, {
      fields: [vendorServiceAreas.vendorId],
      references: [vendors.id],
    }),
  })
)

export const vendorPhotosRelations = relations(vendorPhotos, ({ one }) => ({
  vendor: one(vendors, {
    fields: [vendorPhotos.vendorId],
    references: [vendors.id],
  }),
}))

export const servicesRelations = relations(services, ({ one, many }) => ({
  vendor: one(vendors, {
    fields: [services.vendorId],
    references: [vendors.id],
  }),
  bookings: many(bookings),
  images: many(serviceImages),
  // Both sides of the composition point at `services`, so each needs an
  // explicit relationName for drizzle to tell them apart. `packageItems` =
  // what this package contains; `includedInPackages` = which packages contain
  // this service (used to warn before deactivating a bundled service).
  packageItems: many(servicePackageItems, { relationName: 'packageItems' }),
  includedInPackages: many(servicePackageItems, {
    relationName: 'serviceInPackages',
  }),
}))

export const serviceImagesRelations = relations(serviceImages, ({ one }) => ({
  service: one(services, {
    fields: [serviceImages.serviceId],
    references: [services.id],
  }),
}))

export const servicePackageItemsRelations = relations(
  servicePackageItems,
  ({ one }) => ({
    package: one(services, {
      fields: [servicePackageItems.packageId],
      references: [services.id],
      relationName: 'packageItems',
    }),
    service: one(services, {
      fields: [servicePackageItems.serviceId],
      references: [services.id],
      relationName: 'serviceInPackages',
    }),
  })
)

export const discountsRelations = relations(discounts, ({ one, many }) => ({
  vendor: one(vendors, {
    fields: [discounts.vendorId],
    references: [vendors.id],
  }),
  redemptions: many(discountRedemptions),
}))

export const discountRedemptionsRelations = relations(
  discountRedemptions,
  ({ one }) => ({
    discount: one(discounts, {
      fields: [discountRedemptions.discountId],
      references: [discounts.id],
    }),
    booking: one(bookings, {
      fields: [discountRedemptions.bookingId],
      references: [bookings.id],
    }),
    user: one(users, {
      fields: [discountRedemptions.userId],
      references: [users.id],
    }),
  })
)

export const bookingsRelations = relations(bookings, ({ one, many }) => ({
  items: many(bookingItems),
  user: one(users, {
    fields: [bookings.userId],
    references: [users.id],
  }),
  discount: one(discounts, {
    fields: [bookings.discountId],
    references: [discounts.id],
  }),
  vendor: one(vendors, {
    fields: [bookings.vendorId],
    references: [vendors.id],
  }),
  service: one(services, {
    fields: [bookings.serviceId],
    references: [services.id],
  }),
  vehicle: one(userVehicles, {
    fields: [bookings.vehicleId],
    references: [userVehicles.id],
  }),
  payment: one(payments, {
    fields: [bookings.id],
    references: [payments.bookingId],
  }),
  review: one(reviews, {
    fields: [bookings.id],
    references: [reviews.bookingId],
  }),
  notes: many(bookingNotes),
  photos: many(jobPhotos),
  // The car condition check (0075): the sent check and its marks.
  conditionChecks: many(conditionChecks),
  conditionMarks: many(conditionMarks),
  charges: many(bookingCharges),
  refundRecords: many(refundRecords),
  timeProposals: many(bookingTimeProposals, { relationName: 'proposalBooking' }),
}))

export const bookingTimeProposalsRelations = relations(bookingTimeProposals, ({ one }) => ({
  booking: one(bookings, {
    fields: [bookingTimeProposals.bookingId],
    references: [bookings.id],
    relationName: 'proposalBooking',
  }),
}))

export const bookingNotesRelations = relations(bookingNotes, ({ one }) => ({
  booking: one(bookings, {
    fields: [bookingNotes.bookingId],
    references: [bookings.id],
  }),
}))

export const conditionChecksRelations = relations(conditionChecks, ({ one }) => ({
  booking: one(bookings, {
    fields: [conditionChecks.bookingId],
    references: [bookings.id],
  }),
}))

export const conditionMarksRelations = relations(conditionMarks, ({ one }) => ({
  booking: one(bookings, {
    fields: [conditionMarks.bookingId],
    references: [bookings.id],
  }),
}))

export const jobPhotosRelations = relations(jobPhotos, ({ one }) => ({
  booking: one(bookings, {
    fields: [jobPhotos.bookingId],
    references: [bookings.id],
  }),
}))

export const bookingChargesRelations = relations(bookingCharges, ({ one }) => ({
  booking: one(bookings, {
    fields: [bookingCharges.bookingId],
    references: [bookings.id],
  }),
}))

export const bookingIntentsRelations = relations(bookingIntents, ({ one, many }) => ({
  items: many(bookingIntentItems),
  service: one(services, {
    fields: [bookingIntents.serviceId],
    references: [services.id],
  }),
  vehicle: one(userVehicles, {
    fields: [bookingIntents.vehicleId],
    references: [userVehicles.id],
  }),
  booking: one(bookings, {
    fields: [bookingIntents.bookingId],
    references: [bookings.id],
  }),
}))

export const bookingItemsRelations = relations(bookingItems, ({ one }) => ({
  booking: one(bookings, {
    fields: [bookingItems.bookingId],
    references: [bookings.id],
  }),
  service: one(services, {
    fields: [bookingItems.serviceId],
    references: [services.id],
  }),
}))

export const bookingIntentItemsRelations = relations(
  bookingIntentItems,
  ({ one }) => ({
    intent: one(bookingIntents, {
      fields: [bookingIntentItems.intentId],
      references: [bookingIntents.id],
    }),
    service: one(services, {
      fields: [bookingIntentItems.serviceId],
      references: [services.id],
    }),
  })
)

export const paymentsRelations = relations(payments, ({ one }) => ({
  booking: one(bookings, {
    fields: [payments.bookingId],
    references: [bookings.id],
  }),
}))

export const reviewsRelations = relations(reviews, ({ one }) => ({
  booking: one(bookings, {
    fields: [reviews.bookingId],
    references: [bookings.id],
  }),
  user: one(users, {
    fields: [reviews.userId],
    references: [users.id],
  }),
  vendor: one(vendors, {
    fields: [reviews.vendorId],
    references: [vendors.id],
  }),
}))

export const refundRecordsRelations = relations(refundRecords, ({ one }) => ({
  booking: one(bookings, {
    fields: [refundRecords.bookingId],
    references: [bookings.id],
  }),
}))

export const noticesRelations = relations(notices, ({ one, many }) => ({
  vendor: one(vendors, {
    fields: [notices.vendorId],
    references: [vendors.id],
  }),
  dismissals: many(noticeDismissals),
}))

export const noticeDismissalsRelations = relations(
  noticeDismissals,
  ({ one }) => ({
    notice: one(notices, {
      fields: [noticeDismissals.noticeId],
      references: [notices.id],
    }),
    user: one(users, {
      fields: [noticeDismissals.userId],
      references: [users.id],
    }),
  })
)

export const offerDismissalsRelations = relations(
  offerDismissals,
  ({ one }) => ({
    discount: one(discounts, {
      fields: [offerDismissals.discountId],
      references: [discounts.id],
    }),
    user: one(users, {
      fields: [offerDismissals.userId],
      references: [users.id],
    }),
  })
)

export const complaintsRelations = relations(complaints, ({ one }) => ({
  user: one(users, {
    fields: [complaints.userId],
    references: [users.id],
  }),
  booking: one(bookings, {
    fields: [complaints.bookingId],
    references: [bookings.id],
  }),
  vendor: one(vendors, {
    fields: [complaints.vendorId],
    references: [vendors.id],
  }),
}))

export const guaranteeClaimsRelations = relations(guaranteeClaims, ({ one, many }) => ({
  booking: one(bookings, {
    fields: [guaranteeClaims.bookingId],
    references: [bookings.id],
  }),
  redoBooking: one(bookings, {
    fields: [guaranteeClaims.redoBookingId],
    references: [bookings.id],
  }),
  user: one(users, { fields: [guaranteeClaims.userId], references: [users.id] }),
  vendor: one(vendors, { fields: [guaranteeClaims.vendorId], references: [vendors.id] }),
  photos: many(guaranteeClaimPhotos),
}))

export const guaranteeClaimPhotosRelations = relations(guaranteeClaimPhotos, ({ one }) => ({
  claim: one(guaranteeClaims, { fields: [guaranteeClaimPhotos.claimId], references: [guaranteeClaims.id] }),
}))

/**
 * Chennai's zones (0062): an area as a centre and a name, for the landing
 * page's "Where's your car?" chips and, later, coverage. A point belongs to
 * the nearest centre within 6 km (`zoneFor`, lib/zones.ts); nothing stores a
 * garage's zone, it is worked out from the pin. `priority` marks the owner's
 * seven chips; `target` is the team's goal for listed garages; `live_at` is
 * when the zone first had a live garage (set by the launch-day step, null
 * until then). Seeded with CHENNAI_ZONES.
 */
export const zones = pgTable(
  'zones',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 60 }).notNull(),
    name: varchar('name', { length: 60 }).notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    priority: boolean('priority').default(false).notNull(),
    target: integer('target').default(5).notNull(),
    liveAt: timestamp('live_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('zones_slug_key').on(table.slug),
    uniqueIndex('zones_name_key').on(sql`lower(${table.name})`),
    check('zones_slug_check', sql`${table.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
    check('zones_name_check', sql`length(btrim(${table.name})) between 2 and 60`),
    check('zones_lat_check', sql`${table.lat} between -90 and 90`),
    check('zones_lng_check', sql`${table.lng} between -180 and 180`),
    check('zones_target_check', sql`${table.target} between 1 and 1000`),
  ]
)

/**
 * "Request a visit" / "Request a pickup" (customer reach, part 2, 0062;
 * lib/booking-requests.ts): a doorstep or pickup garage whose reach stops
 * just short of the customer is asked to come anyway. One row per garage
 * asked: a request passed on (no answer, or no) is a new row with
 * `forwarded_from_id` and the first row's id as `root_request_id`, at most
 * two (`chain_no`). Only the address's id and pin are kept: the garage sees
 * the zone and the distance until the request is a booking (`booking_id`).
 * `items` are the services as priced for the customer's car at this garage.
 */
export const bookingRequests = pgTable(
  'booking_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    rootRequestId: uuid('root_request_id').references((): AnyPgColumn => bookingRequests.id, { onDelete: 'set null' }),
    forwardedFromId: uuid('forwarded_from_id').references((): AnyPgColumn => bookingRequests.id, { onDelete: 'set null' }),
    chainNo: smallint('chain_no').default(1).notNull(),
    bookingType: text('booking_type').$type<RequestMode>().notNull(),
    vehicleId: uuid('vehicle_id').references(() => userVehicles.id, { onDelete: 'set null' }),
    vehicleType: varchar('vehicle_type', { length: 20 }).$type<'hatchback' | 'sedan' | 'suv'>().notNull(),
    addressId: uuid('address_id').references(() => userAddresses.id, { onDelete: 'set null' }),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    zoneSlug: varchar('zone_slug', { length: 60 }),
    distanceKm: decimal('distance_km', { precision: 6, scale: 1 }).notNull(),
    coverKm: decimal('cover_km', { precision: 6, scale: 1 }),
    outsideKm: decimal('outside_km', { precision: 6, scale: 1 }).notNull(),
    items: jsonb('items').$type<RequestLine[]>().notNull(),
    subtotalAmount: decimal('subtotal_amount', { precision: 10, scale: 2 }).notNull(),
    durationMins: integer('duration_mins').notNull(),
    windowDate: date('window_date', { mode: 'string' }).notNull(),
    windowPart: text('window_part').$type<WindowPart>().notNull(),
    windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
    windowEnd: timestamp('window_end', { withTimezone: true }).notNull(),
    status: text('status').$type<RequestStatus>().default('pending').notNull(),
    respondBy: timestamp('respond_by', { withTimezone: true }).notNull(),
    reply: text('reply').$type<RequestReply>(),
    repliedAt: timestamp('replied_at', { withTimezone: true }),
    repliedBy: uuid('replied_by').references(() => users.id, { onDelete: 'set null' }),
    travelFee: decimal('travel_fee', { precision: 10, scale: 2 }),
    // Detlio's suggested fee for this trip and the most the garage may ask
    // (0079), worked out when the request was made; `roadKm` the road km.
    // Null on requests from before 0079 (their yes is ₹0, ₹100 or ₹200).
    suggestedFee: decimal('suggested_fee', { precision: 10, scale: 2 }),
    maxFee: decimal('max_fee', { precision: 10, scale: 2 }),
    roadKm: decimal('road_km', { precision: 5, scale: 1 }),
    // Ask for pickup (0079): the garage's responsibility tick with its yes.
    pickupTermsAcceptedAt: timestamp('pickup_terms_accepted_at', { withTimezone: true }),
    acceptedStartAt: timestamp('accepted_start_at', { withTimezone: true }),
    confirmBy: timestamp('confirm_by', { withTimezone: true }),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    // The team was told it waited 30 minutes with no answer.
    opsAlertedAt: timestamp('ops_alerted_at', { withTimezone: true }),
    // The customer was told how this row ended (passed on, no garage, a yes
    // that lapsed); a yes's own push is sent with the answer.
    customerToldAt: timestamp('customer_told_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    // An admin's cancel (0064): who, and why (the team's, never sent). The
    // customer's own cancel leaves both empty.
    cancelledByName: varchar('cancelled_by_name', { length: 100 }),
    cancelReason: varchar('cancel_reason', { length: 200 }),
    // The garage withdrew its yes before the customer paid (0066): the row
    // ends 'cancelled' with its reply still 'accepted' (CHECK).
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('booking_requests_user_status_idx').on(table.userId, table.status),
    index('booking_requests_vendor_status_idx').on(table.vendorId, table.status, table.createdAt),
    index('booking_requests_respond_by_idx').on(table.respondBy).where(sql`${table.status} = 'pending'`),
    index('booking_requests_confirm_by_idx').on(table.confirmBy).where(sql`${table.status} = 'accepted'`),
    index('booking_requests_zone_idx').on(table.zoneSlug, table.status, table.createdAt),
    index('booking_requests_created_at_idx').on(table.createdAt),
    index('booking_requests_root_idx').on(table.rootRequestId),
    uniqueIndex('booking_requests_booking_id_key').on(table.bookingId).where(sql`${table.bookingId} is not null`),
    uniqueIndex('booking_requests_one_open_key')
      .on(sql`coalesce(${table.rootRequestId}, ${table.id})`)
      .where(sql`${table.status} in ('pending', 'accepted')`),
    check('booking_requests_booking_type_check', sql`${table.bookingType} in ('doorstep', 'pickup')`),
    check('booking_requests_vehicle_type_check', sql`${table.vehicleType} in ('hatchback', 'sedan', 'suv')`),
    check(
      'booking_requests_status_check',
      sql`${table.status} in ('pending', 'accepted', 'declined', 'expired', 'forwarded', 'cancelled', 'converted')`
    ),
    check('booking_requests_window_part_check', sql`${table.windowPart} in ('morning', 'afternoon', 'evening')`),
    check('booking_requests_window_check', sql`${table.windowEnd} > ${table.windowStart}`),
    check(
      'booking_requests_chain_check',
      sql`${table.chainNo} between 1 and 2 and ((${table.chainNo} = 1) = (${table.forwardedFromId} is null and ${table.rootRequestId} is null))`
    ),
    check(
      'booking_requests_reply_check',
      sql`(${table.reply} is null or ${table.reply} in ('accepted', 'declined')) and ((${table.reply} is null) = (${table.repliedAt} is null))`
    ),
    check(
      'booking_requests_accept_check',
      sql`(coalesce(${table.reply}, '') = 'accepted') = (${table.travelFee} is not null and ${table.acceptedStartAt} is not null and ${table.confirmBy} is not null)`
    ),
    check('booking_requests_travel_fee_check', sql`${table.travelFee} is null or (${table.travelFee} >= 0 and ${table.travelFee} <= 599)`),
    check(
      'booking_requests_suggested_fee_check',
      sql`(${table.suggestedFee} is null) = (${table.maxFee} is null) and (${table.suggestedFee} is null or (${table.suggestedFee} >= 0 and ${table.maxFee} >= ${table.suggestedFee} and ${table.maxFee} <= 599))`
    ),
    check(
      'booking_requests_status_reply_check',
      sql`(${table.status} not in ('accepted', 'converted') or ${table.reply} = 'accepted') and (${table.status} <> 'declined' or ${table.reply} = 'declined') and (${table.status} <> 'pending' or ${table.reply} is null)`
    ),
    check(
      'booking_requests_admin_cancel_check',
      sql`((${table.cancelledByName} is null) = (${table.cancelReason} is null)) and (${table.cancelReason} is null or ${table.status} = 'cancelled')`
    ),
    check(
      'booking_requests_withdrawn_check',
      sql`${table.withdrawnAt} is null or (${table.status} = 'cancelled' and ${table.reply} = 'accepted')`
    ),
    check('booking_requests_amounts_check', sql`${table.subtotalAmount} > 0 and ${table.durationMins} > 0`),
    check('booking_requests_distance_check', sql`${table.distanceKm} >= 0 and ${table.outsideKm} >= 0`),
  ]
)

// Every change of a garage's pickup fee (0079), with who, when and before →
// after, plus admin's lock and unlock. A garage's fee above Detlio's
// suggestion is 'waiting' (one per garage) until admin approves it or keeps
// Detlio's fee (with a reason the garage sees), or a newer change replaces
// it; everything else is 'live'.
// `before` / `after`: { mode, fixed, freeKm, perKm, minCharge, maxCharge };
// on a 'limits' row, admin's overrides for the garage instead.
export const pickupFeeChanges = pgTable(
  'pickup_fee_changes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<'fee' | 'locked' | 'unlocked' | 'limits'>().default('fee').notNull(),
    byKind: text('by_kind').$type<'garage' | 'detlio'>().notNull(),
    byUserId: uuid('by_user_id').references(() => users.id, { onDelete: 'set null' }),
    byName: varchar('by_name', { length: 120 }).notNull(),
    before: jsonb('before').$type<Record<string, unknown>>().notNull(),
    after: jsonb('after').$type<Record<string, unknown>>().notNull(),
    status: text('status').$type<'live' | 'waiting' | 'approved' | 'kept' | 'replaced'>().default('live').notNull(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decidedBy: varchar('decided_by', { length: 100 }),
    decisionReason: varchar('decision_reason', { length: 300 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('pickup_fee_changes_vendor_idx').on(table.vendorId, table.createdAt),
    index('pickup_fee_changes_status_idx')
      .on(table.status, table.createdAt)
      .where(sql`${table.status} in ('waiting', 'approved', 'kept')`),
    uniqueIndex('pickup_fee_changes_one_waiting_key').on(table.vendorId).where(sql`${table.status} = 'waiting'`),
    check('pickup_fee_changes_kind_check', sql`${table.kind} in ('fee', 'locked', 'unlocked', 'limits')`),
    check('pickup_fee_changes_by_kind_check', sql`${table.byKind} in ('garage', 'detlio')`),
    check('pickup_fee_changes_status_check', sql`${table.status} in ('live', 'waiting', 'approved', 'kept', 'replaced')`),
    check(
      'pickup_fee_changes_shape_check',
      sql`jsonb_typeof(${table.before}) = 'object' and jsonb_typeof(${table.after}) = 'object'
        and (${table.status} <> 'waiting' or (${table.byKind} = 'garage' and ${table.kind} = 'fee'))
        and ((${table.status} in ('approved', 'kept')) = (${table.decidedAt} is not null and ${table.decidedBy} is not null))
        and (${table.status} <> 'kept' or ${table.decisionReason} is not null)`
    ),
  ]
)

/**
 * "Free wash when we reach <Area>" (customer reach, part 2, 0062;
 * lib/area-signups.ts): a customer on a zone's list, once per zone.
 * `position` is their place in it (1 is the first); the first 50 have
 * `free_wash`, issued as a promo code (`discount_id`) when the zone goes
 * live. One marker per message (`*_push_at`), claimed before it is sent;
 * `launch_banner_seen_at` is Home's launch banner, shown once. WhatsApp is
 * an opt-in stored for later: nothing is sent on WhatsApp yet.
 */
export const zoneSignups = pgTable(
  'zone_signups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    zoneId: uuid('zone_id')
      .notNull()
      .references(() => zones.id, { onDelete: 'restrict' }),
    position: integer('position').notNull(),
    freeWash: boolean('free_wash').notNull(),
    pushOptIn: boolean('push_opt_in').default(false).notNull(),
    whatsappOptIn: boolean('whatsapp_opt_in').default(false).notNull(),
    whatsappOptInAt: timestamp('whatsapp_opt_in_at', { withTimezone: true }),
    discountId: uuid('discount_id').references(() => discounts.id, { onDelete: 'set null' }),
    freeWashIssuedAt: timestamp('free_wash_issued_at', { withTimezone: true }),
    launchPushAt: timestamp('launch_push_at', { withTimezone: true }),
    coveragePushAt: timestamp('coverage_push_at', { withTimezone: true }),
    reminderPushAt: timestamp('reminder_push_at', { withTimezone: true }),
    launchBannerSeenAt: timestamp('launch_banner_seen_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('zone_signups_user_zone_key').on(table.userId, table.zoneId),
    uniqueIndex('zone_signups_zone_position_key').on(table.zoneId, table.position),
    index('zone_signups_zone_created_idx').on(table.zoneId, table.createdAt),
    check('zone_signups_position_check', sql`${table.position} >= 1`),
    check('zone_signups_free_wash_check', sql`not ${table.freeWash} or ${table.position} <= 50`),
    check('zone_signups_issued_check', sql`${table.freeWash} or ${table.discountId} is null`),
    check('zone_signups_whatsapp_check', sql`${table.whatsappOptIn} = (${table.whatsappOptInAt} is not null)`),
  ]
)

/**
 * "Know a good garage here?" (customer reach, part 2, 0062): a lead for the
 * team (Coverage, 0064: lib/recommendations.ts), `status` new → contacted
 * (made into, or linked to, `lead_id`) → joined (that lead's garage is
 * `vendor_id`) / declined (dismissed). Once that garage is live and the
 * customer completes a paid booking there, `credit_*` records the referral
 * credit (lib/area-signups.ts REFERRAL_CREDIT; a `referral_reward` lot, or
 * owed while credit is off). About a business, so it stays as a lead when
 * the customer's account goes (user SET NULL).
 */
export const garageRecommendations = pgTable(
  'garage_recommendations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    zoneId: uuid('zone_id').references(() => zones.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 100 }).notNull(),
    mapsLink: varchar('maps_link', { length: 500 }),
    phone: varchar('phone', { length: 10 }),
    why: varchar('why', { length: 500 }),
    status: text('status').$type<RecommendationStatus>().default('new').notNull(),
    vendorId: uuid('vendor_id').references(() => vendors.id, { onDelete: 'set null' }),
    creditStatus: text('credit_status').$type<'owed' | 'granted'>(),
    creditAmount: decimal('credit_amount', { precision: 10, scale: 2 }),
    creditEntryId: uuid('credit_entry_id').references(() => giftCreditEntries.id, { onDelete: 'restrict' }),
    creditBookingId: uuid('credit_booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    creditedAt: timestamp('credited_at', { withTimezone: true }),
    // The lead the team made it into, or linked it to (0064, Coverage);
    // SET NULL, so removing the lead puts it back in the zone's list.
    leadId: uuid('lead_id').references((): AnyPgColumn => leads.id, { onDelete: 'set null' }),
    // Who made the lead or dismissed it, and when.
    handledBy: varchar('handled_by', { length: 100 }),
    handledAt: timestamp('handled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('garage_recommendations_lead_idx').on(table.leadId).where(sql`${table.leadId} is not null`),
    index('garage_recommendations_zone_idx').on(table.zoneId, table.status, table.createdAt),
    index('garage_recommendations_user_idx').on(table.userId),
    index('garage_recommendations_vendor_idx').on(table.vendorId).where(sql`${table.vendorId} is not null`),
    uniqueIndex('garage_recommendations_credit_key')
      .on(table.userId, table.vendorId)
      .where(sql`${table.creditStatus} is not null`),
    check('garage_recommendations_name_check', sql`length(btrim(${table.name})) between 2 and 100`),
    check('garage_recommendations_contact_check', sql`${table.mapsLink} is not null or ${table.phone} is not null`),
    check('garage_recommendations_phone_check', sql`${table.phone} is null or ${table.phone} ~ '^[6-9][0-9]{9}$'`),
    check('garage_recommendations_link_check', sql`${table.mapsLink} is null or ${table.mapsLink} ~ '^https://'`),
    check('garage_recommendations_status_check', sql`${table.status} in ('new', 'contacted', 'joined', 'declined')`),
    check('garage_recommendations_handled_check', sql`(${table.handledBy} is null) = (${table.handledAt} is null)`),
    check(
      'garage_recommendations_credit_check',
      sql`(${table.creditStatus} is null or ${table.creditStatus} in ('owed', 'granted')) and ((${table.creditStatus} is null) = (${table.creditAmount} is null)) and ((${table.creditStatus} = 'granted') = (${table.creditEntryId} is not null and ${table.creditedAt} is not null))`
    ),
  ]
)

/**
 * A garage the team wants to sign up (0064, Coverage & leads). Customers
 * never see leads. `name` / `phone` are what the team typed or confirmed;
 * what came from Google sits apart in `google_*` with `googleFetchedAt`,
 * refreshed or cleared after 30 days (lib/places/refresh.ts, Google's
 * terms). `zoneId` is worked out from the pin by `zoneFor` (lib/zones.ts),
 * or is the zone a pin-less lead was added in. `vendorId` is the garage it
 * became (status `onboarded`).
 */
export const leads = pgTable(
  'leads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 120 }),
    phone: varchar('phone', { length: 15 }),
    address: varchar('address', { length: 300 }),
    mapsUrl: text('maps_url'),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    pinSource: text('pin_source').$type<LeadPinSource>(),
    zoneId: uuid('zone_id').references(() => zones.id, { onDelete: 'restrict' }),
    source: text('source').$type<LeadSource>().notNull(),
    status: text('status').$type<LeadStatus>().default('to_target').notNull(),
    notInterestedReason: varchar('not_interested_reason', { length: 200 }),
    notInterestedOn: date('not_interested_on', { mode: 'string' }),
    retryAfter: date('retry_after', { mode: 'string' }),
    assignedLoginId: uuid('assigned_login_id').references(() => adminLogins.id, { onDelete: 'set null' }),
    assignedName: varchar('assigned_name', { length: 100 }),
    lastNote: text('last_note'),
    lastNoteBy: varchar('last_note_by', { length: 100 }),
    lastNoteAt: timestamp('last_note_at', { withTimezone: true }),
    vendorId: uuid('vendor_id').references(() => vendors.id, { onDelete: 'set null' }),
    onboardedAt: timestamp('onboarded_at', { withTimezone: true }),
    googlePlaceId: varchar('google_place_id', { length: 300 }),
    olaPlaceId: varchar('ola_place_id', { length: 300 }),
    googleName: varchar('google_name', { length: 200 }),
    googlePhone: varchar('google_phone', { length: 15 }),
    googleAddress: varchar('google_address', { length: 300 }),
    googleRating: decimal('google_rating', { precision: 2, scale: 1 }),
    googleReviewCount: integer('google_review_count'),
    googleFetchedAt: timestamp('google_fetched_at', { withTimezone: true }),
    createdByName: varchar('created_by_name', { length: 100 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('leads_zone_id_idx').on(table.zoneId),
    index('leads_phone_idx').on(table.phone),
    index('leads_google_fetched_at_idx').on(table.googleFetchedAt).where(sql`${table.googleFetchedAt} IS NOT NULL`),
    uniqueIndex('leads_vendor_id_key').on(table.vendorId).where(sql`${table.vendorId} IS NOT NULL`),
    uniqueIndex('leads_google_place_id_key').on(table.googlePlaceId).where(sql`${table.googlePlaceId} IS NOT NULL`),
    uniqueIndex('leads_ola_place_id_key').on(table.olaPlaceId).where(sql`${table.olaPlaceId} IS NOT NULL`),
    check('leads_source_check', sql`${table.source} IN ('manual', 'paste', 'google', 'ola', 'customer')`),
    check('leads_status_check', sql`${table.status} IN ('to_target', 'not_interested', 'onboarded')`),
    check('leads_pin_source_check', sql`${table.pinSource} IS NULL OR ${table.pinSource} IN ('maps_link', 'map', 'google', 'ola')`),
    check(
      'leads_name_check',
      sql`(${table.name} IS NULL AND ${table.googlePlaceId} IS NOT NULL) OR length(btrim(${table.name})) BETWEEN 1 AND 120`
    ),
    check('leads_phone_check', sql`${table.phone} IS NULL OR ${table.phone} ~ '^[0-9]{6,15}$'`),
    check('leads_google_phone_check', sql`${table.googlePhone} IS NULL OR ${table.googlePhone} ~ '^[0-9]{6,15}$'`),
    check(
      'leads_pin_check',
      sql`(${table.lat} IS NULL AND ${table.lng} IS NULL AND ${table.pinSource} IS NULL) OR (${table.lat} BETWEEN -90 AND 90 AND ${table.lng} BETWEEN -180 AND 180 AND ${table.pinSource} IS NOT NULL)`
    ),
    check(
      'leads_not_interested_check',
      sql`(${table.status} = 'not_interested') = (${table.notInterestedReason} IS NOT NULL AND ${table.notInterestedOn} IS NOT NULL)`
    ),
    check('leads_retry_after_check', sql`${table.retryAfter} IS NULL OR ${table.status} = 'not_interested'`),
    check('leads_note_check', sql`${table.lastNote} IS NULL OR char_length(${table.lastNote}) <= 500`),
    check('leads_google_rating_check', sql`${table.googleRating} IS NULL OR ${table.googleRating} BETWEEN 0 AND 5`),
    check('leads_google_review_count_check', sql`${table.googleReviewCount} IS NULL OR ${table.googleReviewCount} >= 0`),
    check(
      'leads_google_fetched_check',
      sql`${table.googleFetchedAt} IS NOT NULL OR (${table.googleName} IS NULL AND ${table.googlePhone} IS NULL AND ${table.googleAddress} IS NULL AND ${table.googleRating} IS NULL AND ${table.googleReviewCount} IS NULL)`
    ),
  ]
)

// ─── Pre-iOS: garage closure requests (0066) ─────────────────────────────────

/**
 * A garage owner's "Close my garage" (0066, modules/garage-closure): the
 * owner asks with a reason, the team is told on Telegram and sees it in
 * admin, and confirms it by moving the garage to the Bin (the Bin marks the
 * open request confirmed in the same transaction). The owner can cancel it
 * until then. At most one open per garage (partial unique index).
 */
export const garageClosureRequests = pgTable(
  'garage_closure_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
    // The owner's name when they asked, kept for the record.
    requestedByName: varchar('requested_by_name', { length: 255 }).notNull(),
    reason: varchar('reason', { length: 500 }).notNull(),
    status: text('status').$type<'open' | 'cancelled' | 'confirmed'>().default('open').notNull(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    confirmedByName: varchar('confirmed_by_name', { length: 100 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('garage_closure_requests_open_key').on(table.vendorId).where(sql`${table.status} = 'open'`),
    index('garage_closure_requests_status_created_idx').on(table.status, table.createdAt),
    check('garage_closure_requests_status_check', sql`${table.status} in ('open', 'cancelled', 'confirmed')`),
    check('garage_closure_requests_reason_check', sql`char_length(btrim(${table.reason})) between 3 and 500`),
    check('garage_closure_requests_cancelled_check', sql`(${table.status} = 'cancelled') = (${table.cancelledAt} is not null)`),
    check(
      'garage_closure_requests_confirmed_check',
      sql`(${table.status} = 'confirmed') = (${table.confirmedAt} is not null and ${table.confirmedByName} is not null)`
    ),
  ]
)

// ─── Garage Book (0072, modules/garage-book) ─────────────────────────────────

/**
 * The garage's own book, beside its Detlio bookings: its own customers and
 * their cars, walk-in jobs, money owed and paid back, and reminders. A
 * Detlio customer is never copied in here: they are read from bookings, and
 * the garage may only keep a private team note on one
 * (garage_detlio_customer_notes), never a phone number. Detlio staff can
 * read all of it (admin's read-only view, logged). A walk-in never holds
 * Detlio slot capacity (decision 3), with one exception (Enquiries, 0088): a
 * job booked from an enquiry "at the garage" has `holds_detlio_slot`, and
 * bookings.repository.ts listCapacityHolders counts it with the bookings.
 */
export const garageCustomers = pgTable(
  'garage_customers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 120 }).notNull(),
    // Ten national digits (normaliseIndianMobile), or null for a customer
    // the garage only knows by name or plate.
    phone: varchar('phone', { length: 20 }),
    note: varchar('note', { length: 500 }),
    // Where the customer came from when it wasn't a walk-in (0074): "From your
    // book" for one brought in from a paper book.
    sourceNote: varchar('source_note', { length: 120 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('garage_customers_vendor_idx').on(table.vendorId),
    uniqueIndex('garage_customers_vendor_phone_key')
      .on(table.vendorId, table.phone)
      .where(sql`${table.phone} is not null and ${table.deletedAt} is null`),
    check('garage_customers_name_check', sql`char_length(btrim(${table.name})) between 1 and 120`),
    check('garage_customers_phone_check', sql`${table.phone} is null or ${table.phone} ~ '^[0-9]{10}$'`),
  ]
)

export const garageCustomerCars = pgTable(
  'garage_customer_cars',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    garageCustomerId: uuid('garage_customer_id')
      .notNull()
      .references(() => garageCustomers.id, { onDelete: 'cascade' }),
    // The customer's garage, copied so a plate is found with one index.
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    // Written the way plates are laid out (formatIndianPlate), or null.
    plate: varchar('plate', { length: 20 }),
    make: varchar('make', { length: 100 }),
    model: varchar('model', { length: 100 }),
    colour: varchar('colour', { length: 50 }),
    // How often this car is washed, for its reminder; null is the garage's default.
    washIntervalDays: smallint('wash_interval_days'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('garage_customer_cars_customer_idx').on(table.garageCustomerId),
    index('garage_customer_cars_vendor_plate_idx').on(table.vendorId, table.plate),
    check(
      'garage_customer_cars_wash_interval_check',
      sql`${table.washIntervalDays} is null or ${table.washIntervalDays} between 1 and 365`
    ),
  ]
)

/** A garage's private team note on a Detlio customer: the note only, never a phone. */
export const garageDetlioCustomerNotes = pgTable(
  'garage_detlio_customer_notes',
  {
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    note: varchar('note', { length: 500 }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.vendorId, table.userId] })]
)

export type GarageJobStatus = 'booked' | 'in_progress' | 'done' | 'cancelled'
// 'plan' (0091): paid with a monthly plan's wash, its lines priced 0.
export type GarageJobPayment = 'upi' | 'cash' | 'later' | 'plan'
export type GarageJobOrigin = 'walk_in' | 'link' | 'import'

/** A walk-in job. `client_id` makes a resend from a phone that was offline a no-op. */
export const garageJobs = pgTable(
  'garage_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    clientId: varchar('client_id', { length: 64 }).notNull(),
    garageCustomerId: uuid('garage_customer_id')
      .notNull()
      .references(() => garageCustomers.id, { onDelete: 'cascade' }),
    carId: uuid('car_id').references(() => garageCustomerCars.id, { onDelete: 'set null' }),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
    status: text('status').$type<GarageJobStatus>().default('booked').notNull(),
    paymentMethod: text('payment_method').$type<GarageJobPayment>().notNull(),
    totalPaise: integer('total_paise').default(0).notNull(),
    remindInDays: smallint('remind_in_days'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    doneAt: timestamp('done_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    // Where it came from (0074): added at the garage, booked on the garage's
    // own link ("From your link" on Today), or brought in from a paper book.
    origin: text('origin').$type<GarageJobOrigin>().default('walk_in').notNull(),
    // Enquiries (0088): booked from an enquiry "at the garage", this job
    // takes its time away from Detlio customers too, for `duration_mins`
    // (bookings.repository.ts listCapacityHolders). Every other walk-in is
    // false and never touches Detlio slots (decision 3).
    holdsDetlioSlot: boolean('holds_detlio_slot').default(false).notNull(),
    durationMins: integer('duration_mins'),
    enquiryId: uuid('enquiry_id').references((): AnyPgColumn => garageEnquiries.id, { onDelete: 'set null' }),
  },
  (table) => [
    uniqueIndex('garage_jobs_vendor_client_key').on(table.vendorId, table.clientId),
    index('garage_jobs_vendor_scheduled_idx').on(table.vendorId, table.scheduledAt),
    index('garage_jobs_customer_idx').on(table.garageCustomerId),
    check('garage_jobs_status_check', sql`${table.status} in ('booked', 'in_progress', 'done', 'cancelled')`),
    check('garage_jobs_payment_check', sql`${table.paymentMethod} in ('upi', 'cash', 'later', 'plan')`),
    check('garage_jobs_total_check', sql`${table.totalPaise} >= 0`),
    check(
      'garage_jobs_remind_check',
      sql`${table.remindInDays} is null or ${table.remindInDays} between 1 and 365`
    ),
    check('garage_jobs_done_check', sql`(${table.status} = 'done') = (${table.doneAt} is not null)`),
    check('garage_jobs_client_id_check', sql`char_length(${table.clientId}) between 8 and 64`),
    check('garage_jobs_origin_check', sql`${table.origin} in ('walk_in', 'link', 'import')`),
    check(
      'garage_jobs_duration_check',
      sql`${table.durationMins} is null or ${table.durationMins} between 15 and 720`
    ),
    check('garage_jobs_holds_slot_check', sql`not ${table.holdsDetlioSlot} or ${table.durationMins} is not null`),
    index('garage_jobs_vendor_holds_slot_idx').on(table.vendorId, table.scheduledAt).where(sql`${table.holdsDetlioSlot}`),
    // Enquiries' reminder and thanks sweeps (0089).
    index('garage_jobs_enquiry_scheduled_idx').on(table.scheduledAt).where(sql`${table.enquiryId} is not null`),
    index('garage_jobs_enquiry_done_idx').on(table.doneAt).where(sql`${table.enquiryId} is not null`),
  ]
)

export const garageJobLines = pgTable(
  'garage_job_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => garageJobs.id, { onDelete: 'cascade' }),
    serviceId: uuid('service_id').references(() => services.id, { onDelete: 'set null' }),
    label: varchar('label', { length: 120 }).notNull(),
    pricePaise: integer('price_paise').notNull(),
    qty: smallint('qty').default(1).notNull(),
  },
  (table) => [
    index('garage_job_lines_job_idx').on(table.jobId),
    check('garage_job_lines_price_check', sql`${table.pricePaise} >= 0`),
    check('garage_job_lines_qty_check', sql`${table.qty} between 1 and 99`),
    check('garage_job_lines_label_check', sql`char_length(btrim(${table.label})) between 1 and 120`),
  ]
)

/** Money owed (a Pay later job) and paid back. Balance = owed − paid. Only a record: Detlio takes no money here. */
export const garagePayments = pgTable(
  'garage_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    garageCustomerId: uuid('garage_customer_id')
      .notNull()
      .references(() => garageCustomers.id, { onDelete: 'cascade' }),
    jobId: uuid('job_id').references(() => garageJobs.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<'owed' | 'paid'>().notNull(),
    amountPaise: integer('amount_paise').notNull(),
    method: text('method').$type<'upi' | 'cash'>(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    // 'import' (0074): an opening balance brought in from the paper book,
    // at most one per customer, so bringing a page in twice never doubles it.
    source: text('source').$type<'import'>(),
  },
  (table) => [
    index('garage_payments_vendor_customer_idx').on(table.vendorId, table.garageCustomerId),
    index('garage_payments_vendor_created_idx').on(table.vendorId, table.createdAt),
    // One owed row per Pay later job: editing the job changes it.
    uniqueIndex('garage_payments_job_owed_key').on(table.jobId).where(sql`${table.kind} = 'owed'`),
    check('garage_payments_kind_check', sql`${table.kind} in ('owed', 'paid')`),
    check('garage_payments_amount_check', sql`${table.amountPaise} > 0`),
    check('garage_payments_method_check', sql`${table.method} is null or ${table.method} in ('upi', 'cash')`),
    check('garage_payments_paid_method_check', sql`${table.kind} = 'owed' or ${table.method} is not null`),
    uniqueIndex('garage_payments_import_owed_key').on(table.garageCustomerId).where(sql`${table.source} = 'import'`),
    check(
      'garage_payments_source_check',
      sql`${table.source} is null or (${table.source} = 'import' and ${table.kind} = 'owed' and ${table.jobId} is null)`
    ),
  ]
)

export const garageReminderSettings = pgTable('garage_reminder_settings', {
  vendorId: uuid('vendor_id')
    .primaryKey()
    .references(() => vendors.id, { onDelete: 'cascade' }),
  message: varchar('message', { length: 500 }).notNull(),
  defaultIntervalDays: smallint('default_interval_days').default(30).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

/**
 * Every reminder sent: to an own customer through the garage's own WhatsApp,
 * or to a Detlio customer as a Detlio app notification (one per customer per
 * garage per 7 days, read through the user index).
 */
export const garageReminderSends = pgTable(
  'garage_reminder_sends',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    garageCustomerId: uuid('garage_customer_id').references(() => garageCustomers.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    channel: text('channel').$type<'whatsapp' | 'detlio_push'>().notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }).defaultNow().notNull(),
    sentBy: uuid('sent_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (table) => [
    index('garage_reminder_sends_vendor_user_idx').on(table.vendorId, table.userId, table.sentAt),
    index('garage_reminder_sends_vendor_customer_idx').on(table.vendorId, table.garageCustomerId, table.sentAt),
    check('garage_reminder_sends_channel_check', sql`${table.channel} in ('whatsapp', 'detlio_push')`),
    check(
      'garage_reminder_sends_target_check',
      sql`(${table.garageCustomerId} is null) <> (${table.userId} is null)`
    ),
    check(
      'garage_reminder_sends_channel_target_check',
      sql`(${table.channel} = 'whatsapp') = (${table.garageCustomerId} is not null)`
    ),
  ]
)

// ─── Garage Book, stages 2 and 3 (0074, modules/garage-book) ─────────────────

/**
 * The garage's people, by name only: they never log in. "Who did it?" is
 * picked when a job is finished (garage_job_workers); their salary and
 * advances are expenses with a member (garage_expenses). `off_on` is the one
 * day they are off, for "Day off today".
 */
export const garageTeamMembers = pgTable(
  'garage_team_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 120 }).notNull(),
    role: varchar('role', { length: 60 }),
    phone: varchar('phone', { length: 20 }),
    offOn: date('off_on', { mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('garage_team_members_vendor_idx').on(table.vendorId),
    check('garage_team_members_name_check', sql`char_length(btrim(${table.name})) between 1 and 120`),
    check('garage_team_members_phone_check', sql`${table.phone} is null or ${table.phone} ~ '^[0-9]{10}$'`),
  ]
)

/** Who did a job: a walk-in or a Detlio booking at the garage, never both. */
export const garageJobWorkers = pgTable(
  'garage_job_workers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    memberId: uuid('member_id')
      .notNull()
      .references(() => garageTeamMembers.id, { onDelete: 'cascade' }),
    garageJobId: uuid('garage_job_id').references(() => garageJobs.id, { onDelete: 'cascade' }),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('garage_job_workers_job_member_key')
      .on(table.garageJobId, table.memberId)
      .where(sql`${table.garageJobId} is not null`),
    uniqueIndex('garage_job_workers_booking_member_key')
      .on(table.bookingId, table.memberId)
      .where(sql`${table.bookingId} is not null`),
    index('garage_job_workers_member_idx').on(table.memberId),
    check('garage_job_workers_target_check', sql`(${table.garageJobId} is null) <> (${table.bookingId} is null)`),
  ]
)

export type GarageExpenseCategory = 'salary' | 'advance' | 'rent' | 'supplies' | 'power_water' | 'other'

/**
 * Money the garage spent, for Profit (takings − spent). An "every month"
 * expense copies itself into each month when that month is read: a copy
 * shares the first one's `series_id`, and (series_id, series_month) is
 * unique, so reading a month twice at once copies once.
 */
export const garageExpenses = pgTable(
  'garage_expenses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    category: text('category').$type<GarageExpenseCategory>().notNull(),
    amountPaise: integer('amount_paise').notNull(),
    spentOn: date('spent_on', { mode: 'string' }).notNull(),
    note: varchar('note', { length: 200 }),
    method: text('method').$type<'cash' | 'upi' | 'bank'>(),
    memberId: uuid('member_id').references(() => garageTeamMembers.id, { onDelete: 'set null' }),
    everyMonth: boolean('every_month').default(false).notNull(),
    seriesId: uuid('series_id'),
    seriesMonth: varchar('series_month', { length: 7 }),
    // The supply order it paid for; the foreign key is added after that table (0074).
    supplyOrderId: uuid('supply_order_id').references((): AnyPgColumn => garageSupplyOrders.id, { onDelete: 'set null' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('garage_expenses_vendor_spent_idx').on(table.vendorId, table.spentOn),
    uniqueIndex('garage_expenses_series_month_key')
      .on(table.seriesId, table.seriesMonth)
      .where(sql`${table.seriesId} is not null`),
    uniqueIndex('garage_expenses_supply_order_key')
      .on(table.supplyOrderId)
      .where(sql`${table.supplyOrderId} is not null`),
    check(
      'garage_expenses_category_check',
      sql`${table.category} in ('salary', 'advance', 'rent', 'supplies', 'power_water', 'other')`
    ),
    check('garage_expenses_amount_check', sql`${table.amountPaise} > 0`),
    check('garage_expenses_method_check', sql`${table.method} is null or ${table.method} in ('cash', 'upi', 'bank')`),
    check(
      'garage_expenses_series_check',
      sql`(${table.seriesId} is null) = (${table.seriesMonth} is null) and (${table.seriesMonth} is null or ${table.seriesMonth} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')`
    ),
  ]
)

/** Each garage's last bill number. Only ever goes up, so a number is never given twice. */
export const garageBillCounters = pgTable(
  'garage_bill_counters',
  {
    vendorId: uuid('vendor_id')
      .primaryKey()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    lastNumber: integer('last_number').default(0).notNull(),
  },
  (table) => [check('garage_bill_counters_last_number_check', sql`${table.lastNumber} >= 0`)]
)

/**
 * A bill: one per job (a walk-in or a Detlio booking), with the garage's own
 * running number and a random token for its public page (/b/<token>). The
 * snapshot is what the bill said when it was made; asking again only
 * refreshes whether it is paid. Never a Detlio customer's phone.
 */
export const garageBills = pgTable(
  'garage_bills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    garageJobId: uuid('garage_job_id').references(() => garageJobs.id, { onDelete: 'cascade' }),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'cascade' }),
    token: varchar('token', { length: 64 }).notNull(),
    snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('garage_bills_vendor_number_key').on(table.vendorId, table.number),
    uniqueIndex('garage_bills_token_key').on(table.token),
    uniqueIndex('garage_bills_job_key').on(table.garageJobId).where(sql`${table.garageJobId} is not null`),
    uniqueIndex('garage_bills_booking_key').on(table.bookingId).where(sql`${table.bookingId} is not null`),
    check('garage_bills_number_check', sql`${table.number} > 0`),
    check('garage_bills_token_check', sql`${table.token} ~ '^[A-Za-z0-9_-]{22,64}$'`),
    check('garage_bills_target_check', sql`(${table.garageJobId} is null) <> (${table.bookingId} is null)`),
  ]
)

export type GaragePayApp = 'gpay' | 'phonepe' | 'paytm'

/**
 * How the garage's customers pay it: its own UPI QR (the image's storage
 * key, and the UPI id and name read from it), a phone for payments and the
 * apps that take it. Shown only where the toggles say. The money goes
 * straight to the garage; Detlio never handles it.
 */
export const garagePaymentDetails = pgTable(
  'garage_payment_details',
  {
    vendorId: uuid('vendor_id')
      .primaryKey()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    qrKey: varchar('qr_key', { length: 1024 }),
    upiId: varchar('upi_id', { length: 100 }),
    upiName: varchar('upi_name', { length: 120 }),
    phone: varchar('phone', { length: 20 }),
    apps: text('apps').array().$type<GaragePayApp[]>().notNull().default([]),
    showOnBills: boolean('show_on_bills').default(true).notNull(),
    showOnReminders: boolean('show_on_reminders').default(true).notNull(),
    showOnBookingPage: boolean('show_on_booking_page').default(true).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('garage_payment_details_phone_check', sql`${table.phone} is null or ${table.phone} ~ '^[0-9]{10}$'`),
    check('garage_payment_details_apps_check', sql`${table.apps} <@ ARRAY['gpay', 'phonepe', 'paytm']::text[]`),
  ]
)

/** The garage's own booking page, detlio.com/g/<slug>: free, for its own customers. */
export const garageBookLinks = pgTable(
  'garage_book_links',
  {
    vendorId: uuid('vendor_id')
      .primaryKey()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    slug: varchar('slug', { length: 60 }).notNull(),
    active: boolean('active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('garage_book_links_slug_key').on(table.slug),
    check(
      'garage_book_links_slug_check',
      sql`${table.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(${table.slug}) between 3 and 60`
    ),
  ]
)

/** Which services the booking page shows. No row: a plain service shows, an add-on doesn't. */
export const garageBookLinkServices = pgTable(
  'garage_book_link_services',
  {
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'cascade' }),
    shown: boolean('shown').notNull(),
  },
  (table) => [primaryKey({ columns: [table.vendorId, table.serviceId] })]
)

/** The garage's own suppliers: a name and a WhatsApp number. Detlio sells nothing here. */
export const garageSuppliers = pgTable(
  'garage_suppliers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 120 }).notNull(),
    phone: varchar('phone', { length: 20 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('garage_suppliers_vendor_idx').on(table.vendorId),
    check('garage_suppliers_name_check', sql`char_length(btrim(${table.name})) between 1 and 120`),
    check('garage_suppliers_phone_check', sql`${table.phone} is null or ${table.phone} ~ '^[0-9]{10}$'`),
  ]
)

export type GarageStockUnit = 'ml' | 'l' | 'g' | 'kg' | 'pcs'

/** Something the garage keeps in stock. Every amount on it is in its own unit. */
export const garageStockItems = pgTable(
  'garage_stock_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 120 }).notNull(),
    unit: text('unit').$type<GarageStockUnit>().notNull(),
    level: decimal('level', { precision: 12, scale: 3 }).default('0').notNull(),
    lowAt: decimal('low_at', { precision: 12, scale: 3 }).default('0').notNull(),
    packSize: decimal('pack_size', { precision: 12, scale: 3 }),
    packPricePaise: integer('pack_price_paise'),
    supplierId: uuid('supplier_id').references(() => garageSuppliers.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('garage_stock_items_vendor_idx').on(table.vendorId),
    check('garage_stock_items_name_check', sql`char_length(btrim(${table.name})) between 1 and 120`),
    check('garage_stock_items_unit_check', sql`${table.unit} in ('ml', 'l', 'g', 'kg', 'pcs')`),
    check('garage_stock_items_level_check', sql`${table.level} >= 0 and ${table.lowAt} >= 0`),
    check(
      'garage_stock_items_pack_check',
      sql`(${table.packSize} is null or ${table.packSize} > 0) and (${table.packPricePaise} is null or ${table.packPricePaise} >= 0)`
    ),
  ]
)

/** How much of an item one of a service uses: what finishing a job takes off the level. */
export const garageStockUsage = pgTable(
  'garage_stock_usage',
  {
    itemId: uuid('item_id')
      .notNull()
      .references(() => garageStockItems.id, { onDelete: 'cascade' }),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'cascade' }),
    amount: decimal('amount', { precision: 12, scale: 3 }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.itemId, table.serviceId] }),
    index('garage_stock_usage_service_idx').on(table.serviceId),
    check('garage_stock_usage_amount_check', sql`${table.amount} > 0`),
  ]
)

export type GarageSupplyOrderStatus = 'sent' | 'received' | 'cancelled'

/** One supply order line as it was ordered. */
export interface GarageSupplyOrderLine {
  itemId: string
  name: string
  packs: number
  packSize: number | null
  unit: GarageStockUnit
  packPricePaise: number
}

/** An order sent to the garage's supplier on WhatsApp. Received adds the stock and the bill (once). */
export const garageSupplyOrders = pgTable(
  'garage_supply_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => garageSuppliers.id, { onDelete: 'cascade' }),
    status: text('status').$type<GarageSupplyOrderStatus>().default('sent').notNull(),
    lines: jsonb('lines').$type<GarageSupplyOrderLine[]>().notNull(),
    totalPaise: integer('total_paise').notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }).defaultNow().notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }),
    expenseId: uuid('expense_id').references((): AnyPgColumn => garageExpenses.id, { onDelete: 'set null' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (table) => [
    index('garage_supply_orders_vendor_sent_idx').on(table.vendorId, table.sentAt),
    check('garage_supply_orders_status_check', sql`${table.status} in ('sent', 'received', 'cancelled')`),
    check('garage_supply_orders_total_check', sql`${table.totalPaise} >= 0`),
    check('garage_supply_orders_received_check', sql`(${table.status} = 'received') = (${table.receivedAt} is not null)`),
  ]
)

export type GarageStockMoveKind = 'used' | 'counted' | 'received' | 'manual'

/**
 * Every change to a stock level, with the level after it. A job uses its
 * stock once: (item, job) and (item, booking) are unique for 'used'.
 */
export const garageStockMoves = pgTable(
  'garage_stock_moves',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id')
      .notNull()
      .references(() => garageStockItems.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<GarageStockMoveKind>().notNull(),
    delta: decimal('delta', { precision: 12, scale: 3 }).notNull(),
    levelAfter: decimal('level_after', { precision: 12, scale: 3 }).notNull(),
    garageJobId: uuid('garage_job_id').references(() => garageJobs.id, { onDelete: 'set null' }),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    supplyOrderId: uuid('supply_order_id').references(() => garageSupplyOrders.id, { onDelete: 'set null' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('garage_stock_moves_item_created_idx').on(table.itemId, table.createdAt),
    uniqueIndex('garage_stock_moves_job_used_key')
      .on(table.itemId, table.garageJobId)
      .where(sql`${table.kind} = 'used' and ${table.garageJobId} is not null`),
    uniqueIndex('garage_stock_moves_booking_used_key')
      .on(table.itemId, table.bookingId)
      .where(sql`${table.kind} = 'used' and ${table.bookingId} is not null`),
    check('garage_stock_moves_kind_check', sql`${table.kind} in ('used', 'counted', 'received', 'manual')`),
    check('garage_stock_moves_level_check', sql`${table.levelAfter} >= 0`),
  ]
)

/** Milestone cards (moment 6) a garage has been shown: each shows once. */
export const garageMilestonesSeen = pgTable(
  'garage_milestones_seen',
  {
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 60 }).notNull(),
    seenAt: timestamp('seen_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.vendorId, table.key] })]
)

// ─── Garage Book: monthly plans (0091, Partner 1.0.1 P-12) ──────────────────

/**
 * A garage's monthly plan, sold at the counter to its own customers only
 * ("Monthly wash club: 4 Foam washes a month for ₹1,599"). `active` false:
 * not on sale now; `deleted_at`: archived. What was sold keeps running.
 */
export const garagePlans = pgTable(
  'garage_plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 80 }).notNull(),
    // Optional link to the garage's own service: the wash it covers.
    serviceId: uuid('service_id').references(() => services.id, { onDelete: 'set null' }),
    visitsPerPeriod: smallint('visits_per_period').notNull(),
    pricePaise: integer('price_paise').notNull(),
    active: boolean('active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('garage_plans_vendor_idx').on(table.vendorId),
    check('garage_plans_name_check', sql`char_length(btrim(${table.name})) between 1 and 80`),
    check('garage_plans_visits_check', sql`${table.visitsPerPeriod} between 1 and 31`),
    check('garage_plans_price_check', sql`${table.pricePaise} between 100 and 10000000`),
  ]
)

/**
 * One sale of a plan: one calendar month (IST) of one own customer,
 * [period_start, period_end). No auto-renew: the garage sells it again.
 * Visits and price are the plan's at the sale. Money taken that day
 * (Garage Book takings, by created_at) unless cancelled, which is allowed
 * only while no wash is used.
 */
export const garagePlanSubscriptions = pgTable(
  'garage_plan_subscriptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => garagePlans.id, { onDelete: 'cascade' }),
    garageCustomerId: uuid('garage_customer_id')
      .notNull()
      .references(() => garageCustomers.id, { onDelete: 'cascade' }),
    periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
    periodEnd: timestamp('period_end', { withTimezone: true }).notNull(),
    visitsTotal: smallint('visits_total').notNull(),
    pricePaise: integer('price_paise').notNull(),
    paidVia: text('paid_via').$type<'upi' | 'cash'>().notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  },
  (table) => [
    index('garage_plan_subscriptions_customer_idx').on(table.garageCustomerId),
    index('garage_plan_subscriptions_vendor_created_idx').on(table.vendorId, table.createdAt),
    uniqueIndex('garage_plan_subscriptions_live_key')
      .on(table.planId, table.garageCustomerId, table.periodStart)
      .where(sql`${table.cancelledAt} is null`),
    check('garage_plan_subscriptions_period_check', sql`${table.periodEnd} > ${table.periodStart}`),
    check('garage_plan_subscriptions_visits_check', sql`${table.visitsTotal} between 1 and 31`),
    check('garage_plan_subscriptions_price_check', sql`${table.pricePaise} between 100 and 10000000`),
    check('garage_plan_subscriptions_paid_via_check', sql`${table.paidVia} in ('upi', 'cash')`),
  ]
)

/** One plan wash used on a job (one per job). Goes when the job is cancelled or deleted. */
export const garagePlanRedemptions = pgTable(
  'garage_plan_redemptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => garagePlanSubscriptions.id, { onDelete: 'cascade' }),
    garageJobId: uuid('garage_job_id')
      .notNull()
      .references(() => garageJobs.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('garage_plan_redemptions_job_key').on(table.garageJobId),
    index('garage_plan_redemptions_subscription_idx').on(table.subscriptionId),
  ]
)

// ─── Enquiries (0088, modules/enquiries) ─────────────────────────────────────

export type EnquirySource =
  | 'instagram_dm'
  | 'instagram_comment'
  | 'whatsapp'
  | 'call'
  | 'walk_in'
  | 'referral'
  | 'other'
  | 'import'
  | 'shared'
export type EnquiryStatus = 'new' | 'replied' | 'follow_up' | 'booked' | 'lost'
export type EnquiryLostReason = 'price' | 'quiet' | 'area' | 'other'

/**
 * One person asking a garage about a job: typed in by hand (a call, a
 * walk-in, a referral), brought in from an Excel or CSV list, or (part B,
 * 0088) an Instagram or WhatsApp conversation. The garage's own, like its
 * Garage Book customers: never shown to anyone else. `status` moves new →
 * replied / follow_up → booked or lost; "Book it" at the garage links the
 * customer and job it made, and that job holds its Detlio slot.
 */
export const garageEnquiries = pgTable(
  'garage_enquiries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    source: text('source').$type<EnquirySource>().notNull(),
    status: text('status').$type<EnquiryStatus>().default('new').notNull(),
    lostReason: text('lost_reason').$type<EnquiryLostReason>(),
    contactName: varchar('contact_name', { length: 80 }),
    // Ten national digits, or null.
    phone: varchar('phone', { length: 10 }),
    // An Instagram username (part B).
    handle: varchar('handle', { length: 64 }),
    car: varchar('car', { length: 60 }),
    service: varchar('service', { length: 80 }),
    // When they want it, as typed: "Sat morning".
    wanted: varchar('wanted', { length: 80 }),
    note: varchar('note', { length: 500 }),
    followUpAt: timestamp('follow_up_at', { withTimezone: true }),
    // The cron's sweep claims a due follow-up by setting this, then pushes.
    followUpSentAt: timestamp('follow_up_sent_at', { withTimezone: true }),
    assignedUserId: uuid('assigned_user_id').references(() => users.id, { onDelete: 'set null' }),
    assignedMemberId: uuid('assigned_member_id').references(() => garageTeamMembers.id, { onDelete: 'set null' }),
    garageCustomerId: uuid('garage_customer_id').references(() => garageCustomers.id, { onDelete: 'set null' }),
    garageJobId: uuid('garage_job_id').references((): AnyPgColumn => garageJobs.id, { onDelete: 'set null' }),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    // What the AI read from the messages (part B).
    aiFields: jsonb('ai_fields').$type<Record<string, unknown>>(),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }).defaultNow().notNull(),
    lastInboundAt: timestamp('last_inbound_at', { withTimezone: true }),
    firstReplyAt: timestamp('first_reply_at', { withTimezone: true }),
    // Null while it is new to the garage: the red dot.
    seenAt: timestamp('seen_at', { withTimezone: true }),
    clientId: varchar('client_id', { length: 64 }),
    // The contact's keys on a channel (0089): the Instagram-scoped id
    // (IGSID), and WhatsApp's business-scoped user id and wa_id (a phone).
    igUserId: varchar('ig_user_id', { length: 64 }),
    waUserId: varchar('wa_user_id', { length: 64 }),
    waId: varchar('wa_id', { length: 20 }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('garage_enquiries_vendor_ig_user_idx').on(table.vendorId, table.igUserId).where(sql`${table.igUserId} is not null`),
    index('garage_enquiries_vendor_wa_user_idx').on(table.vendorId, table.waUserId).where(sql`${table.waUserId} is not null`),
    index('garage_enquiries_vendor_wa_id_idx').on(table.vendorId, table.waId).where(sql`${table.waId} is not null`),
    index('garage_enquiries_last_inbound_idx')
      .on(table.lastInboundAt)
      .where(sql`${table.lastInboundAt} is not null and ${table.deletedAt} is null`),
    index('garage_enquiries_vendor_status_last_idx').on(table.vendorId, table.status, table.lastMessageAt.desc()),
    index('garage_enquiries_vendor_follow_up_idx')
      .on(table.vendorId, table.followUpAt)
      .where(sql`${table.followUpSentAt} is null`),
    index('garage_enquiries_follow_up_due_idx')
      .on(table.followUpAt)
      .where(sql`${table.followUpSentAt} is null and ${table.followUpAt} is not null and ${table.deletedAt} is null`),
    index('garage_enquiries_vendor_phone_idx').on(table.vendorId, table.phone).where(sql`${table.phone} is not null`),
    uniqueIndex('garage_enquiries_vendor_client_key')
      .on(table.vendorId, table.clientId)
      .where(sql`${table.clientId} is not null`),
    check(
      'garage_enquiries_source_check',
      sql`${table.source} in ('instagram_dm', 'instagram_comment', 'whatsapp', 'call', 'walk_in', 'referral', 'other', 'import', 'shared')`
    ),
    check('garage_enquiries_status_check', sql`${table.status} in ('new', 'replied', 'follow_up', 'booked', 'lost')`),
    check(
      'garage_enquiries_lost_reason_check',
      sql`${table.lostReason} is null or (${table.status} = 'lost' and ${table.lostReason} in ('price', 'quiet', 'area', 'other'))`
    ),
    check('garage_enquiries_phone_check', sql`${table.phone} is null or ${table.phone} ~ '^[0-9]{10}$'`),
    check('garage_enquiries_assignee_check', sql`${table.assignedUserId} is null or ${table.assignedMemberId} is null`),
    check(
      'garage_enquiries_client_id_check',
      sql`${table.clientId} is null or char_length(${table.clientId}) between 8 and 64`
    ),
  ]
)

/**
 * An enquiry's thread. In part A: the garage's internal notes and system
 * lines ("Booked Sat 13 Dec, 9:00 by Ravi"). Part B adds the customer's
 * Instagram and WhatsApp messages and the garage's replies; `external_id`
 * makes a webhook delivered twice one message.
 */
export const garageEnquiryMessages = pgTable(
  'garage_enquiry_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    enquiryId: uuid('enquiry_id')
      .notNull()
      .references(() => garageEnquiries.id, { onDelete: 'cascade' }),
    direction: text('direction').$type<'in' | 'out'>().notNull(),
    channel: text('channel').$type<'instagram' | 'whatsapp' | 'note'>().notNull(),
    kind: text('kind').$type<'text' | 'comment' | 'media' | 'auto' | 'system'>().notNull(),
    body: varchar('body', { length: 4096 }).notNull(),
    externalId: varchar('external_id', { length: 255 }),
    sentByUserId: uuid('sent_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    automationKey: varchar('automation_key', { length: 64 }),
    // 'pending' (0089): a reply claimed but not yet taken by Meta.
    status: text('status').$type<EnquiryMessageStatus>().default('sent').notNull(),
    errorCode: varchar('error_code', { length: 64 }),
    // Meta's extras (0089): the comment and post an Instagram comment was
    // on; the comment a private or public reply answers, and which it was;
    // when the delivery status last moved; the pay link a system line sent
    // (a booking paid through it finds the enquiry); a reply's clientId.
    commentId: varchar('comment_id', { length: 64 }),
    mediaId: varchar('media_id', { length: 64 }),
    replyToCommentId: varchar('reply_to_comment_id', { length: 64 }),
    replyKind: text('reply_kind').$type<EnquiryReplyKind>(),
    statusAt: timestamp('status_at', { withTimezone: true }),
    payLinkId: varchar('pay_link_id', { length: 32 }),
    clientId: varchar('client_id', { length: 64 }),
    // When the steps after a message in (push, AI read, automations) finished;
    // a retried webhook redoes what is still owed (0089).
    handledAt: timestamp('handled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('garage_enquiry_messages_pending_idx').on(table.createdAt).where(sql`${table.status} = 'pending'`),
    index('garage_enquiry_messages_reply_to_idx')
      .on(table.vendorId, table.replyToCommentId, table.replyKind)
      .where(sql`${table.replyToCommentId} is not null`),
    index('garage_enquiry_messages_pay_link_idx').on(table.payLinkId).where(sql`${table.payLinkId} is not null`),
    uniqueIndex('garage_enquiry_messages_client_key')
      .on(table.enquiryId, table.clientId)
      .where(sql`${table.clientId} is not null`),
    check(
      'garage_enquiry_messages_reply_kind_check',
      sql`${table.replyKind} is null or ${table.replyKind} in ('dm', 'private_reply', 'public_reply', 'template')`
    ),
    index('garage_enquiry_messages_enquiry_idx').on(table.enquiryId, table.createdAt),
    uniqueIndex('garage_enquiry_messages_vendor_external_key')
      .on(table.vendorId, table.externalId)
      .where(sql`${table.externalId} is not null`),
    check('garage_enquiry_messages_direction_check', sql`${table.direction} in ('in', 'out')`),
    check('garage_enquiry_messages_channel_check', sql`${table.channel} in ('instagram', 'whatsapp', 'note')`),
    check(
      'garage_enquiry_messages_kind_check',
      sql`${table.kind} in ('text', 'comment', 'media', 'auto', 'system')`
    ),
    check(
      'garage_enquiry_messages_status_check',
      sql`${table.status} in ('received', 'pending', 'sent', 'delivered', 'read', 'failed')`
    ),
    check('garage_enquiry_messages_body_check', sql`char_length(btrim(${table.body})) between 1 and 4096`),
  ]
)

// ─── Enquiries, part B: Instagram and WhatsApp (0089) ───────────────────────

export type EnquiryReplyKind = 'dm' | 'private_reply' | 'public_reply' | 'template'
export type EnquiryMessageStatus = 'received' | 'pending' | 'sent' | 'delivered' | 'read' | 'failed'
export type ChannelName = 'instagram' | 'whatsapp'
export type ChannelStatus = 'choosing' | 'connected' | 'needs_reconnect' | 'disconnected'
export type EnquiryAutomationKey =
  | 'closed_hours'
  | 'price_comment'
  | 'follow_up_nudge'
  | 'booking_confirmation'
  | 'day_before_reminder'
  | 'thanks'

/** A WhatsApp utility template Detlio made on the garage's account, as Meta last said. */
export interface ChannelTemplateState {
  id: string | null
  status: string
  category: string | null
  checkedAt: string
}

/**
 * A garage's connected Instagram account or WhatsApp number (0089). The
 * token is AES-256-GCM ciphertext (lib/token-crypto.ts, META_TOKEN_KEY),
 * never sent to any app. One account or number is on one garage at a time.
 */
export const garageChannelConnections = pgTable(
  'garage_channel_connections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    channel: text('channel').$type<ChannelName>().notNull(),
    status: text('status').$type<ChannelStatus>().notNull(),
    externalAccountId: varchar('external_account_id', { length: 64 }),
    igUsername: varchar('ig_username', { length: 64 }),
    accountChoices: jsonb('account_choices').$type<Array<{ id: string; username: string | null }>>(),
    clientBusinessId: varchar('client_business_id', { length: 64 }),
    wabaId: varchar('waba_id', { length: 64 }),
    businessId: varchar('business_id', { length: 64 }),
    displayPhone: varchar('display_phone', { length: 32 }),
    verifiedName: varchar('verified_name', { length: 120 }),
    onBusinessApp: boolean('on_business_app'),
    platformType: varchar('platform_type', { length: 32 }),
    metaUserId: varchar('meta_user_id', { length: 64 }),
    // Every id Meta may name this person by in a deauthorize or data-deletion
    // callback (/me, debug_token's user_id).
    metaUserIds: text('meta_user_ids').array(),
    tokenCiphertext: text('token_ciphertext'),
    templates: jsonb('templates').$type<Record<string, ChannelTemplateState>>(),
    connectedBy: uuid('connected_by').references(() => users.id, { onDelete: 'set null' }),
    connectedAt: timestamp('connected_at', { withTimezone: true }),
    disconnectedAt: timestamp('disconnected_at', { withTimezone: true }),
    lastEventAt: timestamp('last_event_at', { withTimezone: true }),
    lastErrorCode: varchar('last_error_code', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('garage_channel_connections_vendor_channel_key').on(table.vendorId, table.channel),
    uniqueIndex('garage_channel_connections_account_key')
      .on(table.channel, table.externalAccountId)
      .where(sql`${table.status} <> 'disconnected' and ${table.externalAccountId} is not null`),
    index('garage_channel_connections_meta_users_idx').using('gin', table.metaUserIds),
    index('garage_channel_connections_waba_idx').on(table.wabaId).where(sql`${table.wabaId} is not null`),
    check('garage_channel_connections_channel_check', sql`${table.channel} in ('instagram', 'whatsapp')`),
    check(
      'garage_channel_connections_status_check',
      sql`${table.status} in ('choosing', 'connected', 'needs_reconnect', 'disconnected')`
    ),
    check(
      'garage_channel_connections_live_check',
      sql`(${table.status} = 'disconnected' and ${table.tokenCiphertext} is null)
        or (${table.status} = 'choosing' and ${table.tokenCiphertext} is not null and ${table.accountChoices} is not null)
        or (${table.status} in ('connected', 'needs_reconnect') and ${table.tokenCiphertext} is not null and ${table.externalAccountId} is not null)`
    ),
    check(
      'garage_channel_connections_whatsapp_check',
      sql`${table.channel} <> 'whatsapp' or ${table.status} = 'disconnected' or ${table.wabaId} is not null`
    ),
  ]
)

/** Every signed webhook Meta sends, kept until processed (0089). */
export const metaWebhookEvents = pgTable(
  'meta_webhook_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    object: text('object').$type<'instagram' | 'whatsapp_business_account'>().notNull(),
    payload: jsonb('payload').$type<unknown>().notNull(),
    signatureVerified: boolean('signature_verified').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    // When the sweep may try it again (backoff after a failure).
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).defaultNow().notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    attempts: integer('attempts').default(0).notNull(),
    errorCode: varchar('error_code', { length: 64 }),
  },
  (table) => [
    index('meta_webhook_events_pending_idx').on(table.nextAttemptAt).where(sql`${table.processedAt} is null`),
    index('meta_webhook_events_processed_idx').on(table.processedAt).where(sql`${table.processedAt} is not null`),
    check('meta_webhook_events_object_check', sql`${table.object} in ('instagram', 'whatsapp_business_account')`),
    check('meta_webhook_events_signed_check', sql`${table.signatureVerified}`),
    check('meta_webhook_events_attempts_check', sql`${table.attempts} >= 0`),
  ]
)

/** A one-time, 10-minute code for the WhatsApp connect page in the phone's browser (0089). */
export const metaConnectHandoffs = pgTable(
  'meta_connect_handoffs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: text('channel').$type<'whatsapp'>().default('whatsapp').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('meta_connect_handoffs_token_hash_key').on(table.tokenHash),
    check('meta_connect_handoffs_channel_check', sql`${table.channel} in ('whatsapp')`),
    check('meta_connect_handoffs_hash_check', sql`${table.tokenHash} ~ '^[0-9a-f]{64}$'`),
  ]
)

/**
 * A login finished at Meta but not yet claimed (0089): the sealed token and
 * choices under a one-time id, 15 minutes, finished only by the signed-in
 * owner of the garage that started it.
 */
export const metaConnectPending = pgTable(
  'meta_connect_pending',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(),
    channel: text('channel').$type<ChannelName>().notNull(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sealed: text('sealed').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('meta_connect_pending_token_hash_key').on(table.tokenHash),
    index('meta_connect_pending_vendor_idx').on(table.vendorId, table.channel),
    check('meta_connect_pending_channel_check', sql`${table.channel} in ('instagram', 'whatsapp')`),
    check('meta_connect_pending_hash_check', sql`${table.tokenHash} ~ '^[0-9a-f]{64}$'`),
  ]
)

/** The PIN Detlio registered a WhatsApp number with, sealed; kept across disconnects (0089). */
export const garageWhatsappPins = pgTable(
  'garage_whatsapp_pins',
  {
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    phoneNumberId: varchar('phone_number_id', { length: 64 }).notNull(),
    pinCiphertext: text('pin_ciphertext').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ name: 'garage_whatsapp_pins_pkey', columns: [table.vendorId, table.phoneNumberId] })]
)

/** A WhatsApp delivery status that came before Detlio knew the message's id (0089). */
export const metaEarlyStatuses = pgTable(
  'meta_early_statuses',
  {
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    externalId: varchar('external_id', { length: 255 }).notNull(),
    status: text('status').$type<'sent' | 'delivered' | 'read' | 'failed'>().notNull(),
    errorCode: varchar('error_code', { length: 64 }),
    statusAt: timestamp('status_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ name: 'meta_early_statuses_pkey', columns: [table.vendorId, table.externalId, table.status] }),
    index('meta_early_statuses_created_idx').on(table.createdAt),
    check('meta_early_statuses_status_check', sql`${table.status} in ('sent', 'delivered', 'read', 'failed')`),
  ]
)

/** The AI's reads of channel messages per garage per hour (the cap, 0089). */
export const garageEnquiryAiUsage = pgTable(
  'garage_enquiry_ai_usage',
  {
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    hour: timestamp('hour', { withTimezone: true }).notNull(),
    reads: integer('reads').default(0).notNull(),
  },
  (table) => [
    primaryKey({ name: 'garage_enquiry_ai_usage_pkey', columns: [table.vendorId, table.hour] }),
    check('garage_enquiry_ai_usage_reads_check', sql`${table.reads} >= 0`),
  ]
)

/** Meta's data-deletion requests and what became of them (0089). */
export const metaDataDeletions = pgTable(
  'meta_data_deletions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    confirmationCode: varchar('confirmation_code', { length: 40 }).notNull(),
    app: text('app').$type<ChannelName>().notNull(),
    kind: text('kind').$type<'data_deletion' | 'deauthorize'>().default('data_deletion').notNull(),
    metaUserHash: varchar('meta_user_hash', { length: 64 }).notNull(),
    connections: integer('connections').default(0).notNull(),
    messagesDeleted: integer('messages_deleted').default(0).notNull(),
    requestedAt: timestamp('requested_at', { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('meta_data_deletions_code_key').on(table.confirmationCode),
    index('meta_data_deletions_pending_idx').on(table.requestedAt).where(sql`${table.completedAt} is null`),
    check('meta_data_deletions_app_check', sql`${table.app} in ('instagram', 'whatsapp')`),
    check('meta_data_deletions_kind_check', sql`${table.kind} in ('data_deletion', 'deauthorize')`),
  ]
)

const AUTOMATION_KEYS_SQL = sql.raw(
  "('closed_hours', 'price_comment', 'follow_up_nudge', 'booking_confirmation', 'day_before_reminder', 'thanks')"
)

/** A garage's automatic replies (0089). No row: the rule's default (lib/enquiry-automations.ts). */
export const garageEnquiryAutomations = pgTable(
  'garage_enquiry_automations',
  {
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    key: text('key').$type<EnquiryAutomationKey>().notNull(),
    enabled: boolean('enabled').notNull(),
    text: varchar('text', { length: 1000 }),
    settings: jsonb('settings').$type<Record<string, unknown>>().default({}).notNull(),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ name: 'garage_enquiry_automations_pkey', columns: [table.vendorId, table.key] }),
    check('garage_enquiry_automations_key_check', sql`${table.key} in ${AUTOMATION_KEYS_SQL}`),
    check(
      'garage_enquiry_automations_text_check',
      sql`${table.text} is null or char_length(btrim(${table.text})) between 1 and 1000`
    ),
  ]
)

/** One automatic send, claimed before it goes, so it goes once (0089). */
export const garageEnquiryAutomationSends = pgTable(
  'garage_enquiry_automation_sends',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    enquiryId: uuid('enquiry_id')
      .notNull()
      .references(() => garageEnquiries.id, { onDelete: 'cascade' }),
    key: text('key').$type<EnquiryAutomationKey>().notNull(),
    ref: varchar('ref', { length: 128 }).notNull(),
    status: text('status').$type<'claimed' | 'sent' | 'skipped' | 'failed'>().default('claimed').notNull(),
    errorCode: varchar('error_code', { length: 64 }),
    messageId: uuid('message_id').references(() => garageEnquiryMessages.id, { onDelete: 'set null' }),
    // SHA-256 of the words sent (an early Instagram echo of it is recognised).
    textHash: varchar('text_hash', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('garage_enquiry_automation_sends_once_key').on(table.enquiryId, table.key, table.ref),
    index('garage_enquiry_automation_sends_recent_idx').on(table.enquiryId, table.createdAt),
    check('garage_enquiry_automation_sends_key_check', sql`${table.key} in ${AUTOMATION_KEYS_SQL}`),
    check(
      'garage_enquiry_automation_sends_status_check',
      sql`${table.status} in ('claimed', 'sent', 'skipped', 'failed')`
    ),
  ]
)

// ─── Repair & bodywork quotes (0076) ─────────────────────────────────────────

export type RepairQuoteRequestStatus = 'open' | 'booked' | 'cancelled'
export type RepairQuoteStatus = 'waiting' | 'quoted' | 'declined'
export type RepairBriefSource = 'ai' | 'ai_edited' | 'customer'

/** One picture garages see: a customer's photo, or a frame taken from the video on the phone. */
export interface RepairQuotePhoto {
  /** The object KEY in the private bucket (lib/job-photo-storage.ts), never an address. */
  key: string
  kind: 'photo' | 'frame'
}

/** Where the damage is on one of the pictures, as shares of its width and height (0–1). */
export interface RepairQuoteBox {
  image: number
  x: number
  y: number
  w: number
  h: number
}

/**
 * A customer's request for repair quotes (modules/repair-quotes): what is
 * damaged, in a brief garages read, and the private video and pictures.
 * Rules in lib/repair-quotes.ts; CHECKs in drizzle/0076_repair_quotes.sql.
 */
export const repairQuoteRequests = pgTable(
  'repair_quote_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    vehicleId: uuid('vehicle_id').references(() => userVehicles.id, { onDelete: 'set null' }),
    vehicleLabel: varchar('vehicle_label', { length: 120 }).notNull(),
    vehicleType: varchar('vehicle_type', { length: 20 }).$type<'hatchback' | 'sedan' | 'suv'>().notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    area: varchar('area', { length: 80 }),
    note: varchar('note', { length: 140 }).notNull(),
    brief: varchar('brief', { length: 240 }).notNull(),
    damageArea: varchar('damage_area', { length: 80 }),
    damageLabel: varchar('damage_label', { length: 60 }),
    briefSource: varchar('brief_source', { length: 20 }).$type<RepairBriefSource>().notNull(),
    box: jsonb('box').$type<RepairQuoteBox>(),
    videoKey: varchar('video_key', { length: 300 }),
    videoSecs: smallint('video_secs'),
    photos: jsonb('photos').$type<RepairQuotePhoto[]>().default([]).notNull(),
    status: varchar('status', { length: 20 }).$type<RepairQuoteRequestStatus>().default('open').notNull(),
    closesAt: timestamp('closes_at', { withTimezone: true }).notNull(),
    bookedQuoteId: uuid('booked_quote_id').references((): AnyPgColumn => repairQuotes.id, { onDelete: 'set null' }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('repair_quote_requests_user_idx').on(table.userId, table.createdAt),
    index('repair_quote_requests_created_idx').on(table.createdAt),
    check('repair_quote_requests_vehicle_type_check', sql`${table.vehicleType} in ('hatchback', 'sedan', 'suv')`),
    check('repair_quote_requests_status_check', sql`${table.status} in ('open', 'booked', 'cancelled')`),
    check('repair_quote_requests_brief_source_check', sql`${table.briefSource} in ('ai', 'ai_edited', 'customer')`),
    check('repair_quote_requests_note_check', sql`char_length(btrim(${table.note})) between 1 and 140`),
    check('repair_quote_requests_brief_check', sql`char_length(btrim(${table.brief})) between 1 and 240`),
    check(
      'repair_quote_requests_video_secs_check',
      sql`${table.videoSecs} is null or (${table.videoKey} is not null and ${table.videoSecs} between 1 and 30)`
    ),
    check('repair_quote_requests_media_check', sql`${table.videoKey} is not null or jsonb_array_length(${table.photos}) > 0`),
    check('repair_quote_requests_booked_check', sql`${table.bookedQuoteId} is null or ${table.status} = 'booked'`),
    check('repair_quote_requests_cancelled_check', sql`(${table.status} = 'cancelled') = (${table.cancelledAt} is not null)`),
  ]
)

/** One garage asked about a repair request: its clock, its answer, and the visit booked from it. */
export const repairQuotes = pgTable(
  'repair_quotes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requestId: uuid('request_id')
      .notNull()
      .references(() => repairQuoteRequests.id, { onDelete: 'cascade' }),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    distanceKm: decimal('distance_km', { precision: 6, scale: 1 }).notNull(),
    respondBy: timestamp('respond_by', { withTimezone: true }).notNull(),
    status: varchar('status', { length: 20 }).$type<RepairQuoteStatus>().default('waiting').notNull(),
    priceFrom: integer('price_from'),
    priceTo: integer('price_to'),
    days: smallint('days'),
    needsInspection: boolean('needs_inspection'),
    note: varchar('note', { length: 200 }),
    declineReason: varchar('decline_reason', { length: 200 }),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    answeredBy: uuid('answered_by').references(() => users.id, { onDelete: 'set null' }),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('repair_quotes_request_vendor_key').on(table.requestId, table.vendorId),
    index('repair_quotes_vendor_idx').on(table.vendorId, table.createdAt),
    uniqueIndex('repair_quotes_booking_id_key').on(table.bookingId).where(sql`${table.bookingId} is not null`),
    check('repair_quotes_status_check', sql`${table.status} in ('waiting', 'quoted', 'declined')`),
    check('repair_quotes_answer_check', sql`(${table.status} = 'waiting') = (${table.answeredAt} is null)`),
    check(
      'repair_quotes_quoted_check',
      sql`(${table.status} = 'quoted') = (${table.priceFrom} is not null and ${table.priceTo} is not null and ${table.days} is not null and ${table.needsInspection} is not null)`
    ),
    check(
      'repair_quotes_price_check',
      sql`${table.priceFrom} is null or (${table.priceFrom} > 0 and ${table.priceTo} >= ${table.priceFrom} and ${table.priceTo} <= 500000)`
    ),
    check('repair_quotes_days_check', sql`${table.days} is null or ${table.days} between 1 and 30`),
    check('repair_quotes_booking_check', sql`${table.bookingId} is null or ${table.status} = 'quoted'`),
  ]
)

// ─── Shine Score (0078) ──────────────────────────────────────────────────────
//
// A free cleanliness score from four photos, and a finished job's before and
// after score from the garage's photos, behind SHINE_SCORE_ENABLED. Rules and
// numbers in lib/shine-score.ts (SHINE_RULES).

export type ShineScanStatus = 'scoring' | 'scored' | 'failed'

/**
 * A customer's scans. The day's free scans count the scored ones (a failed
 * one never uses one up). The whole row and its private photos are deleted
 * after SHINE_RULES.keepDays; a deleted account's rows stay until then
 * (user_id SET NULL) so the sweep still finds and deletes their photos.
 */
export const shineScans = pgTable(
  'shine_scans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    istDay: date('ist_day').notNull(),
    status: text('status').$type<ShineScanStatus>().default('scoring').notNull(),
    overall: smallint('overall'),
    scores: jsonb('scores').$type<Record<string, number>>(),
    findings: jsonb('findings').$type<Array<{ text: string; area: string }>>(),
    summary: varchar('summary', { length: 160 }),
    suggestion: varchar('suggestion', { length: 160 }),
    photoKeys: text('photo_keys').array().default(sql`'{}'::text[]`).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    scoredAt: timestamp('scored_at', { withTimezone: true }),
  },
  (table) => [
    index('shine_scans_user_day_idx').on(table.userId, table.istDay),
    index('shine_scans_created_at_idx').on(table.createdAt),
    check('shine_scans_status_check', sql`${table.status} in ('scoring', 'scored', 'failed')`),
    check('shine_scans_overall_check', sql`${table.overall} is null or ${table.overall} between 0 and 100`),
    check(
      'shine_scans_scored_check',
      sql`(${table.status} = 'scored') = (${table.overall} is not null and ${table.scores} is not null and ${table.scoredAt} is not null)`
    ),
  ]
)

export type ShineJobStatus = 'scoring' | 'scored' | 'no_match' | 'failed'
export type ShineReviewStatus = 'new' | 'looks_fine' | 'followed_up'

/**
 * One per finished booking: the before and after scores of the areas both
 * sets of garage photos show (`areas`), or why there are none. An
 * after-score under SHINE_RULES.lowAfterScore starts as review 'new' for
 * Admin → Issues → Shine checks; a person marks it Looks fine or Followed
 * up. Never read to mark down, strike or pause a garage.
 */
export const shineJobScores = pgTable(
  'shine_job_scores',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    vendorId: uuid('vendor_id').references(() => vendors.id, { onDelete: 'set null' }),
    status: text('status').$type<ShineJobStatus>().default('scoring').notNull(),
    attempts: smallint('attempts').default(1).notNull(),
    areas: text('areas').array().default(sql`'{}'::text[]`).notNull(),
    beforeOverall: smallint('before_overall'),
    afterOverall: smallint('after_overall'),
    beforeScores: jsonb('before_scores').$type<Record<string, number>>(),
    afterScores: jsonb('after_scores').$type<Record<string, number>>(),
    findings: jsonb('findings').$type<Array<{ text: string; area: string }>>(),
    reviewStatus: text('review_status').$type<ShineReviewStatus>(),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewedBy: varchar('reviewed_by', { length: 100 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    scoredAt: timestamp('scored_at', { withTimezone: true }),
  },
  (table) => [
    unique('shine_job_scores_booking_id_unique').on(table.bookingId),
    index('shine_job_scores_review_idx')
      .on(table.reviewStatus, table.scoredAt)
      .where(sql`${table.reviewStatus} is not null`),
    check('shine_job_scores_status_check', sql`${table.status} in ('scoring', 'scored', 'no_match', 'failed')`),
    check(
      'shine_job_scores_overall_check',
      sql`(${table.beforeOverall} is null or ${table.beforeOverall} between 0 and 100) and (${table.afterOverall} is null or ${table.afterOverall} between 0 and 100)`
    ),
    check(
      'shine_job_scores_scored_check',
      sql`(${table.status} = 'scored') = (${table.beforeOverall} is not null and ${table.afterOverall} is not null and ${table.scoredAt} is not null)`
    ),
    check(
      'shine_job_scores_review_status_check',
      sql`${table.reviewStatus} is null or ${table.reviewStatus} in ('new', 'looks_fine', 'followed_up')`
    ),
    check(
      'shine_job_scores_reviewed_check',
      sql`(${table.reviewStatus} in ('looks_fine', 'followed_up')) = (${table.reviewedAt} is not null and ${table.reviewedBy} is not null) or ${table.reviewStatus} is null`
    ),
  ]
)

// Service templates (0082): the ready-made services behind the admin
// editor's "Add from template", managed at Settings → Service templates and
// added to with "Save as template" on any garage's service. Never a price:
// every garage sets its own. `key` and `position` are the built-ins' (seeded
// from the old code list, in its order); the team's own have neither and
// follow, oldest first. Off hides one from the editor; Delete is soft, and
// the name is unique in any case among those not deleted. Admin only:
// garages do not see these yet. Every change is in admin_audit_log.
export const serviceTemplates = pgTable(
  'service_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    key: varchar('key', { length: 60 }),
    position: integer('position'),
    name: varchar('name', { length: 80 }).notNull(),
    category: serviceCategoryEnum('category').notNull(),
    durationMins: integer('duration_mins').notNull(),
    pricingType: servicePricingTypeEnum('pricing_type').notNull(),
    description: text('description').notNull(),
    isOn: boolean('is_on').default(true).notNull(),
    builtIn: boolean('built_in').default(false).notNull(),
    createdByAdmin: varchar('created_by_admin', { length: 100 }),
    updatedByAdmin: varchar('updated_by_admin', { length: 100 }),
    sourceVendorId: uuid('source_vendor_id').references(() => vendors.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('service_templates_key_key').on(table.key),
    uniqueIndex('service_templates_name_key')
      .on(sql`lower(btrim(${table.name}))`)
      .where(sql`${table.deletedAt} is null`),
    check('service_templates_name_check', sql`length(btrim(${table.name})) > 0`),
    check('service_templates_category_check', sql`${table.category}::text <> 'package'`),
    check('service_templates_duration_check', sql`${table.durationMins} between 1 and 10080`),
    check('service_templates_description_check', sql`length(btrim(${table.description})) between 1 and 500`),
  ]
)

export type ServiceTemplateRecord = typeof serviceTemplates.$inferSelect

// Luxury car specialists (0083): a garage's application for the badge, one
// row per garage, sent again in place (after "Asked for more", a decline's
// wait or a removal). `status`: review, more, approved, declined, removed.
// `photos`: [{ url, caption }] in the public bucket under
// vendors/<id>/luxury/, seen only by admin. `team_note`: the team's words on
// Ask for more, Decline or Remove, read by the garage. `sent_at` is its place
// in the queue. Rules in lib/luxury.ts; every decision in admin_audit_log.
export const luxuryApplications = pgTable(
  'luxury_applications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    status: text('status').$type<'review' | 'more' | 'approved' | 'declined' | 'removed'>().default('review').notNull(),
    brands: text('brands').array().notNull(),
    photos: jsonb('photos').$type<Array<{ url: string; caption: string | null }>>().default([]).notNull(),
    coveredBay: boolean('covered_bay').notNull(),
    products: text('products'),
    staff: text('staff'),
    teamNote: text('team_note'),
    decidedBy: varchar('decided_by', { length: 100 }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }).defaultNow().notNull(),
    timesSent: integer('times_sent').default(1).notNull(),
    sentBy: uuid('sent_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('luxury_applications_vendor_key').on(table.vendorId),
    index('luxury_applications_status_idx').on(table.status, table.sentAt),
    check(
      'luxury_applications_status_check',
      sql`${table.status} in ('review', 'more', 'approved', 'declined', 'removed')`
    ),
    check('luxury_applications_brands_check', sql`cardinality(${table.brands}) >= 1`),
    check('luxury_applications_photos_check', sql`jsonb_typeof(${table.photos}) = 'array'`),
    check('luxury_applications_products_check', sql`${table.products} is null or length(${table.products}) <= 300`),
    check('luxury_applications_staff_check', sql`${table.staff} is null or length(${table.staff}) <= 200`),
    check('luxury_applications_note_check', sql`${table.teamNote} is null or length(${table.teamNote}) <= 300`),
    check('luxury_applications_times_check', sql`${table.timesSent} >= 1`),
  ]
)

export type LuxuryApplicationRecord = typeof luxuryApplications.$inferSelect

// ─── Staff leave / delete-account requests (0084) ────────────────────────────

/**
 * A garage staff login's "Leave this garage" or "Delete my account" (0084,
 * modules/account-exit): a request with a reason the Detlio team approves or
 * declines in admin, like the owner's Close my garage. The person can cancel
 * it until then. One open per person, kind and garage, and one open delete
 * per person (partial unique indexes).
 */
export const accountExitRequests = pgTable(
  'account_exit_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<'leave' | 'delete'>().notNull(),
    reason: varchar('reason', { length: 500 }).notNull(),
    status: text('status').$type<'open' | 'cancelled' | 'approved' | 'declined'>().default('open').notNull(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    teamNote: varchar('team_note', { length: 500 }),
    decidedBy: varchar('decided_by', { length: 100 }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('account_exit_requests_open_key')
      .on(table.userId, table.vendorId, table.kind)
      .where(sql`${table.status} = 'open'`),
    uniqueIndex('account_exit_requests_open_delete_key')
      .on(table.userId)
      .where(sql`${table.status} = 'open' and ${table.kind} = 'delete'`),
    index('account_exit_requests_vendor_status_idx').on(table.vendorId, table.status),
    index('account_exit_requests_status_created_idx').on(table.status, table.createdAt),
    check('account_exit_requests_kind_check', sql`${table.kind} in ('leave', 'delete')`),
    check('account_exit_requests_status_check', sql`${table.status} in ('open', 'cancelled', 'approved', 'declined')`),
    check('account_exit_requests_reason_check', sql`char_length(btrim(${table.reason})) between 3 and 500`),
    check('account_exit_requests_cancelled_check', sql`(${table.status} = 'cancelled') = (${table.cancelledAt} is not null)`),
    check(
      'account_exit_requests_decided_check',
      sql`(${table.status} in ('approved', 'declined')) = (${table.decidedAt} is not null and ${table.decidedBy} is not null)`
    ),
    check(
      'account_exit_requests_note_check',
      sql`(${table.status} = 'declined') = (${table.teamNote} is not null and char_length(btrim(${table.teamNote})) >= 1)`
    ),
  ]
)

export type AccountExitRequestRecord = typeof accountExitRequests.$inferSelect
