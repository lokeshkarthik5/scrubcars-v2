import { describe, expect, test } from 'bun:test';

import { jobsPathFor } from './jobs-link';

describe('jobsPathFor (P-02: Bookings on the one Jobs screen)', () => {
  test('book off: every address as it was', () => {
    expect(jobsPathFor('/bookings?tab=new&job=b1', false)).toBe('/bookings?tab=new&job=b1');
    expect(jobsPathFor('/bookings', false)).toBe('/bookings');
  });
  test('a new booking, or one named, opens Detlio with it lit', () => {
    expect(jobsPathFor('/bookings?tab=new&job=b1', true)).toBe('/book/jobs?filter=detlio&job=b1');
    expect(jobsPathFor('/bookings?tab=incoming&job=b 2', true)).toBe('/book/jobs?filter=detlio&job=b%202');
    expect(jobsPathFor('/bookings?tab=new', true)).toBe('/book/jobs?filter=detlio');
  });
  test('Done and the calendar open Month', () => {
    expect(jobsPathFor('/bookings?tab=done', true)).toBe('/book/jobs?view=done');
    expect(jobsPathFor('/bookings?tab=calendar', true)).toBe('/book/jobs?view=month');
  });
  test('Bookings itself, and other pages', () => {
    expect(jobsPathFor('/bookings', true)).toBe('/book/jobs?filter=detlio');
    expect(jobsPathFor('/bookings/b1', true)).toBe('/bookings/b1');
    expect(jobsPathFor('/settings', true)).toBe('/settings');
  });
});
