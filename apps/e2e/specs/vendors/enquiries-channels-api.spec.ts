/**
 * Enquiries part B (0089): Instagram and WhatsApp against the real database
 * and the real server, with Meta's side played by the API's own fake Graph
 * API (META_FAKE, .env.e2e). The server's unit tests try every rule with
 * the repository patched out, so this is where 0089_enquiry_channels, the
 * repository's SQL, the webhook inbox and the background read are proved.
 *
 * CHANNELS' two garages (ids 8700–8799), both in the Enquiries pilot: one
 * open round the clock, one closed every day. Every contact (an IGSID, a
 * comment, a wa_id) carries this try's stamp, so a retry never meets the
 * first try's rows. Each test connects what it needs first: connecting
 * again is harmless.
 */
import type { APIRequestContext } from '@playwright/test'
import { test, expect } from '../../support/fixtures'
import { API, loginViaApi } from '../../support/auth'
import { sql } from '../../support/db'
import { CHANNELS } from '../../support/seed-ids'
import {
  META_VERIFY_TOKEN,
  WEBHOOK,
  hubSignature,
  ig,
  outbox,
  postWebhook,
  signedRequest,
  wa,
} from '../../support/meta'

const BASE = '/api/v1/vendors/me/book/enquiries'
const OPEN = CHANNELS.open
const CLOSED = CHANNELS.closed
const at = (garageId: string) => ({ 'x-vendor-id': garageId })
/** Where the Instagram connect sends the garage back (VENDOR_SITE_URL, .env.e2e). */
const VENDOR_SITE = process.env.VENDOR_SITE_URL ?? 'http://localhost:3001'

/** Digits for this try: Meta's ids are numeric. */
const stamp = () => `${Date.now()}${Math.floor(Math.random() * 1e4).toString().padStart(4, '0')}`
/** A wa_id for this try: an Indian mobile (91 98xxxxxxxx), never a seeded user's (90000…). */
const waIdFor = (s: string) => `9198${s.slice(-8)}`
/** An IST day, `days` from today. */
const istDay = (days: number) =>
  new Date(Date.now() + 330 * 60_000 + days * 86_400_000).toISOString().slice(0, 10)

let openOwner: APIRequestContext
let closedOwner: APIRequestContext

test.beforeAll(async () => {
  openOwner = await loginViaApi(OPEN.owner.phone, 'vendor')
  closedOwner = await loginViaApi(CLOSED.owner.phone, 'vendor')
})

test.afterAll(async () => {
  await openOwner?.dispose()
  await closedOwner?.dispose()
})

async function data<T = any>(res: Awaited<ReturnType<APIRequestContext['get']>>): Promise<T> {
  expect(res.ok(), `${res.url()} → ${res.status()} ${await res.text()}`).toBe(true)
  return (await res.json()).data as T
}

/**
 * An Instagram login up to the redirect back: the start URL (Meta's dialog,
 * here the fake's), the dialog's redirect with a code naming the account,
 * then the API's callback, which sends the browser back to the portal with
 * a one-time pending id (nothing is connected yet).
 */
async function instagramLogin(request: APIRequestContext, owner: APIRequestContext, garageId: string, account: string): Promise<string> {
  const start = await data<{ url: string }>(
    await owner.post(`${BASE}/connect/instagram/start`, { headers: at(garageId), data: { return: 'web' } })
  )
  const dialog = new URL(start.url)
  expect(dialog.searchParams.get('response_type')).toBe('code')
  dialog.searchParams.set('fake_code', `ig-${account}`)
  const toCallback = await request.get(dialog.toString(), { maxRedirects: 0 })
  expect(toCallback.status()).toBe(302)
  const callback = toCallback.headers()['location']!
  expect(callback).toContain('/api/v1/meta/instagram/callback?code=')
  const back = await request.get(callback, { maxRedirects: 0 })
  expect(back.status()).toBe(302)
  const location = back.headers()['location']!
  expect(location.startsWith(`${VENDOR_SITE}/book/enquiries/connect?ig=finish&pending=`), location).toBe(true)
  const pending = new URL(location).searchParams.get('pending')!
  expect(pending).toMatch(/^[A-Za-z0-9_-]{43}$/)
  return pending
}

/** Instagram connected through the whole login, finished by the garage's owner signed in. */
async function connectInstagram(request: APIRequestContext, owner: APIRequestContext, garageId: string, account: string) {
  const pending = await instagramLogin(request, owner, garageId, account)
  const finished = await data(await owner.post(`${BASE}/connect/instagram/finish`, { headers: at(garageId), data: { pending } }))
  expect(finished.instagram).toMatchObject({ status: 'connected', account: { id: account } })
  const channels = await data(await owner.get(`${BASE}/channels`, { headers: at(garageId) }))
  expect(channels.instagram).toMatchObject({ status: 'connected', account: { id: account } })
  return channels
}

/** The enquiry Meta's webhook made for a contact, once the background read has run. */
async function enquiryIdFor(garageId: string, contact: { igUserId?: string; waId?: string }): Promise<string> {
  let id: string | undefined
  await expect
    .poll(
      async () => {
        const rows = contact.igUserId
          ? await sql<{ id: string }[]>`
              select id from garage_enquiries where vendor_id = ${garageId} and ig_user_id = ${contact.igUserId}`
          : await sql<{ id: string }[]>`
              select id from garage_enquiries where vendor_id = ${garageId} and wa_id = ${contact.waId!}`
        id = rows[0]?.id
        return rows.length
      },
      { timeout: 15_000 }
    )
    .toBe(1)
  return id!
}

async function detail(owner: APIRequestContext, garageId: string, id: string) {
  return data(await owner.get(`${BASE}/${id}`, { headers: at(garageId) }))
}

test.describe('Enquiries: Instagram and WhatsApp (0089)', () => {
  test('Meta’s handshake answers the right token only; a bad signature, or the other app’s secret, is refused', async ({
    request,
  }) => {
    const ok = await request.get(WEBHOOK, {
      params: { 'hub.mode': 'subscribe', 'hub.verify_token': META_VERIFY_TOKEN, 'hub.challenge': '424242' },
    })
    expect(ok.status()).toBe(200)
    expect(await ok.text()).toBe('424242')
    const wrong = await request.get(WEBHOOK, {
      params: { 'hub.mode': 'subscribe', 'hub.verify_token': 'not-the-token', 'hub.challenge': '1' },
    })
    expect(wrong.status()).toBe(403)

    const s = stamp()
    const dm = ig.dm(OPEN.igAccount, s, `m.${s}`, 'hello')
    expect((await postWebhook(request, 'instagram', dm, 'sha256=00')).status()).toBe(401)
    // Signed with the Instagram app's secret, but a WhatsApp event: refused too.
    const raw = JSON.stringify(wa.text(OPEN.waba, OPEN.waPhoneId, waIdFor(s), `wamid.${s}`, 'hi', 'Karthik'))
    const crossed = await request.post(WEBHOOK, {
      data: raw,
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': hubSignature(raw, process.env.IG_META_APP_SECRET ?? '') },
    })
    expect(crossed.status()).toBe(401)
    const stored = await sql`select 1 from meta_webhook_events where payload::text like ${`%${s}%`}`
    expect(stored).toHaveLength(0)
  })

  test('Instagram: connected through the login; a DM becomes an enquiry the AI read; a reply lands in Meta’s outbox; Meta’s resend is kept once', async ({
    request,
  }) => {
    await connectInstagram(request, openOwner, OPEN.garage.id, OPEN.igAccount)
    const s = stamp()
    const dm = ig.dm(OPEN.igAccount, s, `m.${s}.1`, 'Ceramic coating for my Creta tomorrow?')
    const res = await postWebhook(request, 'instagram', dm)
    expect(res.status()).toBe(200)
    expect(await res.json()).toEqual({ received: true })
    // Meta delivers it again: the same message once.
    expect((await postWebhook(request, 'instagram', dm)).status()).toBe(200)

    const id = await enquiryIdFor(OPEN.garage.id, { igUserId: s })
    await expect.poll(async () => (await detail(openOwner, OPEN.garage.id, id)).enquiry.car, { timeout: 15_000 }).toBe('Creta')
    const seen = await detail(openOwner, OPEN.garage.id, id)
    expect(seen.enquiry).toMatchObject({ source: 'instagram_dm', status: 'new', onChannel: true, name: 'Insta Customer' })
    expect(seen.messages.filter((m: any) => m.direction === 'in')).toHaveLength(1)
    expect(seen.channel).toMatchObject({ name: 'instagram', connection: 'connected', canReply: true, replyAs: 'dm' })

    const reply = { text: `Ceramic for a Creta is ₹14,999 (${s}).`, clientId: `e2e-ch-${s}` }
    const replied = await data(await openOwner.post(`${BASE}/${id}/reply`, { headers: at(OPEN.garage.id), data: reply }))
    expect(replied.enquiry.status).toBe('replied')
    // The same clientId again (a retry from the phone): sent once.
    await data(await openOwner.post(`${BASE}/${id}/reply`, { headers: at(OPEN.garage.id), data: reply }))
    const sent = await outbox(request, s)
    expect(sent).toEqual([expect.objectContaining({ channel: 'instagram', from: OPEN.igAccount, as: 'dm', text: reply.text })])
    const out = (await detail(openOwner, OPEN.garage.id, id)).messages.filter((m: any) => m.direction === 'out')
    expect(out).toEqual([expect.objectContaining({ body: reply.text, replyKind: 'dm', status: 'sent' })])

    // Instagram's echo of that reply is folded into the same line.
    const echo = {
      object: 'instagram',
      entry: [{ id: OPEN.igAccount, messaging: [{ sender: { id: OPEN.igAccount }, recipient: { id: s }, timestamp: Date.now(), message: { mid: sent[0]!.id, text: reply.text, is_echo: true } }] }],
    }
    expect((await postWebhook(request, 'instagram', echo)).status()).toBe(200)
    await expect
      .poll(async () => (await sql`select processed_at from meta_webhook_events where payload::text like ${`%${sent[0]!.id}%`}`)[0]?.processed_at ?? null, { timeout: 15_000 })
      .not.toBeNull()
    expect((await detail(openOwner, OPEN.garage.id, id)).messages.filter((m: any) => m.direction === 'out')).toHaveLength(1)
  })

  test('a “price?” comment: the private-reply DM with the garage’s link, and the public reply, once', async ({ request }) => {
    await connectInstagram(request, openOwner, OPEN.garage.id, OPEN.igAccount)
    const s = stamp()
    const commentId = `179${s}`
    const comment = ig.comment(OPEN.igAccount, s, commentId, 'Price for ceramic?', `karthik_${s.slice(-6)}`)
    expect((await postWebhook(request, 'instagram', comment)).status()).toBe(200)
    const id = await enquiryIdFor(OPEN.garage.id, { igUserId: s })

    await expect.poll(async () => (await outbox(request, commentId)).length, { timeout: 15_000 }).toBe(2)
    const sent = await outbox(request, commentId)
    expect(sent.find((m) => m.as === 'private_reply')?.text).toContain(`/garage/${OPEN.garage.id}`)
    expect(sent.find((m) => m.as === 'public_reply')?.text).toBe('Sent you a DM with the prices.')
    const seen = await detail(openOwner, OPEN.garage.id, id)
    expect(seen.enquiry).toMatchObject({ source: 'instagram_comment', handle: `karthik_${s.slice(-6)}` })
    // Automatic messages don't count as the garage replying.
    expect(seen.enquiry.status).toBe('new')
    expect(seen.messages.filter((m: any) => m.automation === 'price_comment').map((m: any) => m.replyKind).sort()).toEqual([
      'private_reply',
      'public_reply',
    ])

    // Delivered again: nothing more goes.
    await postWebhook(request, 'instagram', comment)
    await expect
      .poll(async () => (await sql`select count(*)::int as n from meta_webhook_events where payload::text like ${`%${commentId}%`} and processed_at is null`)[0]!.n, { timeout: 15_000 })
      .toBe(0)
    expect(await outbox(request, commentId)).toHaveLength(2)
  })

  test('WhatsApp (coexistence): connected, a message, a reply, delivered and read, an echo from the Business app, a template approved, and the confirmation on Book it', async ({
    request,
  }) => {
    const connected = await data(
      await openOwner.post(`${BASE}/connect/whatsapp/complete`, {
        headers: at(OPEN.garage.id),
        data: { code: `wa-${stamp()}`, waba_id: OPEN.waba, phone_number_id: OPEN.waPhoneId, event: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' },
      })
    )
    expect(connected.whatsapp).toMatchObject({ status: 'connected', account: { id: OPEN.waPhoneId, onBusinessApp: true } })
    expect(connected.whatsapp.templates.map((t: any) => t.name).sort()).toEqual(['detlio_booking_confirmed', 'detlio_booking_reminder'])
    // Never a token or Meta's user id in what the apps see.
    expect(JSON.stringify(connected)).not.toMatch(/fake-token|metaUserId|token/i)

    const s = stamp()
    const waId = waIdFor(s)
    const name = `Karthik ${s.slice(-4)}`
    expect((await postWebhook(request, 'whatsapp', wa.text(OPEN.waba, OPEN.waPhoneId, waId, `wamid.in.${s}`, 'Foam wash this week?', name))).status()).toBe(200)
    const id = await enquiryIdFor(OPEN.garage.id, { waId })
    const seen = await detail(openOwner, OPEN.garage.id, id)
    expect(seen.enquiry).toMatchObject({ source: 'whatsapp', phone: waId.slice(2), name, onChannel: true })
    expect(seen.channel).toMatchObject({ name: 'whatsapp', canReply: true })

    const reply = { text: `Yes, foam wash is ₹600 (${s}).`, clientId: `e2e-wa-${s}` }
    await data(await openOwner.post(`${BASE}/${id}/reply`, { headers: at(OPEN.garage.id), data: reply }))
    const [sent] = await outbox(request, waId)
    expect(sent).toMatchObject({ channel: 'whatsapp', from: OPEN.waPhoneId, as: 'text', text: reply.text })

    // Read arrives before delivered: status only moves forward.
    await postWebhook(request, 'whatsapp', wa.status(OPEN.waba, OPEN.waPhoneId, sent!.id, 'read', waId))
    await postWebhook(request, 'whatsapp', wa.status(OPEN.waba, OPEN.waPhoneId, sent!.id, 'delivered', waId))
    await expect
      .poll(async () => (await detail(openOwner, OPEN.garage.id, id)).messages.find((m: any) => m.body === reply.text)?.status, { timeout: 15_000 })
      .toBe('read')

    // Typed in the WhatsApp Business app on the garage's phone.
    await postWebhook(request, 'whatsapp', wa.echo(OPEN.waba, OPEN.waPhoneId, waId, `wamid.echo.${s}`, `See you then (${s})`))
    await expect
      .poll(async () => (await detail(openOwner, OPEN.garage.id, id)).messages.some((m: any) => m.direction === 'out' && m.body === `See you then (${s})`), { timeout: 15_000 })
      .toBe(true)

    await postWebhook(request, 'whatsapp', wa.templateStatus(OPEN.waba, OPEN.waPhoneId, 'detlio_booking_confirmed', 'APPROVED'))
    await expect
      .poll(async () => {
        const channels = await data(await openOwner.get(`${BASE}/channels`, { headers: at(OPEN.garage.id) }))
        return channels.whatsapp.templates.find((t: any) => t.name === 'detlio_booking_confirmed')?.status
      }, { timeout: 15_000 })
      .toBe('APPROVED')

    // Book it: the confirmation goes on WhatsApp, as text while the 24 hours are open.
    const day = istDay(2)
    const slots = await data(await openOwner.get(`${BASE}/${id}/slots`, { headers: at(OPEN.garage.id), params: { date: day, serviceIds: OPEN.wash.id } }))
    expect(slots.slots.length).toBeGreaterThan(0)
    await data(
      await openOwner.post(`${BASE}/${id}/book`, {
        headers: at(OPEN.garage.id),
        data: { clientId: `e2e-wabk-${s}`, serviceIds: [OPEN.wash.id], date: day, slot: slots.slots[0], payment: 'garage' },
      })
    )
    await expect.poll(async () => (await outbox(request, waId)).length, { timeout: 15_000 }).toBe(2)
    const confirmation = (await outbox(request, waId)).at(-1)!
    expect(confirmation).toMatchObject({ as: 'text' })
    expect(confirmation.text).toMatch(new RegExp(`^Hi Karthik, your ${OPEN.wash.name} at ${OPEN.garage.name} is booked for .+\\. See you then!$`))
    const booked = await detail(openOwner, OPEN.garage.id, id)
    expect(booked.enquiry.status).toBe('booked')
    expect(booked.messages.at(-1)).toMatchObject({ automation: 'booking_confirmation', body: confirmation.text })
  })

  test('closed hours: the garage’s own words once, with when it opens; then Meta’s data deletion takes the messages and ids', async ({
    request,
  }) => {
    await connectInstagram(request, closedOwner, CLOSED.garage.id, CLOSED.igAccount)
    const s = stamp()
    await postWebhook(request, 'instagram', ig.dm(CLOSED.igAccount, s, `m.${s}.1`, 'Are you open?'))
    const id = await enquiryIdFor(CLOSED.garage.id, { igUserId: s })
    await expect.poll(async () => (await outbox(request, s)).length, { timeout: 15_000 }).toBe(1)
    expect((await outbox(request, s))[0]!.text).toBe(
      `Hi Insta, thanks for your message! ${CLOSED.garage.name} is closed right now. We open soon and will reply then.`
    )
    // Again within 12 hours: no second reply.
    await postWebhook(request, 'instagram', ig.dm(CLOSED.igAccount, s, `m.${s}.2`, 'Hello??'))
    await expect
      .poll(async () => (await detail(closedOwner, CLOSED.garage.id, id)).messages.filter((m: any) => m.direction === 'in').length, { timeout: 15_000 })
      .toBe(2)
    expect(await outbox(request, s)).toHaveLength(1)

    // The person behind the garage's Instagram asks Meta to delete their data.
    // Meta may name them by debug_token's app-scoped id rather than /me's: both are kept.
    const [{ meta_user_id: meId, meta_user_ids: ids }] = await sql<{ meta_user_id: string; meta_user_ids: string[] }[]>`
      select meta_user_id, meta_user_ids from garage_channel_connections where vendor_id = ${CLOSED.garage.id} and channel = 'instagram'`
    expect(meId).toMatch(/^\d+$/)
    expect(ids).toHaveLength(2)
    const metaUserId = ids.find((x) => x !== meId)!
    const forged = await request.post(`${API}/api/v1/meta/instagram/data-deletion`, {
      form: { signed_request: signedRequest('instagram', { user_id: metaUserId }, 'not-the-secret') },
    })
    expect(forged.status()).toBe(400)
    const res = await request.post(`${API}/api/v1/meta/instagram/data-deletion`, {
      form: { signed_request: signedRequest('instagram', { user_id: metaUserId }) },
    })
    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.confirmation_code).toMatch(/^[a-f0-9]{20}$/)
    expect(body.url).toBe(`${API}/api/v1/meta/data-deletion/${body.confirmation_code}`)
    const status = await request.get(body.url)
    expect((await status.json()).data).toMatchObject({ status: 'complete' })

    const after = await detail(closedOwner, CLOSED.garage.id, id)
    expect(after.messages.filter((m: any) => m.channel === 'instagram')).toHaveLength(0)
    expect(after.enquiry.onChannel).toBe(false)
    const [scrubbed] = await sql<{ contact_name: string | null; handle: string | null; ai_fields: unknown }[]>`
      select contact_name, handle, ai_fields from garage_enquiries where id = ${id}`
    expect(scrubbed).toMatchObject({ contact_name: null, handle: null, ai_fields: null })
    expect((await sql`select count(*)::int as n from meta_webhook_events where payload::text like ${`%m.${s}.%`}`)[0]!.n).toBe(0)
    // An id matching no connection: answered, and kept pending for ops.
    const unmatched = await request.post(`${API}/api/v1/meta/instagram/data-deletion`, {
      form: { signed_request: signedRequest('instagram', { user_id: `9${s}` }) },
    })
    const pendingStatus = await request.get((await unmatched.json()).url)
    expect((await pendingStatus.json()).data).toMatchObject({ status: 'pending', completedAt: null })
    const channels = await data(await closedOwner.get(`${BASE}/channels`, { headers: at(CLOSED.garage.id) }))
    expect(channels.instagram).toMatchObject({ status: 'disconnected', account: null })
  })

  test('connect hijack: a forwarded Instagram login can’t be finished by another garage, and is spent', async ({ request }) => {
    const pending = await instagramLogin(request, openOwner, OPEN.garage.id, OPEN.igAccount)
    const [row] = await sql<{ vendor_id: string; sealed: string; used_at: Date | null }[]>`
      select vendor_id, sealed, used_at from meta_connect_pending where channel = 'instagram' order by created_at desc limit 1`
    expect(row).toMatchObject({ vendor_id: OPEN.garage.id, used_at: null })
    expect(row!.sealed).not.toContain('fake-token')
    const hijack = await closedOwner.post(`${BASE}/connect/instagram/finish`, { headers: at(CLOSED.garage.id), data: { pending } })
    expect(hijack.status()).toBe(403)
    expect((await hijack.json()).code).toBe('ENQUIRY_CONNECT_OTHER_GARAGE')
    const closed = await data(await closedOwner.get(`${BASE}/channels`, { headers: at(CLOSED.garage.id) }))
    expect(closed.instagram.account?.id ?? null).not.toBe(OPEN.igAccount)
    const late = await openOwner.post(`${BASE}/connect/instagram/finish`, { headers: at(OPEN.garage.id), data: { pending } })
    expect(late.status()).toBe(410)
    expect((await late.json()).code).toBe('ENQUIRY_CONNECT_EXPIRED')
    // The owner connects again; the second login finishes once.
    await connectInstagram(request, openOwner, OPEN.garage.id, OPEN.igAccount)
  })

  test('WhatsApp outside the app: the handoff page keeps a pending id; only this garage’s owner finishes it, once; a number not on the WABA is refused', async ({
    request,
  }) => {
    const config = await data<{ handoff: string }>(await openOwner.post(`${BASE}/connect/whatsapp/config`, { headers: at(OPEN.garage.id) }))
    const peek = await data(await request.post(`${API}/api/v1/meta/whatsapp/handoff`, { data: { handoff: config.handoff } }))
    expect(peek).toMatchObject({ garage: OPEN.garage.name })
    const finish = { code: `wa-${stamp()}`, waba_id: OPEN.waba, phone_number_id: OPEN.waPhoneId, event: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' }
    const kept = await data<{ pending: string; appUrl: string; garage: string }>(
      await request.post(`${API}/api/v1/meta/whatsapp/complete`, { data: { handoff: config.handoff, ...finish } })
    )
    expect(kept).toMatchObject({ garage: OPEN.garage.name, appUrl: `detliogarages://book/enquiries/connect?wa=finish&pending=${kept.pending}` })
    expect(JSON.stringify(kept)).not.toMatch(/fake-token/)
    const used = await request.post(`${API}/api/v1/meta/whatsapp/complete`, { data: { handoff: config.handoff, ...finish } })
    expect(used.status()).toBe(410)

    const hijack = await closedOwner.post(`${BASE}/connect/whatsapp/finish`, { headers: at(CLOSED.garage.id), data: { pending: kept.pending } })
    expect(hijack.status()).toBe(403)
    expect((await hijack.json()).code).toBe('ENQUIRY_CONNECT_OTHER_GARAGE')
    expect((await openOwner.post(`${BASE}/connect/whatsapp/finish`, { headers: at(OPEN.garage.id), data: { pending: kept.pending } })).status()).toBe(410)

    // Again, finished by the owner.
    const again = await data<{ handoff: string }>(await openOwner.post(`${BASE}/connect/whatsapp/config`, { headers: at(OPEN.garage.id) }))
    const kept2 = await data<{ pending: string }>(
      await request.post(`${API}/api/v1/meta/whatsapp/complete`, { data: { handoff: again.handoff, ...finish, code: `wa-${stamp()}` } })
    )
    const done = await data(await openOwner.post(`${BASE}/connect/whatsapp/finish`, { headers: at(OPEN.garage.id), data: { pending: kept2.pending } }))
    expect(done.whatsapp).toMatchObject({ status: 'connected', account: { id: OPEN.waPhoneId } })
    expect((await openOwner.post(`${BASE}/connect/whatsapp/finish`, { headers: at(OPEN.garage.id), data: { pending: kept2.pending } })).status()).toBe(410)

    const mismatch = await openOwner.post(`${BASE}/connect/whatsapp/complete`, {
      headers: at(OPEN.garage.id),
      data: { ...finish, code: `wa-${stamp()}`, phone_number_id: '1087000000000099' },
    })
    expect(mismatch.status()).toBe(409)
    expect((await mismatch.json()).code).toBe('ENQUIRY_WA_NUMBER_MISMATCH')
  })

  test('disconnect: Instagram unsubscribed, the thread kept, and its webhooks dropped', async ({ request }) => {
    await connectInstagram(request, openOwner, OPEN.garage.id, OPEN.igAccount)
    const s = stamp()
    await postWebhook(request, 'instagram', ig.dm(OPEN.igAccount, s, `m.${s}.1`, 'hello'))
    const id = await enquiryIdFor(OPEN.garage.id, { igUserId: s })

    const off = await data(await openOwner.post(`${BASE}/channels/instagram/disconnect`, { headers: at(OPEN.garage.id) }))
    expect(off.instagram).toMatchObject({ status: 'disconnected', account: null })
    const [row] = await sql<{ token_ciphertext: string | null }[]>`
      select token_ciphertext from garage_channel_connections where vendor_id = ${OPEN.garage.id} and channel = 'instagram'`
    expect(row!.token_ciphertext).toBeNull()

    expect((await postWebhook(request, 'instagram', ig.dm(OPEN.igAccount, s, `m.${s}.2`, 'still there?'))).status()).toBe(200)
    await expect
      .poll(async () => (await sql`select count(*)::int as n from meta_webhook_events where payload::text like ${`%m.${s}.2%`} and processed_at is null`)[0]!.n, { timeout: 15_000 })
      .toBe(0)
    const seen = await detail(openOwner, OPEN.garage.id, id)
    expect(seen.messages.map((m: any) => m.body)).toEqual(['hello'])
    expect(seen.channel).toMatchObject({ connection: 'disconnected', canReply: false })

    // Connected again for the next run's tests.
    await connectInstagram(request, openOwner, OPEN.garage.id, OPEN.igAccount)
  })
})
