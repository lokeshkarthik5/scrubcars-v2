import { describe, expect, test } from 'bun:test'
import {
  cardThumbnail,
  customerMedia,
  defaultAiSubject,
  formatClipLength,
  isClipTooLong,
  MAX_VIDEO_BYTES,
  serviceVideoProblem,
  VIDEO_NOT_MP4_MESSAGE,
  VIDEO_TOO_BIG_MESSAGE,
  sampleArtFor,
  serviceIconFor,
} from './service-media'
import type { ServiceMedia } from './types'

const photo = (overrides: Partial<ServiceMedia> = {}): ServiceMedia => ({
  id: 'p1',
  kind: 'image',
  url: 'https://cdn.example/p1.jpg',
  posterUrl: null,
  durationSecs: null,
  source: 'upload',
  ...overrides,
})

const video: ServiceMedia = {
  id: 'v1',
  kind: 'video',
  url: 'https://cdn.example/clip.mp4',
  posterUrl: 'https://cdn.example/clip.jpg',
  durationSecs: 45,
  source: 'upload',
}

describe('cardThumbnail', () => {
  test("the video's poster first, with its length", () => {
    expect(cardThumbnail([photo(), video])).toEqual({
      kind: 'video',
      url: video.posterUrl as string,
      durationSecs: 45,
      sample: false,
    })
  })

  test('else the first photo, marked a sample when AI-made', () => {
    expect(cardThumbnail([photo()])).toEqual({ kind: 'photo', url: photo().url, sample: false })
    expect(cardThumbnail([photo({ source: 'ai' })])?.sample).toBe(true)
  })

  test('nothing when the service has no media: the card draws the sample', () => {
    expect(cardThumbnail([])).toBeNull()
  })
})

describe('sampleArtFor', () => {
  test('by category', () => {
    expect(sampleArtFor('car_wash', 'Full wash')).toBe('wash')
    expect(sampleArtFor('detailing', 'Interior detail')).toBe('detailing')
    expect(sampleArtFor('coating', 'Ceramic')).toBe('coating')
    expect(sampleArtFor('scratch_removal', 'Scratch fix')).toBe('scratch')
    expect(sampleArtFor('others', 'Battery check')).toBe('others')
    expect(sampleArtFor('general_service', 'Oil change')).toBe('general_service')
    expect(sampleArtFor('repairs', 'Brake pads')).toBe('repairs')
    expect(sampleArtFor('dent_paint', 'Dent repair')).toBe('dent_paint')
  })

  test('a bike by its name, whatever the category', () => {
    expect(sampleArtFor('others', 'Bike Wash')).toBe('bike')
    expect(sampleArtFor('car_wash', 'Two-wheeler foam wash')).toBe('bike')
  })

  test("a wash filed under others still gets the wash", () => {
    expect(sampleArtFor('others', 'Quick wash')).toBe('wash')
  })
})

describe('clip length', () => {
  test('printed as m:ss', () => {
    expect(formatClipLength(45)).toBe('0:45')
    expect(formatClipLength(72)).toBe('1:12')
  })

  test('over 60 seconds is refused, rounding aside', () => {
    expect(isClipTooLong(60.4)).toBe(false)
    expect(isClipTooLong(61)).toBe(true)
  })
})

describe('serviceVideoProblem', () => {
  const mp4 = { type: 'video/mp4', size: 8 * 1024 * 1024, durationSecs: 45 }

  test('an MP4 within the caps is accepted', () => {
    expect(serviceVideoProblem(mp4)).toBeNull()
  })

  test('a long clip is named before the format', () => {
    expect(serviceVideoProblem({ type: 'video/webm', size: 1, durationSecs: 72 })).toContain('60 seconds')
  })

  test('anything the browser cannot play as MP4 is refused', () => {
    expect(serviceVideoProblem({ type: 'video/quicktime', size: 1, durationSecs: 20 })).toBe(VIDEO_NOT_MP4_MESSAGE)
    expect(serviceVideoProblem({ ...mp4, durationSecs: null })).toBe(VIDEO_NOT_MP4_MESSAGE)
  })

  test('over 40 MB is refused', () => {
    expect(serviceVideoProblem({ ...mp4, size: MAX_VIDEO_BYTES + 1 })).toBe(VIDEO_TOO_BIG_MESSAGE)
  })
})

describe('defaultAiSubject', () => {
  test('only the service, never a person', () => {
    expect(defaultAiSubject('Full wash', 'car_wash', 'Car wash')).toBe(
      'Car wash: a clean dark-grey car after a full wash'
    )
    expect(defaultAiSubject('Bike Wash', 'others', 'Others')).toContain('motorbike')
  })
})

describe('serviceIconFor', () => {
  test('by category, a bike by its name', () => {
    expect(serviceIconFor('car_wash', 'Premium Car Wash')).toBe('wash')
    expect(serviceIconFor('detailing', 'Interior Detailing')).toBe('detailing')
    expect(serviceIconFor('coating', 'Ceramic')).toBe('coating')
    expect(serviceIconFor('scratch_removal', 'Scratch fix')).toBe('scratch')
    expect(serviceIconFor('others', 'Battery check')).toBe('others')
    expect(serviceIconFor('others', 'Bike Wash')).toBe('bike')
  })

  test('a package is a package, unless it is for bikes', () => {
    expect(serviceIconFor('package', 'Wash + Polish combo')).toBe('package')
    expect(serviceIconFor('package', 'Shine Package')).toBe('package')
    expect(serviceIconFor('package', 'Bike care combo')).toBe('bike')
  })
})

describe('customerMedia', () => {
  test('an AI picture never reaches a customer; uploads and videos do', () => {
    const ai = photo({ id: 'ai', source: 'ai' })
    expect(customerMedia([ai, photo(), video]).map((m) => m.id)).toEqual(['p1', 'v1'])
    expect(customerMedia([ai])).toEqual([])
  })
})
