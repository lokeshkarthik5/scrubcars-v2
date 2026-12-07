import { describe, expect, test } from 'bun:test'
import {
  AUTOMATION_KEYS,
  AUTOMATION_WORDS,
  CONNECT_ERRORS,
  CONNECT_ERROR_WORDS,
  automationTextProblem,
  channelErrorWords,
  connectErrorOf,
  deliveryOf,
  failureWords,
  insertVariable,
  lineKindWords,
  newReplyClientId,
  openInAppUrl,
  previewAutomation,
  previewValuesFor,
  publicReplyProblem,
  readSignupMessage,
  replyLength,
  replyWindowLeft,
  replyWindowWords,
  templateStatusWords,
} from './enquiry-channels'
import { interpolate } from './i18n/translate'

const NOW = new Date('2026-12-06T10:00:00.000Z')
const later = (minutes: number) =>
  new Date(NOW.getTime() + minutes * 60_000).toISOString()

describe('the reply window', () => {
  test('hours and minutes left, rounded down', () => {
    expect(replyWindowLeft(later(5 * 60 + 12), NOW)).toEqual({
      hours: 5,
      minutes: 12,
    })
    expect(replyWindowLeft(later(23 * 60 + 59.9), NOW)).toEqual({
      hours: 23,
      minutes: 59,
    })
    expect(replyWindowLeft(later(0.5), NOW)).toEqual({ hours: 0, minutes: 0 })
  })

  test('closed, past or missing: null', () => {
    expect(replyWindowLeft(later(0), NOW)).toBeNull()
    expect(replyWindowLeft(later(-1), NOW)).toBeNull()
    expect(replyWindowLeft(null, NOW)).toBeNull()
    expect(replyWindowLeft('not a date', NOW)).toBeNull()
  })

  test('the words: "You can reply for 5 h 12 m", and minutes alone in the last hour', () => {
    const open = replyWindowWords(later(5 * 60 + 12), NOW)!
    expect(interpolate(open.text, open.vars)).toBe('You can reply for 5 h 12 m')
    expect(interpolate(open.short, open.shortVars)).toBe('5 h to reply')
    const last = replyWindowWords(later(42), NOW)!
    expect(interpolate(last.text, last.vars)).toBe('You can reply for 42 m')
    expect(interpolate(last.short, last.shortVars)).toBe('42 m to reply')
    // Under a minute still says a minute, never "0 m".
    const end = replyWindowWords(later(0.4), NOW)!
    expect(interpolate(end.text, end.vars)).toBe('You can reply for 1 m')
    expect(replyWindowWords(later(-5), NOW)).toBeNull()
  })
})

describe('reply limits', () => {
  test('Instagram counts UTF-8 bytes: an emoji or a Tamil letter is several', () => {
    expect(replyLength('instagram', 'abc')).toMatchObject({
      used: 3,
      max: 1000,
      over: false,
    })
    expect(replyLength('instagram', '😀').used).toBe(4)
    expect(replyLength('instagram', 'வ').used).toBe(3)
    expect(replyLength('instagram', 'வ'.repeat(334)).over).toBe(true)
    expect(replyLength('instagram', 'a'.repeat(1000)).over).toBe(false)
    expect(replyLength('instagram', 'a'.repeat(950))).toMatchObject({
      near: true,
      over: false,
    })
  })

  test('WhatsApp counts characters; a public reply 300; spaces at the ends are not counted', () => {
    expect(replyLength('whatsapp', '😀😀').used).toBe(2)
    expect(replyLength('whatsapp', 'a'.repeat(4096)).over).toBe(false)
    expect(replyLength('whatsapp', 'a'.repeat(4097)).over).toBe(true)
    expect(replyLength('public', 'a'.repeat(301))).toMatchObject({
      max: 300,
      over: true,
    })
    expect(replyLength('whatsapp', '   hi   ').used).toBe(2)
  })

  test('a reply id fits the server’s clientId rule and differs each time', () => {
    const id = newReplyClientId(NOW.getTime(), () => 0.5)
    expect(id).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
    expect(newReplyClientId()).not.toBe(newReplyClientId())
  })
})

describe('variables in automatic replies', () => {
  const allowed = ['name', 'garage', 'time', 'link']

  test('fine: known variables, none, spaces kept', () => {
    expect(
      automationTextProblem('Hi {name}, {garage} opens {time}. {link}', allowed)
    ).toBeNull()
    expect(automationTextProblem('Thanks! We reply soon.', allowed)).toBeNull()
  })

  test('empty, too long', () => {
    expect(automationTextProblem('   ', allowed)!.text).toBe(
      'Type the message, or turn this off.'
    )
    expect(automationTextProblem('a'.repeat(1001), allowed)!.text).toBe(
      'Keep it under 1,000 characters.'
    )
    expect(automationTextProblem('a'.repeat(1000), allowed)).toBeNull()
  })

  test('a variable this rule can’t fill names it and lists what can', () => {
    const problem = automationTextProblem('Your {service} is booked', allowed)!
    expect(interpolate(problem.text, problem.vars)).toBe(
      '{service} can’t be filled in here. Use {name}, {garage}, {time}, {link}.'
    )
    expect(automationTextProblem('Hi {Name}', allowed)!.vars).toMatchObject({
      variable: '{Name}',
    })
    expect(automationTextProblem('Hi {}', allowed)!.vars).toMatchObject({
      variable: '{}',
    })
  })

  test('a brace on its own', () => {
    expect(automationTextProblem('Hi {name', allowed)!.text).toBe(
      'A { or } is left on its own. Write variables like {name}.'
    )
    expect(automationTextProblem('Hi name}', allowed)!.text).toBe(
      'A { or } is left on its own. Write variables like {name}.'
    )
  })

  test('the public reply: 300 characters, and only name, garage, link', () => {
    expect(publicReplyProblem('Sent you a DM with the prices.')).toBeNull()
    expect(publicReplyProblem('a'.repeat(301))!.text).toBe(
      'Keep the public reply under 300 characters.'
    )
    expect(publicReplyProblem('')!.text).toBe(
      'Type the public reply, or turn it off.'
    )
    expect(publicReplyProblem('See {time}')).not.toBeNull()
  })

  test('the preview fills made-up values and tidies the gaps', () => {
    expect(
      previewAutomation(
        'Hi {name}, your {service} at {garage} is booked for {date}, {time}.'
      )
    ).toBe(
      'Hi Karthik, your Foam wash at Sample Car Care is booked for Sat 13 Dec, 10 AM.'
    )
    expect(
      previewAutomation('Hi {name} , see {link} .', { name: 'Ravi', link: '' })
    ).toBe('Hi Ravi, see.')
    // Something that isn't a variable is left as typed (the check says so).
    expect(previewAutomation('Hi {nmae}')).toBe('Hi {nmae}')
  })

  test("the preview names the owner's own garage when it knows it", () => {
    expect(
      previewAutomation('{garage} is closed.', previewValuesFor('Reply Room'))
    ).toBe('Reply Room is closed.')
    expect(previewValuesFor('  ').garage).toBe('Sample Car Care')
    expect(previewValuesFor(undefined).name).toBe('Karthik')
    // As the server fills it: "We open at 10 AM", not "We open 10 AM".
    expect(previewValuesFor(null, 'closed_hours').time).toBe('at 10 AM')
    expect(previewValuesFor(null, 'booking_confirmation').time).toBe('10 AM')
  })

  test('a chip puts its variable at the cursor, spaced', () => {
    expect(insertVariable('Hi', 'name')).toEqual({
      text: 'Hi {name}',
      cursor: 9,
    })
    expect(insertVariable('Hi, thanks', 'name', 2)).toEqual({
      text: 'Hi {name}, thanks',
      cursor: 9,
    })
    expect(insertVariable('', 'garage')).toEqual({
      text: '{garage}',
      cursor: 8,
    })
    expect(insertVariable('Hithere', 'name', 2)).toEqual({
      text: 'Hi {name} there',
      cursor: 9,
    })
  })

  test('every automatic reply has its words', () => {
    for (const key of AUTOMATION_KEYS)
      expect(AUTOMATION_WORDS[key].title.length).toBeGreaterThan(0)
  })
})

describe('words for Meta’s answers', () => {
  test('every connect error has a title and a body; an unknown one is null', () => {
    for (const code of CONNECT_ERRORS) {
      expect(CONNECT_ERROR_WORDS[code].title).toBeTruthy()
      expect(connectErrorOf(code)).toBe(code)
    }
    expect(connectErrorOf('nope')).toBeNull()
    expect(connectErrorOf(null)).toBeNull()
    expect(CONNECT_ERROR_WORDS.ig_messages_off.title).toBe(
      'Turn on “Allow access to messages”'
    )
    expect(CONNECT_ERROR_WORDS.ig_not_professional.title).toBe(
      'Switch to a business or creator account'
    )
  })

  test('reply errors by channel; unknown codes fall back to the server’s message', () => {
    expect(channelErrorWords('ENQUIRY_WINDOW_CLOSED', 'instagram')).toBe(
      'Reply window closed — reply in the Instagram app'
    )
    expect(channelErrorWords('ENQUIRY_WINDOW_CLOSED', 'whatsapp')).toBe(
      'Reply window closed — reply in the WhatsApp Business app'
    )
    expect(channelErrorWords('ENQUIRY_RECONNECT', 'whatsapp')).toBe(
      'WhatsApp signed Detlio out. Connect WhatsApp again.'
    )
    expect(channelErrorWords('ENQUIRY_RATE_LIMITED', null)).toContain(
      'Too many messages'
    )
    expect(channelErrorWords('SOMETHING_NEW', 'instagram')).toBeNull()
    expect(channelErrorWords(undefined, 'instagram')).toBeNull()
  })

  test('ticks and failures', () => {
    expect(deliveryOf('sent')).toBe('sent')
    expect(deliveryOf('delivered')).toBe('delivered')
    expect(deliveryOf('read')).toBe('read')
    expect(deliveryOf('failed')).toBe('failed')
    expect(deliveryOf('received')).toBeNull()
    expect(failureWords('meta_131047')).toBe(
      'More than 24 hours since their last message.'
    )
    expect(failureWords('meta_131026')).toBe(
      'WhatsApp couldn’t deliver it to this number.'
    )
    expect(failureWords(null)).toBe(
      'Meta didn’t deliver it. Try again, or reply in the app.'
    )
  })

  test('line labels', () => {
    expect(lineKindWords({ direction: 'in', kind: 'comment' })).toBe('Comment')
    expect(lineKindWords({ direction: 'in', kind: 'text' })).toBeNull()
    expect(
      lineKindWords({
        direction: 'out',
        kind: 'auto',
        automation: 'closed_hours',
      })
    ).toBe('Automatic reply')
    expect(
      lineKindWords({
        direction: 'out',
        kind: 'text',
        replyKind: 'public_reply',
      })
    ).toBe('Public reply')
    expect(
      lineKindWords({
        direction: 'out',
        kind: 'text',
        replyKind: 'private_reply',
      })
    ).toBe('Private reply')
    expect(
      lineKindWords({ direction: 'out', kind: 'text', replyKind: 'dm' })
    ).toBeNull()
  })

  test('template states', () => {
    expect(templateStatusWords('APPROVED')).toEqual({
      text: 'Approved',
      tone: 'good',
    })
    expect(templateStatusWords('PENDING')).toEqual({
      text: 'Waiting for Meta',
      tone: 'wait',
    })
    expect(templateStatusWords('REJECTED').tone).toBe('bad')
    expect(templateStatusWords('NOT_CREATED').tone).toBe('bad')
  })

  test('open in the app: the chat when we know who', () => {
    expect(
      openInAppUrl('instagram', { handle: 'karthik.drives', phone: null })
    ).toBe('https://ig.me/m/karthik.drives')
    expect(openInAppUrl('instagram', { handle: null, phone: null })).toBe(
      'https://www.instagram.com/direct/inbox/'
    )
    expect(
      openInAppUrl('whatsapp', { handle: null, phone: '9840011223' })
    ).toBe('https://wa.me/919840011223')
  })
})

describe('Embedded Signup’s message to the page', () => {
  const finish = {
    type: 'WA_EMBEDDED_SIGNUP',
    event: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING',
    data: {
      phone_number_id: '106540352242922',
      waba_id: '524126980791429',
      business_id: '2729063490586005',
    },
  }

  test('FINISH from facebook.com, as a string or an object', () => {
    const expected = {
      event: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' as const,
      wabaId: '524126980791429',
      phoneNumberId: '106540352242922',
      businessId: '2729063490586005',
    }
    expect(
      readSignupMessage('https://www.facebook.com', JSON.stringify(finish))
    ).toEqual(expected)
    expect(readSignupMessage('https://web.facebook.com', finish)).toEqual(
      expected
    )
    expect(readSignupMessage('https://facebook.com', finish)).toEqual(expected)
  })

  test('another origin, another type, bad JSON or a bad id: ignored', () => {
    expect(readSignupMessage('https://evil-facebook.com', finish)).toBeNull()
    expect(readSignupMessage('https://facebook.com.evil.io', finish)).toBeNull()
    expect(readSignupMessage('null', finish)).toBeNull()
    expect(
      readSignupMessage('https://www.facebook.com', {
        ...finish,
        type: 'OTHER',
      })
    ).toBeNull()
    expect(readSignupMessage('https://www.facebook.com', '{nope')).toBeNull()
    expect(
      readSignupMessage('https://www.facebook.com', {
        ...finish,
        data: { waba_id: 'x1' },
      })
    ).toBeNull()
  })

  test('CANCEL and ERROR say so, with the step', () => {
    expect(
      readSignupMessage('https://www.facebook.com', {
        type: 'WA_EMBEDDED_SIGNUP',
        event: 'CANCEL',
        data: { current_step: 'PHONE_NUMBER_SETUP' },
      })
    ).toEqual({ event: 'CANCEL', step: 'PHONE_NUMBER_SETUP' })
    expect(
      readSignupMessage('https://www.facebook.com', {
        type: 'WA_EMBEDDED_SIGNUP',
        event: 'ERROR',
        data: {},
      })
    ).toEqual({
      event: 'ERROR',
      step: null,
    })
  })
})

describe('coming back from Meta’s login', () => {
  const PENDING = 'aB3_-'.repeat(8) + 'xyz' // 43 characters

  test('ig=finish or wa=finish with a pending id, an error, or nothing', async () => {
    const { readConnectReturn } = await import('./enquiry-channels')
    expect(readConnectReturn({ ig: 'finish', pending: PENDING })).toEqual({
      kind: 'finish',
      channel: 'instagram',
      pending: PENDING,
    })
    expect(readConnectReturn({ wa: 'finish', pending: PENDING })).toEqual({
      kind: 'finish',
      channel: 'whatsapp',
      pending: PENDING,
    })
    expect(readConnectReturn({ error: 'ig_messages_off' })).toEqual({
      kind: 'error',
      error: 'ig_messages_off',
    })
    expect(readConnectReturn({ error: '<script>' })).toEqual({
      kind: 'error',
      error: 'ig_failed',
    })
    // The old answers, a short or odd id, or no channel: nothing to do.
    expect(readConnectReturn({ ig: 'ok' })).toBeNull()
    expect(readConnectReturn({ ig: 'finish', pending: 'short' })).toBeNull()
    expect(
      readConnectReturn({ ig: 'finish', pending: `${PENDING.slice(1)}!` })
    ).toBeNull()
    expect(readConnectReturn({ pending: PENDING })).toBeNull()
    expect(readConnectReturn({})).toBeNull()
  })

  test('a finish turns out connected, choosing, or refused in words', async () => {
    const { connectFinished, connectRefused, channelErrorWords } =
      await import('./enquiry-channels')
    const view = (ig: string, wa = 'disconnected') => ({
      instagram: { status: ig },
      whatsapp: { status: wa },
    })
    expect(connectFinished('instagram', view('choosing'))).toEqual({
      kind: 'choose',
    })
    expect(connectFinished('instagram', view('connected'))).toEqual({
      kind: 'connected',
      channel: 'instagram',
    })
    expect(
      connectFinished('whatsapp', view('disconnected', 'connected'))
    ).toEqual({
      kind: 'connected',
      channel: 'whatsapp',
    })
    expect(connectRefused('instagram', 'ENQUIRY_IG_TAKEN')).toEqual({
      kind: 'error',
      error: 'ig_taken',
    })
    expect(connectRefused('instagram', 'ENQUIRY_IG_MESSAGES_OFF')).toEqual({
      kind: 'error',
      error: 'ig_messages_off',
    })
    expect(connectRefused('instagram', 'ENQUIRY_IG_NOT_PROFESSIONAL')).toEqual({
      kind: 'error',
      error: 'ig_not_professional',
    })
    expect(connectRefused('instagram', 'ENQUIRY_IG_FAILED')).toEqual({
      kind: 'error',
      error: 'ig_failed',
    })
    expect(connectRefused('whatsapp', 'ENQUIRY_CONNECT_OTHER_GARAGE')).toEqual({
      kind: 'refused',
      channel: 'whatsapp',
      code: 'ENQUIRY_CONNECT_OTHER_GARAGE',
    })
    expect(
      channelErrorWords('ENQUIRY_CONNECT_OTHER_GARAGE', 'instagram')
    ).toContain('different garage')
    expect(channelErrorWords('ENQUIRY_CONNECT_EXPIRED', 'instagram')).toBe(
      'That took too long — tap Connect again.'
    )
    expect(channelErrorWords('ENQUIRY_REPLY_SENDING', 'whatsapp')).toBe(
      'Still sending — wait a moment.'
    )
  })

  test('a line still on its way to Meta reads as sending', async () => {
    const { deliveryOf } = await import('./enquiry-channels')
    expect(deliveryOf('pending')).toBe('sending')
  })
})
