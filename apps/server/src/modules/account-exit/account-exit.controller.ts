import type { Context } from 'hono'
import { canDeleteAnything } from '../../lib/admin-actor.js'
import { signedInAdmin, type AuthVariables } from '../../middleware/auth.middleware.js'
import { getTenant, type TenantVariables } from '../../middleware/tenant.middleware.js'
import { accountExitService } from './account-exit.service.js'
import type { DeclineExitInput, ExitKind, RequestExitInput } from './account-exit.validation.js'

type GarageContext = Context<{ Variables: TenantVariables }>
type AdminContext = Context<{ Variables: AuthVariables }>

// The garage is always the tenant resolveTenant produced; the person is the session's.
function who(c: GarageContext) {
  const tenant = getTenant(c)
  return { vendorId: tenant.vendorId, actorId: c.get('auth').sub, viaSupport: Boolean(tenant.viaSuperAdmin) }
}

export async function getMine(c: GarageContext) {
  const { vendorId, actorId, viaSupport } = who(c)
  return c.json({ success: true, data: await accountExitService.mine(vendorId, actorId, viaSupport) })
}

export async function deletionPreview(c: GarageContext) {
  const { actorId, viaSupport } = who(c)
  return c.json({ success: true, data: await accountExitService.deletionPreview(actorId, viaSupport) })
}

export async function requestMine(c: GarageContext, input: RequestExitInput) {
  const { vendorId, actorId, viaSupport } = who(c)
  const data = await accountExitService.request(vendorId, actorId, viaSupport, input)
  return c.json({ success: true, data }, 201)
}

export async function cancelMine(c: GarageContext, kind: ExitKind) {
  const { vendorId, actorId, viaSupport } = who(c)
  return c.json({ success: true, data: await accountExitService.cancel(vendorId, actorId, viaSupport, kind) })
}

export async function listOpen(c: AdminContext) {
  return c.json({ success: true, data: await accountExitService.listOpen() })
}

export async function listForGarage(c: AdminContext, vendorId: string) {
  return c.json({ success: true, data: await accountExitService.listForGarage(vendorId) })
}

export async function approve(c: AdminContext, requestId: string, input: { actorName: string }) {
  const data = await accountExitService.approve(requestId, {
    sub: c.get('auth').sub,
    name: input.actorName,
    owner: canDeleteAnything(signedInAdmin(c)),
  })
  return c.json({ success: true, data })
}

export async function decline(c: AdminContext, requestId: string, input: DeclineExitInput) {
  const data = await accountExitService.decline(requestId, input.note, { sub: c.get('auth').sub, name: input.actorName })
  return c.json({ success: true, data })
}
