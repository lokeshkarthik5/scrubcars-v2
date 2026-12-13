import { describe, expect, test } from 'bun:test'
import {
  AI_PICTURE_STYLE,
  buildAiPicturePrompt,
  consentGiven,
  formatClipLength,
  hasRealMedia,
  isAiTempKeyFor,
  isClipTooLong,
  isServicePhotoKey,
  isServicePosterKey,
  isServiceVideoKey,
  photosCountingAgainstLimit,
  removedOnVideoAdd,
  toManagedMedia,
  toPublicMedia,
  videoCountsOnAdd,
  type MediaRow,
} from './service-media.js'

const NOW = new Date('2026-10-16T10:00:00Z')
const VENDOR = '11111111-1111-4111-8111-111111111111'
const SERVICE = '22222222-2222-4222-8222-222222222222'
const FILE = '33333333-3333-4333-8333-333333333333'

let next = 0
const row = (overrides: Partial<MediaRow> = {}): MediaRow => ({
  id: `row-${++next}`,
  kind: 'image',
  source: 'upload',
  url: `https://cdn.example/photo-${next}.jpg`,
  sortOrder: next,
  createdAt: NOW,
  consentConfirmedAt: NOW,
  uploadedBy: 'garage',
  videoUid: null,
  videoStatus: null,
  videoError: null,
  durationSecs: null,
  posterUrl: null,
  ...overrides,
})

const video = (status: MediaRow['videoStatus'], overrides: Partial<MediaRow> = {}) =>
  row({
    kind: 'video',
    url: 'https://cdn.example/clip.mp4',
    videoStatus: status,
    durationSecs: status === 'ready' ? 45 : null,
    posterUrl: status === 'ready' ? 'https://cdn.example/clip.jpg' : null,
    ...overrides,
  })

describe('toPublicMedia', () => {
  test('a customer sees photos and a ready video, video first', () => {
    const photo = row()
    const ready = video('ready')
    const media = toPublicMedia([photo, ready])
    expect(media.map((m) => m.kind)).toEqual(['video', 'image'])
    expect(media[0]).toEqual({
      id: ready.id,
      kind: 'video',
      url: ready.url,
      posterUrl: ready.posterUrl,
      durationSecs: 45,
      source: 'upload',
    })
  })

  test('a processing or failed video does not exist for a customer', () => {
    expect(toPublicMedia([video('processing'), video('error')])).toEqual([])
  })

  test('never carries who added it or the privacy tick', () => {
    const [media] = toPublicMedia([row({ uploadedBy: 'Super Sundar' })])
    expect(Object.keys(media).sort()).toEqual(
      ['durationSecs', 'id', 'kind', 'posterUrl', 'source', 'url'].sort()
    )
    expect(JSON.stringify(media)).not.toContain('Sundar')
  })

  test('an AI picture never reaches a customer', () => {
    expect(toPublicMedia([row({ source: 'ai' })])).toEqual([])
    const real = row()
    expect(toPublicMedia([row({ source: 'ai' }), real]).map((m) => m.id)).toEqual([real.id])
  })

  test('photos keep their order', () => {
    const a = row({ sortOrder: 2 })
    const b = row({ sortOrder: 0 })
    expect(toPublicMedia([a, b]).map((m) => m.id)).toEqual([b.id, a.id])
  })
})

describe('toManagedMedia', () => {
  test('the garage sees every row with its state', () => {
    const media = toManagedMedia([video('processing'), video('error', { videoError: 'x' })])
    expect(media.map((m) => m.videoStatus)).toEqual(['processing', 'error'])
    expect(media[1].videoError).toBe('x')
  })
})

describe('limits', () => {
  test('a real photo counts real photos only: AI samples give way to it', () => {
    const rows = [row(), row(), row({ source: 'ai' }), video('ready')]
    expect(photosCountingAgainstLimit(rows, 'upload')).toBe(2)
  })

  test('an AI picture counts every photo', () => {
    const rows = [row(), row({ source: 'ai' })]
    expect(photosCountingAgainstLimit(rows, 'ai')).toBe(2)
  })

  test('a real photo or video means no AI sample is wanted', () => {
    expect(hasRealMedia([row({ source: 'ai' })])).toBe(false)
    expect(hasRealMedia([row({ source: 'ai' }), video('processing')])).toBe(true)
  })
})

describe('replacing a video', () => {
  test('without replaces, any video leaves no room', () => {
    expect(videoCountsOnAdd(video('ready'), undefined)).toBe(true)
    expect(videoCountsOnAdd(video('error'), undefined)).toBe(true)
    expect(videoCountsOnAdd(row(), undefined)).toBe(false)
  })

  test('the video being replaced does not count, and it goes when the new one is saved', () => {
    const live = video('ready')
    expect(videoCountsOnAdd(live, live.id)).toBe(false)
    expect(removedOnVideoAdd(live, live.id)).toBe(true)
  })

  test('a second video still leaves no room', () => {
    const live = video('ready')
    const other = video('ready')
    expect([live, other].filter((item) => videoCountsOnAdd(item, live.id))).toEqual([other])
  })

  test('AI samples go when a real video is saved, and photos stay', () => {
    const sample = row({ source: 'ai' })
    const photo = row()
    const live = video('ready')
    expect(removedOnVideoAdd(sample, live.id)).toBe(true)
    expect(removedOnVideoAdd(photo, live.id)).toBe(false)
    expect(removedOnVideoAdd(live, live.id)).toBe(true)
  })
})

describe('isClipTooLong', () => {
  test('60.4 seconds counts as 60', () => {
    expect(isClipTooLong(60.4)).toBe(false)
    expect(isClipTooLong(61)).toBe(true)
  })
})

describe('consentGiven', () => {
  test('only a literal true is the privacy tick', () => {
    expect(consentGiven(true)).toBe(true)
    expect(consentGiven(undefined)).toBe(false)
    expect(consentGiven(false)).toBe(false)
    expect(consentGiven('true')).toBe(false)
  })
})

describe('formatClipLength', () => {
  test('minutes and two-digit seconds', () => {
    expect(formatClipLength(45)).toBe('0:45')
    expect(formatClipLength(72)).toBe('1:12')
    expect(formatClipLength(59.6)).toBe('1:00')
  })
})

describe('buildAiPicturePrompt', () => {
  test('the style is always added', () => {
    expect(buildAiPicturePrompt('A clean dark-grey hatchback after a full wash')).toBe(
      `A clean dark-grey hatchback after a full wash. Style: ${AI_PICTURE_STYLE}.`
    )
  })

  test('phone numbers, emails and number plates never reach the model', () => {
    const prompt = buildAiPicturePrompt(
      'Swift TN 09 AB 1234 owned by ravi@example.com, call 98400 12345'
    )
    expect(prompt).not.toContain('1234')
    expect(prompt).not.toContain('@')
    expect(prompt).not.toContain('98400')
    expect(prompt.startsWith('Swift')).toBe(true)
  })
})

describe('keys', () => {
  test('a waiting AI picture belongs to its own service only', () => {
    expect(isAiTempKeyFor(`ai-temp/${SERVICE}/${FILE}.webp`, SERVICE)).toBe(true)
    expect(isAiTempKeyFor(`ai-temp/${VENDOR}/${FILE}.webp`, SERVICE)).toBe(false)
    expect(isAiTempKeyFor(`ai-temp/${SERVICE}/../x.webp`, SERVICE)).toBe(false)
  })

  test("a photo must sit in its own service's folder", () => {
    expect(isServicePhotoKey(`vendors/${VENDOR}/services/${SERVICE}/${FILE}.jpg`, VENDOR, SERVICE)).toBe(true)
    expect(isServicePhotoKey(`vendors/${VENDOR}/${FILE}.jpg`, VENDOR, SERVICE)).toBe(false)
    expect(isServicePhotoKey(`vendors/${SERVICE}/services/${SERVICE}/${FILE}.jpg`, VENDOR, SERVICE)).toBe(false)
  })

  test('a video is an mp4 in that folder, and its poster a jpeg', () => {
    expect(isServiceVideoKey(`vendors/${VENDOR}/services/${SERVICE}/${FILE}.mp4`, VENDOR, SERVICE)).toBe(true)
    expect(isServiceVideoKey(`vendors/${VENDOR}/services/${SERVICE}/${FILE}.mov`, VENDOR, SERVICE)).toBe(false)
    expect(isServicePosterKey(`vendors/${VENDOR}/services/${SERVICE}/${FILE}.jpg`, VENDOR, SERVICE)).toBe(true)
    expect(isServicePosterKey(`vendors/${VENDOR}/services/${SERVICE}/${FILE}.png`, VENDOR, SERVICE)).toBe(false)
    expect(isServiceVideoKey(`vendors/${VENDOR}/services/${SERVICE}/../${FILE}.mp4`, VENDOR, SERVICE)).toBe(false)
  })
})
