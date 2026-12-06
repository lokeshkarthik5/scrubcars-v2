import { z } from 'zod'
import { ADD_ON_LIMITS, MAX_BOOKING_LINES, MAX_SERVICE_LINES } from '../../lib/add-ons.js'
import { GARAGE_CANCEL_RULES } from '../../lib/garage-cancel.js'
import { OWN_LINK_TOKEN_MAX_LENGTH } from '../../lib/own-link.js'

export const bookingStatusSchema = z.enum([
  'pending',
  'confirmed',
  'in_progress',
  'completed',
  'cancelled',
  'rescheduled',
])

export const bookingTypeSchema = z.enum(['doorstep', 'dropin', 'pickup'])
// Every mode is bookable. Doorstep and pickup & drop additionally require
// `addressId` (where the crew goes, or where the car is collected from),
// which `createBookingSchema` enforces below rather than leaving to the
// service — a request with no address is malformed, not a business-rule
// failure.
export const createBookingTypeSchema = bookingTypeSchema

export const paymentMethodSchema = z.enum(['online', 'cash'])

export const listMyBookingsQuerySchema = z.object({
  status: bookingStatusSchema.optional(),
  booking_type: bookingTypeSchema.optional(),
})

export const listVendorBookingsQuerySchema = z.object({
  status: z
    .enum(['pending', 'confirmed', 'in_progress', 'completed', 'cancelled'])
    .optional(),
})

export const bookingIdParamSchema = z.object({
  id: z.string().uuid(),
})

export const cancelBookingSchema = z.object({
  reason: z.string().trim().max(500).optional(),
})

// The garage cancelling a booking it accepted (0066): the reason is
// required, for the team (lib/garage-cancel.ts says the bounds).
export const garageCancelSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(GARAGE_CANCEL_RULES.reasonMinLength, 'Say why you are cancelling')
      .max(GARAGE_CANCEL_RULES.reasonMaxLength),
  })
  .strict()

export const rescheduleBookingSchema = z.object({
  scheduledAt: z.string().datetime(),
  reason: z.string().trim().max(500).optional(),
})

// A booking can carry several services, but not an unbounded number: the
// duration is their sum, and past a handful nothing fits inside a working day
// anyway. The cap is here rather than in the UI so the API is bounded too.
// Add-ons travel in the same list with a limit of their own, so the schema can
// only bound the two together; resolveBookingDraft counts each (lineCapRefusal).
export const MAX_SERVICES_PER_BOOKING = MAX_SERVICE_LINES
const TOO_MANY_LINES = `A booking can include at most ${MAX_SERVICE_LINES} services and ${ADD_ON_LIMITS.perBooking} add-ons`

export const createBookingSchema = z
  .object({
    vendorId: z.string().uuid(),
    // `serviceId` is the old single-service shape, still accepted so a client
    // that has not been updated keeps working. Exactly one of the two must be
    // present; both normalise to `serviceIds` below, and nothing downstream
    // knows there were ever two shapes.
    serviceId: z.string().uuid().optional(),
    serviceIds: z
      .array(z.string().uuid())
      .min(1)
      .max(MAX_BOOKING_LINES, TOO_MANY_LINES)
      .optional(),
    vehicleId: z.string().uuid(),
    bookingType: createBookingTypeSchema,
    scheduledAt: z.string().datetime(),
    // All bookings prepay online via Razorpay; cash is no longer accepted.
    paymentMethod: z.literal('online').default('online'),
    // Required for doorstep and pickup & drop, meaningless for drop-in; see
    // the refine below.
    addressId: z.string().uuid().optional(),
    // Optional promo code. Only the shape is validated here — whether it
    // applies is decided by the discount engine at write time, never by the
    // client.
    discountCode: z.string().trim().min(3).max(40).optional(),
    // Gift a wash (0049): pay with the customer's Detlio credit first, after
    // any promo code. Only checkout (POST /booking-intents) reads it, and only
    // while GIFTS_ENABLED is on; how much is used is decided by the server
    // (lib/gift-credit.ts creditToUse), never by the client.
    useCredit: z.boolean().optional(),
    // Customer reach (0062): the accepted request this checkout confirms.
    // Only checkout (POST /booking-intents) takes it; the booking must be
    // exactly what the garage accepted (garage, type, services, car,
    // address, start), and only then may it be outside the garage's own
    // reach, with the travel fee the garage set as its own line.
    requestId: z.string().uuid().optional(),
    // The pickup fee checkout showed for this address (0079). The server
    // works the fee out itself; when the two differ (the garage changed its
    // fee since the page loaded) nothing is booked or charged and the
    // customer is told the new fee (PICKUP_FEE_CHANGED). Optional: an
    // older app sends none.
    pickupFee: z.number().int().min(0).max(599).optional(),
    // A garage's Detlio pay link (0087, lib/own-link.ts): the `own` token
    // from the link checkout was opened on. Only checkout (POST
    // /booking-intents) reads it. A token that doesn't hold up is ignored
    // (the booking takes normal commission); it is never an error.
    ownLink: z.string().trim().max(OWN_LINK_TOKEN_MAX_LENGTH).optional().catch(undefined),
  })
  .transform(({ serviceId, serviceIds, ...rest }) => ({
    ...rest,
    // Deduped rather than rejected: the same service twice is a double-tap in
    // the UI, not a request to charge for it twice. Order is the customer's.
    serviceIds: Array.from(
      new Set(serviceIds ?? (serviceId ? [serviceId] : []))
    ),
  }))
  .refine((input) => input.serviceIds.length > 0, {
    message: 'Pick at least one service',
    path: ['serviceIds'],
  })
  .refine((input) => input.serviceIds.length <= MAX_BOOKING_LINES, {
    message: TOO_MANY_LINES,
    path: ['serviceIds'],
  })
  .refine(
    (input) => input.bookingType !== 'doorstep' || input.addressId !== undefined,
    {
      message: 'Choose the address we should come to',
      path: ['addressId'],
    }
  )
  .refine(
    (input) => input.bookingType !== 'pickup' || input.addressId !== undefined,
    {
      message: 'Choose the address we should collect the car from',
      path: ['addressId'],
    }
  )

/**
 * The customer's 4-digit code, as the garage types it at pickup or delivery.
 * Spaces are forgiven ("12 34" read off a phone screen).
 */
export const handoverCodeSchema = z.object({
  code: z
    .string()
    .transform((value) => value.replace(/\s+/g, ''))
    .pipe(z.string().regex(/^\d{4}$/, 'Enter the 4-digit code from the customer')),
})

export type ListMyBookingsQuery = z.infer<typeof listMyBookingsQuerySchema>
export type ListVendorBookingsQuery = z.infer<
  typeof listVendorBookingsQuerySchema
>
export type CreateBookingInput = z.infer<typeof createBookingSchema>
export type CancelBookingInput = z.infer<typeof cancelBookingSchema>
export type GarageCancelInput = z.infer<typeof garageCancelSchema>
export type RescheduleBookingInput = z.infer<typeof rescheduleBookingSchema>
export type HandoverCodeInput = z.infer<typeof handoverCodeSchema>
