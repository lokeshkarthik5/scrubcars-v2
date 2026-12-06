import type { Context } from 'hono'
import type { ChannelName } from '../../db/schema.js'
import { signedInAdmin, type AuthVariables } from '../../middleware/auth.middleware.js'
import { getTenant, type TenantVariables } from '../../middleware/tenant.middleware.js'
import type { Viewer } from '../garage-book/garage-book.viewer.js'
import { channelsService } from './enquiry-channels.service.js'
import { ingestService } from './enquiry-channels.ingest.js'
import type {
  AdminEnquiriesInput,
  AutomationsInput,
  InstagramStartInput,
  PublicReplyInput,
  ReplyInput,
  WhatsAppCompleteInput,
} from './enquiry-channels.validation.js'

type GarageContext = Context<{ Variables: TenantVariables }>
type AdminContext = Context<{ Variables: AuthVariables }>

/** The garage resolveTenant produced, the person and their seat: never a parameter. */
function viewer(c: GarageContext): Viewer {
  const tenant = getTenant(c)
  return { vendorId: tenant.vendorId, userId: c.get('auth').sub, role: tenant.role }
}

// Names, phones and messages are never cached on a shared device or proxy.
function noStore(c: Context) {
  c.header('Cache-Control', 'private, no-store')
}

const ok = (c: Context, data: unknown, status: 200 | 201 = 200) => c.json({ success: true, data }, status)

// ─── The garage ──────────────────────────────────────────────────────────────

export async function channels(c: GarageContext) {
  noStore(c)
  return ok(c, await channelsService.channels(viewer(c)))
}

export async function instagramStart(c: GarageContext, input: InstagramStartInput) {
  noStore(c)
  return ok(c, channelsService.instagramStart(viewer(c), input))
}

export async function instagramFinish(c: GarageContext, pending: string) {
  noStore(c)
  return ok(c, await channelsService.instagramFinish(viewer(c), pending))
}

export async function whatsAppFinish(c: GarageContext, pending: string) {
  noStore(c)
  return ok(c, await channelsService.whatsAppFinish(viewer(c), pending))
}

export async function instagramPick(c: GarageContext, accountId: string) {
  noStore(c)
  return ok(c, await channelsService.instagramPick(viewer(c), accountId))
}

export async function disconnect(c: GarageContext, channel: ChannelName) {
  noStore(c)
  return ok(c, await channelsService.disconnect(viewer(c), channel))
}

export async function whatsAppConfig(c: GarageContext) {
  noStore(c)
  return ok(c, await channelsService.whatsAppConfig(viewer(c)))
}

export async function whatsAppComplete(c: GarageContext, input: WhatsAppCompleteInput) {
  noStore(c)
  const who = viewer(c)
  return ok(c, await channelsService.whatsAppComplete({ vendorId: who.vendorId, userId: who.userId }, input))
}

export async function automations(c: GarageContext) {
  noStore(c)
  return ok(c, await channelsService.automations(viewer(c)))
}

export async function saveAutomations(c: GarageContext, input: AutomationsInput) {
  noStore(c)
  return ok(c, await channelsService.saveAutomations(viewer(c), input))
}

export async function reply(c: GarageContext, id: string, input: ReplyInput) {
  noStore(c)
  return ok(c, await channelsService.reply(viewer(c), id, input))
}

export async function publicReply(c: GarageContext, id: string, input: PublicReplyInput) {
  noStore(c)
  return ok(c, await channelsService.publicReply(viewer(c), id, input))
}

export async function draft(c: GarageContext, id: string) {
  noStore(c)
  return ok(c, await channelsService.draft(viewer(c), id))
}

// ─── Meta (public) ───────────────────────────────────────────────────────────

export async function instagramCallback(
  c: Context,
  query: { code?: string; state?: string; error?: string; error_reason?: string }
) {
  noStore(c)
  return c.redirect(await channelsService.instagramCallback(query), 302)
}

export async function whatsAppHandoff(c: Context, handoff: string) {
  noStore(c)
  return ok(c, await channelsService.whatsAppHandoff(handoff))
}

export async function whatsAppCompletePublic(c: Context, input: WhatsAppCompleteInput & { handoff: string }) {
  noStore(c)
  return ok(c, await channelsService.whatsAppCompleteWithHandoff(input))
}

async function signedRequestOf(c: Context): Promise<string | undefined> {
  const type = c.req.header('content-type') ?? ''
  if (type.includes('application/json')) {
    const body = (await c.req.json().catch(() => ({}))) as { signed_request?: unknown }
    return typeof body.signed_request === 'string' ? body.signed_request : undefined
  }
  const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>)
  return typeof form.signed_request === 'string' ? form.signed_request : undefined
}

export async function deauthorize(c: Context, app: ChannelName) {
  return c.json(await ingestService.deauthorize(app, await signedRequestOf(c)))
}

export async function dataDeletion(c: Context, app: ChannelName) {
  const base = `${new URL(c.req.url).origin}/api/v1/meta/data-deletion`
  // Meta's own shape: { url, confirmation_code }.
  return c.json(await ingestService.deleteData(app, await signedRequestOf(c), base))
}

export async function deletionStatus(c: Context, code: string) {
  noStore(c)
  return ok(c, await ingestService.deletionStatus(code))
}

export function webhookVerify(c: Context) {
  const challenge = ingestService.verifySubscription({
    mode: c.req.query('hub.mode'),
    token: c.req.query('hub.verify_token'),
    challenge: c.req.query('hub.challenge'),
  })
  return c.text(challenge, 200)
}

export async function webhookReceive(c: Context) {
  // The exact bytes Meta signed (bodyLimit has capped them): checked before
  // anything decodes or parses them.
  const raw = Buffer.from(await c.req.arrayBuffer())
  return c.json(await ingestService.receive(raw, c.req.header('x-hub-signature-256')))
}

// ─── Admin ───────────────────────────────────────────────────────────────────

export async function adminGet(c: AdminContext, vendorId: string) {
  return ok(c, await channelsService.adminGet(vendorId))
}

export async function adminSet(c: AdminContext, vendorId: string, input: AdminEnquiriesInput) {
  return ok(
    c,
    await channelsService.adminSet(vendorId, input.enabled, {
      sub: c.get('auth').sub,
      name: input.actorName || signedInAdmin(c).name,
    })
  )
}
