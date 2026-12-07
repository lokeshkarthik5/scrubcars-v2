import { describe, expect, test } from 'bun:test'
import { bannedPhraseIn } from './copy-rules.js'
import {
  AUTOMATION_DEFAULTS,
  AUTOMATION_KEYS,
  WHATSAPP_TEMPLATES,
  asksPrice,
  automationTextProblem,
  bookedWords,
  capAllows,
  couldNotSendLine,
  firstNameOf,
  nextOpening,
  nudgeDue,
  openAt,
  openingWords,
  reminderDay,
  renderAutomation,
  thanksDue,
  type WeekHours,
} from './enquiry-automations.js'

const IST = (local: string) => new Date(`${local}+05:30`)
// Mon–Sat 9–7, Sunday closed. 6 Dec 2026 is a Sunday.
const HOURS: WeekHours[] = [
  { dayOfWeek: 0, openTime: '09:00', closeTime: '19:00', isClosed: true },
  ...[1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, openTime: '09:00:00', closeTime: '19:00:00', isClosed: false })),
]
const NONE = new Set<string>()

describe('the owner’s defaults (6 Dec 2026)', () => {
  test('closed-hours, price DM, nudge and confirmation on; reminder and thanks off', () => {
    expect(Object.fromEntries(AUTOMATION_KEYS.map((k) => [k, AUTOMATION_DEFAULTS[k].enabled]))).toEqual({
      closed_hours: true,
      price_comment: true,
      follow_up_nudge: true,
      booking_confirmation: true,
      day_before_reminder: false,
      thanks: false,
    })
  })

  test('every default text uses only its own variables and passes Detlio’s copy rules', () => {
    for (const key of AUTOMATION_KEYS) {
      const text = AUTOMATION_DEFAULTS[key].text
      if (text === null) continue
      expect(automationTextProblem(key, text)).toBeNull()
      expect(bannedPhraseIn(text)).toBeNull()
    }
    for (const template of Object.values(WHATSAPP_TEMPLATES)) {
      expect(bannedPhraseIn(template.body)).toBeNull()
      // Meta refuses a template that starts or ends with a variable.
      expect(template.body).not.toMatch(/^\{\{|\}\}[.!]?$/)
    }
  })
})

describe('the garage’s words', () => {
  test('unknown variables, stray braces, empty and over-long are refused', () => {
    expect(automationTextProblem('closed_hours', 'Hi {name}, we open {time}')).toBeNull()
    expect(automationTextProblem('closed_hours', 'Hi {phone}')).toMatch(/\{phone\} can’t be filled in/)
    expect(automationTextProblem('day_before_reminder', 'See you {date}')).toMatch(/can’t be filled in/)
    expect(automationTextProblem('thanks', 'Thanks {name')).toMatch(/on its own/)
    expect(automationTextProblem('thanks', '  ')).toMatch(/Type the message/)
    expect(automationTextProblem('thanks', 'a'.repeat(1001))).toMatch(/1,000/)
  })

  test('filled in; a missing name reads “there”, other gaps close up tidily', () => {
    expect(renderAutomation('Hi {name}, {garage} opens {time}.', { name: 'Karthik', garage: 'Sample Car Care', time: 'at 9 AM' })).toBe(
      'Hi Karthik, Sample Car Care opens at 9 AM.'
    )
    expect(renderAutomation('Hi {name}, see {link} .', { name: null, link: null })).toBe('Hi there, see.')
    expect(renderAutomation('Your {service} is booked', {})).toBe('Your car service is booked')
  })

  test('first names', () => {
    expect(firstNameOf('Karthik Raja')).toBe('Karthik')
    expect(firstNameOf(null)).toBeNull()
  })
})

describe('“price?” comments', () => {
  test('English, Tanglish and Tamil, any case', () => {
    for (const text of ['Price?', 'rate pls', 'What is the COST', 'how much for creta', 'howmuch', 'charges bro', 'evlo', 'Evvalavu?', 'எவ்வளவு', 'விலை என்ன']) {
      expect(asksPrice(text)).toBe(true)
    }
  })

  test('not inside other words, and not a plain comment', () => {
    for (const text of ['Nice work!', 'priceless shine', 'accurate', 'corporate', 'great job']) {
      expect(asksPrice(text)).toBe(false)
    }
  })
})

describe('opening hours (IST)', () => {
  test('open between open and close on an open day, not on Sunday or a holiday', () => {
    expect(openAt(IST('2026-12-07T10:00:00'), HOURS, NONE)).toBe(true)
    expect(openAt(IST('2026-12-07T08:59:00'), HOURS, NONE)).toBe(false)
    expect(openAt(IST('2026-12-07T19:00:00'), HOURS, NONE)).toBe(false)
    expect(openAt(IST('2026-12-06T12:00:00'), HOURS, NONE)).toBe(false)
    expect(openAt(IST('2026-12-07T10:00:00'), HOURS, new Set(['2026-12-07']))).toBe(false)
  })

  test('no hours set: taken as open (no closed reply it didn’t ask for)', () => {
    expect(openAt(IST('2026-12-06T03:00:00'), [], NONE)).toBe(true)
  })

  test('the next opening, in words', () => {
    const sundayNight = IST('2026-12-06T21:00:00')
    const opens = nextOpening(sundayNight, HOURS, NONE)
    expect(opens).toEqual(IST('2026-12-07T09:00:00'))
    expect(openingWords(opens, sundayNight)).toBe('tomorrow at 9 AM')
    expect(openingWords(IST('2026-12-07T09:00:00'), IST('2026-12-07T07:00:00'))).toBe('at 9 AM')
    // Saturday evening, Monday a holiday: Tuesday.
    const saturday = IST('2026-12-12T20:00:00')
    const tuesday = nextOpening(saturday, HOURS, new Set(['2026-12-14']))
    expect(openingWords(tuesday, saturday)).toBe('on Tue 15 Dec at 9 AM')
    expect(openingWords(null, saturday)).toBe('soon')
  })
})

describe('timing', () => {
  test('the reminder runs 18:00–21:59 IST, for tomorrow', () => {
    expect(reminderDay(IST('2026-12-06T17:59:00'))).toBeNull()
    expect(reminderDay(IST('2026-12-06T18:00:00'))).toBe('2026-12-07')
    expect(reminderDay(IST('2026-12-06T21:59:00'))).toBe('2026-12-07')
    expect(reminderDay(IST('2026-12-06T22:00:00'))).toBeNull()
  })

  test('thanks 2–26 hours after done; the nudge 20–24 hours after their message', () => {
    const now = IST('2026-12-06T12:00:00')
    const ago = (h: number) => new Date(now.getTime() - h * 3_600_000)
    expect(thanksDue(ago(1.9), now)).toBe(false)
    expect(thanksDue(ago(2), now)).toBe(true)
    expect(thanksDue(ago(26), now)).toBe(false)
    expect(nudgeDue(ago(19.9), now)).toBe(false)
    expect(nudgeDue(ago(20), now)).toBe(true)
    expect(nudgeDue(ago(24), now)).toBe(false)
  })

  test('caps: one automatic message per contact per 6 h (confirmations apart), closed-hours once per 12 h', () => {
    const now = IST('2026-12-06T12:00:00')
    const ago = (h: number) => new Date(now.getTime() - h * 3_600_000)
    expect(capAllows('closed_hours', now, { anyCapped: null, sameRule: null })).toBe(true)
    expect(capAllows('price_comment', now, { anyCapped: ago(5), sameRule: null })).toBe(false)
    expect(capAllows('price_comment', now, { anyCapped: ago(6), sameRule: null })).toBe(true)
    expect(capAllows('closed_hours', now, { anyCapped: ago(7), sameRule: ago(7) })).toBe(false)
    expect(capAllows('closed_hours', now, { anyCapped: ago(13), sameRule: ago(13) })).toBe(true)
    expect(capAllows('booking_confirmation', now, { anyCapped: ago(0.1), sameRule: ago(0.1) })).toBe(true)
  })

  test('booked words and the could-not-send line (never a name)', () => {
    expect(bookedWords(IST('2026-12-12T10:00:00'))).toEqual({ date: 'Sat 12 Dec', time: '10 AM' })
    expect(couldNotSendLine('booking_confirmation', 'template')).toBe(
      'Couldn’t send the booking confirmation: the WhatsApp template isn’t approved yet'
    )
    expect(couldNotSendLine('closed_hours', 'reconnect')).toMatch(/needs connecting again/)
  })
})
