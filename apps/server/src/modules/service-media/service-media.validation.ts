import { z } from 'zod'
import { AI_PROMPT_MAX, MAX_POSTER_BYTES, MAX_VIDEO_BYTES } from '../../lib/service-media.js'

// The privacy tick rides on every upload. Optional here so that a missing
// tick is the service's own 400 MEDIA_CONSENT_REQUIRED, which the apps can
// explain, rather than a generic validation error.
const consent = z.boolean().optional()

export const photoUploadUrlSchema = z.object({
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
})

export const addPhotoSchema = z.object({
  url: z.string().url().max(2048),
  consent,
})

export const videoUploadUrlSchema = z.object({
  /** The MP4's size. Signed into the upload, so a larger file is refused. */
  videoSizeBytes: z.number().int().positive().max(MAX_VIDEO_BYTES, {
    message: 'Video files can be up to 40 MB',
  }),
  /** The JPEG poster's size, signed into its own upload. */
  posterSizeBytes: z.number().int().positive().max(MAX_POSTER_BYTES, {
    message: 'The poster can be up to 2 MB',
  }),
  /**
   * The same tick as registration. The links are refused without it, so the
   * files never land in the public bucket first.
   */
  consent,
})

export const addVideoSchema = z.object({
  consent,
  url: z.string().url().max(2048),
  posterUrl: z.string().url().max(2048),
  /**
   * The length the app read from the file. A clip over 60 seconds is refused
   * before it is saved.
   */
  durationSecs: z.number().positive().max(24 * 60 * 60),
  /**
   * The video this one replaces. It stays until this call saves the new one.
   */
  replaces: z.string().uuid().optional(),
})

export const garageServiceParamSchema = z.object({
  id: z.string().uuid(),
})

export const garageMediaParamSchema = z.object({
  id: z.string().uuid(),
  mediaId: z.string().uuid(),
})

export const adminServiceParamSchema = z.object({
  serviceId: z.string().uuid(),
})

export const adminMediaParamSchema = z.object({
  serviceId: z.string().uuid(),
  mediaId: z.string().uuid(),
})

export const aiPicturesSchema = z.object({
  prompt: z.string().trim().min(3).max(AI_PROMPT_MAX),
})

export const useAiPictureSchema = z.object({
  url: z.string().url().max(2048),
  /** The options not picked, removed from storage straight away. */
  otherUrls: z.array(z.string().url().max(2048)).max(4).optional(),
})

export type PhotoUploadUrlInput = z.infer<typeof photoUploadUrlSchema>
export type AddPhotoInput = z.infer<typeof addPhotoSchema>
export type VideoUploadUrlInput = z.infer<typeof videoUploadUrlSchema>
export type AddVideoInput = z.infer<typeof addVideoSchema>
export type AiPicturesInput = z.infer<typeof aiPicturesSchema>
export type UseAiPictureInput = z.infer<typeof useAiPictureSchema>
