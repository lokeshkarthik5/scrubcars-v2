import { describe, expect, test } from 'bun:test'
import {
  cameraStampFromExif,
  checkGalleryPhoto,
  readCameraStamp,
  stampFingerprint,
  stampTakenAt,
  type CameraStamp,
} from './gallery-photo'

/** A minimal EXIF block (TIFF, either byte order) with the tags given, as ASCII. */
function tiff(
  ifd0: Record<number, string>,
  exif: Record<number, string>,
  little = true
): Uint8Array {
  const out: number[] = []
  const u16 = (v: number) => (little ? [v & 255, v >> 8] : [v >> 8, v & 255])
  const u32 = (v: number) =>
    little ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24] : [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255]
  const ifd0Tags = Object.entries(ifd0).map(([k, v]) => [Number(k), v] as const)
  const exifTags = Object.entries(exif).map(([k, v]) => [Number(k), v] as const)
  const ifd0At = 8
  const ifd0Size = 2 + (ifd0Tags.length + 1) * 12 + 4
  const exifAt = ifd0At + ifd0Size
  const exifSize = 2 + exifTags.length * 12 + 4
  let dataAt = exifAt + exifSize
  const data: number[] = []
  const entry = (tag: number, value: string) => {
    const bytes = [...value].map((c) => c.charCodeAt(0)).concat(0)
    const head = [...u16(tag), ...u16(2), ...u32(bytes.length)]
    if (bytes.length <= 4) return [...head, ...bytes, ...Array(4 - bytes.length).fill(0)]
    const at = dataAt + data.length
    data.push(...bytes)
    return [...head, ...u32(at)]
  }
  out.push(...(little ? [0x49, 0x49, 0x2a, 0] : [0x4d, 0x4d, 0, 0x2a]), ...u32(ifd0At))
  out.push(...u16(ifd0Tags.length + 1))
  for (const [tag, value] of ifd0Tags) out.push(...entry(tag, value))
  out.push(...u16(0x8769), ...u16(4), ...u32(1), ...u32(exifAt), ...u32(0))
  out.push(...u16(exifTags.length))
  for (const [tag, value] of exifTags) out.push(...entry(tag, value))
  out.push(...u32(0), ...data)
  return new Uint8Array(out)
}

/** A JPEG start with an APP1 Exif segment, then some image bytes. */
function jpeg(block: Uint8Array): Uint8Array {
  const head = [0xff, 0xd8, 0xff, 0xe1, 0, 0, 0x45, 0x78, 0x69, 0x66, 0, 0]
  return new Uint8Array([...head, ...block, 0xff, 0xdb, 1, 2, 3, 0xff, 0xd9])
}

const IPHONE = { 0x010f: 'Apple', 0x0110: 'iPhone 15' }
const TAKEN = { 0x9003: '2026:12:05 09:41:07', 0x9011: '+05:30', 0x9291: '123' }

describe('reading the camera stamp', () => {
  test('from a JPEG, either byte order', () => {
    for (const little of [true, false]) {
      expect(readCameraStamp(jpeg(tiff(IPHONE, TAKEN, little)))).toEqual({
        dateTime: '2026:12:05 09:41:07',
        offset: '+05:30',
        subSecond: '123',
        make: 'Apple',
        model: 'iPhone 15',
      })
    }
  })

  test('from a HEIC-style file, the Exif item deep inside', () => {
    const block = tiff(IPHONE, { 0x9003: '2026:12:05 09:41:07' })
    const heic = new Uint8Array([...new Array(5000).fill(7), 0, 0, 0, 6, 0x45, 0x78, 0x69, 0x66, 0, 0, ...block])
    expect(readCameraStamp(heic)?.dateTime).toBe('2026:12:05 09:41:07')
  })

  test('none in a screenshot-like file, or a broken one', () => {
    expect(readCameraStamp(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]))).toBeNull()
    expect(readCameraStamp(jpeg(tiff(IPHONE, {})))).toBeNull()
    const cut = jpeg(tiff(IPHONE, TAKEN)).slice(0, 40)
    expect(readCameraStamp(cut)).toBeNull()
  })

  test('from expo-image-picker: iOS groups, Android flat', () => {
    expect(
      cameraStampFromExif({
        '{Exif}': { DateTimeOriginal: '2026:12:05 09:41:07', OffsetTimeOriginal: '+05:30', SubsecTimeOriginal: '123' },
        '{TIFF}': { Make: 'Apple', Model: 'iPhone 15' },
      })
    ).toEqual({ dateTime: '2026:12:05 09:41:07', offset: '+05:30', subSecond: '123', make: 'Apple', model: 'iPhone 15' })
    expect(
      cameraStampFromExif({ DateTimeOriginal: '2026:12:05 09:41:07', Make: 'samsung', Model: 'SM-A546E' })?.model
    ).toBe('SM-A546E')
    expect(cameraStampFromExif({ Orientation: 1 })).toBeNull()
    expect(cameraStampFromExif(null)).toBeNull()
  })
})

describe('the date rule', () => {
  const stamp = (dateTime: string, offset: string | null = null): CameraStamp => ({
    dateTime,
    offset,
    subSecond: null,
    make: null,
    model: null,
  })
  const job = '2026-12-05T04:30:00.000Z' // 10:00 in India
  const now = new Date('2026-12-05T09:30:00.000Z') // 15:00 in India

  test('a stamp without a zone is India time', () => {
    expect(stampTakenAt(stamp('2026:12:05 09:41:07'))).toBe('2026-12-05T09:41:07+05:30')
    expect(stampTakenAt(stamp('2026:12:05 09:41:07', '+04:00'))).toBe('2026-12-05T09:41:07+04:00')
    expect(stampTakenAt(stamp('0000:00:00 00:00:00'))).toBeNull()
  })

  test('the job day and the day before pass; older, newer and undated do not', () => {
    expect(checkGalleryPhoto(stamp('2026:12:05 08:00:00'), job, now)).toBe('ok')
    expect(checkGalleryPhoto(stamp('2026:12:04 21:00:00'), job, now)).toBe('ok')
    expect(checkGalleryPhoto(stamp('2026:12:03 21:00:00'), job, now)).toBe('too_old')
    expect(checkGalleryPhoto(stamp('2026:12:06 08:00:00'), job, now)).toBe('in_future')
    expect(checkGalleryPhoto(null, job, now)).toBe('no_date')
  })

  test('the fingerprint is the stamp, the same each time', () => {
    const one = readCameraStamp(jpeg(tiff(IPHONE, TAKEN)))!
    expect(stampFingerprint(one)).toBe('2026:12:05 09:41:07|123|Apple|iPhone 15|')
    expect(stampFingerprint(one, 2_481_337)).toBe('2026:12:05 09:41:07|123|Apple|iPhone 15|2481337')
  })
})
