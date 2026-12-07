import { z } from 'zod'
import { MAX_BOOKING_LINES } from '../../lib/add-ons.js'
import { signedActorName } from '../../lib/admin-actor.js'
import { OWN_LINK_MAX_BPS, bpsFromPercent } from '../../lib/own-link.js'

export const vendorIdParamSchema = z.object({ vendorId: z.string().uuid() })

/**
 * Admin sets a garage's online payment fee (0087): a percent 0–10 with at
 * most two decimals ("2.5"), or null for Detlio's default.
 */
export const adminOwnLinkFeeSchema = z
  .object({
    percent: z
      .number()
      .min(0, 'The fee can’t be below 0%')
      .max(OWN_LINK_MAX_BPS / 100, 'The fee can be at most 10%')
      .refine((value) => bpsFromPercent(value) !== null, 'Use at most two decimals, like 2.5')
      .nullable(),
    actorName: signedActorName,
  })
  .strict()

/**
 * A garage makes a pay link for one of its own customers (0087): the
 * services to open checkout on, and optionally the day, a time, the mode and
 * the enquiry it is for. The Enquiries screens send this.
 */
export const garageOwnLinkSchema = z
  .object({
    serviceIds: z.array(z.string().uuid()).min(1).max(MAX_BOOKING_LINES),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    slot: z.string().datetime().optional(),
    mode: z.enum(['dropin', 'doorstep', 'pickup']).optional(),
    enquiryId: z.string().uuid().optional(),
  })
  .strict()

export type AdminOwnLinkFeeInput = z.infer<typeof adminOwnLinkFeeSchema>
export type GarageOwnLinkInput = z.infer<typeof garageOwnLinkSchema>
