import { describe, expect, test } from 'bun:test'
import { createHmac } from 'node:crypto'
import {
  channelEvents,
  isMediaLine,
  makeSignedRequest,
  mediaLine,
  parseSignedRequest,
  verifyMetaSignature,
  webhookObject,
} from './meta-webhooks.js'

const SECRET = 'app-secret-for-tests'
const sign = (body: string, secret = SECRET) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`
const RECEIVED = new Date('2026-12-06T10:00:00Z')
const IG_ACCOUNT = '17841400000001'
const WABA = '102290129340398'
const PHONE_ID = '106540352242922'

describe('X-Hub-Signature-256', () => {
  test('the body under the secret verifies; anything else does not', () => {
    const body = '{"object":"instagram","entry":[]}'
    expect(verifyMetaSignature(body, sign(body), SECRET)).toBe(true)
    expect(verifyMetaSignature(Buffer.from(body), sign(body).toUpperCase().replace('SHA256=', 'sha256='), SECRET)).toBe(true)
    expect(verifyMetaSignature(`${body} `, sign(body), SECRET)).toBe(false)
    expect(verifyMetaSignature(body, sign(body, 'other'), SECRET)).toBe(false)
    expect(verifyMetaSignature(body, sign(body).replace('sha256=', 'sha1='), SECRET)).toBe(false)
    expect(verifyMetaSignature(body, undefined, SECRET)).toBe(false)
    expect(verifyMetaSignature(body, sign(body), undefined)).toBe(false)
  })

  test('only Instagram and WhatsApp Business objects are taken', () => {
    expect(webhookObject({ object: 'instagram' })).toBe('instagram')
    expect(webhookObject({ object: 'whatsapp_business_account' })).toBe('whatsapp_business_account')
    expect(webhookObject({ object: 'page' })).toBeNull()
    expect(webhookObject(null)).toBeNull()
  })
})

describe('Instagram', () => {
  test('a DM: the sender is the contact, ms timestamps', () => {
    const events = channelEvents(
      {
        object: 'instagram',
        entry: [
          {
            id: IG_ACCOUNT,
            time: 1765015200,
            messaging: [
              {
                sender: { id: 'IGSID-1' },
                recipient: { id: IG_ACCOUNT },
                timestamp: 1765015200123,
                message: { mid: 'mid.1', text: ' Ceramic coating price for Creta? ' },
              },
            ],
          },
        ],
      },
      RECEIVED
    )
    expect(events).toEqual([
      {
        kind: 'ig_message',
        accountId: IG_ACCOUNT,
        contactId: 'IGSID-1',
        mid: 'mid.1',
        text: 'Ceramic coating price for Creta?',
        echo: false,
        at: new Date(1765015200123),
      },
    ])
  })

  test('an echo (sent from the garage’s Instagram app): the recipient is the contact', () => {
    const [event] = channelEvents({
      object: 'instagram',
      entry: [
        {
          id: IG_ACCOUNT,
          messaging: [
            { sender: { id: IG_ACCOUNT }, recipient: { id: 'IGSID-1' }, message: { mid: 'mid.2', text: 'Yes!', is_echo: true } },
          ],
        },
      ],
    })
    expect(event).toMatchObject({ kind: 'ig_message', contactId: 'IGSID-1', echo: true })
  })

  test('a photo with no text is a media line; deleted and unsupported ones are skipped', () => {
    const events = channelEvents({
      object: 'instagram',
      entry: [
        {
          id: IG_ACCOUNT,
          messaging: [
            { sender: { id: 'A' }, recipient: { id: IG_ACCOUNT }, message: { mid: 'm1', attachments: [{ type: 'image' }] } },
            { sender: { id: 'A' }, recipient: { id: IG_ACCOUNT }, message: { mid: 'm2', is_deleted: true } },
            { sender: { id: 'A' }, recipient: { id: IG_ACCOUNT }, message: { mid: 'm3', is_unsupported: true } },
            { sender: { id: 'A' }, recipient: { id: IG_ACCOUNT }, read: { mid: 'm1' } },
          ],
        },
      ],
    })
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ text: '[photo]' })
  })

  test('comments in both shapes: entry.changes[] and field/value on the entry', () => {
    const value = {
      id: 'C1',
      text: 'price?',
      from: { id: 'IGSID-9', username: 'karthik.cars' },
      media: { id: 'MEDIA-1', media_product_type: 'REELS' },
    }
    const modern = channelEvents({ object: 'instagram', entry: [{ id: IG_ACCOUNT, time: 1765015200, changes: [{ field: 'comments', value }] }] })
    const older = channelEvents({ object: 'instagram', entry: [{ id: IG_ACCOUNT, time: 1765015200, field: 'comments', value }] })
    for (const events of [modern, older]) {
      expect(events).toEqual([
        {
          kind: 'ig_comment',
          accountId: IG_ACCOUNT,
          commentId: 'C1',
          fromId: 'IGSID-9',
          fromUsername: 'karthik.cars',
          text: 'price?',
          mediaId: 'MEDIA-1',
          parentId: null,
          at: new Date(1765015200 * 1000),
        },
      ])
    }
  })
})

describe('WhatsApp', () => {
  const wa = (field: string, value: Record<string, unknown>) => ({
    object: 'whatsapp_business_account',
    entry: [{ id: WABA, changes: [{ field, value: { messaging_product: 'whatsapp', metadata: { phone_number_id: PHONE_ID }, ...value } }] }],
  })

  test('a text with the business-scoped user id and the phone', () => {
    const [event] = channelEvents(
      wa('messages', {
        contacts: [{ profile: { name: 'Karthik R' }, wa_id: '919840011223', user_id: 'IN.BSUID.1' }],
        messages: [{ from: '919840011223', from_user_id: 'IN.BSUID.1', id: 'wamid.1', timestamp: '1765015200', type: 'text', text: { body: 'Hi' } }],
      })
    )
    expect(event).toEqual({
      kind: 'wa_message',
      wabaId: WABA,
      phoneNumberId: PHONE_ID,
      userId: 'IN.BSUID.1',
      waId: '919840011223',
      name: 'Karthik R',
      messageId: 'wamid.1',
      text: 'Hi',
      echo: false,
      at: new Date(1765015200 * 1000),
    })
  })

  test('a user known only by BSUID (no phone): the contact gives the id', () => {
    const [event] = channelEvents(
      wa('messages', {
        contacts: [{ profile: { name: 'Anon' }, user_id: 'IN.BSUID.2' }],
        messages: [{ from_user_id: 'IN.BSUID.2', id: 'wamid.2', type: 'text', text: { body: 'Hello' } }],
      })
    )
    expect(event).toMatchObject({ userId: 'IN.BSUID.2', waId: null })
  })

  test('interactive replies give the title; media with a caption keeps it; reactions are skipped', () => {
    const events = channelEvents(
      wa('messages', {
        contacts: [{ wa_id: '919840011223' }],
        messages: [
          { from: '919840011223', id: 'w1', type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'b', title: 'Book now' } } },
          { from: '919840011223', id: 'w2', type: 'image', image: { id: 'img', caption: 'scratch here' } },
          { from: '919840011223', id: 'w3', type: 'audio', audio: { id: 'a' } },
          { from: '919840011223', id: 'w4', type: 'reaction', reaction: { emoji: '👍' } },
        ],
      })
    )
    expect(events.map((e) => (e.kind === 'wa_message' ? e.text : null))).toEqual(['Book now', '[photo] scratch here', '[voice note]'])
  })

  test('statuses, with Meta’s error code on a failed one', () => {
    const events = channelEvents(
      wa('messages', {
        statuses: [
          { id: 'wamid.9', status: 'delivered', timestamp: '1765015300', recipient_id: '919840011223' },
          { id: 'wamid.9', status: 'failed', errors: [{ code: 131047, title: 'Re-engagement message' }] },
          { id: 'wamid.9', status: 'weird' },
        ],
      })
    )
    expect(events).toEqual([
      expect.objectContaining({ kind: 'wa_status', messageId: 'wamid.9', status: 'delivered', errorCode: null }),
      expect.objectContaining({ kind: 'wa_status', status: 'failed' }),
    ])
  })

  test('smb_message_echoes: sent from the WhatsApp Business app, to the contact', () => {
    const [event] = channelEvents(
      wa('smb_message_echoes', {
        message_echoes: [{ from: '919800000000', to: '919840011223', to_user_id: 'IN.BSUID.1', id: 'wamid.e1', type: 'text', text: { body: 'Done, see you' } }],
      })
    )
    expect(event).toMatchObject({ kind: 'wa_message', echo: true, userId: 'IN.BSUID.1', waId: '919840011223', text: 'Done, see you' })
  })

  test('account_update and template status updates', () => {
    const events = [
      ...channelEvents({
        object: 'whatsapp_business_account',
        entry: [{ id: WABA, changes: [{ field: 'account_update', value: { event: 'PARTNER_REMOVED', disconnection_info: { reason: 'x' } } }] }],
      }),
      ...channelEvents({
        object: 'whatsapp_business_account',
        entry: [
          {
            id: WABA,
            changes: [
              {
                field: 'message_template_status_update',
                value: { event: 'APPROVED', message_template_id: 77, message_template_name: 'detlio_booking_confirmed', message_template_category: 'UTILITY' },
              },
            ],
          },
        ],
      }),
    ]
    expect(events[0]).toEqual({ kind: 'wa_account', wabaId: WABA, event: 'PARTNER_REMOVED', reason: 'x' })
    expect(events[1]).toMatchObject({ kind: 'wa_template', name: 'detlio_booking_confirmed', status: 'APPROVED', category: 'UTILITY' })
  })

  test('junk never throws', () => {
    expect(channelEvents(null)).toEqual([])
    expect(channelEvents({ object: 'whatsapp_business_account', entry: 'x' })).toEqual([])
    expect(channelEvents({ object: 'instagram', entry: [{ messaging: [1, null, {}] }] })).toEqual([])
  })
})

describe('media lines', () => {
  test('known types, and a catch-all', () => {
    expect(mediaLine('image')).toBe('[photo]')
    expect(mediaLine('audio')).toBe('[voice note]')
    expect(mediaLine('something_new')).toMatch(/^\[[a-z ]+\]$/)
    expect(isMediaLine('[photo]')).toBe(true)
    expect(isMediaLine('[photo] caption')).toBe(false)
  })
})

describe('signed_request (deauthorize, data deletion)', () => {
  test('made and read back under the app secret', () => {
    const signed = makeSignedRequest({ user_id: '1234567890', issued_at: 1765015200 }, SECRET)
    expect(parseSignedRequest(signed, SECRET)).toEqual({ userId: '1234567890', issuedAt: 1765015200 })
  })

  test('another secret, an edit, or no user id: null', () => {
    const signed = makeSignedRequest({ user_id: '1' }, SECRET)
    expect(parseSignedRequest(signed, 'other')).toBeNull()
    const [sig] = signed.split('.')
    expect(parseSignedRequest(`${sig}.${Buffer.from('{"user_id":"2"}').toString('base64url')}`, SECRET)).toBeNull()
    expect(parseSignedRequest(makeSignedRequest({}, SECRET), SECRET)).toBeNull()
    expect(parseSignedRequest(undefined, SECRET)).toBeNull()
    expect(parseSignedRequest(signed, undefined)).toBeNull()
  })
})
