import { describe, expect, test } from 'bun:test'
import {
  channelError,
  channelOfSource,
  commentReplyOpen,
  connectErrorFor,
  connectReturnUrl,
  contactNameFrom,
  handleFrom,
  metaErrorTag,
  phoneFromWaId,
  replyTextProblem,
  replyWindow,
  storedBody,
} from './enquiry-channels.js'
import { MetaError } from './meta-graph.js'

const NOW = new Date('2026-12-06T10:00:00Z')
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000)
const meta = (code: number | null, subcode: number | null = null, status = 400) => new MetaError('x', status, code, subcode, null)

describe('windows', () => {
  test('24 hours after their last message, to the millisecond', () => {
    expect(replyWindow(hoursAgo(23.9), NOW).open).toBe(true)
    expect(replyWindow(hoursAgo(24), NOW).open).toBe(false)
    expect(replyWindow(hoursAgo(1), NOW).closesAt).toEqual(new Date(hoursAgo(1).getTime() + 24 * 3_600_000))
    expect(replyWindow(null, NOW)).toEqual({ open: false, closesAt: null })
  })

  test('a comment’s private reply: 7 days', () => {
    expect(commentReplyOpen(hoursAgo(24 * 7 - 1), NOW)).toBe(true)
    expect(commentReplyOpen(hoursAgo(24 * 7), NOW)).toBe(false)
  })
})

describe('text limits', () => {
  test('Instagram counts UTF-8 bytes (1000), WhatsApp characters (4096)', () => {
    expect(replyTextProblem('instagram', 'a'.repeat(1000))).toBeNull()
    expect(replyTextProblem('instagram', 'a'.repeat(1001))).toMatch(/too long for Instagram/)
    // Tamil is 3 bytes a letter: 334 letters are over 1000 bytes.
    expect(replyTextProblem('instagram', 'வ'.repeat(334))).toMatch(/too long/)
    expect(replyTextProblem('whatsapp', 'வ'.repeat(4096))).toBeNull()
    expect(replyTextProblem('whatsapp', 'a'.repeat(4097))).toMatch(/too long for WhatsApp/)
    expect(replyTextProblem('whatsapp', '   ')).toBe('Type a message first.')
  })
})

describe('contacts', () => {
  test('a wa_id’s ten digits (Indian mobiles only)', () => {
    expect(phoneFromWaId('919840011223')).toBe('9840011223')
    expect(phoneFromWaId('14155550100')).toBeNull()
    expect(phoneFromWaId('911234567890')).toBeNull()
    expect(phoneFromWaId(null)).toBeNull()
  })

  test('names and handles tidied', () => {
    expect(contactNameFrom('  Karthik \n R ')).toBe('Karthik R')
    expect(contactNameFrom('')).toBeNull()
    expect(contactNameFrom('x'.repeat(100))).toHaveLength(80)
    expect(handleFrom('@karthik.cars')).toBe('karthik.cars')
    expect(handleFrom('bad handle!')).toBeNull()
  })

  test('the channel of a source', () => {
    expect(channelOfSource('instagram_dm')).toBe('instagram')
    expect(channelOfSource('instagram_comment')).toBe('instagram')
    expect(channelOfSource('whatsapp')).toBe('whatsapp')
    expect(channelOfSource('call')).toBeNull()
  })

  test('a stored body is at most 4096 characters', () => {
    expect([...storedBody('a'.repeat(5000))]).toHaveLength(4096)
    expect(storedBody('  hi ')).toBe('hi')
  })
})

describe('Meta’s errors as Detlio’s', () => {
  test('the codes the brief names', () => {
    expect(channelError(meta(200), 'instagram')).toMatchObject({ code: 'ENQUIRY_IG_MESSAGES_OFF', reconnect: false })
    expect(channelError(meta(10), 'instagram')).toMatchObject({ code: 'ENQUIRY_IG_NOT_PROFESSIONAL' })
    expect(channelError(meta(10, 2018278), 'instagram')).toMatchObject({ code: 'ENQUIRY_WINDOW_CLOSED' })
    expect(channelError(meta(131047), 'whatsapp')).toMatchObject({ code: 'ENQUIRY_WINDOW_CLOSED', status: 409 })
    expect(channelError(meta(130429), 'whatsapp')).toMatchObject({ code: 'ENQUIRY_RATE_LIMITED', status: 429 })
    expect(channelError(meta(131026), 'whatsapp')).toMatchObject({ code: 'ENQUIRY_UNDELIVERABLE' })
  })

  test('a dead token means reconnect', () => {
    for (const err of [meta(190, null, 401), meta(102), meta(1, 463)]) {
      expect(channelError(err, 'instagram')).toMatchObject({ code: 'ENQUIRY_RECONNECT', reconnect: true })
    }
  })

  test('Meta down or unreachable: try again; anything else: send failed', () => {
    expect(channelError(new Error('socket'), 'whatsapp')).toMatchObject({ code: 'ENQUIRY_CHANNEL_UNAVAILABLE', status: 503 })
    expect(channelError(meta(1, null, 500), 'whatsapp')).toMatchObject({ code: 'ENQUIRY_CHANNEL_UNAVAILABLE' })
    expect(channelError(meta(100), 'whatsapp')).toMatchObject({ code: 'ENQUIRY_SEND_FAILED', status: 502 })
  })

  test('the tag stored on a failure', () => {
    expect(metaErrorTag(meta(131047))).toBe('meta_131047')
    expect(metaErrorTag(meta(10, 2018278))).toBe('meta_10_2018278')
    expect(metaErrorTag(new MetaError('x', 502, null, null, null))).toBe('http_502')
    expect(metaErrorTag(new Error('x'))).toBe('network')
  })
})

describe('the Instagram connect’s way back', () => {
  test('the portal page or the app’s deep link', () => {
    expect(connectReturnUrl('web', 'https://vendor.detlio.com', { ok: true, pending: 'abc_DEF-123' })).toBe(
      'https://vendor.detlio.com/book/enquiries/connect?ig=finish&pending=abc_DEF-123'
    )
    expect(connectReturnUrl('app', 'https://vendor.detlio.com', { ok: true, pending: 'p1' })).toBe(
      'detliogarages://book/enquiries/connect?ig=finish&pending=p1'
    )
    expect(connectReturnUrl('app', 'https://vendor.detlio.com', { ok: false, error: 'ig_cancelled' })).toBe(
      'detliogarages://book/enquiries/connect?error=ig_cancelled'
    )
  })

  test('#200 and #10 during the connect', () => {
    expect(connectErrorFor(meta(200))).toBe('ig_messages_off')
    expect(connectErrorFor(meta(10))).toBe('ig_not_professional')
    expect(connectErrorFor(new Error('x'))).toBe('ig_failed')
  })
})
