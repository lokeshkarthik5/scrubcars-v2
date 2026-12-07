/**
 * A garage's checklist photo picked from the phone's gallery (0084), on the
 * garage website and app. The front, back and other angles are the job's
 * proof, so a gallery photo has to be of this job: the date its camera
 * stamped inside it must fall on the job's day (from the day before, for a
 * car left overnight) and not after now. Read here, before the photo is
 * shrunk for upload (which drops the stamp), and checked again by the server
 * (apps/server/src/lib/gallery-photo.ts holds the same rule).
 *
 * A photo with no stamp — a screenshot, a WhatsApp forward, a download — is
 * refused: nothing says when it was taken.
 */

import { msg } from './i18n/translate'

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

/** Must match the server's GALLERY_DAYS_BEFORE_JOB and GALLERY_CLOCK_SLACK_MS. */
export const GALLERY_DAYS_BEFORE_JOB = 1
export const GALLERY_CLOCK_SLACK_MS = 60 * 60 * 1000

/** What the camera wrote inside the photo. */
export interface CameraStamp {
  /** "2026:12:05 14:03:22", as EXIF writes it: the phone's local time. */
  dateTime: string
  /** "+05:30", when the phone wrote its zone. */
  offset: string | null
  subSecond: string | null
  make: string | null
  model: string | null
}

export type GalleryCheck = 'ok' | 'no_date' | 'too_old' | 'in_future'

export const GALLERY_CHECK_MESSAGES: Record<Exclude<GalleryCheck, 'ok'>, string> = {
  no_date: msg(
    'Couldn’t tell when this photo was taken (screenshots and forwarded photos don’t say). Take a new one with the camera.'
  ),
  too_old: msg('This photo was taken before this job. Take a new one, or pick one taken today.'),
  in_future: msg('This photo’s date is ahead of today. Check the phone’s date, or take a new one.'),
}

const EXIF_DATE = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/
const OFFSET = /^[+-]\d{2}:\d{2}$/

/**
 * The stamp as an ISO time with its zone, for the server. A photo without a
 * zone is read as India time (the phone's own, for a garage in India).
 */
export function stampTakenAt(stamp: CameraStamp): string | null {
  const m = stamp.dateTime.trim().match(EXIF_DATE)
  if (!m) return null
  const [, y, mo, d, h, mi, s] = m
  if (y === '0000' || mo === '00' || d === '00') return null
  const offset = stamp.offset && OFFSET.test(stamp.offset.trim()) ? stamp.offset.trim() : '+05:30'
  const iso = `${y}-${mo}-${d}T${h}:${mi}:${s}${offset}`
  return Number.isNaN(new Date(iso).getTime()) ? null : iso
}

/**
 * The photo's own identity, so the same one picked twice is caught: its
 * camera stamp and, where known, the file's size, which tells apart two
 * shots in the same second on a phone that writes no sub-seconds.
 */
export function stampFingerprint(stamp: CameraStamp, size?: number | null): string {
  return [
    stamp.dateTime.trim(),
    stamp.subSecond ?? '',
    stamp.make ?? '',
    stamp.model ?? '',
    size ? String(size) : '',
  ]
    .map((part) => part.replace(/\|/g, '/').trim())
    .join('|')
    .slice(0, 200)
}

/** The India calendar day of an instant, as a day number. */
const istDay = (at: Date) => Math.floor((at.getTime() + IST_OFFSET_MS) / DAY_MS)

/** Whether a gallery photo can be this job's (the server's rule, said first on the phone). */
export function checkGalleryPhoto(
  stamp: CameraStamp | null,
  scheduledAt: string | Date,
  now: Date = new Date()
): GalleryCheck {
  const iso = stamp ? stampTakenAt(stamp) : null
  if (!iso) return 'no_date'
  const takenAt = new Date(iso)
  if (takenAt.getTime() > now.getTime() + GALLERY_CLOCK_SLACK_MS) return 'in_future'
  if (istDay(takenAt) < istDay(new Date(scheduledAt)) - GALLERY_DAYS_BEFORE_JOB) return 'too_old'
  return 'ok'
}

/** What the upload sends for a gallery photo that passed the check. */
export function galleryUploadFields(stamp: CameraStamp, size?: number | null) {
  return {
    source: 'gallery' as const,
    takenAt: stampTakenAt(stamp) ?? undefined,
    fingerprint: stampFingerprint(stamp, size),
  }
}

// ── Reading the stamp ────────────────────────────────────────────────────────

const TAG_MAKE = 0x010f
const TAG_MODEL = 0x0110
const TAG_EXIF_IFD = 0x8769
const TAG_DATE_ORIGINAL = 0x9003
const TAG_DATE_DIGITIZED = 0x9004
const TAG_OFFSET_ORIGINAL = 0x9011
const TAG_OFFSET_DIGITIZED = 0x9012
const TAG_SUBSEC_ORIGINAL = 0x9291
const TAG_SUBSEC_DIGITIZED = 0x9292

/**
 * Where the EXIF block's TIFF header starts: right after "Exif\0\0", which
 * both a JPEG (its APP1 segment) and an iPhone or Samsung HEIC (its Exif
 * item) put before it. -1 when the file has none.
 */
function findTiffHeader(bytes: Uint8Array): number {
  for (let i = 0; i + 10 <= bytes.length; i++) {
    if (
      bytes[i] === 0x45 && bytes[i + 1] === 0x78 && bytes[i + 2] === 0x69 && bytes[i + 3] === 0x66 &&
      bytes[i + 4] === 0 && bytes[i + 5] === 0
    ) {
      const t = i + 6
      const little = bytes[t] === 0x49 && bytes[t + 1] === 0x49 && bytes[t + 2] === 0x2a && bytes[t + 3] === 0
      const big = bytes[t] === 0x4d && bytes[t + 1] === 0x4d && bytes[t + 2] === 0 && bytes[t + 3] === 0x2a
      if (little || big) return t
    }
  }
  return -1
}

/**
 * The camera stamp from a photo file's bytes (JPEG or HEIC), or null when it
 * has none or it cannot be read. Never throws.
 */
export function readCameraStamp(bytes: Uint8Array): CameraStamp | null {
  try {
    const start = findTiffHeader(bytes)
    if (start < 0) return null
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const little = bytes[start] === 0x49
    const u16 = (at: number) => view.getUint16(start + at, little)
    const u32 = (at: number) => view.getUint32(start + at, little)
    const inside = (at: number, length: number) => at >= 0 && start + at + length <= bytes.length

    /** One directory's entries: tag → the entry's own offset (from the TIFF start). */
    const directory = (at: number) => {
      const entries = new Map<number, number>()
      if (!inside(at, 2)) return entries
      const count = u16(at)
      for (let i = 0; i < count && i < 512; i++) {
        const entry = at + 2 + i * 12
        if (!inside(entry, 12)) break
        entries.set(u16(entry), entry)
      }
      return entries
    }

    const text = (entries: Map<number, number>, tag: number): string | null => {
      const entry = entries.get(tag)
      if (entry === undefined || u16(entry + 2) !== 2) return null
      const length = u32(entry + 4)
      if (length === 0 || length > 256) return null
      const at = length <= 4 ? entry + 8 : u32(entry + 8)
      if (!inside(at, length)) return null
      let out = ''
      for (let i = 0; i < length; i++) {
        const code = bytes[start + at + i]!
        if (code === 0) break
        out += String.fromCharCode(code)
      }
      return out.trim() || null
    }

    const ifd0 = directory(u32(4))
    const exifEntry = ifd0.get(TAG_EXIF_IFD)
    const exif = exifEntry !== undefined ? directory(u32(exifEntry + 8)) : new Map<number, number>()

    const dateTime = text(exif, TAG_DATE_ORIGINAL) ?? text(exif, TAG_DATE_DIGITIZED)
    if (!dateTime) return null
    return {
      dateTime,
      offset: text(exif, TAG_OFFSET_ORIGINAL) ?? text(exif, TAG_OFFSET_DIGITIZED),
      subSecond: text(exif, TAG_SUBSEC_ORIGINAL) ?? text(exif, TAG_SUBSEC_DIGITIZED),
      make: text(ifd0, TAG_MAKE),
      model: text(ifd0, TAG_MODEL),
    }
  } catch {
    return null
  }
}

/**
 * The camera stamp from the `exif` object expo-image-picker hands back:
 * flat on Android, grouped under "{Exif}" and "{TIFF}" on iOS.
 */
export function cameraStampFromExif(exif: Record<string, unknown> | null | undefined): CameraStamp | null {
  if (!exif) return null
  const group = (name: string) => {
    const value = exif[name]
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  }
  const exifGroup = group('{Exif}')
  const tiff = group('{TIFF}')
  const pick = (...values: unknown[]) => {
    for (const value of values) {
      if (typeof value === 'string' && value.trim()) return value.trim()
      if (typeof value === 'number') return String(value)
    }
    return null
  }
  const dateTime = pick(
    exif.DateTimeOriginal,
    exifGroup.DateTimeOriginal,
    exif.DateTimeDigitized,
    exifGroup.DateTimeDigitized
  )
  if (!dateTime) return null
  return {
    dateTime,
    offset: pick(exif.OffsetTimeOriginal, exifGroup.OffsetTimeOriginal),
    subSecond: pick(
      exif.SubSecTimeOriginal,
      exifGroup.SubsecTimeOriginal,
      exifGroup.SubSecTimeOriginal
    ),
    make: pick(exif.Make, tiff.Make),
    model: pick(exif.Model, tiff.Model),
  }
}
