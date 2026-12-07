import type { Context } from 'hono'
import type { AuthVariables } from '../../middleware/auth.middleware.js'
import { signedInAdmin } from '../../middleware/auth.middleware.js'
import { getTenant, type TenantVariables } from '../../middleware/tenant.middleware.js'
import { ownLinkService } from './own-link.service.js'
import type { AdminOwnLinkFeeInput, GarageOwnLinkInput } from './own-link.validation.js'

type AdminContext = Context<{ Variables: AuthVariables }>
type VendorContext = Context<{ Variables: TenantVariables & AuthVariables }>

// The garage is always the tenant resolveTenant produced, never a parameter.
export async function makeGarageLink(c: VendorContext, input: GarageOwnLinkInput) {
  const data = await ownLinkService.makeForGarage(getTenant(c).vendorId, input)
  return c.json({ success: true, data }, 201)
}

export async function getAdminFee(c: AdminContext, vendorId: string) {
  const data = await ownLinkService.getForAdmin(vendorId)
  return c.json({ success: true, data })
}

export async function setAdminFee(c: AdminContext, vendorId: string, input: AdminOwnLinkFeeInput) {
  const data = await ownLinkService.setByAdmin(vendorId, input.percent, {
    sub: c.get('auth').sub,
    name: input.actorName || signedInAdmin(c).name,
  })
  return c.json({ success: true, data })
}
