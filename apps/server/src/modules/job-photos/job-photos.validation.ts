import { z } from 'zod'
import { JOB_PHOTO_ANGLES } from '../../lib/job-photo-standards.js'

export const jobPhotoStageSchema = z.enum(['before', 'after'])

/**
 * The guided angle a photo was taken from (0045). Optional: extras have none.
 * A corner (0075) is only taken by a garage with the car condition check on;
 * the service refuses it otherwise.
 */
export const jobPhotoAngleSchema = z.enum(JOB_PHOTO_ANGLES)

export const jobIdParamSchema = z.object({
  id: z.uuid(),
})

export const jobPhotoParamSchema = z.object({
  id: z.uuid(),
  photoId: z.uuid(),
})

// Images only, the same three types as every other upload. The portal turns
// a phone photo into a JPEG no wider than 1600px before asking, and the
// customer app re-encodes it (stripImageMetadata), so the 5 MB limit the
// photo screens use is never the reason one is refused.
export const jobPhotoUploadUrlSchema = z
  .object({
    stage: jobPhotoStageSchema,
    contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  })
  .strict()

// Recorded by the key the upload URL was minted for, not by a URL: the
// service checks the key sits under this job's folder (the customer's own
// folder for a customer) and builds the public URL itself, so nothing the
// client sends ends up as a link on its own.
export const recordJobPhotoSchema = z
  .object({
    stage: jobPhotoStageSchema,
    key: z.string().min(1).max(1024),
    angle: jobPhotoAngleSchema.optional(),
    // A garage photo picked from the gallery (0084): when its camera says
    // it was taken, with its zone (the phone adds India's when the photo has
    // none), and its camera stamp. Sent only for a gallery pick; a camera
    // photo sends none of them, as before.
    source: z.enum(['camera', 'gallery']).optional(),
    takenAt: z.iso.datetime({ offset: true }).optional(),
    fingerprint: z.string().trim().min(8).max(200).optional(),
  })
  .strict()
  .refine((input) => input.source !== 'gallery' || (input.takenAt && input.fingerprint), {
    message: 'A gallery photo needs the date it was taken.',
    path: ['takenAt'],
  })

export type JobPhotoUploadUrlInput = z.infer<typeof jobPhotoUploadUrlSchema>
export type RecordJobPhotoInput = z.infer<typeof recordJobPhotoSchema>
