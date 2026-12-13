import type { ServiceCategory, ServiceImage, ServiceMedia } from '@repo/core/types'
import { msg } from './i18n/translate'

/**
 * What the apps need to know about a service's photos and video, kept pure
 * so each rule is a one-line test. The server holds the real limits
 * (apps/server/src/lib/service-media.ts); these mirror them so nobody waits
 * for an upload the server will refuse.
 */

/** Mirrors R2_MAX_IMAGES_PER_SERVICE on the server, which is the real cap. */
export const MAX_SERVICE_PHOTOS = 3

/** Mirrors MAX_VIDEO_SECONDS on the server. */
export const MAX_VIDEO_SECONDS = 60

/** Photos are the same 5 MB JPEG/PNG/WebP as every other upload. */
export const PHOTO_TYPES = 'image/jpeg,image/png,image/webp'
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024

/** The largest MP4 the server takes. A minute at 720p fits under this. */
export const MAX_VIDEO_BYTES = 40 * 1024 * 1024

/** The JPEG poster, the same cap the server signs into its upload. */
export const MAX_POSTER_BYTES = 2 * 1024 * 1024

export const VIDEO_TOO_LONG_MESSAGE = msg(
  'Longer than 60 seconds — trim it on the phone and upload again'
)

export const VIDEO_TOO_BIG_MESSAGE = msg(
  'That video is over 40 MB. Save a smaller MP4 and upload it again.'
)

export const VIDEO_NOT_MP4_MESSAGE = msg(
  "This video is in a format this browser can't play. Save it as an MP4 and upload it again."
)

/** The privacy tick, as both upload blocks print it after "Before adding:". */
export const CONSENT_TEXT = msg('no number plates or faces can be read, or the owner agreed')

/** "0:45", "1:12": a video length as the apps print it. */
export function formatClipLength(totalSecs: number): string {
  const secs = Math.max(0, Math.round(totalSecs))
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
}

/** Whether a clip the phone measured is over the limit (60.4 s is 60 s). */
export function isClipTooLong(durationSecs: number): boolean {
  return durationSecs > MAX_VIDEO_SECONDS + 0.5
}

/**
 * The service card's 64px thumbnail: the video's poster (with its length),
 * else the first photo, else nothing — and the card draws the category icon
 * (serviceIconFor). Customer screens pass customerMedia(), so `sample` is
 * only ever true in the garage's and admin's own views.
 */
export type CardThumbnail =
  | { kind: 'video'; url: string; durationSecs: number | null; sample: false }
  | { kind: 'photo'; url: string; sample: boolean }

export function cardThumbnail(media: readonly ServiceMedia[]): CardThumbnail | null {
  const video = media.find((item) => item.kind === 'video' && item.posterUrl)
  if (video?.posterUrl) {
    return { kind: 'video', url: video.posterUrl, durationSecs: video.durationSecs, sample: false }
  }
  // A garage's own photo before an AI sample, though in practice a service
  // never has both: a real photo removes the samples.
  const photo =
    media.find((item) => item.kind === 'image' && item.source === 'upload') ??
    media.find((item) => item.kind === 'image')
  return photo ? { kind: 'photo', url: photo.url, sample: photo.source === 'ai' } : null
}

/**
 * What kind of work a service is, for its icon (serviceIconFor) and the
 * admin's AI picture prompt.
 */
export type SampleArt =
  | 'wash'
  | 'bike'
  | 'detailing'
  | 'coating'
  | 'scratch'
  | 'general_service'
  | 'repairs'
  | 'dent_paint'
  | 'others'

/**
 * A bike wash is filed under car wash or others (there is no bike category),
 * so the name decides it; otherwise the category does.
 */
export function sampleArtFor(category: ServiceCategory, name: string): SampleArt {
  if (/\b(bike|bikes|two[- ]?wheeler|scooter|motorcycle)\b/i.test(name)) return 'bike'
  switch (category) {
    case 'car_wash':
      return 'wash'
    case 'detailing':
      return 'detailing'
    case 'coating':
      return 'coating'
    case 'scratch_removal':
      return 'scratch'
    // The mechanical and body work (0080): their own icon and tint, where
    // they used to show the grey Others wrench.
    case 'general_service':
    case 'repairs':
    case 'dent_paint':
      return category
    default:
      return /\bwash\b/i.test(name) ? 'wash' : 'others'
  }
}

/**
 * The category icon a service without photos shows, on the card and at the
 * top of its sheet (the "no-photo look"): its kind of work, with a bike told
 * apart by its name as sampleArtFor does, and a package as a package.
 */
export type ServiceIcon = SampleArt | 'package'

export function serviceIconFor(category: ServiceCategory, name: string): ServiceIcon {
  const art = sampleArtFor(category, name)
  // A bike package is still a bike's; any other package is a bundle.
  return category === 'package' && art !== 'bike' ? 'package' : art
}

/**
 * The media a customer may see: never an AI picture. The server already
 * leaves them out of customer responses; this keeps an older server, or a
 * cached response, from ever drawing one.
 */
export function customerMedia<T extends Pick<ServiceMedia, 'source'>>(
  media: readonly T[]
): T[] {
  return media.filter((item) => item.source !== 'ai')
}

/**
 * What the admin's AI sheet pre-fills, from the service alone: never
 * anything about a customer or the garage's people. The style ("dark
 * graphite studio, no people, no number plates…") is added by the server.
 */
export function defaultAiSubject(
  name: string,
  category: ServiceCategory,
  categoryLabel: string
): string {
  const vehicle = sampleArtFor(category, name) === 'bike' ? 'motorbike' : 'car'
  const what = (name.trim() || categoryLabel).toLowerCase()
  return `${categoryLabel}: a clean dark-grey ${vehicle} after a ${what}`
}

/**
 * Why a file cannot be saved as a service video, checked before any upload.
 * A clip over 60 seconds is named first, even when it is not an MP4, so the
 * person is told to trim it. A browser that cannot read the length is treated
 * as a file it cannot play.
 */
export function serviceVideoProblem(file: {
  type: string
  size: number
  durationSecs: number | null
}): string | null {
  if (file.durationSecs !== null && isClipTooLong(file.durationSecs)) return VIDEO_TOO_LONG_MESSAGE
  if (file.type !== 'video/mp4') return VIDEO_NOT_MP4_MESSAGE
  if (file.durationSecs === null) return VIDEO_NOT_MP4_MESSAGE
  if (file.size > MAX_VIDEO_BYTES) return VIDEO_TOO_BIG_MESSAGE
  return null
}

/**
 * The length of a video file, read from its metadata in the browser without
 * uploading anything. Null when the browser cannot tell (an unusual codec).
 */
export function readVideoDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve(null)
      return
    }
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.muted = true
    const done = (value: number | null) => {
      URL.revokeObjectURL(url)
      video.removeAttribute('src')
      resolve(value)
    }
    video.onloadedmetadata = () =>
      done(Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null)
    video.onerror = () => done(null)
    video.src = url
  })
}

export interface PreparedServiceVideo {
  video: File
  poster: Blob
  durationSecs: number
}

/**
 * The file the website and admin may upload: an MP4 the browser can play,
 * at most 60 seconds and 40 MB, plus a JPEG frame from one second in.
 * Null duration or a failed frame means the browser cannot play it.
 */
export async function prepareServiceVideo(
  file: File
): Promise<
  { ok: true; prepared: PreparedServiceVideo } | { ok: false; message: string; durationSecs: number | null }
> {
  const durationSecs = await readVideoDuration(file)
  const problem = serviceVideoProblem({ type: file.type, size: file.size, durationSecs })
  if (problem) return { ok: false, message: problem, durationSecs }
  const poster = await capturePoster(file, Math.min(1, durationSecs ?? 0))
  if (!poster || poster.size > MAX_POSTER_BYTES || poster.size === 0) {
    return { ok: false, message: VIDEO_NOT_MP4_MESSAGE, durationSecs }
  }
  return { ok: true, prepared: { video: file, poster, durationSecs: durationSecs as number } }
}

/** A JPEG frame. Null when the browser cannot draw the file. */
function capturePoster(file: File, atSec: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve(null)
      return
    }
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    const finish = (blob: Blob | null) => {
      URL.revokeObjectURL(url)
      video.removeAttribute('src')
      video.load()
      resolve(blob)
    }
    const draw = () => {
      const width = video.videoWidth
      const height = video.videoHeight
      if (!width || !height) return finish(null)
      const max = 1280
      const scale = Math.min(1, max / Math.max(width, height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(width * scale))
      canvas.height = Math.max(1, Math.round(height * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) return finish(null)
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      canvas.toBlob((blob) => finish(blob), 'image/jpeg', 0.8)
    }
    video.onerror = () => finish(null)
    video.onloadeddata = () => {
      const end = Number.isFinite(video.duration) ? Math.max(0, video.duration - 0.05) : 0
      const at = Math.min(Math.max(atSec, 0), end)
      if (at <= 0.05) {
        draw()
        return
      }
      video.onseeked = () => draw()
      video.currentTime = at
    }
    video.src = url
  })
}

/**
 * A service (or package) with its media replaced after an upload or a
 * removal, `images` (photos only) kept in step for anything still reading it.
 */
export function withMedia<T extends { media: ServiceMedia[]; images: ServiceImage[] }>(
  item: T,
  media: ServiceMedia[]
): T {
  return {
    ...item,
    media,
    images: media
      .filter((m) => m.kind === 'image')
      .map((m, sortOrder) => ({ id: m.id, url: m.url, sortOrder })),
  }
}
