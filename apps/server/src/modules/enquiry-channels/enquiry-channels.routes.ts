import { zValidator } from '@hono/zod-validator'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { env, isInstagramConfigured, isWhatsAppConfigured } from '../../lib/env.js'
import {
  adminSignedJson,
  authMiddleware,
  requireSuperAdmin,
  type AuthVariables,
} from '../../middleware/auth.middleware.js'
import { notFoundUnless } from '../../middleware/feature-switch.middleware.js'
import { enquiryAiRateLimiter } from '../../middleware/rate-limit.middleware.js'
import { requireVendorRole, resolveTenant, type TenantVariables } from '../../middleware/tenant.middleware.js'
import { garageEnquiriesOn } from '../enquiries/enquiries.gate.js'
import { enquiryIdParamSchema } from '../enquiries/enquiries.validation.js'
import * as controller from './enquiry-channels.controller.js'
import {
  adminEnquiriesSchema,
  automationsSchema,
  connectFinishSchema,
  deletionCodeParamSchema,
  handoffSchema,
  instagramCallbackQuerySchema,
  instagramPickSchema,
  instagramStartSchema,
  metaAppParamSchema,
  publicReplySchema,
  replySchema,
  vendorIdParamSchema,
  whatsAppCompleteSchema,
  whatsAppPublicCompleteSchema,
} from './enquiry-channels.validation.js'

/**
 * Enquiries part B (0089): Instagram and WhatsApp.
 *
 * The garage's routes, at /api/v1/vendors/me/book/enquiries (mounted before
 * Part A's, so the fixed paths win over `/:id`); a 404 like Part A's while
 * GARAGE_BOOK / ENQUIRIES are off or the garage isn't in the pilot.
 *
 *   GET    /channels                      seat   what's connected
 *   POST   /connect/instagram/start       owner  { return: web|app } → { url }
 *   POST   /connect/instagram/finish      owner  { pending } (from ?ig=finish&pending=)
 *   POST   /connect/instagram/pick        owner  { accountId }
 *   POST   /connect/whatsapp/config       owner  → app, config, handoff
 *   POST   /connect/whatsapp/complete     owner  Embedded Signup's FINISH (signed in: connects)
 *   POST   /connect/whatsapp/finish       owner  { pending } (the connect page's, opened from the app)
 *   POST   /channels/:channel/disconnect  owner
 *   GET    /automations                   owner
 *   PUT    /automations                   owner  { ai?, rules? }
 *   POST   /:id/reply                     seat   { text, clientId }
 *   POST   /:id/public-reply              seat   { text, clientId, commentId? }
 *   POST   /:id/draft                     seat   AI, rate-limited per person
 */
export const garageChannelRoutes = new Hono<{ Variables: TenantVariables }>()

const on = notFoundUnless(() => env.garageBook && env.enquiries)
const seat = [on, authMiddleware, resolveTenant, garageEnquiriesOn, requireVendorRole('vendor_admin', 'vendor_operator')] as const
const owner = [on, authMiddleware, resolveTenant, garageEnquiriesOn, requireVendorRole('vendor_admin')] as const
const channelParam = zValidator('param', z.object({ channel: z.enum(['instagram', 'whatsapp']) }))

garageChannelRoutes.get('/channels', ...seat, controller.channels)
garageChannelRoutes.post('/connect/instagram/start', ...owner, zValidator('json', instagramStartSchema), (c) =>
  controller.instagramStart(c, c.req.valid('json'))
)
garageChannelRoutes.post('/connect/instagram/finish', ...owner, zValidator('json', connectFinishSchema), (c) =>
  controller.instagramFinish(c, c.req.valid('json').pending)
)
garageChannelRoutes.post('/connect/whatsapp/finish', ...owner, zValidator('json', connectFinishSchema), (c) =>
  controller.whatsAppFinish(c, c.req.valid('json').pending)
)
garageChannelRoutes.post('/connect/instagram/pick', ...owner, zValidator('json', instagramPickSchema), (c) =>
  controller.instagramPick(c, c.req.valid('json').accountId)
)
garageChannelRoutes.post('/connect/whatsapp/config', ...owner, controller.whatsAppConfig)
garageChannelRoutes.post('/connect/whatsapp/complete', ...owner, zValidator('json', whatsAppCompleteSchema), (c) =>
  controller.whatsAppComplete(c, c.req.valid('json'))
)
garageChannelRoutes.post('/channels/:channel/disconnect', ...owner, channelParam, (c) =>
  controller.disconnect(c, c.req.valid('param').channel)
)
garageChannelRoutes.get('/automations', ...owner, controller.automations)
garageChannelRoutes.put('/automations', ...owner, zValidator('json', automationsSchema), (c) =>
  controller.saveAutomations(c, c.req.valid('json'))
)
garageChannelRoutes.post('/:id/reply', ...seat, zValidator('param', enquiryIdParamSchema), zValidator('json', replySchema), (c) =>
  controller.reply(c, c.req.valid('param').id, c.req.valid('json'))
)
garageChannelRoutes.post(
  '/:id/public-reply',
  ...seat,
  zValidator('param', enquiryIdParamSchema),
  zValidator('json', publicReplySchema),
  (c) => controller.publicReply(c, c.req.valid('param').id, c.req.valid('json'))
)
garageChannelRoutes.post('/:id/draft', ...seat, enquiryAiRateLimiter, zValidator('param', enquiryIdParamSchema), (c) =>
  controller.draft(c, c.req.valid('param').id)
)

/**
 * Meta's side, at /api/v1/meta: public, and on whenever that channel's Meta
 * app is set up (not tied to any garage's switch; each answer checks the
 * garage itself).
 *
 *   GET  /instagram/callback               the login's redirect URI → ?ig=finish&pending=
 *   POST /whatsapp/handoff                 { handoff } → the connect page's config + garage name
 *   POST /whatsapp/complete                FINISH from a page outside the app → { pending, appUrl }
 *   POST /:app/deauthorize                 signed_request (app removed)
 *   POST /:app/data-deletion               signed_request → { url, confirmation_code }
 *   GET  /data-deletion/:code              the deletion's status
 */
export const metaPublicRoutes = new Hono()

/** Larger bodies are refused before they are read: 413 with a code. */
function limit(maxSize: number, code: string) {
  return bodyLimit({
    maxSize,
    onError: (c: Context) => c.json({ success: false, message: 'Payload too large', code }, 413),
  })
}

/** Meta's webhook batches (up to 1,000 events) stay well under 2 MB. */
export const META_WEBHOOK_MAX_BYTES = 2 * 1024 * 1024
/** A signed_request is a few hundred bytes. */
const META_CALLBACK_MAX_BYTES = 16 * 1024
const callbackLimit = limit(META_CALLBACK_MAX_BYTES, 'META_CALLBACK_TOO_LARGE')

metaPublicRoutes.get(
  '/instagram/callback',
  notFoundUnless(isInstagramConfigured),
  zValidator('query', instagramCallbackQuerySchema),
  (c) => controller.instagramCallback(c, c.req.valid('query'))
)
metaPublicRoutes.post('/whatsapp/handoff', notFoundUnless(isWhatsAppConfigured), callbackLimit, zValidator('json', handoffSchema), (c) =>
  controller.whatsAppHandoff(c, c.req.valid('json').handoff)
)
metaPublicRoutes.post(
  '/whatsapp/complete',
  notFoundUnless(isWhatsAppConfigured),
  callbackLimit,
  zValidator('json', whatsAppPublicCompleteSchema),
  (c) => controller.whatsAppCompletePublic(c, c.req.valid('json'))
)
const appOn = notFoundUnless(() => Boolean(env.igMetaAppSecret || env.waMetaAppSecret))
metaPublicRoutes.post('/:app/deauthorize', appOn, callbackLimit, zValidator('param', metaAppParamSchema), (c) =>
  controller.deauthorize(c, c.req.valid('param').app)
)
metaPublicRoutes.post('/:app/data-deletion', appOn, callbackLimit, zValidator('param', metaAppParamSchema), (c) =>
  controller.dataDeletion(c, c.req.valid('param').app)
)
metaPublicRoutes.get('/data-deletion/:code', appOn, zValidator('param', deletionCodeParamSchema), (c) =>
  controller.deletionStatus(c, c.req.valid('param').code)
)

/**
 * Meta's webhooks, at /api/v1/webhooks/meta (left out of the global rate
 * limit: Meta sends in bursts and retries what isn't answered 200).
 */
export const metaWebhookRoutes = new Hono()

metaWebhookRoutes.get('/', notFoundUnless(() => Boolean(env.metaWebhookVerifyToken)), controller.webhookVerify)
metaWebhookRoutes.post(
  '/',
  notFoundUnless(() => Boolean(env.igMetaAppSecret || env.waMetaAppSecret)),
  limit(META_WEBHOOK_MAX_BYTES, 'META_WEBHOOK_TOO_LARGE'),
  controller.webhookReceive
)

/**
 * Admin, mounted at the admin root: GET / PUT /admin/vendors/:vendorId/enquiries,
 * the pilot switch. Super-admin and signed with the admin's name, like the
 * garage editor's other switches; audited (enquiries_switched).
 */
export const adminEnquiriesRoutes = new Hono<{ Variables: AuthVariables }>()

const adminMiddleware = [authMiddleware, requireSuperAdmin] as const

adminEnquiriesRoutes.get('/vendors/:vendorId/enquiries', ...adminMiddleware, zValidator('param', vendorIdParamSchema), (c) =>
  controller.adminGet(c, c.req.valid('param').vendorId)
)
adminEnquiriesRoutes.put(
  '/vendors/:vendorId/enquiries',
  ...adminMiddleware,
  zValidator('param', vendorIdParamSchema),
  adminSignedJson(adminEnquiriesSchema),
  (c) => controller.adminSet(c, c.req.valid('param').vendorId, c.req.valid('json'))
)
