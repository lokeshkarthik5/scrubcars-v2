import { createHash } from 'node:crypto'
import { Hono, type Context } from 'hono'
import { env } from '../../lib/env.js'
import { notFoundUnless } from '../../middleware/feature-switch.middleware.js'

/**
 * META_FAKE (E2E only; readTestFake refuses it in production): a stand-in
 * for the slice of Meta's Graph API and login dialog Enquiries uses,
 * mounted at /api/v1/fake-meta. graphConfig() points here while it is on.
 *
 * Codes the specs choose (the dialog passes `fake_code` through, or a spec
 * calls the callback with one):
 *
 *   ig-<id>              one Instagram account, <id>
 *   ig-<id>-<id2>        two accounts: the owner picks
 *   ig-none              no account
 *   ig-off               the account has "Allow access to messages" off (#200)
 *   wa-<anything>        a WhatsApp Embedded Signup code
 *   wa-pinmismatch…      registering the number fails as a PIN mismatch (133005)
 *
 * A WABA's phone numbers (GET /<waba>/phone_numbers) are the WABA's id + 1:
 * any other phone_number_id is "not on the account". debug_token names the
 * person by an app-scoped id that differs from /me's (as Meta's may).
 *   bad                  Meta refuses the code
 *
 * A message whose text has [fail-window] is refused as outside the window,
 * [fail-auth] as a dead token, [fail-rate] as too many. Everything sent is
 * kept in the outbox (GET /outbox), newest last.
 */

interface OutboxEntry {
  id: string
  channel: 'instagram' | 'whatsapp'
  /** The garage's account or number. */
  from: string
  /** IGSID, comment id, wa_id or BSUID. */
  to: string
  as: 'dm' | 'private_reply' | 'public_reply' | 'text' | 'template'
  text: string | null
  template: { name: string; params: string[] } | null
  at: string
}

const outbox: OutboxEntry[] = []
const templates = new Map<string, Array<{ id: string; name: string; status: string; category: string; language: string }>>()
const OUTBOX_MAX = 2000
let counter = 0

const digits = (value: string) => BigInt(`0x${createHash('sha256').update(value).digest('hex').slice(0, 12)}`).toString().slice(0, 15)

function metaError(c: Context, status: 400 | 401 | 403, code: number, subcode: number | null, message: string) {
  return c.json({ error: { message, type: 'OAuthException', code, ...(subcode ? { error_subcode: subcode } : {}), fbtrace_id: 'fake' } }, status)
}

function token(c: Context): string | null {
  const header = c.req.header('authorization') ?? ''
  return header.startsWith('Bearer ') ? header.slice(7) : null
}

/** The code a token was made from: the fake's tokens are "fake-token.<code>". */
const codeOf = (bearer: string | null) => (bearer?.startsWith('fake-token.') ? bearer.slice('fake-token.'.length) : '')

function failureIn(text: string | null | undefined): [400 | 401, number, number | null] | null {
  if (!text) return null
  if (text.includes('[fail-window]')) return [400, 10, 2018278]
  if (text.includes('[fail-auth]')) return [401, 190, 463]
  if (text.includes('[fail-rate]')) return [400, 130429, null]
  if (text.includes('[fail-131047]')) return [400, 131047, null]
  return null
}

function keep(entry: Omit<OutboxEntry, 'id' | 'at'>, prefix: string) {
  const id = `${prefix}${Date.now().toString(36)}${(++counter).toString(36)}`
  outbox.push({ ...entry, id, at: new Date().toISOString() })
  if (outbox.length > OUTBOX_MAX) outbox.splice(0, outbox.length - OUTBOX_MAX)
  return id
}

export const fakeMetaRoutes = new Hono()

fakeMetaRoutes.use('*', notFoundUnless(() => env.metaFake))

// What a spec reads back: everything sent, or only to one contact.
fakeMetaRoutes.get('/outbox', (c) => {
  const to = c.req.query('to')
  return c.json({ data: to ? outbox.filter((entry) => entry.to === to) : outbox })
})

// The login dialog: straight back to the redirect URI with a code.
fakeMetaRoutes.get('/:version/dialog/oauth', (c) => {
  const redirect = c.req.query('redirect_uri')
  const state = c.req.query('state') ?? ''
  if (!redirect) return c.text('redirect_uri missing', 400)
  const code = c.req.query('fake_code') ?? `ig-${digits(state).slice(0, 14)}`
  return c.redirect(`${redirect}?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`, 302)
})

fakeMetaRoutes.get('/:version/oauth/access_token', (c) => {
  const code = c.req.query('code') ?? ''
  const secret = c.req.query('client_secret')
  if (!code || code === 'bad' || !secret) return metaError(c, 400, 100, 36007, 'Invalid verification code format.')
  return c.json({ access_token: `fake-token.${code}`, token_type: 'bearer' })
})

// debug_token, asked with the app's token: the person's app-scoped id (not /me's).
fakeMetaRoutes.get('/:version/debug_token', (c) => {
  const app = token(c)
  if (!app || !app.includes('|')) return metaError(c, 400, 190, null, 'Invalid app access token.')
  const input = c.req.query('input_token') ?? null
  return c.json({ data: { app_id: app.split('|')[0], is_valid: true, user_id: digits(`asid:${codeOf(input)}`) } })
})

fakeMetaRoutes.get('/:version/me', (c) => {
  const bearer = token(c)
  if (!bearer) return metaError(c, 401, 190, null, 'Invalid OAuth access token.')
  return c.json({ id: digits(`user:${codeOf(bearer)}`), client_business_id: digits(`business:${codeOf(bearer)}`) })
})

fakeMetaRoutes.get('/:version/me/assigned_instagram_accounts', (c) => {
  const code = codeOf(token(c))
  if (code === 'ig-none') return c.json({ data: [] })
  if (code === 'ig-off') return c.json({ data: [{ id: '17841400000000', username: 'e2e_messages_off' }] })
  const ids = code.replace(/^ig-/, '').split('-').filter((part) => /^\d+$/.test(part))
  return c.json({ data: ids.map((id) => ({ id, username: `e2e_garage_${id.slice(-6)}` })) })
})

fakeMetaRoutes.post('/:version/:id/subscribed_apps', (c) => {
  if (c.req.param('id') === '17841400000000') return metaError(c, 403, 200, null, 'Access to messages is off.')
  return c.json({ success: true })
})
fakeMetaRoutes.delete('/:version/:id/subscribed_apps', (c) => c.json({ success: true }))
fakeMetaRoutes.post('/:version/:id/register', (c) => {
  if (codeOf(token(c)).includes('pinmismatch')) return metaError(c, 400, 133005, null, 'Two step verification PIN Mismatch')
  return c.json({ success: true })
})

fakeMetaRoutes.get('/:version/:wabaId/phone_numbers', (c) => {
  if (!token(c)) return metaError(c, 401, 190, null, 'Invalid OAuth access token.')
  const waba = c.req.param('wabaId')
  return c.json({ data: /^\d+$/.test(waba) ? [{ id: (BigInt(waba) + 1n).toString() }] : [] })
})

fakeMetaRoutes.post('/:version/:id/messages', async (c) => {
  if (!token(c)) return metaError(c, 401, 190, null, 'Invalid OAuth access token.')
  const body = (await c.req.json().catch(() => ({}))) as Record<string, any>
  const from = c.req.param('id')
  if (body.messaging_product === 'whatsapp') {
    const to = String(body.to ?? body.recipient ?? '')
    const text = body.type === 'text' ? String(body.text?.body ?? '') : null
    const failure = failureIn(text)
    if (failure) return metaError(c, failure[0] as 400, failure[1], failure[2], 'Fake failure')
    const template =
      body.type === 'template'
        ? {
            name: String(body.template?.name ?? ''),
            params: (body.template?.components?.[0]?.parameters ?? []).map((p: { text?: string }) => String(p.text ?? '')),
          }
        : null
    const id = keep({ channel: 'whatsapp', from, to, as: template ? 'template' : 'text', text, template }, 'wamid.fake')
    return c.json({ messaging_product: 'whatsapp', contacts: [{ input: to, wa_id: to }], messages: [{ id }] })
  }
  const text = String(body.message?.text ?? '')
  const failure = failureIn(text)
  if (failure) return metaError(c, failure[0] as 400, failure[1], failure[2], 'Fake failure')
  const commentId = body.recipient?.comment_id
  const to = String(commentId ?? body.recipient?.id ?? '')
  const id = keep({ channel: 'instagram', from, to, as: commentId ? 'private_reply' : 'dm', text, template: null }, 'mid.fake')
  return c.json({ recipient_id: to, message_id: id })
})

fakeMetaRoutes.post('/:version/:commentId/replies', async (c) => {
  if (!token(c)) return metaError(c, 401, 190, null, 'Invalid OAuth access token.')
  const body = (await c.req.json().catch(() => ({}))) as { message?: string }
  const id = keep(
    { channel: 'instagram', from: 'comment', to: c.req.param('commentId'), as: 'public_reply', text: body.message ?? '', template: null },
    'cmt'
  )
  return c.json({ id })
})

fakeMetaRoutes.post('/:version/:wabaId/message_templates', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { name?: string; language?: string; category?: string }
  const list = templates.get(c.req.param('wabaId')) ?? []
  const made = { id: `tpl${++counter}`, name: String(body.name), status: 'PENDING', category: String(body.category ?? 'UTILITY'), language: String(body.language ?? 'en') }
  if (list.some((t) => t.name === made.name)) return metaError(c, 400, 100, 2388023, 'Template already exists')
  list.push(made)
  templates.set(c.req.param('wabaId'), list)
  return c.json({ id: made.id, status: made.status, category: made.category })
})

fakeMetaRoutes.get('/:version/:wabaId/message_templates', (c) => c.json({ data: templates.get(c.req.param('wabaId')) ?? [] }))

// A phone number's details, or an Instagram user's profile, by the fields asked.
fakeMetaRoutes.get('/:version/:id', (c) => {
  const fields = c.req.query('fields') ?? ''
  const id = c.req.param('id')
  if (fields.includes('display_phone_number')) {
    return c.json({
      id,
      display_phone_number: `+91 98400 ${id.slice(-5).padStart(5, '0')}`,
      verified_name: 'E2E Garage',
      is_on_biz_app: true,
      platform_type: 'CLOUD_API',
    })
  }
  return c.json({ id, name: 'Insta Customer', username: `cust_${id.slice(-6)}` })
})
