import { randomUUID } from 'node:crypto'
import { generatePictures, isAiPicturesEnabled, PICTURES_PER_REQUEST } from '../../lib/ai-images.js'
import { runInBackground } from '../../lib/background.js'
import { env } from '../../lib/env.js'
import { AppError } from '../../lib/errors.js'
import { logger } from '../../lib/logger.js'
import {
  aiTempPrefix,
  buildAiPicturePrompt,
  consentGiven,
  hasRealMedia,
  isAiTempKeyFor,
  isClipTooLong,
  isServicePhotoKey,
  isServicePosterKey,
  isServiceVideoKey,
  MAX_VIDEO_SECONDS,
  MAX_VIDEOS_PER_SERVICE,
  photosCountingAgainstLimit,
  removedOnVideoAdd,
  toManagedMedia,
  VIDEO_TOO_LONG_MESSAGE,
  videoCountsOnAdd,
  type ManagedServiceMedia,
} from '../../lib/service-media.js'
import {
  copyObject,
  createPresignedServiceFile,
  createPresignedUpload,
  deleteObject,
  isStorageConfigured,
  keyFromPublicUrl,
  putObject,
} from '../../lib/storage.js'
import { createKeyedLimit } from '../../lib/throttle.js'
import { vendorInBin } from '../../lib/vendor-bin.js'
import { isInBin } from '../vendors/vendors.predicates.js'
import { serviceMediaRepository, type ServiceMediaRecord } from './service-media.repository.js'
import type {
  AddPhotoInput,
  AddVideoInput,
  PhotoUploadUrlInput,
  UseAiPictureInput,
  VideoUploadUrlInput,
} from './service-media.validation.js'
import { adminSubjectName } from '../admin-logins/admin-logins.service.js'

const log = logger.child({ module: 'service-media' })

/**
 * Who is changing a service's media. A garage acts only on its own company's
 * services (the vendorId resolveTenant produced, never a request param);
 * admin on any. `sub` is the admin's token subject.
 */
export type MediaActor = { kind: 'garage'; vendorId: string } | { kind: 'admin'; sub: string }


const aiLimit = createKeyedLimit(env.aiPicturesPerHour, 60 * 60 * 1000)

function serviceNotFound() {
  return new AppError(404, 'Service not found', 'SERVICE_NOT_FOUND')
}

function mediaNotFound() {
  return new AppError(404, 'Photo or video not found', 'SERVICE_MEDIA_NOT_FOUND')
}

/** Every route of a switched-off feature is the same 404 as an unknown path. */
function notFound() {
  return new AppError(404, 'Not found', 'NOT_FOUND')
}

function requireConsent(consent: unknown) {
  if (!consentGiven(consent)) {
    throw new AppError(
      400,
      'Tick the box first: no number plates or faces can be read, or the owner agreed.',
      'MEDIA_CONSENT_REQUIRED'
    )
  }
}

function photoLimitReached() {
  return new AppError(
    409,
    `A service can have at most ${env.r2MaxImagesPerService} photos`,
    'SERVICE_IMAGE_LIMIT_REACHED'
  )
}

/**
 * The service the actor may change. A garage asking about another company's
 * service gets the same 404 as a service that does not exist.
 */
async function resolveService(actor: MediaActor, serviceId: string, change = true) {
  const service = await serviceMediaRepository.findService(serviceId)
  // An add-on has no photos or video (0068).
  if (!service || service.isAddon || service.vendor.purgedAt) throw serviceNotFound()
  if (actor.kind === 'garage' && service.vendorId !== actor.vendorId) throw serviceNotFound()
  // A garage's team cannot reach a garage in the Bin at all (resolveTenant);
  // admin can see it but not change it until it is restored.
  if (change && actor.kind === 'admin' && isInBin(service.vendor)) throw vendorInBin()
  return service
}

/** `uploaded_by`: the admin's name, or 'garage' for the garage's own app. */
async function uploaderName(actor: MediaActor): Promise<string> {
  if (actor.kind === 'garage') return 'garage'
  const adminName = await adminSubjectName(actor.sub)
  if (adminName) return adminName
  const user = await serviceMediaRepository.findUserName(actor.sub)
  return (user?.name.trim() || 'admin').slice(0, 100)
}

/**
 * Remove the files behind rows that are gone: a photo's object, or a video's
 * MP4 and its poster. After the commit and best effort, so a storage hiccup
 * never undoes a change the garage already sees.
 */
export function removeMediaFiles(
  rows: ReadonlyArray<Pick<ServiceMediaRecord, 'kind' | 'storageKey' | 'url' | 'posterUrl'>>
) {
  if (rows.length === 0) return
  runInBackground('service-media:remove-files', async () => {
    for (const row of rows) {
      const keys = new Set<string>()
      const own = row.storageKey ?? keyFromPublicUrl(row.url)
      if (own) keys.add(own)
      if (row.kind === 'video' && row.posterUrl) {
        const poster = keyFromPublicUrl(row.posterUrl)
        if (poster) keys.add(poster)
      }
      for (const key of keys) await deleteObject(key)
    }
  })
}

async function listManaged(serviceId: string): Promise<ManagedServiceMedia[]> {
  return toManagedMedia(await serviceMediaRepository.listMedia(serviceId))
}

export const serviceMediaService = {
  /** What the upload block may offer. Video is on whenever photo storage is. */
  config() {
    return {
      video: isStorageConfigured(),
      maxPhotos: env.r2MaxImagesPerService,
      maxVideoSecs: MAX_VIDEO_SECONDS,
    }
  },

  listManaged,

  // ─── Photos ────────────────────────────────────────────────────────────────

  async createPhotoUploadUrl(actor: MediaActor, serviceId: string, input: PhotoUploadUrlInput) {
    const service = await resolveService(actor, serviceId)
    const rows = await serviceMediaRepository.listMedia(service.id)
    if (photosCountingAgainstLimit(rows, 'upload') >= env.r2MaxImagesPerService) {
      throw photoLimitReached()
    }

    // Keyed under the owning garage, so a service's photos sit beside the
    // rest of its objects whoever uploaded them.
    const { uploadUrl, publicUrl } = await createPresignedUpload(
      service.vendorId,
      input.contentType,
      `services/${service.id}`
    )
    return { uploadUrl, publicUrl }
  },

  /**
   * Register a photo the app has uploaded. Needs the privacy tick, and a URL
   * inside this service's own folder. A real photo replaces any AI samples:
   * they are removed in the same transaction ("removed by itself when a real
   * photo is added").
   */
  async addPhoto(actor: MediaActor, serviceId: string, input: AddPhotoInput) {
    requireConsent(input.consent)
    const service = await resolveService(actor, serviceId)

    const key = keyFromPublicUrl(input.url)
    if (!key || !isServicePhotoKey(key, service.vendorId, service.id)) {
      throw new AppError(400, 'Invalid image URL', 'INVALID_SERVICE_IMAGE_URL')
    }

    const result = await serviceMediaRepository.insertMediaUnderLimit({
      serviceId: service.id,
      values: {
        kind: 'image',
        source: 'upload',
        url: input.url,
        storageKey: key,
        consentConfirmedAt: new Date(),
        uploadedBy: await uploaderName(actor),
      },
      counts: (row) => row.kind === 'image' && row.source === 'upload',
      max: env.r2MaxImagesPerService,
      remove: (row) => row.kind === 'image' && row.source === 'ai',
    })
    if (!result.created) throw photoLimitReached()

    removeMediaFiles(result.removed)
    log.info(
      { vendorId: service.vendorId, serviceId: service.id, mediaId: result.created.id, by: actor.kind },
      'service-media:photo-added'
    )
    return service
  },

  // ─── Video ─────────────────────────────────────────────────────────────────

  /**
   * Two upload links: the MP4 and its JPEG poster. The privacy tick is
   * required here, before either file can be written. Nothing is saved yet,
   * so an upload that never finishes leaves the video the service already
   * has. The exact sizes are signed into the PUTs. Both links start their
   * clock together; the clients upload the poster first so a long MP4 cannot
   * run the poster's link out before it is used.
   */
  async createVideoUploadUrls(actor: MediaActor, serviceId: string, input: VideoUploadUrlInput) {
    if (!isStorageConfigured()) throw notFound()
    requireConsent(input.consent)
    const service = await resolveService(actor, serviceId)
    const [video, poster] = await Promise.all([
      createPresignedServiceFile(service.vendorId, service.id, 'video/mp4', input.videoSizeBytes),
      createPresignedServiceFile(service.vendorId, service.id, 'image/jpeg', input.posterSizeBytes),
    ])
    return {
      video: { uploadUrl: video.uploadUrl, publicUrl: video.publicUrl },
      poster: { uploadUrl: poster.uploadUrl, publicUrl: poster.publicUrl },
    }
  },

  /**
   * Register a video the app has uploaded. The row is ready at once. When
   * `replaces` names the current video, that row and any AI samples go in
   * the same transaction; their files are deleted after the commit.
   */
  async addVideo(actor: MediaActor, serviceId: string, input: AddVideoInput) {
    if (!isStorageConfigured()) throw notFound()
    requireConsent(input.consent)
    const service = await resolveService(actor, serviceId)

    if (isClipTooLong(input.durationSecs)) {
      throw new AppError(400, VIDEO_TOO_LONG_MESSAGE, 'VIDEO_TOO_LONG')
    }

    const videoKey = keyFromPublicUrl(input.url)
    const posterKey = keyFromPublicUrl(input.posterUrl)
    if (!videoKey || !isServiceVideoKey(videoKey, service.vendorId, service.id)) {
      throw new AppError(400, 'Invalid video URL', 'INVALID_SERVICE_VIDEO_URL')
    }
    if (!posterKey || !isServicePosterKey(posterKey, service.vendorId, service.id) || posterKey === videoKey) {
      throw new AppError(400, 'Invalid poster URL', 'INVALID_SERVICE_POSTER_URL')
    }

    const rows = await serviceMediaRepository.listMedia(service.id)
    if (input.replaces && !rows.some((row) => row.id === input.replaces && row.kind === 'video')) {
      throw mediaNotFound()
    }

    const result = await serviceMediaRepository.insertMediaUnderLimit({
      serviceId: service.id,
      values: {
        kind: 'video',
        source: 'upload',
        url: input.url,
        storageKey: videoKey,
        posterUrl: input.posterUrl,
        consentConfirmedAt: new Date(),
        uploadedBy: await uploaderName(actor),
        videoStatus: 'ready',
        durationSecs: Math.round(input.durationSecs),
      },
      counts: (row) => videoCountsOnAdd(row, input.replaces),
      max: MAX_VIDEOS_PER_SERVICE,
      remove: (row) => removedOnVideoAdd(row, input.replaces),
    })
    if (!result.created) throw videoLimitReached()

    removeMediaFiles(result.removed)
    log.info(
      { vendorId: service.vendorId, serviceId: service.id, mediaId: result.created.id, by: actor.kind },
      'service-media:video-added'
    )
    return listManaged(service.id)
  },

  /** One photo or video. */
  async getMedia(actor: MediaActor, serviceId: string, mediaId: string) {
    const service = await resolveService(actor, serviceId, false)
    const row = await serviceMediaRepository.findMedia(service.id, mediaId)
    if (!row) throw mediaNotFound()
    return toManagedMedia([row])[0]
  },

  /** Remove one photo or video, then its file. */
  async deleteMedia(actor: MediaActor, serviceId: string, mediaId: string) {
    const service = await resolveService(actor, serviceId)
    const [deleted] = await serviceMediaRepository.deleteMedia(service.id, mediaId)
    if (!deleted) throw mediaNotFound()

    removeMediaFiles([deleted])
    log.info(
      { vendorId: service.vendorId, serviceId: service.id, mediaId, kind: deleted.kind },
      'service-media:removed'
    )
    return service
  },

  // ─── AI sample pictures (admin) ────────────────────────────────────────────

  /**
   * Two picture options for a service with no real photo, saved under the
   * service's temp prefix until the admin picks one. `subject` is the
   * admin's description; the style is always added on the server.
   */
  async generateAiPictures(sub: string, serviceId: string, subject: string) {
    if (!isAiPicturesEnabled()) throw notFound()
    const service = await resolveService({ kind: 'admin', sub }, serviceId)

    const rows = await serviceMediaRepository.listMedia(service.id)
    if (hasRealMedia(rows)) {
      throw new AppError(
        409,
        'This service already has a real photo or video, so it does not need a sample picture.',
        'AI_PICTURE_NOT_NEEDED'
      )
    }

    const allowed = aiLimit(sub)
    if (!allowed.ok) {
      throw new AppError(
        429,
        'That is the most pictures for this hour. Try again later.',
        'AI_PICTURE_LIMIT',
        { retryAfterSeconds: allowed.retryAfterSeconds }
      )
    }

    const prompt = buildAiPicturePrompt(subject)
    const pictures = await generatePictures(prompt)
    const urls = await Promise.all(
      pictures.slice(0, PICTURES_PER_REQUEST).map((picture) =>
        putObject(
          `${aiTempPrefix(service.id)}${randomUUID()}.${picture.ext}`,
          picture.bytes,
          picture.contentType
        )
      )
    )

    log.info({ serviceId: service.id, count: urls.length }, 'service-media:ai-generated')
    return { pictures: urls.map((url) => ({ url })) }
  },

  /**
   * Make the picked option the service's sample picture: copied out of the
   * temp prefix into the service's own folder, then the options removed.
   */
  async useAiPicture(sub: string, serviceId: string, input: UseAiPictureInput) {
    if (!isAiPicturesEnabled()) throw notFound()
    const service = await resolveService({ kind: 'admin', sub }, serviceId)

    const tempKey = keyFromPublicUrl(input.url)
    if (!tempKey || !isAiTempKeyFor(tempKey, service.id)) {
      throw new AppError(400, 'That is not one of this service’s pictures', 'INVALID_AI_PICTURE')
    }
    const otherKeys = (input.otherUrls ?? [])
      .map((url) => keyFromPublicUrl(url))
      .filter((key): key is string => key !== null && isAiTempKeyFor(key, service.id))

    const ext = tempKey.slice(tempKey.lastIndexOf('.') + 1)
    const finalKey = `vendors/${service.vendorId}/services/${service.id}/${randomUUID()}.${ext}`
    const url = await copyObject(tempKey, finalKey)

    const result = await serviceMediaRepository.insertMediaUnderLimit({
      serviceId: service.id,
      values: {
        kind: 'image',
        source: 'ai',
        url,
        storageKey: finalKey,
        uploadedBy: await uploaderName({ kind: 'admin', sub }),
      },
      counts: (row) => row.kind === 'image',
      max: env.r2MaxImagesPerService,
      remove: () => false,
      refuseIf: (row) => row.source === 'upload',
    })

    // The options are done with either way.
    runInBackground('service-media:ai-temp-cleanup', async () => {
      for (const key of [tempKey, ...otherKeys]) await deleteObject(key)
    })

    if (!result.created) {
      await deleteObject(finalKey)
      throw result.refusal === 'has_real_media'
        ? new AppError(
            409,
            'This service already has a real photo or video, so it does not need a sample picture.',
            'AI_PICTURE_NOT_NEEDED'
          )
        : photoLimitReached()
    }

    log.info({ serviceId: service.id, mediaId: result.created.id }, 'service-media:ai-used')
    return listManaged(service.id)
  },
}

function videoLimitReached() {
  return new AppError(
    409,
    'A service can have one video. Replace or remove the one it has.',
    'SERVICE_VIDEO_LIMIT_REACHED'
  )
}
