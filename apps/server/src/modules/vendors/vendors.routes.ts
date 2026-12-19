import { accountExitRoutes } from '../account-exit/account-exit.routes.js'
import { garageClosureRoutes } from '../garage-closure/garage-closure.routes.js'
import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import {
  authMiddleware,
  requireCustomer,
} from '../../middleware/auth.middleware.js'
import {
  requireVendorRole,
  resolveTenant,
  type TenantVariables,
} from '../../middleware/tenant.middleware.js'
import { vendorFinalBillRoutes } from '../booking-charges/booking-charges.routes.js'
import { jobPhotosRoutes } from '../job-photos/job-photos.routes.js'
import { conditionCheckRoutes } from '../condition-check/condition-check.routes.js'
import { vendorTimeProposalRoutes } from '../time-proposals/time-proposals.routes.js'
import { membersRoutes } from '../members/members.routes.js'
import { vendorEarningsRoutes } from '../payouts/payouts.routes.js'
import { garageMediaRoutes } from '../service-media/service-media.routes.js'
import { garageDocumentRoutes } from '../vendor-documents/vendor-documents.routes.js'
import { garagePushRoutes } from '../push/push.routes.js'
import { garageCertificationRoutes } from '../certification/certification.routes.js'
import { garageAgreementRoutes } from '../agreements/agreements.routes.js'
import { garageTierRoutes } from '../tiers/tiers.routes.js'
import { garageLuxuryRoutes } from '../luxury/luxury.routes.js'
import { garagePickupFeeRoutes } from '../pickup-fees/pickup-fees.routes.js'
import { garageOwnLinkRoutes } from '../own-link/own-link.routes.js'
import { garageGuaranteeRoutes } from '../guarantee/guarantee.routes.js'
import { garageBookingRequestRoutes } from '../booking-requests/booking-requests.routes.js'
import { garageRepairQuoteRoutes } from '../repair-quotes/repair-quotes.routes.js'
import { garageReviewRoutes } from '../reviews/reviews.routes.js'
import { garageBookRoutes } from '../garage-book/garage-book.routes.js'
import { enquiriesRoutes } from '../enquiries/enquiries.routes.js'
import { garageChannelRoutes } from '../enquiry-channels/enquiry-channels.routes.js'
import * as vendorsController from './vendors.controller.js'
import {
  createClosureSchema,
  listClosuresQuerySchema,
  createPhotoSchema,
  createPackageSchema,
  createServiceAreaSchema,
  createServiceSchema,
  createVendorSchema,
  earningsQuerySchema,
  listPublicVendorsQuerySchema,
  logoUploadUrlSchema,
  nextFreeQuerySchema,
  pauseBookingsSchema,
  photoUploadUrlSchema,
  reorderPhotosSchema,
  photoOrderSchema,
  serviceImageParamSchema,
  serviceImageUploadUrlSchema,
  setLogoSchema,
  resourceIdParamSchema,
  rescheduleSlotsParamSchema,
  setWorkingHoursSchema,
  slotsQuerySchema,
  createAddOnSchema,
  toggleServiceActiveSchema,
  updateAddOnSchema,
  updateJobTypesSchema,
  updatePackageSchema,
  updateServiceSchema,
  updateSlotIntervalSchema,
  updateVendorSchema,
  vendorIdParamSchema,
  doorstepAreaSchema,
} from './vendors.validation.js'
import { addPhotoSchema } from '../service-media/service-media.validation.js'

export const vendorsRoutes = new Hono<{ Variables: TenantVariables }>()

// Every /me route resolves the active company from the session or the
// X-Vendor-Id header before the handler runs. `/me` is unchanged as a path —
// what it means is now "the company I am acting as", not "the company I own".
//
// Default deny: the shared chain is vendor_admin-only, so a route added to this
// file is never accidentally exposed to operators. Widening is deliberate, and
// there is exactly one widened route below (plus the job records mounted under
// /me/bookings, which widen in their own files).
const tenantMiddleware = [
  authMiddleware,
  resolveTenant,
  requireVendorRole('vendor_admin'),
] as const

// Reading the company profile is the one thing an operator needs from this
// module: the vendor app renders the business name and logo in its shell on
// every screen, including the job list. Writing it (PATCH /me) stays admin-only,
// as does everything else here — money, settings, catalogue and members.
const anyMemberMiddleware = [
  authMiddleware,
  resolveTenant,
  requireVendorRole('vendor_admin', 'vendor_operator'),
] as const

vendorsRoutes.get(
  '/',
  zValidator('query', listPublicVendorsQuerySchema),
  (c) => vendorsController.listPublicVendors(c, c.req.valid('query'))
)

// "Next free" for the garage list's cards (customer UI round): up to 20
// garages in one ask, public like the list. Registered before '/:id', which
// would otherwise take "next-free" for an id.
vendorsRoutes.get(
  '/next-free',
  zValidator('query', nextFreeQuerySchema),
  (c) => vendorsController.getNextFree(c, c.req.valid('query'))
)

vendorsRoutes.post(
  '/',
  authMiddleware,
  zValidator('json', createVendorSchema),
  (c) => vendorsController.createVendor(c, c.req.valid('json'))
)

vendorsRoutes.get('/me', ...anyMemberMiddleware, vendorsController.getMyVendor)
vendorsRoutes.patch(
  '/me',
  ...tenantMiddleware,
  zValidator('json', updateVendorSchema),
  (c) => vendorsController.updateVendor(c, c.req.valid('json'))
)
vendorsRoutes.patch(
  '/me/job-types',
  ...tenantMiddleware,
  zValidator('json', updateJobTypesSchema),
  (c) => vendorsController.updateJobTypes(c, c.req.valid('json'))
)
// The garage's own setup checklist, "x of y" (P-08): owner seat only, as
// everything else here.
vendorsRoutes.get('/me/readiness', ...tenantMiddleware, vendorsController.getMyReadiness)
vendorsRoutes.patch(
  '/me/slot-interval',
  ...tenantMiddleware,
  zValidator('json', updateSlotIntervalSchema),
  (c) => vendorsController.updateSlotInterval(c, c.req.valid('json'))
)

// The only endpoint that serves money. Everything an operator must not see —
// the payout split, the discount breakdown and every aggregate — lives behind
// this one role check, rather than being conditionally stripped from a shared
// booking payload.
vendorsRoutes.get(
  '/me/earnings',
  ...tenantMiddleware,
  zValidator('query', earningsQuerySchema),
  (c) => vendorsController.getEarnings(c, c.req.valid('query'))
)

// The team screen. Nested here so it inherits the /vendors/me prefix — the
// company it acts on is the one resolveTenant produced, never a path parameter.
vendorsRoutes.route('/me/members', membersRoutes)
// "Close my garage" (0066): the owner asks Detlio to close the garage.
vendorsRoutes.route('/me/closure', garageClosureRoutes)
// Staff leave / delete-account requests (0084): Detlio approves them.
vendorsRoutes.route('/me/exit-requests', accountExitRoutes)

// The Earnings statement (GET /me/earnings/statement): each booking's
// commission, share and payout. vendor_admin only in its own file, like the
// summary above, and nested for the same reason as the team screen.
vendorsRoutes.route('/me/earnings', vendorEarningsRoutes)

// A job's records: before/after photos and the final bill of an inspection
// job. Nested here for the same reason as the team screen. Both are widened
// to operators in their own files, deliberately — the people who do the work
// take the photos and write the bill.
vendorsRoutes.route('/me/bookings', jobPhotosRoutes)
// The car condition check (0075): /me/bookings/:id/condition/….
vendorsRoutes.route('/me/bookings', conditionCheckRoutes)
vendorsRoutes.route('/me/bookings', vendorFinalBillRoutes)
vendorsRoutes.route('/me/bookings', vendorTimeProposalRoutes)

// A service's video and the photo-and-video block's config. vendor_admin only
// in its own file, like the service image routes below. Photos keep their
// /me/services/:id/images routes, which share the same rules.
vendorsRoutes.route('/me', garageMediaRoutes)

// The garage's documents for Detlio to verify (0043): owner seat only, in
// its own file, and every route but /config a 404 while R2_DOCS_BUCKET is
// unset. Nested for the same reason as the team screen.
vendorsRoutes.route('/me/documents', garageDocumentRoutes)

// New-booking alerts on this device (0044): widened to operators in its own
// file (the people at the counter need them), every route but /config a 404
// while VAPID is unset. Nested for the same reason as the team screen.
vendorsRoutes.route('/me/push', garagePushRoutes)

// Detlio Certified (0048): the garage's own standing against the standards,
// owner seat only, in its own file. Nested for the same reason as the team
// screen.
vendorsRoutes.route('/me/certification', garageCertificationRoutes)

// Bronze / Silver / Gold (0063): the garage's own tier and what the next one
// takes ("Your tier" on Home), and the garage agreement it reads and accepts.
// Owner seat only, in their own files. Nested for the same reason as the
// team screen.
vendorsRoutes.route('/me/tier', garageTierRoutes)
// The pickup fee (0079): Settings → Hours → Pickup & drop → Pickup fee.
vendorsRoutes.route('/me/pickup-fee', garagePickupFeeRoutes)
vendorsRoutes.route('/me/agreement', garageAgreementRoutes)
// Luxury car specialists (0083): Settings → Profile → Luxury car specialist.
// Owner seat only, in its own file.
vendorsRoutes.route('/me/luxury', garageLuxuryRoutes)
// A Detlio pay link for one of the garage's own customers (0087): its
// bookings carry the online payment fee instead of commission. Owner seat
// only, in its own file; the Enquiries screens call it.
vendorsRoutes.route('/me/own-links', garageOwnLinkRoutes)

// Detlio Guarantee (0051): the garage's free redo claims, owner seat only, in
// its own file, every route a 404 while GUARANTEE_ENABLED is off. Nested for
// the same reason as the team screen.
vendorsRoutes.route('/me/guarantee', garageGuaranteeRoutes)

// Requests from customers just outside the garage's reach (customer reach,
// 0062): widened to operators in its own file (the counter answers them, as
// it does new bookings); what one earns is the owner seat's alone. Nested
// for the same reason as the team screen.
vendorsRoutes.route('/me/requests', garageBookingRequestRoutes)
// Repair & bodywork quotes (0076), answered beside visit requests: its own
// file, operators too, every route a 404 while REPAIR_QUOTES_ENABLED is off.
vendorsRoutes.route('/me/repair-quotes', garageRepairQuoteRoutes)

// The garage's reviews (0065): its score, its one public reply to each and
// reporting one to the team. Owner seat only, in its own file. Nested for the
// same reason as the team screen.
vendorsRoutes.route('/me/reviews', garageReviewRoutes)

// Garage Book (0072): the garage's own book — walk-ins, its own customers,
// reminders, money owed, stats. Widened to operators in its own file, with
// every money figure left out for them; Money owed, Stats and the Excel are
// the owner seat's. Every route a 404 while GARAGE_BOOK is off.
vendorsRoutes.route('/me/book', garageBookRoutes)

// Enquiries (0088): the people who asked but haven't booked, inside Garage
// Book. Every route a 404 unless GARAGE_BOOK and ENQUIRIES are both on.
// Instagram and WhatsApp (0089) first: their fixed paths (/channels,
// /automations, /connect/…) must win over Part A's `/:id`.
vendorsRoutes.route('/me/book/enquiries', garageChannelRoutes)
vendorsRoutes.route('/me/book/enquiries', enquiriesRoutes)

vendorsRoutes.get(
  '/me/working-hours',
  ...tenantMiddleware,
  vendorsController.getWorkingHours
)
vendorsRoutes.put(
  '/me/working-hours',
  ...tenantMiddleware,
  zValidator('json', setWorkingHoursSchema),
  (c) => vendorsController.setWorkingHours(c, c.req.valid('json'))
)

// Holidays and pausing. Admin-only like every other setting: either one
// changes what customers can book, which is an owner's call.
vendorsRoutes.get(
  '/me/closures',
  ...tenantMiddleware,
  zValidator('query', listClosuresQuerySchema),
  (c) => vendorsController.listMyClosures(c, c.req.valid('query'))
)
vendorsRoutes.post(
  '/me/closures',
  ...tenantMiddleware,
  zValidator('json', createClosureSchema),
  (c) => vendorsController.addClosure(c, c.req.valid('json'))
)
vendorsRoutes.delete(
  '/me/closures/:id',
  ...tenantMiddleware,
  zValidator('param', resourceIdParamSchema),
  (c) => vendorsController.removeClosure(c, c.req.valid('param').id)
)
vendorsRoutes.post(
  '/me/pause',
  ...tenantMiddleware,
  zValidator('json', pauseBookingsSchema),
  (c) => vendorsController.pauseBookings(c, c.req.valid('json'))
)
vendorsRoutes.post(
  '/me/resume',
  ...tenantMiddleware,
  vendorsController.resumeBookings
)

// Drawn doorstep coverage. Overrides doorstepRadiusKm when set, because real
// coverage is rarely a circle — a river or a highway cuts it.
vendorsRoutes.get(
  '/me/doorstep-area',
  ...tenantMiddleware,
  vendorsController.getDoorstepArea
)

vendorsRoutes.put(
  '/me/doorstep-area',
  ...tenantMiddleware,
  zValidator('json', doorstepAreaSchema),
  (c) => vendorsController.setDoorstepArea(c, c.req.valid('json'))
)

vendorsRoutes.get(
  '/me/service-areas',
  ...tenantMiddleware,
  vendorsController.listServiceAreas
)
vendorsRoutes.post(
  '/me/service-areas',
  ...tenantMiddleware,
  zValidator('json', createServiceAreaSchema),
  (c) => vendorsController.createServiceArea(c, c.req.valid('json'))
)
vendorsRoutes.delete(
  '/me/service-areas/:id',
  ...tenantMiddleware,
  zValidator('param', resourceIdParamSchema),
  (c) => vendorsController.deleteServiceArea(c, c.req.valid('param').id)
)

vendorsRoutes.post(
  '/me/logo/upload-url',
  ...tenantMiddleware,
  zValidator('json', logoUploadUrlSchema),
  (c) => vendorsController.createLogoUploadUrl(c, c.req.valid('json'))
)
vendorsRoutes.put(
  '/me/logo',
  ...tenantMiddleware,
  zValidator('json', setLogoSchema),
  (c) => vendorsController.setLogo(c, c.req.valid('json'))
)
vendorsRoutes.delete('/me/logo', ...tenantMiddleware, vendorsController.deleteLogo)

vendorsRoutes.get(
  '/me/photos',
  ...tenantMiddleware,
  vendorsController.listPhotos
)
vendorsRoutes.post(
  '/me/photos/upload-url',
  ...tenantMiddleware,
  zValidator('json', photoUploadUrlSchema),
  (c) => vendorsController.createPhotoUploadUrl(c, c.req.valid('json'))
)
vendorsRoutes.post(
  '/me/photos',
  ...tenantMiddleware,
  zValidator('json', createPhotoSchema),
  (c) => vendorsController.addPhoto(c, c.req.valid('json'))
)
vendorsRoutes.patch(
  '/me/photos/order',
  ...tenantMiddleware,
  zValidator('json', reorderPhotosSchema),
  (c) => vendorsController.reorderPhotos(c, c.req.valid('json'))
)
// "Make cover" and the arrows: the whole gallery in its new order (lib/photo-order.ts).
// The owner seat only, like adding and deleting photos.
vendorsRoutes.put(
  '/me/photos/order',
  ...tenantMiddleware,
  zValidator('json', photoOrderSchema),
  (c) => vendorsController.setPhotoOrder(c, c.req.valid('json'))
)
vendorsRoutes.delete(
  '/me/photos/:id',
  ...tenantMiddleware,
  zValidator('param', resourceIdParamSchema),
  (c) => vendorsController.deletePhoto(c, c.req.valid('param').id)
)

// Add-ons (0068): small extras that go with any service. Their own routes, so
// the service routes above stay as older clients read them. Same tenant rules.
vendorsRoutes.get(
  '/me/add-ons',
  ...tenantMiddleware,
  vendorsController.listMyAddOns
)
vendorsRoutes.post(
  '/me/add-ons',
  ...tenantMiddleware,
  zValidator('json', createAddOnSchema),
  (c) => vendorsController.createAddOn(c, c.req.valid('json'))
)
vendorsRoutes.patch(
  '/me/add-ons/:id',
  ...tenantMiddleware,
  zValidator('param', resourceIdParamSchema),
  zValidator('json', updateAddOnSchema),
  (c) => vendorsController.updateAddOn(c, c.req.valid('param').id, c.req.valid('json'))
)
vendorsRoutes.delete(
  '/me/add-ons/:id',
  ...tenantMiddleware,
  zValidator('param', resourceIdParamSchema),
  (c) => vendorsController.deleteAddOn(c, c.req.valid('param').id)
)

vendorsRoutes.get(
  '/me/services',
  ...tenantMiddleware,
  vendorsController.listMyServices
)
vendorsRoutes.post(
  '/me/services',
  ...tenantMiddleware,
  zValidator('json', createServiceSchema),
  (c) => vendorsController.createService(c, c.req.valid('json'))
)
vendorsRoutes.patch(
  '/me/services/:id/active',
  ...tenantMiddleware,
  zValidator('param', resourceIdParamSchema),
  zValidator('json', toggleServiceActiveSchema),
  (c) =>
    vendorsController.toggleServiceActive(
      c,
      c.req.valid('param').id,
      c.req.valid('json')
    )
)
vendorsRoutes.patch(
  '/me/services/:id',
  ...tenantMiddleware,
  zValidator('param', resourceIdParamSchema),
  zValidator('json', updateServiceSchema),
  (c) =>
    vendorsController.updateService(
      c,
      c.req.valid('param').id,
      c.req.valid('json')
    )
)
vendorsRoutes.delete(
  '/me/services/:id',
  ...tenantMiddleware,
  zValidator('param', resourceIdParamSchema),
  (c) => vendorsController.deleteService(c, c.req.valid('param').id)
)

// Service photos. Registered after the plain service routes above; the extra
// path segment keeps them from colliding with /me/services/:id. Adding one
// needs the privacy tick (`consent: true`); the delete removes a video too.
vendorsRoutes.post(
  '/me/services/:id/images/upload-url',
  ...tenantMiddleware,
  zValidator('param', resourceIdParamSchema),
  zValidator('json', serviceImageUploadUrlSchema),
  (c) =>
    vendorsController.createServiceImageUploadUrl(
      c,
      c.req.valid('param').id,
      c.req.valid('json')
    )
)
vendorsRoutes.post(
  '/me/services/:id/images',
  ...tenantMiddleware,
  zValidator('param', resourceIdParamSchema),
  zValidator('json', addPhotoSchema),
  (c) =>
    vendorsController.addServiceImage(
      c,
      c.req.valid('param').id,
      c.req.valid('json')
    )
)
vendorsRoutes.delete(
  '/me/services/:id/images/:imageId',
  ...tenantMiddleware,
  zValidator('param', serviceImageParamSchema),
  (c) =>
    vendorsController.deleteServiceImage(
      c,
      c.req.valid('param').id,
      c.req.valid('param').imageId
    )
)

vendorsRoutes.get(
  '/me/packages',
  ...tenantMiddleware,
  vendorsController.listMyPackages
)
vendorsRoutes.post(
  '/me/packages',
  ...tenantMiddleware,
  zValidator('json', createPackageSchema),
  (c) => vendorsController.createPackage(c, c.req.valid('json'))
)
vendorsRoutes.patch(
  '/me/packages/:id',
  ...tenantMiddleware,
  zValidator('param', resourceIdParamSchema),
  zValidator('json', updatePackageSchema),
  (c) =>
    vendorsController.updatePackage(
      c,
      c.req.valid('param').id,
      c.req.valid('json')
    )
)
vendorsRoutes.delete(
  '/me/packages/:id',
  ...tenantMiddleware,
  zValidator('param', resourceIdParamSchema),
  (c) => vendorsController.deletePackage(c, c.req.valid('param').id)
)

vendorsRoutes.get(
  '/:id/slots',
  zValidator('query', slotsQuerySchema),
  zValidator('param', vendorIdParamSchema),
  (c) =>
    vendorsController.getAvailableSlots(
      c,
      c.req.valid('param').id,
      c.req.valid('query')
    )
)
// The same list for moving a booking the customer already has, which must
// not count against itself. Signed in, because it names a booking: the
// service answers 404 unless it is the caller's own, at this garage.
vendorsRoutes.get(
  '/:id/slots/reschedule/:bookingId',
  authMiddleware,
  requireCustomer,
  zValidator('query', slotsQuerySchema),
  zValidator('param', rescheduleSlotsParamSchema),
  (c) =>
    vendorsController.getRescheduleSlots(
      c,
      c.req.valid('param').id,
      c.req.valid('param').bookingId,
      c.req.valid('query')
    )
)
vendorsRoutes.get(
  '/:id/services',
  zValidator('param', vendorIdParamSchema),
  (c) => vendorsController.listPublicServices(c, c.req.valid('param').id)
)
vendorsRoutes.get(
  '/:id/add-ons',
  zValidator('param', vendorIdParamSchema),
  (c) => vendorsController.listPublicAddOns(c, c.req.valid('param').id)
)
vendorsRoutes.get(
  '/:id/packages',
  zValidator('param', vendorIdParamSchema),
  (c) => vendorsController.listPublicPackages(c, c.req.valid('param').id)
)
vendorsRoutes.get(
  '/:id/working-hours',
  zValidator('param', vendorIdParamSchema),
  (c) => vendorsController.getPublicWorkingHours(c, c.req.valid('param').id)
)
// Upcoming holidays, so the customer's picker greys them out up front. A
// sibling of working-hours rather than a field on it: that one is an array
// every client already reads as-is.
vendorsRoutes.get(
  '/:id/closures',
  zValidator('param', vendorIdParamSchema),
  (c) => vendorsController.getPublicClosures(c, c.req.valid('param').id)
)
vendorsRoutes.get('/:id', zValidator('param', vendorIdParamSchema), (c) =>
  vendorsController.getPublicVendor(c, c.req.valid('param').id)
)
