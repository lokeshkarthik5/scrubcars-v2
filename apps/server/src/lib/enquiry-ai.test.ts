import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import type { TextRequest } from './ai.js'
import {
  FAKE_DRAFT_START,
  asciiDigits,
  dayNamed,
  partNamed,
  timesToOffer,
  draftReply,
  enquiryReadingSchema,
  fakeEnquiryAi,
  fieldsToFill,
  parseReading,
  readEnquiry,
  redact,
  tidyDraft,
} from './enquiry-ai.js'

describe('redaction: what reaches OpenAI', () => {
  test('phones, emails, links and @handles are taken out', () => {
    const out = redact('Call +91 98400 12345 or 9840012345, mail me@x.com, see www.site.in or https://a.b/c, dm @karthik.cars')
    expect(out).toBe('Call [phone] or [phone], mail [email], see [link] or [link], dm [handle]')
  })

  test('names said in the message, and the names Detlio knows', () => {
    expect(redact('Hi, my name is Ravi. Price for Creta?')).toBe('Hi, my name is [name]. Price for Creta?')
    expect(redact('I am Suresh from Velachery')).toBe('I am [name] from Velachery')
    expect(redact('I am looking for a wash')).toBe('I am looking for a wash')
    expect(redact('Karthik here, is Ravi there?', ['Karthik Raja', 'ravi.k', null])).toBe('[name] here, is [name] there?')
  })

  test('short numbers (prices, years) stay', () => {
    expect(redact('Creta 2021, budget 1500')).toBe('Creta 2021, budget 1500')
  })

  test('phones split any way, and in any script', () => {
    expect(redact('call 98400/12345 or 98400,12345 or 98400_12345')).toBe('call [phone] or [phone] or [phone]')
    expect(redact('no: 98 400 123 45 or 984.001.2345')).toBe('no: [phone] or [phone]')
    expect(redact('ph 9840 0123')).toBe('ph [phone]')
    // Tamil, Devanagari and fullwidth digits are numbers too.
    expect(redact('call ௯௮௪௦௦௧௨௩௪௫')).toBe('call [phone]')
    expect(redact('call ९८४०० १२३४५')).toBe('call [phone]')
    expect(redact('call ９８４００１２３４５')).toBe('call [phone]')
    expect(asciiDigits('௯ ९ ９ 𝟗 9')).toBe('9 9 9 9 9')
  })

  test('prices, dates and years written with commas or slashes stay', () => {
    expect(redact('budget 2,50,000 by 12/12/2026')).toBe('budget 2,50,000 by 12/12/2026')
    expect(redact('Creta 2021, 1500 km')).toBe('Creta 2021, 1500 km')
  })

  test('names said in lowercase', () => {
    expect(redact('hi i am ravi, price?')).toBe('hi i am [name], price?')
    expect(redact("i'm suresh from velachery")).toBe("i'm [name] from velachery")
    expect(redact('my name is ravi kumar')).toBe('my name is [name] kumar')
    expect(redact('this is karthik')).toBe('this is [name]')
    expect(redact('i am looking for a wash, i am interested, i am from anna nagar')).toBe(
      'i am looking for a wash, i am interested, i am from anna nagar'
    )
    expect(redact('I am Ravi Kumar from Adyar')).toBe('I am [name] from Adyar')
  })

  test('emails spelled out to dodge filters', () => {
    expect(redact('mail ravi at gmail dot com')).toBe('mail [email]')
    expect(redact('ravi.k(at)yahoo(dot)co(dot)in thanks')).toBe('[email] thanks')
    expect(redact('ravi [at] outlook . com')).toBe('[email]')
    expect(redact('I am at home, look at gmail later')).toBe('I am at home, look at gmail later')
  })
})

describe('the reading', () => {
  test('strict: an extra key or a wrong intent is no reading', () => {
    expect(parseReading('{"car":"Creta","service":null,"wanted":null,"area":null,"intent":"enquiry"}')).toEqual({
      car: 'Creta',
      service: null,
      wanted: null,
      area: null,
      intent: 'enquiry',
    })
    expect(parseReading('{"car":"Creta","service":null,"wanted":null,"area":null,"intent":"enquiry","phone":"1"}')).toBeNull()
    expect(parseReading('{"car":null,"service":null,"wanted":null,"area":null,"intent":"buy"}')).toBeNull()
    expect(parseReading('not json')).toBeNull()
    expect(enquiryReadingSchema.safeParse({ car: null, service: null, wanted: null, area: null, intent: 'spam', x: 1 }).success).toBe(false)
  })

  test('never over what a person typed: only empty fields, or ones still holding the AI’s last answer', () => {
    const reading = { car: 'Creta', service: 'Ceramic coating', wanted: 'Saturday', area: null, intent: 'enquiry' as const }
    expect(fieldsToFill(reading, { car: null, service: null, wanted: null }, null)).toEqual({
      car: 'Creta',
      service: 'Ceramic coating',
      wanted: 'Saturday',
    })
    // The garage typed the car; the AI filled service before.
    expect(
      fieldsToFill(reading, { car: 'Hyundai Creta SX', service: 'wash', wanted: null }, { car: 'Creta', service: 'wash' })
    ).toEqual({ service: 'Ceramic coating', wanted: 'Saturday' })
    // The garage changed the AI's service: kept.
    expect(fieldsToFill(reading, { car: null, service: 'PPF', wanted: null }, { service: 'wash' })).toEqual({
      car: 'Creta',
      wanted: 'Saturday',
    })
  })

  test('read through the client with a strict JSON schema; nothing but the redacted lines and service names goes', async () => {
    const seen: TextRequest[] = []
    const client = {
      async complete(request: TextRequest) {
        seen.push(request)
        return '{"car":"Swift","service":null,"wanted":"tomorrow","area":null,"intent":"enquiry"}'
      },
    }
    const reading = await readEnquiry(client, { lines: ['Swift wash tomorrow?'], services: ['Foam wash'] })
    expect(reading?.car).toBe('Swift')
    expect(seen[0]!.json).toMatchObject({ name: 'enquiry_reading', schema: { additionalProperties: false } })
    expect(JSON.parse(seen[0]!.input)).toEqual({ garageServices: ['Foam wash'], customerMessages: ['Swift wash tomorrow?'] })
  })
})

describe('drafts', () => {
  test('tidied: placeholders out, within 600 characters', () => {
    expect(tidyDraft('Hi [name] , Foam wash is ₹500.')).toBe('Hi, Foam wash is ₹500.')
    expect([...tidyDraft('a'.repeat(900))!]).toHaveLength(600)
    expect(tidyDraft(' [name] ')).toBeNull()
  })

  test('the fake drafts from the price list and free times', async () => {
    const draft = await draftReply(fakeEnquiryAi(), {
      lines: [{ from: 'customer', text: 'foam wash tomorrow?' }],
      garage: 'Sample Car Care',
      services: [
        { name: 'Ceramic coating', priceRupees: '12000.00', durationMins: 480 },
        { name: 'Foam wash', priceRupees: '500.00', durationMins: 60 },
      ],
      freeTimes: { day: 'Mon 7 Dec', times: ['10 AM', '11 AM', '2 PM', '4 PM'] },
      channel: 'instagram',
    })
    expect(draft).toBe(`${FAKE_DRAFT_START} Foam wash is ₹500.00. We have 10 AM, 11 AM, 2 PM free on Mon 7 Dec.`)
  })

  test('the fake reads cars, services and spam', async () => {
    const ai = fakeEnquiryAi()
    expect(await readEnquiry(ai, { lines: ['Ceramic for my Creta on saturday morning'], services: [] })).toEqual({
      car: 'Creta',
      service: 'ceramic coating',
      wanted: 'saturday morning',
      area: null,
      intent: 'enquiry',
    })
    expect((await readEnquiry(ai, { lines: ['Get 10k followers [link] promo'], services: [] }))?.intent).toBe('spam')
    expect((await readEnquiry(ai, { lines: ['Hi'], services: [] }))?.intent).toBe('chitchat')
  })
})

describe('a day the customer named', () => {
  test('today, tomorrow (and Tamil words), a weekday within the week', () => {
    // 6 Dec 2026 is a Sunday.
    expect(dayNamed('can you do it tomorrow', '2026-12-06')).toBe('2026-12-07')
    expect(dayNamed('naalai varalama', '2026-12-06')).toBe('2026-12-07')
    expect(dayNamed('today evening?', '2026-12-06')).toBe('2026-12-06')
    expect(dayNamed('Saturday free?', '2026-12-06')).toBe('2026-12-12')
    expect(dayNamed('price?', '2026-12-06')).toBeNull()
  })
})

describe('the part of the day they named', () => {
  test('morning, afternoon, evening, and Tamil words', () => {
    expect(partNamed('Can I come Saturday morning?')).toBe('morning')
    expect(partNamed('naalai kaalaila varalama')).toBe('morning')
    expect(partNamed('after lunch ok?')).toBe('afternoon')
    expect(partNamed('today evening?')).toBe('evening')
    expect(partNamed('price?')).toBeNull()
  })

  test('times within that part, never the small hours first', () => {
    // A garage open round the clock: every half hour from 12 AM.
    const hours = Array.from({ length: 48 }, (_, i) => i / 2)
    const hourOf = (h: number) => Math.floor(h)
    expect(timesToOffer(hours, hourOf, 'morning', 3)).toEqual([6, 6.5, 7])
    expect(timesToOffer(hours, hourOf, 'evening', 2)).toEqual([17, 17.5])
    expect(timesToOffer(hours, hourOf, null, 2)).toEqual([6, 6.5])
    // Nothing left in the morning: the day's other times, not nothing.
    expect(timesToOffer([14, 15], (h) => h, 'morning')).toEqual([14, 15])
    // Only small-hours slots: offered rather than none.
    expect(timesToOffer([1, 2], (h) => h, null)).toEqual([1, 2])
  })
})

describe('privacy', () => {
  test('lib/ai.ts still has exactly its two store:false requests (the Enquiries reading rides on the text one)', () => {
    const ai = readFileSync(new URL('./ai.ts', import.meta.url), 'utf8')
    expect(ai.match(/store: false/g)?.length).toBe(2)
  })
})
