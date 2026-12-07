import { z } from 'zod'
import { signedActorName } from '../../lib/admin-actor.js'
import { AUTOMATION_KEYS, AUTOMATION_LIMITS } from '../../lib/enquiry-automations.js'
import { CHANNEL_LIMITS } from '../../lib/enquiry-channels.js'

/**
 * Enquiries part B's requests (0089). Every body `.strict()`; the garage is
 * never in one (resolveTenant's, or a handoff's).
 */

const clientId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, 'clientId: 8–64 letters, digits, - or _')
/** Meta's numeric ids (an Instagram account, a WABA, a phone number, a business). */
const metaId = z.string().regex(/^\d{1,40}$/, 'A Meta id')
const handoff = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'A handoff code')

export const instagramStartSchema = z
  .object({
    /** Where Instagram's login sends the garage back: the portal (web) or the garage app. */
    return: z.enum(['web', 'app']).default('web'),
  })
  .strict()

export const instagramPickSchema = z.object({ accountId: metaId }).strict()

export const instagramCallbackQuerySchema = z.object({
  code: z.string().max(2000).optional(),
  state: z.string().max(2000).optional(),
  error: z.string().max(200).optional(),
  error_reason: z.string().max(200).optional(),
})

/** What Embedded Signup's FINISH message gives the page, as it gives it. */
export const whatsAppCompleteSchema = z
  .object({
    code: z.string().min(1).max(2000),
    waba_id: metaId,
    phone_number_id: metaId.optional(),
    business_id: metaId.optional(),
    event: z.enum(['FINISH', 'FINISH_ONLY_WABA', 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING']),
    handoff: handoff.optional(),
  })
  .strict()

export const whatsAppPublicCompleteSchema = whatsAppCompleteSchema.extend({ handoff })

export const handoffSchema = z.object({ handoff }).strict()

/** A login finished at Meta, carried back to Detlio (`?pending=` on the return URL, or the connect page's answer). */
export const connectFinishSchema = z
  .object({ pending: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'A pending connection id') })
  .strict()

export const replySchema = z
  .object({
    text: z.string().max(CHANNEL_LIMITS.whatsappChars * 2),
    clientId,
  })
  .strict()

export const publicReplySchema = z
  .object({
    text: z.string().max(CHANNEL_LIMITS.publicReplyChars * 2),
    clientId,
    /** The comment to answer; the latest one when left out. */
    commentId: metaId.optional(),
  })
  .strict()

const ruleSchema = z
  .object({
    key: z.enum(AUTOMATION_KEYS),
    enabled: z.boolean(),
    text: z.string().max(AUTOMATION_LIMITS.textMax * 2).nullable().optional(),
    settings: z
      .object({
        publicReply: z.boolean().optional(),
        publicReplyText: z.string().max(AUTOMATION_LIMITS.publicReplyMax * 2).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()

export const automationsSchema = z
  .object({
    /** The AI that reads new messages into the enquiry's details. */
    ai: z.boolean().optional(),
    rules: z.array(ruleSchema).max(AUTOMATION_KEYS.length).optional(),
  })
  .strict()

export const adminEnquiriesSchema = z
  .object({
    enabled: z.boolean(),
    actorName: signedActorName,
  })
  .strict()

export const vendorIdParamSchema = z.object({ vendorId: z.string().uuid() })
export const deletionCodeParamSchema = z.object({ code: z.string().max(40) })
export const metaAppParamSchema = z.object({ app: z.enum(['instagram', 'whatsapp']) })

export type InstagramStartInput = z.infer<typeof instagramStartSchema>
export type WhatsAppCompleteInput = z.infer<typeof whatsAppCompleteSchema>
export type ReplyInput = z.infer<typeof replySchema>
export type PublicReplyInput = z.infer<typeof publicReplySchema>
export type AutomationsInput = z.infer<typeof automationsSchema>
export type AdminEnquiriesInput = z.infer<typeof adminEnquiriesSchema>
