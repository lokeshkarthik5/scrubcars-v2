import { apiClient } from '@repo/core/api/client';
import type { MediaConfig, VideoUploadUrls } from '@repo/core/api/service-media';
import type { ServiceMedia } from '@repo/core/types';
import { t } from '@repo/core/i18n/translate';
import { File, UploadType } from 'expo-file-system';

/**
 * The garage's side of packages/core/src/api/service-media.ts, whose module imports
 * image-upload and so can't come to the phone. The same requests. A photo's bytes are
 * what photo-prepare.ts made. A video is an MP4 and a JPEG poster video-prepare.ts
 * made, both PUT straight to R2, then registered. The row comes back ready.
 * A package is a services row, so it shares these routes.
 */

export const getMediaConfig = () => apiClient<MediaConfig>('/vendors/me/media-config');

/** `bytes` is the JPEG photo-prepare.ts returned. Answers the service's whole media list. */
export async function uploadServicePhoto(serviceId: string, bytes: Uint8Array): Promise<ServiceMedia[]> {
  const { uploadUrl, publicUrl } = await apiClient<{ uploadUrl: string; publicUrl: string }>(
    `/vendors/me/services/${serviceId}/images/upload-url`,
    { method: 'POST', body: JSON.stringify({ contentType: 'image/jpeg' }) }
  );
  const put = await fetch(uploadUrl, {
    method: 'PUT',
    body: bytes as unknown as BodyInit,
    headers: { 'Content-Type': 'image/jpeg' },
  });
  if (!put.ok) throw new Error(t('Upload failed. Please try again.'));
  // The answer is the whole service (or package); the block needs its media.
  const service = await apiClient<{ media?: ServiceMedia[] }>(`/vendors/me/services/${serviceId}/images`, {
    method: 'POST',
    body: JSON.stringify({ url: publicUrl, consent: true }),
  });
  return service.media ?? [];
}

export const getServiceMedia = (serviceId: string, mediaId: string) =>
  apiClient<ServiceMedia>(`/vendors/me/services/${serviceId}/media/${mediaId}`);

/**
 * PUT the prepared poster and MP4, then register the video. The poster goes
 * first, while its link is fresh; progress is the MP4's upload, a fraction
 * from 0 to 1.
 */
export async function uploadServiceVideo(
  serviceId: string,
  video: { uri: string; size: number },
  poster: Uint8Array,
  input: { durationSecs: number; replaces?: string },
  onProgress: (fraction: number) => void
): Promise<ServiceMedia[]> {
  const urls = await apiClient<VideoUploadUrls>(`/vendors/me/services/${serviceId}/videos/upload-url`, {
    method: 'POST',
    body: JSON.stringify({
      videoSizeBytes: video.size,
      posterSizeBytes: poster.byteLength,
      consent: true,
    }),
  });
  const posterPut = await fetch(urls.poster.uploadUrl, {
    method: 'PUT',
    body: poster as unknown as BodyInit,
    headers: { 'Content-Type': 'image/jpeg' },
  });
  if (!posterPut.ok) throw new Error(t('The video did not finish uploading. Try again.'));

  const file = new File(video.uri);
  let res;
  try {
    res = await file.upload(urls.video.uploadUrl, {
      httpMethod: 'PUT',
      uploadType: UploadType.BINARY_CONTENT,
      mimeType: 'video/mp4',
      headers: { 'Content-Type': 'video/mp4' },
      sessionType: 'foreground',
      onProgress: ({ bytesSent, totalBytes }) => onProgress(totalBytes > 0 ? bytesSent / totalBytes : 0),
    });
  } catch {
    throw new Error(t('The video did not finish uploading. Try again.'));
  }
  if (res.status < 200 || res.status >= 300) throw new Error(t('The video did not finish uploading. Try again.'));

  return apiClient<ServiceMedia[]>(`/vendors/me/services/${serviceId}/videos`, {
    method: 'POST',
    body: JSON.stringify({
      url: urls.video.publicUrl,
      posterUrl: urls.poster.publicUrl,
      durationSecs: input.durationSecs,
      consent: true,
      ...(input.replaces ? { replaces: input.replaces } : {}),
    }),
  });
}

export async function removeServiceMedia(serviceId: string, mediaId: string): Promise<ServiceMedia[]> {
  const service = await apiClient<{ media?: ServiceMedia[] }>(
    `/vendors/me/services/${serviceId}/images/${mediaId}`,
    { method: 'DELETE' }
  );
  return service.media ?? [];
}
