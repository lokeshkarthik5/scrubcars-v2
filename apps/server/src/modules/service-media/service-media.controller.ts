import type { Context } from 'hono'
import type { AuthVariables } from '../../middleware/auth.middleware.js'
import { getTenant, type TenantVariables } from '../../middleware/tenant.middleware.js'
import { serviceMediaService, type MediaActor } from './service-media.service.js'
import type {
  AddVideoInput,
  AiPicturesInput,
  UseAiPictureInput,
  VideoUploadUrlInput,
} from './service-media.validation.js'

type GarageContext = Context<{ Variables: TenantVariables }>
type AdminContext = Context<{ Variables: AuthVariables }>

/** The active company. Produced by resolveTenant, never by a request param. */
function garage(c: GarageContext): MediaActor {
  return { kind: 'garage', vendorId: getTenant(c).vendorId }
}

function admin(c: AdminContext): MediaActor {
  return { kind: 'admin', sub: c.get('auth').sub }
}

// ─── Garage app ──────────────────────────────────────────────────────────────

export function getGarageConfig(c: GarageContext) {
  return c.json({ success: true, data: serviceMediaService.config() })
}

export async function createGarageVideoUploadUrl(
  c: GarageContext,
  serviceId: string,
  input: VideoUploadUrlInput
) {
  const data = await serviceMediaService.createVideoUploadUrls(garage(c), serviceId, input)
  return c.json({ success: true, data })
}

export async function addGarageVideo(c: GarageContext, serviceId: string, input: AddVideoInput) {
  const data = await serviceMediaService.addVideo(garage(c), serviceId, input)
  return c.json({ success: true, data }, 201)
}

export async function getGarageMedia(c: GarageContext, serviceId: string, mediaId: string) {
  const data = await serviceMediaService.getMedia(garage(c), serviceId, mediaId)
  return c.json({ success: true, data })
}

// ─── Admin ───────────────────────────────────────────────────────────────────

export function getAdminConfig(c: AdminContext) {
  return c.json({ success: true, data: serviceMediaService.config() })
}

export async function createAdminVideoUploadUrl(
  c: AdminContext,
  serviceId: string,
  input: VideoUploadUrlInput
) {
  const data = await serviceMediaService.createVideoUploadUrls(admin(c), serviceId, input)
  return c.json({ success: true, data })
}

export async function addAdminVideo(c: AdminContext, serviceId: string, input: AddVideoInput) {
  const data = await serviceMediaService.addVideo(admin(c), serviceId, input)
  return c.json({ success: true, data }, 201)
}

export async function getAdminMedia(c: AdminContext, serviceId: string, mediaId: string) {
  const data = await serviceMediaService.getMedia(admin(c), serviceId, mediaId)
  return c.json({ success: true, data })
}

export async function generateAiPictures(c: AdminContext, serviceId: string, input: AiPicturesInput) {
  const data = await serviceMediaService.generateAiPictures(c.get('auth').sub, serviceId, input.prompt)
  return c.json({ success: true, data }, 201)
}

export async function useAiPicture(c: AdminContext, serviceId: string, input: UseAiPictureInput) {
  const data = await serviceMediaService.useAiPicture(c.get('auth').sub, serviceId, input)
  return c.json({ success: true, data }, 201)
}
