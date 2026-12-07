/**
 * A garage's job photo picked from the phone's gallery (0084), rather than
 * taken with the camera there and then. The checklist angles are the job's
 * proof, so a gallery photo has to be of this job: the date the camera
 * stamped inside it (read on the phone, before the photo is shrunk and that
 * stamp dropped) must fall on the job's day — from the day before, for a car
 * left overnight — and not after now. The phone does the same check first,
 * in its own words (@repo/core/gallery-photo); this is the backstop.
 *
 * Not proof against a determined forger (the stamp can be edited), but it
 * stops the realistic misuse: an old photo of the same car, reused.
 */

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

/** A gallery photo may be from this many days before the job's day. */
export const GALLERY_DAYS_BEFORE_JOB = 1
/** A phone clock running fast: how far "after now" still counts as now. */
export const GALLERY_CLOCK_SLACK_MS = 60 * 60 * 1000

/** The India calendar day of an instant, as a day number. */
function istDay(at: Date): number {
  return Math.floor((at.getTime() + IST_OFFSET_MS) / DAY_MS)
}

export type GalleryVerdict = 'ok' | 'too_old' | 'in_future'

export function galleryPhotoVerdict(input: {
  takenAt: Date
  scheduledAt: Date
  now?: Date
}): GalleryVerdict {
  const now = input.now ?? new Date()
  if (input.takenAt.getTime() > now.getTime() + GALLERY_CLOCK_SLACK_MS) return 'in_future'
  if (istDay(input.takenAt) < istDay(input.scheduledAt) - GALLERY_DAYS_BEFORE_JOB) return 'too_old'
  return 'ok'
}

export const GALLERY_MESSAGES: Record<Exclude<GalleryVerdict, 'ok'>, string> = {
  too_old: 'This photo was taken before this job. Take a new one, or pick one taken today.',
  in_future: 'This photo’s date is ahead of today. Check the phone’s date, or take a new one.',
}
