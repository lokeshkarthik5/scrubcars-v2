import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import {
  adminSignedJson,
  authMiddleware,
  requireSuperAdmin,
  type AuthVariables,
} from '../../middleware/auth.middleware.js'
import { requireVendorRole, resolveTenant, type TenantVariables } from '../../middleware/tenant.middleware.js'
import * as controller from './account-exit.controller.js'
import {
  approveExitSchema,
  cancelExitSchema,
  declineExitSchema,
  requestExitSchema,
  requestIdParamSchema,
  vendorIdParamSchema,
} from './account-exit.validation.js'

/**
 * Staff leave / delete-account requests (0084), the person's own. Mounted at
 * /vendors/me/exit-requests (vendors.routes.ts). Any seat reaches it (an
 * operator too: leaving is theirs to ask); the service refuses the garage's
 * owner and a Detlio support session.
 *
 *   GET  /                 { leave, delete }: the open request, or a recent decline, per kind
 *   GET  /deletion         what has to finish before a delete request can go
 *   POST /                 { kind, reason }: ask
 *   POST /cancel           { kind }: take it back, until Detlio acts
 */
export const accountExitRoutes = new Hono<{ Variables: TenantVariables }>()

const anySeat = [authMiddleware, resolveTenant, requireVendorRole('vendor_admin', 'vendor_operator')] as const

accountExitRoutes.get('/', ...anySeat, controller.getMine)
accountExitRoutes.get('/deletion', ...anySeat, controller.deletionPreview)
accountExitRoutes.post('/', ...anySeat, zValidator('json', requestExitSchema), (c) =>
  controller.requestMine(c, c.req.valid('json'))
)
accountExitRoutes.post('/cancel', ...anySeat, zValidator('json', cancelExitSchema), (c) =>
  controller.cancelMine(c, c.req.valid('json').kind)
)

/**
 * The team's side, mounted at the root of /admin for the cookie's sake, like
 * the closure requests. Super-admin only; Approve and Decline are signed with
 * the session's name and leave an admin_audit_log row (staff_exit_approved,
 * staff_exit_declined).
 *
 *   GET  /exit-requests                 every open request (the Garages list)
 *   GET  /vendors/:id/exit-requests     the garage page's open requests
 *   POST /exit-requests/:id/approve     runs the leave or the delete for that person
 *   POST /exit-requests/:id/decline     { note }: the person reads it
 */
export const adminAccountExitRoutes = new Hono<{ Variables: AuthVariables }>()

const admin = [authMiddleware, requireSuperAdmin] as const
const idParam = zValidator('param', requestIdParamSchema)

adminAccountExitRoutes.get('/exit-requests', ...admin, controller.listOpen)
adminAccountExitRoutes.get('/vendors/:id/exit-requests', ...admin, zValidator('param', vendorIdParamSchema), (c) =>
  controller.listForGarage(c, c.req.valid('param').id)
)
adminAccountExitRoutes.post('/exit-requests/:id/approve', ...admin, idParam, adminSignedJson(approveExitSchema), (c) =>
  controller.approve(c, c.req.valid('param').id, c.req.valid('json'))
)
adminAccountExitRoutes.post('/exit-requests/:id/decline', ...admin, idParam, adminSignedJson(declineExitSchema), (c) =>
  controller.decline(c, c.req.valid('param').id, c.req.valid('json'))
)
