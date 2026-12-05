import { describe, expect, test } from 'bun:test'
import {
  bookDays,
  compareWords,
  enquiryPrefill,
  enquiryWho,
  followUpAt,
  newEnquiryClientId,
  phoneLooksRight,
  prefillPhone,
  sinceWords,
  slotLine,
  sourceGroup,
  sourceLabel,
  timeLabel,
  whenWords,
} from './enquiries'

const IST = (local: string) => new Date(`${local}+05:30`)
const NOW = IST('2026-12-06T11:00:00')

describe('prefill from a share or a link', () => {
  test('a phone comes down to ten digits: +91, spaces and dashes off', () => {
    expect(prefillPhone('+91 98400-11223')).toBe('9840011223')
    expect(prefillPhone('098400 11223')).toBe('9840011223')
    expect(prefillPhone('919840011223')).toBe('9840011223')
    expect(prefillPhone('(984) 001-1223')).toBe('9840011223')
    expect(prefillPhone('')).toBe('')
    expect(prefillPhone(undefined)).toBe('')
    // Not a number that comes down to ten: kept as its digits, for the garage to fix.
    expect(prefillPhone('98400 112')).toBe('98400112')
  })

  test('name, phone, note and source; an unknown source is a call', () => {
    expect(
      enquiryPrefill({
        name: '  Karthik   R ',
        phone: '+91 98400 11223',
        note: ' Wants Sat ',
        source: 'whatsapp',
      })
    ).toEqual({
      name: 'Karthik R',
      phone: '9840011223',
      note: 'Wants Sat',
      source: 'whatsapp',
    })
    expect(enquiryPrefill({ source: 'shared' }).source).toBe('shared')
    expect(enquiryPrefill({ source: 'instagram_dm' }).source).toBe('call')
    expect(enquiryPrefill({}).source).toBe('call')
    expect(enquiryPrefill({ name: 'x'.repeat(200) }).name).toHaveLength(80)
  })

  test('a phone is fine empty or as ten digits', () => {
    expect(phoneLooksRight('')).toBe(true)
    expect(phoneLooksRight('+91 98400 11223')).toBe(true)
    expect(phoneLooksRight('98400 112')).toBe(false)
    expect(phoneLooksRight('0123456789')).toBe(false)
  })
})

describe('words on the cards', () => {
  test('who: the name, else @handle, else the phone', () => {
    expect(
      enquiryWho({ name: 'Priya', handle: null, phone: '9840011223' })
    ).toBe('Priya')
    expect(
      enquiryWho({ name: null, handle: 'karthik.drives', phone: null })
    ).toBe('@karthik.drives')
    expect(enquiryWho({ name: ' ', handle: null, phone: '9840011223' })).toBe(
      '98400 11223'
    )
    expect(enquiryWho({ name: null, handle: null, phone: null })).toBeNull()
  })

  test('sources: Instagram DMs and comments are one chip', () => {
    expect(sourceGroup('instagram_comment')).toBe('instagram')
    expect(sourceLabel('instagram_dm')).toBe('Instagram DM')
    expect(sourceLabel('walk_in')).toBe('Walk-in')
    expect(sourceLabel('import')).toBe('From a list')
    expect(sourceLabel('shared')).toBe('Shared')
  })

  test('since: minutes, hours today, yesterday, then the day', () => {
    expect(sinceWords(IST('2026-12-06T10:59:40').toISOString(), NOW)).toEqual({
      kind: 'now',
    })
    expect(sinceWords(IST('2026-12-06T10:58:00').toISOString(), NOW)).toEqual({
      kind: 'min',
      n: 2,
    })
    expect(sinceWords(IST('2026-12-06T08:30:00').toISOString(), NOW)).toEqual({
      kind: 'hour',
      n: 2,
    })
    expect(sinceWords(IST('2026-12-05T20:00:00').toISOString(), NOW)).toEqual({
      kind: 'yesterday',
    })
    expect(sinceWords(IST('2026-12-01T20:00:00').toISOString(), NOW)).toEqual({
      kind: 'day',
      day: 'Tue 1 Dec',
    })
  })

  test('times and days in IST', () => {
    expect(timeLabel(IST('2026-12-06T18:00:00'))).toBe('6 PM')
    expect(timeLabel(IST('2026-12-06T10:30:00'))).toBe('10:30 AM')
    expect(timeLabel(IST('2026-12-06T00:15:00'))).toBe('12:15 AM')
    const words = { today: 'Today', tomorrow: 'Tomorrow' }
    expect(
      whenWords(IST('2026-12-06T18:00:00').toISOString(), NOW, words)
    ).toBe('Today, 6 PM')
    expect(
      whenWords(IST('2026-12-07T10:00:00').toISOString(), NOW, words)
    ).toBe('Tomorrow, 10 AM')
    expect(
      whenWords(IST('2026-12-12T10:00:00').toISOString(), NOW, words)
    ).toBe('Sat 12 Dec, 10 AM')
    expect(slotLine(IST('2026-12-12T09:00:00').toISOString())).toBe(
      'Sat 12 Dec · 9 AM'
    )
    expect(slotLine(IST('2026-12-12T17:30:00').toISOString())).toBe(
      'Sat 12 Dec · 5:30 PM'
    )
  })
})

describe('follow-ups and Book it', () => {
  test('this evening is 6 PM (or an hour from now after it); tomorrow and a picked day are 10 AM', () => {
    expect(followUpAt('evening', NOW)).toBe(
      IST('2026-12-06T18:00:00').toISOString()
    )
    const late = IST('2026-12-06T19:00:00')
    expect(followUpAt('evening', late)).toBe(
      new Date(late.getTime() + 3600_000).toISOString()
    )
    expect(followUpAt('tomorrow', NOW)).toBe(
      IST('2026-12-07T10:00:00').toISOString()
    )
    expect(followUpAt('pick', NOW, '2026-12-20')).toBe(
      IST('2026-12-20T10:00:00').toISOString()
    )
    expect(followUpAt('pick', NOW, null)).toBeNull()
  })

  test('seven days from today', () => {
    const days = bookDays(NOW)
    expect(days).toHaveLength(7)
    expect(days[0]).toEqual({ key: '2026-12-06', label: 'Sun 6' })
    expect(days[6]).toEqual({ key: '2026-12-12', label: 'Sat 12' })
  })

  test('ids are made on the device, within the server’s rules', () => {
    const id = newEnquiryClientId('enq', 1, () => 0.5)
    expect(id).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
    expect(newEnquiryClientId('imp')).toMatch(/^[A-Za-z0-9_-]{8,40}$/)
  })

  test('month on month', () => {
    expect(compareWords(38, 29)).toEqual({ kind: 'more', n: 9 })
    expect(compareWords(3, 5)).toEqual({ kind: 'fewer', n: 2 })
    expect(compareWords(4, 4)).toEqual({ kind: 'same', n: 0 })
  })
})
