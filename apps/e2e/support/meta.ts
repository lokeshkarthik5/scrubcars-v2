/**
 * Meta's side of Enquiries part B (0089) for the specs: webhooks signed the
 * way Meta signs them (HMAC-SHA256 of the raw body with the app secret, in
 * X-Hub-Signature-256), the signed_request Meta posts to the deauthorize and
 * data-deletion callbacks, and the fake Graph API's outbox (META_FAKE).
 *
 * Written apart from the server's own code on purpose: if the two ever
 * disagreed about a signature, a spec should fail rather than agree with it.
 * The secrets are the test-only ones in .env.e2e.
 */
import { createHmac } from 'node:crypto'
import type { APIRequestContext } from '@playwright/test'
import { API } from './auth'

export type MetaApp = 'instagram' | 'whatsapp'

const SECRETS: Record<MetaApp, string> = {
  instagram: process.env.IG_META_APP_SECRET ?? '',
  whatsapp: process.env.WA_META_APP_SECRET ?? '',
}

export const META_VERIFY_TOKEN = process.env.META_WEBHOOK_VERIFY_TOKEN ?? ''
export const WEBHOOK = `${API}/api/v1/webhooks/meta`

/** `sha256=<hex>` over the exact bytes sent. */
export function hubSignature(raw: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`
}

/** Post a webhook as Meta would: the body as a string, signed with that app's secret (or the signature given). */
export async function postWebhook(
  request: APIRequestContext,
  app: MetaApp,
  payload: unknown,
  signature?: string
) {
  const raw = JSON.stringify(payload)
  return request.post(WEBHOOK, {
    data: raw,
    headers: {
      'content-type': 'application/json',
      'x-hub-signature-256': signature ?? hubSignature(raw, SECRETS[app]),
    },
  })
}

/** Meta's signed_request: base64url(HMAC-SHA256 of the payload part) + "." + base64url(JSON). */
export function signedRequest(
  app: MetaApp,
  payload: Record<string, unknown>,
  secret = SECRETS[app]
): string {
  const body = Buffer.from(
    JSON.stringify({ algorithm: 'HMAC-SHA256', issued_at: Math.floor(Date.now() / 1000), ...payload })
  ).toString('base64url')
  const signature = createHmac('sha256', secret).update(body).digest('base64url')
  return `${signature}.${body}`
}

export interface OutboxEntry {
  id: string
  channel: MetaApp
  from: string
  to: string
  as: 'dm' | 'private_reply' | 'public_reply' | 'text' | 'template'
  text: string | null
  template: { name: string; params: string[] } | null
  at: string
}

/** What the fake Graph API was asked to send to one contact (an IGSID, a comment id or a wa_id), oldest first. */
export async function outbox(request: APIRequestContext, to: string): Promise<OutboxEntry[]> {
  const res = await request.get(`${API}/api/v1/fake-meta/outbox`, { params: { to } })
  if (!res.ok()) throw new Error(`fake-meta outbox → ${res.status()}`)
  return (await res.json()).data as OutboxEntry[]
}

// ─── Payloads, shaped as Meta sends them ─────────────────────────────────────

const nowSeconds = () => Math.floor(Date.now() / 1000)

export const ig = {
  dm: (account: string, from: string, mid: string, text: string) => ({
    object: 'instagram',
    entry: [
      {
        id: account,
        time: Date.now(),
        messaging: [{ sender: { id: from }, recipient: { id: account }, timestamp: Date.now(), message: { mid, text } }],
      },
    ],
  }),
  comment: (account: string, from: string, commentId: string, text: string, username: string) => ({
    object: 'instagram',
    entry: [
      {
        id: account,
        time: nowSeconds(),
        changes: [{ field: 'comments', value: { id: commentId, text, from: { id: from, username }, media: { id: '18000000000000001' } } }],
      },
    ],
  }),
}

const waChange = (waba: string, phoneId: string, field: string, value: Record<string, unknown>) => ({
  object: 'whatsapp_business_account',
  entry: [{ id: waba, changes: [{ field, value: { messaging_product: 'whatsapp', metadata: { phone_number_id: phoneId }, ...value } }] }],
})

export const wa = {
  text: (waba: string, phoneId: string, waId: string, id: string, text: string, name: string) =>
    waChange(waba, phoneId, 'messages', {
      contacts: [{ profile: { name }, wa_id: waId, user_id: `IN.${waId}` }],
      messages: [{ from: waId, from_user_id: `IN.${waId}`, id, timestamp: String(nowSeconds()), type: 'text', text: { body: text } }],
    }),
  status: (waba: string, phoneId: string, messageId: string, status: 'sent' | 'delivered' | 'read', to: string) =>
    waChange(waba, phoneId, 'messages', {
      statuses: [{ id: messageId, status, timestamp: String(nowSeconds()), recipient_id: to }],
    }),
  /** A message the garage typed in the WhatsApp Business app (coexistence). */
  echo: (waba: string, phoneId: string, to: string, id: string, text: string) =>
    waChange(waba, phoneId, 'smb_message_echoes', {
      message_echoes: [{ from: '919800000000', to, id, timestamp: String(nowSeconds()), type: 'text', text: { body: text } }],
    }),
  templateStatus: (waba: string, phoneId: string, name: string, event: 'APPROVED' | 'REJECTED') =>
    waChange(waba, phoneId, 'message_template_status_update', {
      event,
      message_template_name: name,
      message_template_id: 1,
      message_template_language: 'en',
    }),
}
