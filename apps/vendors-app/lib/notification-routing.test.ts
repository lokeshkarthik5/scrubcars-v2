/// <reference types="bun" />
import { expect, test } from 'bun:test';

import { tabFromQuery } from './jobs';
import { pathFromPushUrl } from './notification-routing';

test('every push path the server sends (lib/push-messages.ts) keeps its target', () => {
  expect(pathFromPushUrl('/bookings?tab=incoming#job-j1')).toBe('/bookings?tab=incoming&job=j1');
  expect(pathFromPushUrl('/bookings?tab=upcoming#job-j1')).toBe('/bookings?tab=upcoming&job=j1');
  expect(pathFromPushUrl('/bookings?tab=completed#job-j1')).toBe('/bookings?tab=completed&job=j1');
  expect(pathFromPushUrl('/bookings?tab=cancelled#job-j1')).toBe('/bookings?tab=cancelled&job=j1');
  expect(pathFromPushUrl('/guarantee#claim-c1')).toBe('/guarantee?claim=c1');
  expect(pathFromPushUrl('/requests')).toBe('/requests');
  expect(pathFromPushUrl('/requests#request-r1')).toBe('/requests?request=r1');
  expect(pathFromPushUrl('/settings/notifications')).toBe('/settings/notifications');
});

test("an enquiry's pushes (follow-up, given to you, booked for you) open that enquiry", () => {
  // apps/server/src/lib/enquiries.ts enquiryPath: /book/enquiries/<id>, the route app/(tabs)/book/enquiries/[id].
  const id = '5b6f2a7e-1c3d-4e5f-8a9b-0c1d2e3f4a5b';
  expect(pathFromPushUrl(`/book/enquiries/${id}`)).toBe(`/book/enquiries/${id}`);
  expect(pathFromPushUrl(`/book/enquiries/${id}?from=push`)).toBe(`/book/enquiries/${id}?from=push`);
  expect(pathFromPushUrl('/book/enquiries')).toBe('/book/enquiries');
  expect(pathFromPushUrl('/book/enquiries?tab=follow_up')).toBe('/book/enquiries?tab=follow_up');
});

test("the old tab names land on today's lists", () => {
  expect(tabFromQuery('incoming')).toBe('new');
  expect(tabFromQuery('upcoming')).toBe('today');
  expect(tabFromQuery('completed')).toBe('done');
  expect(tabFromQuery('cancelled')).toBe('done');
});

test('anything else opens the start, as the service worker does', () => {
  for (const url of ['https://evil.example/x', '//evil.example/x', 'bookings', '', undefined, null, 42]) {
    expect(pathFromPushUrl(url)).toBe('/');
  }
});
