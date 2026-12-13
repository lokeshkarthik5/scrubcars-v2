import { apiClient } from '@repo/core/api/client'
import { stripImageMetadata } from '@repo/core/image-upload'
import type { ServiceMedia } from '@repo/core/types'

/**
 * A service's photos and video, from the garage's website and from admin.
 *
 * Photos: strip location metadata (image-upload.ts) → presign → PUT straight
 * to R2 → register the URL with the privacy tick. Video: the same, for an
 * H.264 MP4 and a JPEG poster the browser already made (prepareServiceVideo).
 * The row is ready when the register call returns. The phone app has its own
 * copy of these requests (apps/vendors-app/lib/service-media-api.ts).
 *
 * The garage's app and admin reach the same rules through different routes
 * (and admin answers with the media list, the garage with the whole service
 * for photos). Video register answers with the media list on both.
 */

export interface MediaConfig {
  /** False until photo storage is set up: the video slot is hidden. */
  video: boolean
  maxPhotos: number
  maxVideoSecs: number
}

export interface VideoUploadUrls {
  video: { uploadUrl: string; publicUrl: string }
  poster: { uploadUrl: string; publicUrl: string }
}

export interface MediaApi {
  config(): Promise<MediaConfig>
  /** Upload and register one photo, with the privacy tick. */
  uploadPhoto(serviceId: string, file: File): Promise<ServiceMedia[]>
  /**
   * Upload an MP4 and its poster, then register the video as ready.
   * Progress is the MP4's upload, a fraction from 0 to 1.
   */
  uploadVideo(
    serviceId: string,
    input: { video: Blob; poster: Blob; durationSecs: number; replaces?: string },
    onProgress: (fraction: number) => void
  ): Promise<ServiceMedia[]>
  /** Remove a photo or the video. */
  remove(serviceId: string, mediaId: string): Promise<ServiceMedia[]>
}

type PhotoType = 'image/jpeg' | 'image/png' | 'image/webp'

async function putToR2(uploadUrl: string, file: Blob, contentType: string) {
  const put = await fetch(uploadUrl, {
    method: 'PUT',
    body: file,
    headers: { 'Content-Type': contentType },
  })
  if (!put.ok) throw new Error('Upload failed. Please try again.')
}

function putWithProgress(uploadUrl: string, file: Blob, contentType: string, onProgress: (fraction: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', uploadUrl)
    xhr.setRequestHeader('Content-Type', contentType)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total)
    }
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error('The video did not finish uploading. Try again.'))
    xhr.onerror = () => reject(new Error('The video did not finish uploading. Try again.'))
    xhr.send(file)
  })
}

async function uploadVideo(
  base: 'garage' | 'admin',
  serviceId: string,
  input: { video: Blob; poster: Blob; durationSecs: number; replaces?: string },
  onProgress: (fraction: number) => void
): Promise<ServiceMedia[]> {
  const root = base === 'garage' ? `/vendors/me/services/${serviceId}` : `/admin/services/${serviceId}`
  const urls = await apiClient<VideoUploadUrls>(`${root}/videos/upload-url`, {
    method: 'POST',
    body: JSON.stringify({
      videoSizeBytes: input.video.size,
      posterSizeBytes: input.poster.size,
      consent: true,
    }),
  })
  // The poster is small. It goes first so its link is used while it is fresh;
  // the MP4, which can take the rest of the link's life, follows.
  await putToR2(urls.poster.uploadUrl, input.poster, 'image/jpeg')
  await putWithProgress(urls.video.uploadUrl, input.video, 'video/mp4', onProgress)
  return apiClient<ServiceMedia[]>(`${root}/videos`, {
    method: 'POST',
    body: JSON.stringify({
      url: urls.video.publicUrl,
      posterUrl: urls.poster.publicUrl,
      durationSecs: input.durationSecs,
      consent: true,
      ...(input.replaces ? { replaces: input.replaces } : {}),
    }),
  })
}

/** The garage's own app: routes under /vendors/me, scoped by resolveTenant. */
export const garageMediaApi: MediaApi = {
  config: () => apiClient<MediaConfig>('/vendors/me/media-config'),

  async uploadPhoto(serviceId, file) {
    const clean = await stripImageMetadata(file)
    const { uploadUrl, publicUrl } = await apiClient<{ uploadUrl: string; publicUrl: string }>(
      `/vendors/me/services/${serviceId}/images/upload-url`,
      { method: 'POST', body: JSON.stringify({ contentType: clean.type as PhotoType }) }
    )
    await putToR2(uploadUrl, clean, clean.type)
    // The answer is the whole service (or package); the block needs its media.
    const service = await apiClient<{ media?: ServiceMedia[] }>(
      `/vendors/me/services/${serviceId}/images`,
      { method: 'POST', body: JSON.stringify({ url: publicUrl, consent: true }) }
    )
    return service.media ?? []
  },

  uploadVideo: (serviceId, input, onProgress) => uploadVideo('garage', serviceId, input, onProgress),

  async remove(serviceId, mediaId) {
    const service = await apiClient<{ media?: ServiceMedia[] }>(
      `/vendors/me/services/${serviceId}/images/${mediaId}`,
      { method: 'DELETE' }
    )
    return service.media ?? []
  },
}

/** Admin: routes under /admin, keyed by service alone. */
export const adminMediaApi: MediaApi = {
  config: () => apiClient<MediaConfig>('/admin/media-config'),

  async uploadPhoto(serviceId, file) {
    const clean = await stripImageMetadata(file)
    const { uploadUrl, publicUrl } = await apiClient<{ uploadUrl: string; publicUrl: string }>(
      `/admin/services/${serviceId}/images/upload-url`,
      { method: 'POST', body: JSON.stringify({ contentType: clean.type as PhotoType }) }
    )
    await putToR2(uploadUrl, clean, clean.type)
    return apiClient<ServiceMedia[]>(`/admin/services/${serviceId}/images`, {
      method: 'POST',
      body: JSON.stringify({ url: publicUrl, consent: true }),
    })
  },

  uploadVideo: (serviceId, input, onProgress) => uploadVideo('admin', serviceId, input, onProgress),

  remove: (serviceId, mediaId) =>
    apiClient<ServiceMedia[]>(`/admin/services/${serviceId}/images/${mediaId}`, {
      method: 'DELETE',
    }),
}

// ─── AI sample pictures (admin) ──────────────────────────────────────────────

/**
 * GET /admin/ai/config, shared with "Write with AI" (`getAdminAiConfig` in
 * ./admin). `pictures` is false until OpenAI is set up.
 */
export const getAiConfig = () => apiClient<{ describe: boolean; pictures: boolean }>('/admin/ai/config')

/** Two options for one description; the server adds the style. */
export const generateAiPictures = (serviceId: string, prompt: string) =>
  apiClient<{ pictures: Array<{ url: string }> }>(`/admin/services/${serviceId}/ai-pictures`, {
    method: 'POST',
    body: JSON.stringify({ prompt }),
  })

/** Make the chosen option the service's sample picture; the rest are removed. */
export const chooseAiPicture = (serviceId: string, url: string, otherUrls: string[]) =>
  apiClient<ServiceMedia[]>(`/admin/services/${serviceId}/ai-pictures/use`, {
    method: 'POST',
    body: JSON.stringify({ url, otherUrls }),
  })
