/**
 * The rules for a service's photos and video: how many, who may see what,
 * and which storage key belongs to which service. Pure, so every rule is a
 * one-line test; modules/service-media does the writing.
 *
 * Owner decisions (16 Oct 2026): up to 3 photos and one video of at most 60
 * seconds per service, added by the garage from its own app or by admin;
 * every upload carries the privacy tick. AI-made pictures are admin's
 * placeholders and never reach a customer (no-photo look, 0063): a service
 * without real media shows its category icon instead.
 *
 * A video is an H.264 MP4 and a JPEG poster in the public photo bucket, in
 * the same folder as the service's photos. The phone re-encodes before the
 * upload; the row is ready as soon as both files are registered. The live
 * video stays until that register succeeds.
 */

export type MediaKind = 'image' | 'video'
export type MediaSource = 'upload' | 'ai'
export type VideoStatus = 'processing' | 'ready' | 'error'

/** One video per service: the details sheet has one 16:9 player. */
export const MAX_VIDEOS_PER_SERVICE = 1

/**
 * The longest video a garage may add. The apps check the file first; the
 * register call checks the length they send. Mirrored in
 * packages/core/src/service-media.ts.
 */
export const MAX_VIDEO_SECONDS = 60

/**
 * The largest MP4 accepted. A minute at 720p fits well under this; a raw
 * phone recording is re-encoded before it is uploaded. Mirrored in core.
 */
export const MAX_VIDEO_BYTES = 40 * 1024 * 1024

/** The JPEG poster grabbed from the video, signed into its own upload. */
export const MAX_POSTER_BYTES = 2 * 1024 * 1024

/** The privacy tick's sentence, as the apps show it. */
export const CONSENT_SENTENCE =
  'no number plates or faces can be read, or the owner agreed'

/** The fields of a service_images row these rules read. */
export type MediaRow = {
  id: string
  kind: MediaKind
  source: MediaSource
  url: string
  sortOrder: number
  createdAt: Date
  consentConfirmedAt: Date | null
  uploadedBy: string | null
  videoUid: string | null
  videoStatus: VideoStatus | null
  videoError: string | null
  durationSecs: number | null
  posterUrl: string | null
}

/**
 * What a customer may see of one photo or video. Nothing about who added it
 * or the privacy tick: those are the garage's and Detlio's business, not the
 * customer's. `source` is always 'upload' here (AI pictures are left out);
 * it stays so the apps' one ServiceMedia type fits both views.
 */
export type PublicServiceMedia = {
  id: string
  kind: MediaKind
  /** A photo's URL, or a video's MP4. */
  url: string
  /** A video's poster frame; null for a photo. */
  posterUrl: string | null
  /** A video's length in whole seconds; null for a photo. */
  durationSecs: number | null
  source: MediaSource
}

/** What the garage's app and admin see: the public fields plus the state. */
export type ManagedServiceMedia = PublicServiceMedia & {
  /** Null for a photo. */
  videoStatus: VideoStatus | null
  /** Why a video failed, in plain words. */
  videoError: string | null
  uploadedBy: string | null
  createdAt: string
}

/** Videos first (the sheet's 16:9 area), then photos in their order. */
function mediaOrder(a: MediaRow, b: MediaRow): number {
  if (a.kind !== b.kind) return a.kind === 'video' ? -1 : 1
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder
  return a.createdAt.getTime() - b.createdAt.getTime()
}

/**
 * Whether a customer may ever see a row: anything but an AI picture. AI
 * pictures stay admin's, shown in the editors only; customers see the
 * service's category icon until the garage adds a real photo or video.
 */
export function isCustomerVisible(row: Pick<MediaRow, 'source'>): boolean {
  return row.source !== 'ai'
}

/**
 * The customer's view of a service's media: the garage's own photos, and its
 * video only once Stream says it is ready to play. A processing or failed
 * video, and an AI picture, do not exist as far as a customer is concerned.
 */
export function toPublicMedia(rows: readonly MediaRow[]): PublicServiceMedia[] {
  return rows
    .filter(isCustomerVisible)
    .filter((row) => row.kind === 'image' || row.videoStatus === 'ready')
    .sort(mediaOrder)
    .map((row) => ({
      id: row.id,
      kind: row.kind,
      url: row.url,
      posterUrl: row.kind === 'video' ? row.posterUrl : null,
      durationSecs: row.kind === 'video' ? row.durationSecs : null,
      source: row.source,
    }))
}

/** The garage's and admin's view: every row, with its state. */
export function toManagedMedia(rows: readonly MediaRow[]): ManagedServiceMedia[] {
  return [...rows].sort(mediaOrder).map((row) => ({
    id: row.id,
    kind: row.kind,
    url: row.url,
    posterUrl: row.kind === 'video' ? row.posterUrl : null,
    durationSecs: row.kind === 'video' ? row.durationSecs : null,
    source: row.source,
    videoStatus: row.kind === 'video' ? row.videoStatus : null,
    videoError: row.kind === 'video' ? row.videoError : null,
    uploadedBy: row.uploadedBy,
    createdAt: row.createdAt.toISOString(),
  }))
}

/**
 * The photos that count against the photo limit when a real photo is being
 * added. AI pictures do not: they are samples that stand in until a real
 * photo arrives, and adding one removes them (the admin sheet promises it).
 */
export function photosCountingAgainstLimit(
  rows: readonly Pick<MediaRow, 'kind' | 'source'>[],
  adding: MediaSource
): number {
  return rows.filter(
    (row) => row.kind === 'image' && (adding === 'ai' || row.source === 'upload')
  ).length
}

/**
 * Replacing a video never takes the old one away before the new file is
 * saved. The upload happens first; the register call inserts the new row
 * already ready and deletes the one it replaces in the same transaction. An
 * upload that never finishes leaves the video the garage already had.
 */

/**
 * Whether a video row leaves no room for a new one. The row being replaced
 * does not count. Any other video does, so a service holds one.
 */
export function videoCountsOnAdd(
  row: Pick<MediaRow, 'id' | 'kind'>,
  replaces: string | undefined
): boolean {
  if (row.kind !== 'video') return false
  return row.id !== replaces
}

/**
 * The rows a new video removes as it is saved: the one it replaces, and any
 * AI samples, which stand in only until there is real media. Photos stay.
 */
export function removedOnVideoAdd(
  row: Pick<MediaRow, 'id' | 'kind' | 'source'>,
  replaces: string | undefined
): boolean {
  if (row.kind === 'image' && row.source === 'ai') return true
  return row.kind === 'video' && row.id === replaces
}

/**
 * Whether the service already has a real photo or video, which is when an AI
 * sample is no longer wanted ("Only when there's no real photo").
 */
export function hasRealMedia(rows: readonly Pick<MediaRow, 'source'>[]): boolean {
  return rows.some((row) => row.source === 'upload')
}

/** The privacy tick, as the API receives it: only a literal true counts. */
export function consentGiven(consent: unknown): boolean {
  return consent === true
}

/** "0:45", "1:12": a video length as the apps print it. */
export function formatClipLength(totalSecs: number): string {
  const secs = Math.max(0, Math.round(totalSecs))
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
}

export const VIDEO_TOO_LONG_MESSAGE =
  'Longer than 60 seconds — trim it on the phone and upload again'

/** 60.4 seconds counts as 60. The apps use the same slack. */
export function isClipTooLong(durationSecs: number): boolean {
  return durationSecs > MAX_VIDEO_SECONDS + 0.5
}

// ─── AI sample pictures ──────────────────────────────────────────────────────

/**
 * Added to every AI picture prompt, whatever the admin types: the look of
 * Detlio's dark screens, and nothing that could pass for a real customer's
 * car or a real person.
 */
export const AI_PICTURE_STYLE =
  'photorealistic, dark graphite studio, soft light, no people, no text, no logos, no number plates'

/** The longest description the admin can type. */
export const AI_PROMPT_MAX = 400

/**
 * The prompt sent to the image model. The admin's description is cleaned of
 * anything that could be personal data before it leaves Detlio: email
 * addresses, phone-length digit runs and Indian number plates (TN 09 AB 1234)
 * are removed, so a pasted note cannot carry a customer's details to OpenAI.
 */
export function buildAiPicturePrompt(subject: string): string {
  const cleaned = subject
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, ' ')
    .replace(/\b[A-Za-z]{2}[\s-]?\d{1,2}[\s-]?[A-Za-z]{0,3}[\s-]?\d{3,4}\b/g, ' ')
    .replace(/\+?\d[\d\s-]{5,}\d/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, AI_PROMPT_MAX)
    .replace(/[\s.,;:]+$/, '')

  return `${cleaned}. Style: ${AI_PICTURE_STYLE}.`
}

/**
 * Where generated pictures wait for the admin to pick one. Top-level and
 * per service, so one R2 lifecycle rule on `ai-temp/` clears the ones nobody
 * picked (docs/service-media.md), and a pick can be checked to belong to the
 * service it is being added to.
 */
export function aiTempPrefix(serviceId: string): string {
  return `ai-temp/${serviceId}/`
}

/** Whether a key is one of this service's waiting AI pictures. */
export function isAiTempKeyFor(key: string, serviceId: string): boolean {
  const prefix = aiTempPrefix(serviceId)
  if (!key.startsWith(prefix)) return false
  return /^[0-9a-f-]{36}\.(webp|png|jpeg)$/.test(key.slice(prefix.length))
}

/**
 * Whether an uploaded photo's key sits under this service's own folder
 * (`vendors/<vendorId>/services/<serviceId>/`), which is where its upload URL
 * put it. Stops one garage registering another garage's object as its own.
 */
export function isServicePhotoKey(key: string, vendorId: string, serviceId: string): boolean {
  const prefix = `vendors/${vendorId}/services/${serviceId}/`
  return key.startsWith(prefix) && /^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(key.slice(prefix.length))
}

function isServiceFileKey(key: string, vendorId: string, serviceId: string, ext: string): boolean {
  const prefix = `vendors/${vendorId}/services/${serviceId}/`
  return key.startsWith(prefix) && new RegExp(`^[0-9a-f-]{36}\\.${ext}$`).test(key.slice(prefix.length))
}

/** An uploaded service video: an MP4 in that service's own folder. */
export function isServiceVideoKey(key: string, vendorId: string, serviceId: string): boolean {
  return isServiceFileKey(key, vendorId, serviceId, 'mp4')
}

/** The poster grabbed from that video: a JPEG in the same folder. */
export function isServicePosterKey(key: string, vendorId: string, serviceId: string): boolean {
  return isServiceFileKey(key, vendorId, serviceId, 'jpg')
}
