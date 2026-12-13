/// <reference types="bun" />
import { expect, test } from 'bun:test';

import type { ServiceMedia } from '@repo/core/types';

import {
  checkPhotoPick,
  checkVideoPick,
  emptyPhotoSlots,
  encodedVideoTooBig,
  mediaSlots,
  NOT_A_PHOTO,
  NOT_A_VIDEO,
  percent,
  PHOTO_TOO_BIG,
  processingIdOf,
  replacingVideo,
  settledList,
  startedList,
  VIDEO_TOO_BIG,
} from './service-media-rules';

const MB = 1024 * 1024;

const photo = (id: string, source: ServiceMedia['source'] = 'upload'): ServiceMedia => ({
  id,
  kind: 'image',
  url: `https://img/${id}.jpg`,
  posterUrl: null,
  durationSecs: null,
  source,
});
const video = (id: string, videoStatus: ServiceMedia['videoStatus']): ServiceMedia => ({
  id,
  kind: 'video',
  url: `https://v/${id}.m3u8`,
  posterUrl: videoStatus === 'ready' ? `https://v/${id}.png` : null,
  durationSecs: videoStatus === 'ready' ? 30 : null,
  source: 'upload',
  videoStatus,
});

test('a photo must be JPEG, PNG or WebP (a phone HEIC is converted, so it passes) and at most 5 MB', () => {
  expect(checkPhotoPick({ uri: 'file:///a.jpg', mimeType: 'image/jpeg', fileSize: 1 * MB })).toBeNull();
  expect(checkPhotoPick({ uri: 'file:///a.png', mimeType: 'image/png' })).toBeNull();
  expect(checkPhotoPick({ uri: 'file:///a.webp', mimeType: 'image/webp' })).toBeNull();
  expect(checkPhotoPick({ uri: 'file:///a.heic', mimeType: 'image/heic' })).toBeNull();
  expect(checkPhotoPick({ uri: 'file:///a.gif', mimeType: 'image/gif' })).toBe(NOT_A_PHOTO);
  expect(checkPhotoPick({ uri: 'file:///a.pdf', mimeType: 'application/pdf' })).toBe(NOT_A_PHOTO);
  expect(checkPhotoPick({ uri: 'file:///a.jpg', mimeType: 'image/jpeg', fileSize: 5 * MB })).toBeNull();
  expect(checkPhotoPick({ uri: 'file:///a.jpg', mimeType: 'image/jpeg', fileSize: 100 * MB + 1 })).toBe(PHOTO_TOO_BIG);
  // A normal phone photo is over 5 MB as taken and is shrunk before it is sent.
  expect(checkPhotoPick({ uri: 'file:///a.jpg', mimeType: 'image/jpeg', fileSize: 12 * MB })).toBeNull();
});

test('the web wording of both photo refusals', () => {
  expect(NOT_A_PHOTO).toBe('Use a JPEG, PNG or WebP photo.');
  expect(PHOTO_TOO_BIG).toBe('That photo is over 5 MB. Pick a smaller one.');
});

test('with no mime type the extension decides; with neither the phone is trusted to prepare it', () => {
  expect(checkPhotoPick({ uri: 'file:///x/photo.JPG?cache=1' })).toBeNull();
  expect(checkPhotoPick({ uri: 'file:///x/photo.bmp' })).toBe(NOT_A_PHOTO);
  expect(checkPhotoPick({ uri: 'content://media/42' })).toBeNull();
});

test('a video is at most 60 seconds (60.4 counts as 60); the original size is not the cap', () => {
  expect(checkVideoPick({ type: 'video', fileSize: 400 * MB, duration: 45_000 })).toEqual({
    ok: true,
    sizeBytes: 0,
    durationSecs: 45,
  });
  expect(checkVideoPick({ type: 'video', duration: 60_400 }).ok).toBe(true);
  expect(checkVideoPick({ type: 'video', duration: 61_000 })).toEqual({
    ok: false,
    message: 'Longer than 60 seconds — trim it on the phone and upload again',
    durationSecs: 61,
  });
});

test('the MP4 the phone made is at most 40 MB', () => {
  expect(encodedVideoTooBig(20 * MB)).toBeNull();
  expect(encodedVideoTooBig(40 * MB)).toBeNull();
  expect(encodedVideoTooBig(40 * MB + 1)).toBe(VIDEO_TOO_BIG);
  expect(VIDEO_TOO_BIG).toBe('That video is over 40 MB. Save a smaller MP4 and upload it again.');
});

test('a file that is not a video is refused; an unknown length is left until the file is read', () => {
  expect(checkVideoPick({ type: 'image' })).toEqual({ ok: false, message: NOT_A_VIDEO, durationSecs: null });
  expect(checkVideoPick({ mimeType: 'video/mp4', duration: null })).toEqual({
    ok: true,
    sizeBytes: 0,
    durationSecs: null,
  });
  expect(checkVideoPick({ mimeType: 'application/zip' }).ok).toBe(false);
});

test('the video slot shows the unfinished video, else the ready one; a ready one stays while its replacement is on its way', () => {
  const live = video('v1', 'ready');
  const next = video('v2', 'processing');
  expect(mediaSlots([photo('p1'), live]).currentVideo).toBe(live);
  const both = mediaSlots([next, live, photo('p1')]);
  expect(both.currentVideo).toBe(next);
  expect(both.liveVideo).toBe(live);
  expect(both.pendingVideo).toBe(next);
  expect(both.photos).toHaveLength(1);
  expect(mediaSlots([photo('p1')]).currentVideo).toBeNull();
});

test('the poll watches a processing video, but not while this phone is still uploading it', () => {
  expect(processingIdOf(video('v2', 'processing'), false)).toBe('v2');
  expect(processingIdOf(video('v2', 'processing'), true)).toBeNull();
  expect(processingIdOf(video('v1', 'ready'), false)).toBeNull();
  expect(processingIdOf(video('v3', 'error'), false)).toBeNull();
  expect(processingIdOf(null, false)).toBeNull();
});

test('a video that turns ready replaces the earlier one and any AI samples, and keeps the garage photos', () => {
  const list = [video('v2', 'processing'), video('v1', 'ready'), photo('p1'), photo('s1', 'ai')];
  const settled = settledList(list, video('v2', 'ready'));
  expect(settled.map((m) => m.id)).toEqual(['v2', 'p1']);
});

test('a video that fails changes nothing else: the earlier video stays', () => {
  const list = [video('v2', 'processing'), video('v1', 'ready'), photo('s1', 'ai')];
  const failed = { ...video('v2', 'error'), videoError: 'Could not process' };
  const settled = settledList(list, failed);
  expect(settled.map((m) => m.id)).toEqual(['v2', 'v1', 's1']);
  expect(settled[0].videoStatus).toBe('error');
});

test('a replacement replaces a failed or unfinished video first, else the ready one', () => {
  const live = video('v1', 'ready');
  expect(replacingVideo([photo('p1'), live])?.id).toBe('v1');
  expect(replacingVideo([video('v2', 'error'), live])?.id).toBe('v2');
  expect(replacingVideo([photo('p1')])).toBeUndefined();
});

test('starting a video: only a replaced video that was not ready leaves the list', () => {
  const live = video('v1', 'ready');
  const stuck = video('v2', 'error');
  const row = video('v3', 'processing');
  expect(startedList([photo('p1'), live], row, live).map((m) => m.id)).toEqual(['v3', 'p1', 'v1']);
  expect(startedList([photo('p1'), stuck], row, stuck).map((m) => m.id)).toEqual(['v3', 'p1']);
  expect(startedList([photo('p1')], row, undefined).map((m) => m.id)).toEqual(['v3', 'p1']);
});

test('empty photo slots and progress percentages', () => {
  expect(emptyPhotoSlots(3, 1)).toBe(2);
  expect(emptyPhotoSlots(3, 5)).toBe(0);
  expect(percent(0.456)).toBe(46);
  expect(percent(2)).toBe(100);
  expect(percent(-1)).toBe(0);
});
