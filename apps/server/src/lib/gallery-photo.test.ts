import { describe, expect, test } from 'bun:test'
import { galleryPhotoVerdict } from './gallery-photo.js'

// A job at 10:00 India time on 5 Dec 2026.
const scheduledAt = new Date('2026-12-05T10:00:00+05:30')
const now = new Date('2026-12-05T15:00:00+05:30')

describe('a gallery photo of the job', () => {
  test('taken on the job day, before or after the slot, is fine', () => {
    expect(galleryPhotoVerdict({ takenAt: new Date('2026-12-05T00:05:00+05:30'), scheduledAt, now })).toBe('ok')
    expect(galleryPhotoVerdict({ takenAt: new Date('2026-12-05T14:59:00+05:30'), scheduledAt, now })).toBe('ok')
  })

  test('the day before is fine (a car left overnight); two days before is not', () => {
    expect(galleryPhotoVerdict({ takenAt: new Date('2026-12-04T19:00:00+05:30'), scheduledAt, now })).toBe('ok')
    expect(galleryPhotoVerdict({ takenAt: new Date('2026-12-03T23:59:00+05:30'), scheduledAt, now })).toBe('too_old')
    expect(galleryPhotoVerdict({ takenAt: new Date('2026-09-01T10:00:00+05:30'), scheduledAt, now })).toBe('too_old')
  })

  test('days are India days, whatever zone the stamp was written in', () => {
    // 3 Dec 23:00 UTC is 4 Dec 04:30 in India: the day before the job.
    expect(galleryPhotoVerdict({ takenAt: new Date('2026-12-03T23:00:00Z'), scheduledAt, now })).toBe('ok')
  })

  test('after now is refused, beyond an hour of a fast phone clock', () => {
    expect(galleryPhotoVerdict({ takenAt: new Date('2026-12-05T15:40:00+05:30'), scheduledAt, now })).toBe('ok')
    expect(galleryPhotoVerdict({ takenAt: new Date('2026-12-06T09:00:00+05:30'), scheduledAt, now })).toBe('in_future')
  })

  test('a job finished days ago still takes photos from its own day', () => {
    const later = new Date('2026-12-08T12:00:00+05:30')
    expect(galleryPhotoVerdict({ takenAt: new Date('2026-12-05T11:00:00+05:30'), scheduledAt, now: later })).toBe('ok')
  })
})
