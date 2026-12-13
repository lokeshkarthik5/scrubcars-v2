import { t } from '@repo/core/i18n/translate';
import { isClipTooLong, MAX_VIDEO_BYTES, VIDEO_TOO_BIG_MESSAGE, VIDEO_TOO_LONG_MESSAGE } from '@repo/core/service-media';
import { File } from 'expo-file-system';
import { Video, createVideoThumbnail, getVideoMetaData } from 'react-native-compressor';

import { prepareForUpload } from './photo-prepare';

/** Deletes a file this prepare step made. A missing file is left for the phone's cache. */
export function discardMadeFile(uri: string | null | undefined) {
  if (!uri) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // The phone clears its cache in the end.
  }
}

/**
 * The MP4 and JPEG poster a service video is stored as. The phone re-encodes
 * first (H.264, no location), then the upload is an ordinary presigned PUT.
 * A minute at 720p stays under the 40 MB cap.
 */
export interface PreparedServiceVideo {
  videoUri: string;
  videoBytes: number;
  posterBytes: Uint8Array;
  posterUri: string;
  durationSecs: number;
}

export async function prepareServiceVideo(uri: string, durationMs: number | null): Promise<PreparedServiceVideo> {
  let durationSecs = typeof durationMs === 'number' && durationMs > 0 ? durationMs / 1000 : null;
  if (durationSecs === null) {
    const meta = await getVideoMetaData(uri);
    durationSecs = meta.duration > 0 ? meta.duration : null;
  }
  if (durationSecs === null) throw new Error(t('That file is not a video.'));
  if (isClipTooLong(durationSecs)) throw new Error(t(VIDEO_TOO_LONG_MESSAGE));

  const videoUri = await Video.compress(uri, {
    compressionMethod: 'auto',
    maxSize: 1280,
    minimumFileSizeForCompress: 0,
    preserveMetadata: false,
  });
  let thumbUri: string | null = null;
  let posterUri: string | null = null;
  try {
    const videoBytes = new File(videoUri).size;
    if (!videoBytes || videoBytes > MAX_VIDEO_BYTES) throw new Error(t(VIDEO_TOO_BIG_MESSAGE));

    const thumb = await createVideoThumbnail(videoUri, { quality: 0.8 });
    thumbUri = thumb.path.startsWith('file:') ? thumb.path : `file://${thumb.path}`;
    const poster = await prepareForUpload(thumbUri);
    posterUri = poster.uri;
    if (poster.bytes.byteLength > 2 * 1024 * 1024) {
      throw new Error(t('The video did not finish uploading. Try again.'));
    }
    if (thumbUri !== posterUri) discardMadeFile(thumbUri);
    return { videoUri, videoBytes, posterBytes: poster.bytes, posterUri, durationSecs };
  } catch (err) {
    // The caller never receives these, so a failed thumbnail or poster must not leave them behind.
    if (videoUri !== uri) discardMadeFile(videoUri);
    discardMadeFile(thumbUri);
    if (posterUri !== thumbUri) discardMadeFile(posterUri);
    throw err;
  }
}
