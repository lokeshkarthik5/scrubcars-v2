import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { env } from '../../lib/env.js'
import { authMiddleware } from '../../middleware/auth.middleware.js'
import { notFoundUnless } from '../../middleware/feature-switch.middleware.js'
import { garageEnquiriesOn } from './enquiries.gate.js'
import {
  requireVendorRole,
  resolveTenant,
  type TenantVariables,
} from '../../middleware/tenant.middleware.js'
import * as controller from './enquiries.controller.js'
import {
  bookSchema,
  createEnquirySchema,
  enquiryIdParamSchema,
  importCommitSchema,
  importExtractSchema,
  listQuerySchema,
  noteSchema,
  payLinkSchema,
  slotsQuerySchema,
  statsQuerySchema,
  updateEnquirySchema,
} from './enquiries.validation.js'

/**
 * Enquiries (0088), at /api/v1/vendors/me/book/enquiries. Every route a 404
 * before auth unless both GARAGE_BOOK and ENQUIRIES are on, and a 404 after
 * it for a garage Detlio hasn't switched Enquiries on for (0089, the pilot:
 * vendors.enquiries_enabled, admin → the garage → Enquiries).
 *
 * Any seat (`seat`) works the inbox: adds, follows up, gives to someone,
 * books and sends the online link. Stats answer every seat, with the booked
 * value (money) left out for staff. Bringing in a list is the owner's
 * (`owner`). A Detlio support session acts as the owner, logged by
 * resolveTenant.
 */
export const enquiriesRoutes = new Hono<{ Variables: TenantVariables }>()

const on = notFoundUnless(() => env.garageBook && env.enquiries)
const seat = [
  on,
  authMiddleware,
  resolveTenant,
  garageEnquiriesOn,
  requireVendorRole('vendor_admin', 'vendor_operator'),
] as const
const owner = [
  on,
  authMiddleware,
  resolveTenant,
  garageEnquiriesOn,
  requireVendorRole('vendor_admin'),
] as const

// Fixed paths first, so none is read as an enquiry id.
enquiriesRoutes.get('/', ...seat, zValidator('query', listQuerySchema), (c) =>
  controller.list(c, c.req.valid('query'))
)
enquiriesRoutes.post(
  '/',
  ...seat,
  zValidator('json', createEnquirySchema),
  (c) => controller.create(c, c.req.valid('json'))
)
enquiriesRoutes.get('/people', ...seat, controller.people)
enquiriesRoutes.get(
  '/stats',
  ...seat,
  zValidator('query', statsQuerySchema),
  (c) => controller.stats(c, c.req.valid('query').month)
)
enquiriesRoutes.post(
  '/import/extract',
  ...owner,
  zValidator('json', importExtractSchema),
  (c) => controller.importExtract(c, c.req.valid('json'))
)
enquiriesRoutes.post(
  '/import/commit',
  ...owner,
  zValidator('json', importCommitSchema),
  (c) => controller.importCommit(c, c.req.valid('json'))
)

enquiriesRoutes.get(
  '/:id',
  ...seat,
  zValidator('param', enquiryIdParamSchema),
  (c) => controller.get(c, c.req.valid('param').id)
)
enquiriesRoutes.patch(
  '/:id',
  ...seat,
  zValidator('param', enquiryIdParamSchema),
  zValidator('json', updateEnquirySchema),
  (c) => controller.update(c, c.req.valid('param').id, c.req.valid('json'))
)
enquiriesRoutes.delete(
  '/:id',
  ...seat,
  zValidator('param', enquiryIdParamSchema),
  (c) => controller.remove(c, c.req.valid('param').id)
)
enquiriesRoutes.post(
  '/:id/notes',
  ...seat,
  zValidator('param', enquiryIdParamSchema),
  zValidator('json', noteSchema),
  (c) =>
    controller.addNote(c, c.req.valid('param').id, c.req.valid('json').body)
)
enquiriesRoutes.get(
  '/:id/slots',
  ...seat,
  zValidator('param', enquiryIdParamSchema),
  zValidator('query', slotsQuerySchema),
  (c) => controller.slots(c, c.req.valid('param').id, c.req.valid('query'))
)
enquiriesRoutes.post(
  '/:id/book',
  ...seat,
  zValidator('param', enquiryIdParamSchema),
  zValidator('json', bookSchema),
  (c) => controller.book(c, c.req.valid('param').id, c.req.valid('json'))
)
enquiriesRoutes.post(
  '/:id/pay-link',
  ...seat,
  zValidator('param', enquiryIdParamSchema),
  zValidator('json', payLinkSchema),
  (c) => controller.payLink(c, c.req.valid('param').id, c.req.valid('json'))
)
