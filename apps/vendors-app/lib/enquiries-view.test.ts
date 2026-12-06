/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';

import { bookTimes, contactPhone, editPatch, enquiriesOnNow, enquiriesSwitch, firstName, moreChoices, remapColumns, rowsToAdd, tabFromParam, vendorEnquiriesSwitch } from './enquiries-view';

describe('the Enquiries switch from /app-config', () => {
  test('on only when the server says enquiries and Garage Book are both on', () => {
    expect(enquiriesSwitch({ garageBook: true, enquiries: true, updateRequired: false })).toBe(true);
  });

  test('off for anything else: an older API, the book off, odd answers', () => {
    for (const answer of [
      { garageBook: true },
      { garageBook: true, enquiries: false },
      { garageBook: false, enquiries: true },
      { garageBook: true, enquiries: 'true' },
      { enquiries: 1, garageBook: 1 },
      {},
      null,
      undefined,
      'on',
    ]) {
      expect(enquiriesSwitch(answer)).toBe(false);
    }
  });
});

describe("the garage's pilot switch (0089)", () => {
  test('GET /vendors/me: on only when enquiries.enabled is true', () => {
    expect(vendorEnquiriesSwitch({ id: 'v1', enquiries: { enabled: true } })).toBe(true);
    for (const answer of [{ enquiries: { enabled: false } }, { enquiries: {} }, { enquiries: true }, { enquiries: { enabled: 'true' } }, {}, null, undefined]) {
      expect(vendorEnquiriesSwitch(answer)).toBe(false);
    }
  });

  test('on only when the server and the garage both say so', () => {
    expect(enquiriesOnNow({ value: true, failed: false }, { value: true, failed: false })).toEqual({ on: true, known: true });
    expect(enquiriesOnNow({ value: true, failed: false }, { value: false, failed: false })).toEqual({ on: false, known: true });
    // The server's off settles it, whatever the garage's says.
    expect(enquiriesOnNow({ value: false, failed: false }, { value: true, failed: false })).toEqual({ on: false, known: true });
  });

  test('waits while either is unknown, and gives up when one failed with nothing remembered', () => {
    expect(enquiriesOnNow({ failed: false }, { failed: false })).toEqual({ on: false, known: false });
    expect(enquiriesOnNow({ failed: true }, { failed: false })).toEqual({ on: false, known: true });
    expect(enquiriesOnNow({ value: true, failed: false }, { failed: false })).toEqual({ on: false, known: false });
    expect(enquiriesOnNow({ value: true, failed: false }, { failed: true })).toEqual({ on: false, known: true });
  });
});

test("the inbox's tab comes from the route, New when there is none or it is not one", () => {
  expect(tabFromParam(undefined)).toBe('new');
  expect(tabFromParam('all')).toBe('all');
  expect(tabFromParam('follow_up')).toBe('follow_up');
  expect(tabFromParam(['booked', 'all'])).toBe('booked');
  expect(tabFromParam('lost')).toBe('new');
  expect(tabFromParam('')).toBe('new');
});

describe('the More sheet', () => {
  test('an open one can be marked booked or lost, not opened again', () => {
    for (const status of ['new', 'replied', 'follow_up'] as const) {
      expect(moreChoices(status, false)).toEqual({ markBooked: true, markLost: true, openAgain: false });
    }
  });

  test('marked booked by hand can still be marked lost or opened again', () => {
    expect(moreChoices('booked', false)).toEqual({ markBooked: false, markLost: true, openAgain: true });
  });

  test('a lost one can only be opened again', () => {
    expect(moreChoices('lost', false)).toEqual({ markBooked: false, markLost: false, openAgain: true });
  });

  test('with a job made from it, no status change is offered (the server says ENQUIRY_HAS_JOB)', () => {
    for (const status of ['new', 'replied', 'follow_up', 'booked', 'lost'] as const) {
      expect(moreChoices(status, true)).toEqual({ markBooked: false, markLost: false, openAgain: false });
    }
  });
});

describe('Edit details', () => {
  const enquiry = { name: 'Rajan', phone: '9841022334', car: 'Innova', service: null, wanted: 'Sat', note: 'Asked about pickup' };

  test('sends only what changed, trimmed', () => {
    expect(editPatch(enquiry, { name: ' Rajan ', phone: '+91 98410 22334', car: 'Innova Crysta ', service: '', wanted: 'Sat', note: 'Asked about pickup' })).toEqual({
      car: 'Innova Crysta',
    });
  });

  test('an emptied field is sent empty, which clears it', () => {
    expect(editPatch(enquiry, { name: '', phone: '', car: 'Innova', service: 'Polish', wanted: ' ', note: 'Asked about pickup' })).toEqual({
      name: '',
      phone: '',
      service: 'Polish',
      wanted: '',
    });
  });

  test('nothing changed is an empty patch', () => {
    expect(editPatch(enquiry, { name: 'Rajan', phone: '98410 22334', car: 'Innova', service: '', wanted: 'Sat', note: 'Asked about pickup' })).toEqual({});
  });
});

test("Book it's times: free and taken together, in time order", () => {
  expect(bookTimes(undefined)).toEqual([]);
  expect(
    bookTimes({ slots: ['2026-12-13T04:30:00.000Z', '2026-12-13T03:30:00.000Z'], taken: ['2026-12-13T04:00:00.000Z'] })
  ).toEqual([
    { at: '2026-12-13T03:30:00.000Z', free: true },
    { at: '2026-12-13T04:00:00.000Z', free: false },
    { at: '2026-12-13T04:30:00.000Z', free: true },
  ]);
});

describe('Bring in a list', () => {
  const headers = [
    { header: 'Customer', field: 'name' as const },
    { header: 'Mobile', field: 'phone' as const },
    { header: 'Remarks', field: null },
  ];

  test('a field chosen for one column is taken off any other', () => {
    expect(remapColumns(headers, 2, 'name')).toEqual([null, 'phone', 'name']);
  });

  test('leaving a column out leaves the others alone', () => {
    expect(remapColumns(headers, 1, null)).toEqual(['name', null, null]);
  });

  test('adds the rows not already in that have a name or a phone, without the reading notes', () => {
    const row = { name: null, phone: null, car: null, service: null, note: null, askedOn: null, followUp: null, unsure: [], problem: null, duplicate: null };
    const read = {
      headers,
      counts: { rows: 4, ready: 2, duplicates: 1, noPhone: 1, unsure: 0 },
      rows: [
        { ...row, name: 'Rajan', phone: '9841022334', unsure: ['car'] },
        { ...row, name: 'Kavya' },
        { ...row, phone: '9840011223', duplicate: 'enquiry' as const },
        { ...row, problem: 'No name or phone' },
      ],
    };
    expect(rowsToAdd(read)).toEqual([
      { name: 'Rajan', phone: '9841022334', car: null, service: null, note: null, askedOn: null, followUp: null },
      { name: 'Kavya', phone: null, car: null, service: null, note: null, askedOn: null, followUp: null },
    ]);
    expect(rowsToAdd(null)).toEqual([]);
  });
});

describe('Pick from my contacts', () => {
  test('an Indian mobile first, as ten digits', () => {
    expect(contactPhone([{ number: '044 2434 5678' }, { number: '+91 98410-22334' }])).toBe('9841022334');
    expect(contactPhone([{ digits: '+919841022334' }])).toBe('9841022334');
  });

  test('else the first number as its digits, else nothing', () => {
    expect(contactPhone([{ number: '044 2434 5678' }])).toBe('4424345678');
    expect(contactPhone([{ number: '' }, {}])).toBe('');
    expect(contactPhone(undefined)).toBe('');
  });
});

test('a first name from a full one', () => {
  expect(firstName('  Ravi  Kumar ')).toBe('Ravi');
  expect(firstName('')).toBeNull();
  expect(firstName(null)).toBeNull();
});
