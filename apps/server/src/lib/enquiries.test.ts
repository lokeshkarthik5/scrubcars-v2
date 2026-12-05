import { describe, expect, test } from 'bun:test'
import {
  bookedLine,
  bookedPushBody,
  dueToday,
  endOfTodayIst,
  ENQUIRY_SOURCES,
  followUpRefusal,
  givenToLine,
  isOpen,
  jobCancelledLine,
  lostLine,
  MANUAL_SOURCES,
  payLinkLine,
  payLinkMessage,
  searchTerms,
  sourceGroup,
  sourcesIn,
  statusAfterAction,
  tabStatuses,
} from './enquiries.js'
import {
  cleanEnquiryRow,
  enquiryRowsFromTable,
  markDuplicates,
  parseFollowUpDate,
} from './enquiries-import.js'

const IST = (local: string) => new Date(`${local}+05:30`)
const NOW = IST('2026-12-06T11:00:00')
const TODAY = '2026-12-06'

describe('sources', () => {
  test('a garage types in calls, walk-ins, WhatsApp chats, referrals, other and shared ones', () => {
    expect([...MANUAL_SOURCES]).toEqual([
      'call',
      'walk_in',
      'whatsapp',
      'referral',
      'other',
      'shared',
    ])
    for (const source of MANUAL_SOURCES)
      expect(ENQUIRY_SOURCES).toContain(source)
    // Instagram and Excel lists never come in by hand.
    expect(MANUAL_SOURCES as readonly string[]).not.toContain('import')
    expect(MANUAL_SOURCES as readonly string[]).not.toContain('instagram_dm')
  })

  test('Instagram is DMs and comments together; the rest are one source each', () => {
    expect(sourceGroup('instagram_dm')).toBe('instagram')
    expect(sourceGroup('instagram_comment')).toBe('instagram')
    expect(sourceGroup('shared')).toBe('shared')
    expect(sourcesIn('instagram')).toEqual([
      'instagram_dm',
      'instagram_comment',
    ])
    expect(sourcesIn('whatsapp')).toEqual(['whatsapp'])
  })
})

describe('tabs and statuses', () => {
  test('Follow up holds replied and follow-up ones; All holds every one', () => {
    expect(tabStatuses('new')).toEqual(['new'])
    expect(tabStatuses('follow_up')).toEqual(['replied', 'follow_up'])
    expect(tabStatuses('booked')).toEqual(['booked'])
    expect(tabStatuses('all')).toBeNull()
  })

  test('open means neither booked nor lost', () => {
    expect(isOpen('new')).toBe(true)
    expect(isOpen('follow_up')).toBe(true)
    expect(isOpen('booked')).toBe(false)
    expect(isOpen('lost')).toBe(false)
  })

  test('acting on a new one moves it on; a booked or lost one stays put', () => {
    expect(statusAfterAction('new', 'note')).toBe('follow_up')
    expect(statusAfterAction('new', 'follow_up')).toBe('follow_up')
    expect(statusAfterAction('replied', 'follow_up')).toBe('follow_up')
    expect(statusAfterAction('new', 'pay_link')).toBe('replied')
    expect(statusAfterAction('follow_up', 'pay_link')).toBe('follow_up')
    expect(statusAfterAction('booked', 'follow_up')).toBe('booked')
    expect(statusAfterAction('lost', 'note')).toBe('lost')
  })
})

describe('follow-ups', () => {
  test('from an hour ago to a year ahead', () => {
    expect(followUpRefusal(IST('2026-12-06T10:30:00'), NOW)).toBeNull()
    expect(followUpRefusal(IST('2026-12-06T09:00:00'), NOW)).toBe(
      'Pick a time from now on.'
    )
    expect(followUpRefusal(IST('2027-12-08T10:00:00'), NOW)).toBe(
      'Pick a time within the next year.'
    )
  })

  test('due today means by the end of the IST day, overdue ones included', () => {
    expect(dueToday(IST('2026-12-06T23:30:00'), NOW)).toBe(true)
    expect(dueToday(IST('2026-12-01T10:00:00'), NOW)).toBe(true)
    expect(dueToday(IST('2026-12-07T00:00:00'), NOW)).toBe(false)
    expect(dueToday(null, NOW)).toBe(false)
    expect(endOfTodayIst(NOW).toISOString()).toBe(
      IST('2026-12-07T00:00:00').toISOString()
    )
  })
})

describe('the thread’s lines and the pay link’s message', () => {
  test('system lines name the seat by first name only', () => {
    expect(bookedLine(IST('2026-12-12T09:00:00'), 'Ravi Kumar')).toBe(
      'Booked Sat 12 Dec, 9 AM by Ravi'
    )
    expect(bookedLine(IST('2026-12-12T09:00:00'), null)).toBe(
      'Booked Sat 12 Dec, 9 AM'
    )
    expect(lostLine('price', 'Ravi Kumar')).toBe(
      'Marked lost: price too high · Ravi'
    )
    expect(givenToLine('Suresh M', 'Ravi')).toBe('Given to Suresh by Ravi')
    expect(givenToLine(null, 'Ravi')).toBe('Nobody follows up now · Ravi')
    expect(jobCancelledLine(IST('2026-12-12T09:00:00'))).toBe(
      'The booking for Sat 12 Dec, 9 AM was cancelled'
    )
    expect(
      payLinkLine(IST('2026-12-12T09:00:00'), ['Ceramic coating'], '2026-12-12')
    ).toBe('Pay link sent for Sat 12 Dec, 9 AM · Ceramic coating')
    expect(payLinkLine(null, [], '2026-12-12')).toBe(
      'Pay link sent for Sat 12 Dec'
    )
  })

  test('the WhatsApp says hello by first name, what, where, when and the link', () => {
    expect(
      payLinkMessage({
        name: 'Karthik R',
        services: ['Ceramic coating'],
        garage: 'Sample Car Care ',
        at: IST('2026-12-12T09:00:00'),
        url: 'https://detlio.com/book/x?service=a',
      })
    ).toBe(
      'Hi Karthik, book Ceramic coating at Sample Car Care for Sat 12 Dec, 9 AM here: https://detlio.com/book/x?service=a'
    )
    expect(
      payLinkMessage({
        name: null,
        services: [],
        garage: 'G',
        at: null,
        url: 'u',
      })
    ).toBe('Hi, book your car at G here: u')
  })

  test('the booked push says the time only', () => {
    expect(bookedPushBody(IST('2026-12-06T16:00:00'), NOW)).toBe(
      'Booked from an enquiry: today, 4 PM'
    )
    expect(bookedPushBody(IST('2026-12-12T09:00:00'), NOW)).toBe(
      'Booked from an enquiry: Sat 12 Dec, 9 AM'
    )
  })
})

describe('bringing in a list', () => {
  test('headers are matched by meaning: a follow-up date before a date, a contact name before a phone', () => {
    const read = enquiryRowsFromTable(
      [
        ['Leads Nov', '', ''],
        [
          'Contact name',
          'Mobile',
          'Vehicle',
          'Enquiry for',
          'Remarks',
          'Date',
          'Follow-up date',
        ],
        [
          'Karthik',
          '+91 98400 11223',
          'Creta',
          'Ceramic',
          'Wants Sat',
          '02/12/2026',
          '10 Dec',
        ],
      ],
      TODAY
    )!
    expect(read.fields).toEqual([
      'name',
      'phone',
      'car',
      'service',
      'note',
      'askedOn',
      'followUp',
    ])
    expect(read.rows[0]).toMatchObject({
      name: 'Karthik',
      phone: '9840011223',
      car: 'Creta',
      service: 'Ceramic',
      note: 'Wants Sat',
      askedOn: '2026-12-02',
      followUp: '2026-12-10',
      unsure: [],
      problem: null,
    })
  })

  test('the owner’s own choice of columns wins', () => {
    const read = enquiryRowsFromTable(
      [
        ['Who', 'Number'],
        ['Anu', '9840099887'],
      ],
      TODAY,
      ['name', 'phone']
    )!
    expect(read.rows[0]).toMatchObject({ name: 'Anu', phone: '9840099887' })
  })

  test('no name or phone column: nothing is guessed', () => {
    expect(
      enquiryRowsFromTable(
        [
          ['Car', 'Service'],
          ['Creta', 'Wash'],
        ],
        TODAY
      )
    ).toBeNull()
  })

  test('a phone or date that doesn’t read is left out and marked', () => {
    const row = cleanEnquiryRow(
      {
        name: 'Ravi',
        phone: '98400 1123',
        askedOn: 'sometime',
        followUp: 'soon',
      },
      TODAY
    )
    expect(row.phone).toBeNull()
    expect(row.askedOn).toBeNull()
    expect(row.followUp).toBeNull()
    expect(row.unsure).toEqual(['phone', 'askedOn', 'followUp'])
    expect(row.problem).toContain('Phone not clear: 98400 1123')
  })

  test('a follow-up with no year is the next one to come', () => {
    expect(parseFollowUpDate('10 Dec', TODAY)).toBe('2026-12-10')
    expect(parseFollowUpDate('2 Jan', TODAY)).toBe('2027-01-02')
    expect(parseFollowUpDate('', TODAY)).toBeNull()
  })

  test('more than 2,000 rows is said, not cut silently', () => {
    const table = [
      ['Name', 'Phone'],
      ...Array.from({ length: 2001 }, (_, i) => [`P${i}`, '']),
    ]
    const read = enquiryRowsFromTable(table, TODAY)!
    expect(read.overLimit).toBe(true)
    expect(read.rows).toHaveLength(2000)
  })

  test('duplicates: an open enquiry’s phone, or one earlier in the file; no phone is never one', () => {
    const marked = markDuplicates(
      [
        { phone: '9840011223' },
        { phone: '9840099887' },
        { phone: '9840099887' },
        { phone: null },
      ],
      new Set(['9840011223'])
    )
    expect(marked.map((row) => row.duplicate)).toEqual([
      'enquiry',
      null,
      'file',
      null,
    ])
  })
})

describe('the inbox search', () => {
  test('a number looks in the phone only, +91 dropped, from three digits', () => {
    expect(searchTerms('98400 12345')).toEqual({
      words: null,
      digits: '9840012345',
    })
    expect(searchTerms('+91 98400-12345')).toEqual({
      words: null,
      digits: '9840012345',
    })
    expect(searchTerms('919840012345')).toEqual({
      words: null,
      digits: '9840012345',
    })
    expect(searchTerms('9198')).toEqual({ words: null, digits: '9198' })
    expect(searchTerms('12')).toEqual({ words: null, digits: null })
  })
  test('anything else looks in the words only', () => {
    expect(searchTerms('Creta 2023')).toEqual({
      words: 'Creta 2023',
      digits: null,
    })
    expect(searchTerms('Ravi')).toEqual({ words: 'Ravi', digits: null })
    expect(searchTerms(null)).toEqual({ words: null, digits: null })
  })
})
