import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import {
  adminSignedJson,
  authMiddleware,
  requireSuperAdmin,
  type AuthVariables,
} from '../../middleware/auth.middleware.js'
import { requireVendorRole, resolveTenant, type TenantVariables } from '../../middleware/tenant.middleware.js'
import * as controller from './own-link.controller.js'
import { adminOwnLinkFeeSchema, garageOwnLinkSchema, vendorIdParamSchema } from './own-link.validation.js'

/**
 * Mounted at /vendors/me/own-links (vendors.routes.ts): the garage makes a
 * Detlio pay link for one of its own customers (0087). Owner seat only
 * (default deny): a link sets what Detlio takes on a booking. The Enquiries
 * screens are its caller; nothing else in the apps uses it yet.
 */
export const garageOwnLinkRoutes = new Hono<{ Variables: TenantVariables & AuthVariables }>()

garageOwnLinkRoutes.post(
  '/',
  authMiddleware,
  resolveTenant,
  requireVendorRole('vendor_admin'),
  zValidator('json', garageOwnLinkSchema),
  (c) => controller.makeGarageLink(c, c.req.valid('json'))
)

/**
 * Mounted at the admin root (admin.routes.ts) for the cookie's sake:
 * GET / PUT /admin/vendors/:vendorId/own-link-fee, the garage editor's
 * "Online payment fee" card. Super-admin, the same rule as every other
 * money setting in the editor (a service's commission percent included);
 * the PUT is signed with the admin's name and audited.
 */
export const adminOwnLinkRoutes = new Hono<{ Variables: AuthVariables }>()

const adminMiddleware = [authMiddleware, requireSuperAdmin] as const

adminOwnLinkRoutes.get(
  '/vendors/:vendorId/own-link-fee',
  ...adminMiddleware,
  zValidator('param', vendorIdParamSchema),
  (c) => controller.getAdminFee(c, c.req.valid('param').vendorId)
)

adminOwnLinkRoutes.put(
  '/vendors/:vendorId/own-link-fee',
  ...adminMiddleware,
  zValidator('param', vendorIdParamSchema),
  adminSignedJson(adminOwnLinkFeeSchema),
  (c) => controller.setAdminFee(c, c.req.valid('param').vendorId, c.req.valid('json'))
)
