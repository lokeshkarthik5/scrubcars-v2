/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Enquiries part B (0089) through the real routes, auth and tenant
 * middleware, with Meta played by the module's own fake Graph API
 * (enquiry-channels.fake.ts, the one E2E uses) and the database by an
 * in-memory stand-in for the channels repository and the few Part A reads.
 *
 * What it holds the module to:
 *   - the pilot: 404 unless the server and the garage have Enquiries on;
 *     connecting and automations are the owner's, replying every seat's;
 *   - Instagram's login: a signed state, the code exchanged, one account
 *     connected or several to pick, Meta's #200/#10 as codes, an account on
 *     another garage refused; the token stored sealed;
 *   - webhooks: signed with the right app's secret or refused, stored and
 *     read after the answer, a delivery twice kept once;
 *   - ingest: DMs, echoes, comments (the garage's own skipped), WhatsApp
 *     messages, echoes, statuses, account and template updates; one push
 *     per burst with no name or text; the AI fills only empty fields;
 *   - replies: inside 24 h, a comment's one private reply, Meta's errors as
 *     Detlio's, a dead token marking the connection, idempotent on clientId;
 *   - automations: the price DM (+ public reply), closed hours (once),
 *     the booking confirmation (text, template or a note), the nudge;
 *   - WhatsApp's handoff (one use), coexistence (no register) vs a new
 *     number (registered, PIN sealed), templates tracked;
 *   - Meta's deauthorize and data deletion; the admin switch, audited.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { createHmac, randomBytes } from 'node:crypto'

process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test'

const { Hono } = await import('hono')
const { env } = await import('../../lib/env.js')
const { AppError } = await import('../../lib/errors.js')
const { signAccessToken, signAdminToken } = await import('../../lib/jwt.js')
const { makeSignedRequest } = await import('../../lib/meta-webhooks.js')
const { fakeEnquiryAi } = await import('../../lib/enquiry-ai.js')
const { membersRepository } = await import('../members/members.repository.js')
const { pushService } = await import('../push/push.service.js')
const { garageBookRepository } = await import('../garage-book/garage-book.repository.js')
const { enquiriesRepository } = await import('../enquiries/enquiries.repository.js')
const { enquiriesRoutes } = await import('../enquiries/enquiries.routes.js')
const { channelsRepository } = await import('./enquiry-channels.repository.js')
const routes = await import('./enquiry-channels.routes.js')
const { fakeMetaRoutes } = await import('./enquiry-channels.fake.js')
const { setGraphFetch } = await import('./enquiry-channels.meta.js')
const { setEnquiryAiClient, ingestService } = await import('./enquiry-channels.ingest.js')
const { automationsEngine, automationsOn } = await import('./enquiry-channels.automations.js')
const { channelHooks } = await import('./enquiry-channels.hooks.js')

const id = (n: number) => `e2e00000-0000-4000-8000-${String(n).padStart(12, '0')}`
const GARAGE = id(8790)
const OTHER_GARAGE = id(8791)
const PEOPLE = { owner: id(8792), operator: id(8793), otherOwner: id(8794) }
const SEATS = [
  { userId: PEOPLE.owner, vendorId: GARAGE, role: 'vendor_admin' as const, name: 'Ravi Kumar' },
  { userId: PEOPLE.operator, vendorId: GARAGE, role: 'vendor_operator' as const, name: 'Suresh M' },
  { userId: PEOPLE.otherOwner, vendorId: OTHER_GARAGE, role: 'vendor_admin' as const, name: 'Other' },
]
const IG_SECRET = 'ig-app-secret-for-route-tests'
const WA_SECRET = 'wa-app-secret-for-route-tests'
const VERIFY = 'verify-token-for-route-tests'
const IG_ACCOUNT = '17841400000101'
const WABA = '102290129340301'
// The fake Meta lists one number on a WABA: the WABA's id + 1.
const PHONE_ID = '102290129340302'

type Patchable = Record<string, unknown>
const originals: Array<[Patchable, string, unknown]> = []
function patch(target: object, key: string, value: unknown) {
  const object = target as Patchable
  originals.push([object, key, object[key]])
  object[key] = value
}
const envValues = env as unknown as Record<string, unknown>
const ENV_KEYS = [
  'garageBook', 'enquiries', 'metaFake', 'metaFakeBaseUrl', 'igMetaAppId', 'igMetaAppSecret', 'igLoginConfigId',
  'igRedirectUri', 'waMetaAppId', 'waMetaAppSecret', 'waEsConfigId', 'metaWebhookVerifyToken', 'metaTokenKeys',
  'vendorSiteUrl', 'aiFake', 'enquiryAiRateLimit', 'enquiryAiReadsPerHour',
] as const
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, envValues[k]]))

// ─── The in-memory database ─────────────────────────────────────────────────

let now = new Date()
let counter = 0
const uuid = () => id(8000 + ++counter).replace('8000-0', '8000-1')

let garages: Record<string, { businessName: string; enabled: boolean; aiEnabled: boolean; deletedAt: Date | null }>
let enquiries: any[]
let messages: any[]
let connections: any[]
let events: any[]
let handoffs: any[]
let pendings: any[]
let pins: Record<string, string>
let earlyStatuses: any[]
let aiReads: Record<string, number>
let rules: any[]
let sends: any[]
let deletions: any[]
let audits: any[]
let pushes: any[]
let hours: any[]
let graphCalls: string[]
let graphBodies: Array<{ path: string; body: string }>

const OPEN = ['new', 'replied', 'follow_up']

function factsOf(e: any) {
  return {
    id: e.id, vendorId: e.vendorId, source: e.source, status: e.status, contactName: e.contactName ?? null,
    handle: e.handle ?? null, phone: e.phone ?? null, car: e.car ?? null, service: e.service ?? null,
    wanted: e.wanted ?? null, igUserId: e.igUserId ?? null, waUserId: e.waUserId ?? null, waId: e.waId ?? null,
    lastInboundAt: e.lastInboundAt ?? null, firstReplyAt: e.firstReplyAt ?? null, aiFields: e.aiFields ?? null,
    garageJobId: e.garageJobId ?? null, bookingId: e.bookingId ?? null,
  }
}

function rowOf(e: any) {
  const thread = messages.filter((m) => m.enquiryId === e.id)
  return {
    ...factsOf(e), lostReason: null, note: null, followUpAt: null, followUpSentAt: null, assignedUserId: null,
    assignedMemberId: null, assigneeName: null, garageCustomerId: null, lastMessageAt: e.lastMessageAt,
    seenAt: e.seenAt ?? null, clientId: null, createdAt: e.createdAt, lastLine: thread.at(-1)?.body ?? null,
    onChannel: Boolean(e.igUserId || e.waUserId || e.waId),
  }
}

function conflict() {
  return Object.assign(new Error('duplicate key'), { code: '23505' })
}

const live = (c: any) => c.status !== 'disconnected'

function installRepo() {
  const repo = channelsRepository as unknown as Patchable
  // A transaction holds its advisory locks until it ends, like Postgres's.
  patch(repo, 'transaction', async (work: (tx: unknown) => Promise<unknown>) => {
    const tx = { held: new Map<string, () => void>() }
    try {
      return await work(tx)
    } finally {
      for (const release of [...tx.held.values()].reverse()) release()
    }
  })
  for (const name of ['lockEnquiry', 'lockConnection', 'purgeHandoffs', 'purgeEarlyStatuses', 'purgeAiUsage']) patch(repo, name, async () => undefined)
  patch(repo, 'lockContact', async (tx: any, vendorId: string, source: string, keys: Array<string | null | undefined>) => {
    for (const key of [...new Set(keys.filter(Boolean))].sort()) await takeLock(tx, `contact:${vendorId}:${source}:${key}`)
  })
  patch(repo, 'lockAutomations', async (tx: any, enquiryId: string) => takeLock(tx, `automations:${enquiryId}`))
  patch(repo, 'garage', async (vendorId: string) => {
    const g = garages[vendorId]
    return g ? { id: vendorId, businessName: g.businessName, enquiriesEnabled: g.enabled, aiEnabled: g.aiEnabled, deleted: g.deletedAt !== null } : null
  })
  patch(repo, 'setAiEnabled', async (vendorId: string, on: boolean) => { garages[vendorId]!.aiEnabled = on })
  patch(repo, 'hours', async () => ({ hours, holidays: new Set<string>() }))
  patch(repo, 'services', async () => [
    { id: id(8795), name: 'Ceramic coating', price: '12000.00', durationMins: 480 },
    { id: id(8796), name: 'Foam wash', price: '500.00', durationMins: 60 },
  ])
  patch(repo, 'teamNames', async () => ['Ravi Kumar', 'Suresh M'])
  patch(repo, 'isActiveOwner', async (vendorId: string, userId: string) =>
    SEATS.some((s) => s.vendorId === vendorId && s.userId === userId && s.role === 'vendor_admin')
  )
  patch(repo, 'connection', async (vendorId: string, channel: string) => connections.find((c) => c.vendorId === vendorId && c.channel === channel) ?? null)
  patch(repo, 'connectionsOf', async (vendorId: string) => connections.filter((c) => c.vendorId === vendorId))
  patch(repo, 'connectionByAccount', async (channel: string, account: string) =>
    connections.find((c) => c.channel === channel && c.externalAccountId === account && live(c)) ?? null
  )
  patch(repo, 'connectionsByWaba', async (waba: string) => connections.filter((c) => c.wabaId === waba && live(c)))
  patch(repo, 'connectionsByMetaUser', async (channel: string, user: string) =>
    connections.filter((c) => c.channel === channel && (c.metaUserId === user || (c.metaUserIds ?? []).includes(user)))
  )
  patch(repo, 'saveConnection', async (_tx: unknown, vendorId: string, channel: string, write: any, at: Date) => {
    if (write.externalAccountId && connections.some((c) => c.vendorId !== vendorId && c.channel === channel && c.externalAccountId === write.externalAccountId && live(c))) {
      throw conflict()
    }
    let row = connections.find((c) => c.vendorId === vendorId && c.channel === channel)
    if (!row) {
      row = { id: uuid(), vendorId, channel, igUsername: null, accountChoices: null, wabaId: null, templates: null, lastEventAt: null, lastErrorCode: null, metaUserId: null, metaUserIds: null, externalAccountId: null, connectedAt: null }
      connections.push(row)
    }
    for (const [k, v] of Object.entries(write)) if (v !== undefined) row[k] = v
    row.updatedAt = at
    return row.id
  })
  patch(repo, 'updateConnection', async (rowId: string, write: any) => {
    const row = connections.find((c) => c.id === rowId)
    for (const [k, v] of Object.entries(write)) if (v !== undefined) row[k] = v
  })
  patch(repo, 'markNeedsReconnect', async (rowId: string, code: string) => {
    const row = connections.find((c) => c.id === rowId)
    if (row?.status === 'connected') Object.assign(row, { status: 'needs_reconnect', lastErrorCode: code })
  })
  patch(repo, 'touchEvent', async (rowId: string, at: Date) => { connections.find((c) => c.id === rowId).lastEventAt = at })
  patch(repo, 'disconnect', async (rowId: string, _at: Date, options: any = {}) => {
    const row = connections.find((c) => c.id === rowId)
    Object.assign(row, { status: 'disconnected', tokenCiphertext: null, accountChoices: null, lastErrorCode: options.errorCode ?? null })
    if (options.wipeAccount) Object.assign(row, { externalAccountId: null, igUsername: null, wabaId: null, metaUserId: null, metaUserIds: null })
  })
  patch(repo, 'createHandoff', async (h: any) => { handoffs.push({ ...h, usedAt: null }) })
  patch(repo, 'peekHandoff', async (hash: string, at: Date) => {
    const h = handoffs.find((x) => x.hash === hash && !x.usedAt && x.expiresAt > at)
    return h ? { vendorId: h.vendorId, userId: h.userId, expiresAt: h.expiresAt } : null
  })
  patch(repo, 'consumeHandoff', async (hash: string, at: Date) => {
    const h = handoffs.find((x) => x.hash === hash && !x.usedAt && x.expiresAt > at)
    if (!h) return null
    h.usedAt = at
    return { vendorId: h.vendorId, userId: h.userId }
  })
  patch(repo, 'createPending', async (p: any) => { pendings.push({ ...p, usedAt: null }) })
  patch(repo, 'consumePending', async (hash: string, channel: string, at: Date) => {
    const p = pendings.find((x) => x.hash === hash && x.channel === channel && !x.usedAt && x.expiresAt > at)
    if (!p) return null
    p.usedAt = at
    return { vendorId: p.vendorId, userId: p.userId, sealed: p.sealed }
  })
  patch(repo, 'keepWhatsAppPin', async (vendorId: string, phone: string, sealed: string) => (pins[`${vendorId}:${phone}`] ??= sealed))
  patch(repo, 'whatsAppPin', async (vendorId: string, phone: string) => pins[`${vendorId}:${phone}`] ?? null)
  patch(repo, 'replaceWhatsAppPin', async (vendorId: string, phone: string, sealed: string) => { pins[`${vendorId}:${phone}`] = sealed })
  patch(repo, 'storeEvent', async (object: string, payload: unknown, at: Date) => {
    const row = {
      id: uuid(), object, payload, receivedAt: at, nextAttemptAt: at, claimedAt: null as Date | null, processedAt: null as Date | null,
      attempts: 0, errorCode: null as string | null,
    }
    events.push(row)
    return row.id
  })
  patch(repo, 'claimEvent', async (eventId: string | null, at: Date) => {
    const row = events
      .filter((e) => (eventId ? e.id === eventId : e.attempts < 10 && e.nextAttemptAt <= at) && !e.processedAt && !e.claimedAt)
      .sort((a, b) => a.nextAttemptAt - b.nextAttemptAt)[0]
    if (!row) return null
    row.claimedAt = at
    row.attempts += 1
    return { id: row.id, object: row.object, payload: row.payload, receivedAt: row.receivedAt, attempts: row.attempts }
  })
  patch(repo, 'finishEvent', async (eventId: string, at: Date, outcome: any) => {
    const row = events.find((e) => e.id === eventId)
    if (outcome.errorCode === null) Object.assign(row, { processedAt: at, claimedAt: null, errorCode: null })
    else {
      Object.assign(row, { claimedAt: null, errorCode: outcome.errorCode, nextAttemptAt: outcome.retryAt })
      if (outcome.countAttempt === false) row.attempts = Math.max(row.attempts - 1, 0)
    }
  })
  patch(repo, 'deleteEventsFor', async (_tx: unknown, object: string, entryId: string) => {
    const before = events.length
    events = events.filter((e) => !(e.object === object && (e.payload?.entry ?? []).some((x: any) => x.id === entryId)))
    return before - events.length
  })
  patch(repo, 'countPendingEvents', async () => events.filter((e) => !e.processedAt).length)
  patch(repo, 'purgeEvents', async () => 0)
  patch(repo, 'facts', async (vendorId: string, enquiryId: string) => {
    const e = enquiries.find((x) => x.id === enquiryId && x.vendorId === vendorId)
    return e ? factsOf(e) : null
  })
  patch(repo, 'openEnquiryFor', async (_tx: unknown, vendorId: string, channel: string, key: any) => {
    const sources = channel === 'instagram' ? ['instagram_dm', 'instagram_comment'] : ['whatsapp']
    const found = enquiries
      .filter((e) => e.vendorId === vendorId && sources.includes(e.source) && OPEN.includes(e.status))
      .filter(
        (e) =>
          (key.igUserId && e.igUserId === key.igUserId) ||
          (key.waUserId && e.waUserId === key.waUserId) ||
          (key.waId && e.waId === key.waId) ||
          (key.phone && e.phone === key.phone && !e.waUserId && !e.waId)
      )
      .sort((a, b) => b.lastMessageAt - a.lastMessageAt)[0]
    return found ? factsOf(found) : null
  })
  patch(repo, 'createEnquiry', async (_tx: unknown, data: any) => {
    const e = {
      id: uuid(), ...data, status: data.startedByGarage ? 'replied' : 'new', lastMessageAt: data.at,
      lastInboundAt: data.startedByGarage ? null : data.at, createdAt: data.at, car: null, service: null, wanted: null,
    }
    enquiries.push(e)
    return e.id
  })
  patch(repo, 'addMessage', async (_tx: unknown, data: any) => {
    if (data.externalId && messages.some((m) => m.vendorId === data.vendorId && m.externalId === data.externalId)) return null
    if (data.clientId && messages.some((m) => m.enquiryId === data.enquiryId && m.clientId === data.clientId)) return null
    const m = { id: uuid(), externalId: null, commentId: null, replyToCommentId: null, replyKind: null, clientId: null, automationKey: null, sentByUserId: null, ...data }
    messages.push(m)
    return m.id
  })
  patch(repo, 'messageByExternal', async (_tx: unknown, vendorId: string, externalId: string) => {
    const m = messages.find((x) => x.vendorId === vendorId && x.externalId === externalId)
    return m ? { id: m.id, enquiryId: m.enquiryId, direction: m.direction, handledAt: m.handledAt ?? null } : null
  })
  patch(repo, 'markHandled', async (messageId: string, at: Date) => {
    const m = messages.find((x) => x.id === messageId)
    if (m) m.handledAt ??= at
  })
  patch(repo, 'hasExternal', async (vendorId: string, externalId: string) => messages.some((m) => m.vendorId === vendorId && m.externalId === externalId))
  patch(repo, 'keepEarlyStatus', async (vendorId: string, externalId: string, status: string, errorCode: string | null, at: Date) => {
    if (!earlyStatuses.some((x) => x.vendorId === vendorId && x.externalId === externalId && x.status === status)) {
      earlyStatuses.push({ vendorId, externalId, status, errorCode, at })
    }
  })
  patch(repo, 'applyEarlyStatuses', async (_tx: unknown, vendorId: string, externalId: string) => {
    const rank: Record<string, number> = { pending: 0, sent: 1, delivered: 2, read: 3, failed: 4 }
    const mine = earlyStatuses.filter((x) => x.vendorId === vendorId && x.externalId === externalId)
    earlyStatuses = earlyStatuses.filter((x) => !mine.includes(x))
    const best = mine.sort((a, b) => rank[b.status]! - rank[a.status]!)[0]
    const m = messages.find((x) => x.vendorId === vendorId && x.externalId === externalId && x.direction === 'out')
    if (best && m && (best.status === 'failed' || (m.status !== 'failed' && (rank[m.status] ?? 0) < rank[best.status]!))) {
      Object.assign(m, { status: best.status, errorCode: best.errorCode })
    }
  })
  patch(repo, 'claimOutbound', async (tx: unknown, data: any) => (channelsRepository as any).addMessage(tx, data))
  patch(repo, 'reclaimOutbound', async (_tx: unknown, rowId: string, data: any) => {
    Object.assign(messages.find((m) => m.id === rowId), {
      status: 'pending', errorCode: null, body: data.body, replyKind: data.replyKind ?? null,
      replyToCommentId: data.replyToCommentId ?? null, sentByUserId: data.sentByUserId ?? null, statusAt: data.at,
    })
  })
  patch(repo, 'confirmOutbound', async (tx: unknown, vendorId: string, rowId: string, externalId: string | null, at: Date) => {
    if (externalId) messages = messages.filter((m) => !(m.vendorId === vendorId && m.externalId === externalId && m.id !== rowId && m.direction === 'out' && !m.clientId))
    const m = messages.find((x) => x.id === rowId)
    Object.assign(m, { status: 'sent', errorCode: null, statusAt: at, ...(externalId ? { externalId } : {}) })
    if (externalId) await (channelsRepository as any).applyEarlyStatuses(tx, vendorId, externalId)
  })
  patch(repo, 'failOutbound', async (rowId: string, code: string, at: Date) => {
    const m = messages.find((x) => x.id === rowId)
    if (m?.status === 'pending') Object.assign(m, { status: 'failed', errorCode: code, statusAt: at })
  })
  patch(repo, 'failStaleOutbound', async (before: Date, at: Date) => {
    const stale = messages.filter((m) => m.status === 'pending' && m.at < before && (m.statusAt ?? m.at) < before)
    for (const m of stale) Object.assign(m, { status: 'failed', errorCode: 'stale', statusAt: at })
    return stale.length
  })
  patch(repo, 'countAiRead', async (vendorId: string, hour: Date) => {
    const key = `${vendorId}:${hour.toISOString()}`
    aiReads[key] = (aiReads[key] ?? 0) + 1
    return aiReads[key]
  })
  patch(repo, 'adoptEcho', async (_tx: unknown, vendorId: string, externalId: string, data: any) => {
    const m = messages.find((x) => x.vendorId === vendorId && x.externalId === externalId && x.direction === 'out')
    if (!m) return null
    Object.assign(m, { ...data, sentByUserId: m.sentByUserId ?? data.sentByUserId })
    return m.id
  })
  patch(repo, 'touchInbound', async (_tx: unknown, enquiryId: string, at: Date, fill: any) => {
    const e = enquiries.find((x) => x.id === enquiryId)
    e.lastMessageAt = at
    e.lastInboundAt = at
    e.seenAt = null
    for (const k of ['contactName', 'handle', 'phone', 'waId', 'waUserId']) e[k] ??= fill[k] ?? null
  })
  patch(repo, 'touchOutbound', async (_tx: unknown, enquiryId: string, at: Date) => {
    const e = enquiries.find((x) => x.id === enquiryId)
    e.lastMessageAt = at
    if (e.status === 'new') e.status = 'replied'
    e.firstReplyAt ??= at
  })
  patch(repo, 'touchLastMessage', async (_tx: unknown, enquiryId: string, at: Date) => {
    enquiries.find((x) => x.id === enquiryId).lastMessageAt = at
  })
  patch(repo, 'setProfile', async (enquiryId: string, profile: any) => {
    const e = enquiries.find((x) => x.id === enquiryId)
    e.contactName ??= profile.contactName
    e.handle ??= profile.handle
  })
  patch(repo, 'setAiFields', async (enquiryId: string, ai: any, fill: any) => {
    Object.assign(enquiries.find((x) => x.id === enquiryId), { aiFields: ai, ...fill })
  })
  patch(repo, 'updateDelivery', async (vendorId: string, externalId: string, status: string, errorCode: string | null) => {
    const rank: Record<string, number> = { sent: 1, delivered: 2, read: 3 }
    const m = messages.find((x) => x.vendorId === vendorId && x.externalId === externalId && x.direction === 'out')
    if (!m) return null
    if (status === 'failed' || (m.status !== 'failed' && (rank[m.status] ?? 0) < (rank[status] ?? 0))) Object.assign(m, { status, errorCode })
    return { enquiryId: m.enquiryId }
  })
  patch(repo, 'thread', async (vendorId: string, enquiryId: string, limit = 20) =>
    messages
      .filter((m) => m.vendorId === vendorId && m.enquiryId === enquiryId && m.channel !== 'note' && !['pending', 'failed'].includes(m.status))
      .slice(-limit)
      .map((m) => ({ direction: m.direction, kind: m.kind, body: m.body, createdAt: m.at }))
  )
  patch(repo, 'comments', async (vendorId: string, enquiryId: string) =>
    messages
      .filter((m) => m.vendorId === vendorId && m.enquiryId === enquiryId && m.direction === 'in' && m.commentId)
      .reverse()
      .map((c) => ({
        commentId: c.commentId,
        mediaId: c.mediaId ?? null,
        at: c.at,
        privateReplied: messages.some((r) => r.replyToCommentId === c.commentId && r.replyKind === 'private_reply' && r.status !== 'failed'),
      }))
  )
  patch(repo, 'lastInboundMessage', async (vendorId: string, enquiryId: string) => {
    const ins = messages.filter((m) => m.vendorId === vendorId && m.enquiryId === enquiryId && m.direction === 'in' && !m.commentId)
    return ins.length ? new Date(Math.max(...ins.map((m) => m.at.getTime()))) : null
  })
  patch(repo, 'messageByClientId', async (enquiryId: string, clientId: string) => {
    const m = messages.find((x) => x.enquiryId === enquiryId && x.clientId === clientId)
    return m ? { id: m.id, status: m.status, statusAt: m.statusAt ?? null, createdAt: m.at } : null
  })
  patch(repo, 'enquiryForPayLink', async (linkId: string) => {
    const m = messages.find((x) => x.payLinkId === linkId)
    return m ? { enquiryId: m.enquiryId, vendorId: m.vendorId } : null
  })
  patch(repo, 'linkBooking', async (_tx: unknown, enquiryId: string, bookingId: string) => {
    const e = enquiries.find((x) => x.id === enquiryId)
    if (e.bookingId) return false
    Object.assign(e, { bookingId, status: OPEN.includes(e.status) ? 'booked' : e.status })
    return true
  })
  patch(repo, 'bookingFacts', async (bookingId: string) => bookings[bookingId] ?? null)
  patch(repo, 'bookingServiceNames', async () => ['Foam wash'])
  patch(repo, 'job', async () => null)
  patch(repo, 'automations', async (vendorId: string) => rules.filter((r) => r.vendorId === vendorId))
  patch(repo, 'saveAutomation', async (vendorId: string, row: any) => {
    rules = rules.filter((r) => !(r.vendorId === vendorId && r.key === row.key))
    rules.push({ vendorId, ...row })
  })
  patch(repo, 'claimSend', async (vendorId: string, enquiryId: string, key: string, ref: string, at: Date, options: any = {}) => {
    if (sends.some((s) => s.enquiryId === enquiryId && s.key === key && s.ref === ref)) return null
    const s = { id: uuid(), vendorId, enquiryId, key, ref, status: options.status ?? 'claimed', errorCode: options.errorCode ?? null, textHash: options.textHash ?? null, at }
    sends.push(s)
    return s.id
  })
  patch(repo, 'finishSend', async (sendId: string, status: string, _at: Date, extra: any = {}) => {
    Object.assign(sends.find((s) => s.id === sendId), { status, errorCode: extra.errorCode ?? null })
  })
  patch(repo, 'lastSends', async (enquiryId: string, key: string) => {
    const sent = sends.filter((s) => s.enquiryId === enquiryId && ['claimed', 'sent'].includes(s.status))
    const latest = (list: any[]) => (list.length ? new Date(Math.max(...list.map((s) => s.at.getTime()))) : null)
    return {
      anyCapped: latest(sent.filter((s) => !['booking_confirmation', 'follow_up_nudge'].includes(s.key))),
      sameRule: latest(sent.filter((s) => s.key === key)),
    }
  })
  patch(repo, 'automationEcho', async (_tx: unknown, enquiryId: string, hash: string, since: Date) =>
    sends.filter((s) => s.enquiryId === enquiryId && s.textHash === hash && ['claimed', 'sent'].includes(s.status) && s.at >= since).at(-1)?.key ?? null
  )
  patch(repo, 'nudgeCandidates', async (at: Date) =>
    enquiries
      .filter((e) => connections.some((c) => c.vendorId === e.vendorId && ['connected', 'needs_reconnect'].includes(c.status)))
      .filter((e) => rules.find((r) => r.vendorId === e.vendorId && r.key === 'follow_up_nudge')?.enabled !== false)
      .filter((e) => e.lastInboundAt && at.getTime() - e.lastInboundAt.getTime() >= 20 * 3_600_000 && at.getTime() - e.lastInboundAt.getTime() < 24 * 3_600_000)
      .filter((e) => !sends.some((s) => s.enquiryId === e.id && s.key === 'follow_up_nudge' && s.ref === e.lastInboundAt.toISOString()))
      .map((e) => ({ id: e.id, vendorId: e.vendorId, lastInboundAt: e.lastInboundAt, userId: null }))
  )
  patch(repo, 'reminderCandidates', async () => [])
  patch(repo, 'thanksCandidates', async () => [])
  patch(repo, 'adminGarage', async (vendorId: string) => {
    const g = garages[vendorId]
    return g ? { id: vendorId, businessName: g.businessName, enabled: g.enabled, aiEnabled: g.aiEnabled, deletedAt: g.deletedAt, purgedAt: null } : null
  })
  patch(repo, 'setEnabledByAdmin', async (input: any) => {
    const g = garages[input.vendorId]
    if (!g) return undefined
    const before = g.enabled
    g.enabled = input.enabled
    audits.push({ action: 'enquiries_switched', vendorId: input.vendorId, before, after: input.enabled, actor: input.actor })
    return { before }
  })
  patch(repo, 'lastAdminChange', async () => (audits.length ? { actorName: audits.at(-1).actor.name, createdAt: now } : null))
  // As the SQL does: the channel's lines gone; on an enquiry the channel
  // started, the contact's name, handle, phone and what the AI filled too.
  patch(repo, 'deleteChannelData', async (connection: any) => {
    const before = messages.length
    messages = messages.filter((m) => !(m.vendorId === connection.vendorId && m.channel === connection.channel))
    const sources = connection.channel === 'instagram' ? ['instagram_dm', 'instagram_comment'] : ['whatsapp']
    for (const e of enquiries.filter((x) => x.vendorId === connection.vendorId && sources.includes(x.source))) {
      const bornHere = connection.channel === 'instagram' || !e.createdBy
      if (bornHere) {
        for (const k of ['car', 'service', 'wanted'] as const) if (e.aiFields && e[k] === e.aiFields[k]) e[k] = null
        Object.assign(e, { contactName: null, handle: null, phone: null })
      }
      if (connection.channel === 'instagram') e.igUserId = null
      else Object.assign(e, { waUserId: null, waId: null })
      e.aiFields = null
    }
    const entryId = connection.channel === 'instagram' ? connection.externalAccountId : connection.wabaId
    if (entryId) await (channelsRepository as any).deleteEventsFor({}, connection.channel === 'instagram' ? 'instagram' : 'whatsapp_business_account', entryId)
    await (channelsRepository as any).disconnect(connection.id, now, { wipeAccount: true, errorCode: 'data_deleted' })
    return before - messages.length
  })
  patch(repo, 'recordDeletion', async (input: any) => { deletions.push(input) })
  patch(repo, 'countPendingDeletions', async () => deletions.filter((d) => !d.completed).length)
  patch(repo, 'deletion', async (code: string) => {
    const d = deletions.find((x) => x.code === code)
    return d ? { app: d.app, requestedAt: d.now, completedAt: d.completed ? d.now : null } : null
  })

  const partA = enquiriesRepository as unknown as Patchable
  patch(partA, 'enabledFor', async (vendorId: string) => garages[vendorId]?.enabled === true)
  patch(partA, 'byId', async (vendorId: string, enquiryId: string) => {
    const e = enquiries.find((x) => x.id === enquiryId && x.vendorId === vendorId)
    return e ? rowOf(e) : null
  })
  patch(partA, 'messages', async (vendorId: string, enquiryId: string) =>
    messages
      .filter((m) => m.vendorId === vendorId && m.enquiryId === enquiryId)
      .map((m) => ({ id: m.id, direction: m.direction, channel: m.channel, kind: m.kind, body: m.body, status: m.status, createdAt: m.at, byName: null, replyKind: m.replyKind, automationKey: m.automationKey }))
  )
  patch(partA, 'markSeen', async () => undefined)
  patch(partA, 'vendor', async () => ({ id: GARAGE, businessName: 'Sample Car Care', bookingsPausedAt: null, slotIntervalMins: 60, bays: 1, jobsPerDay: null }))
  patch(garageBookRepository, 'priceList', async () => [])
  patch(garageBookRepository, 'job', async () => null)
}

let bookings: Record<string, any> = {}

const lockQueues = new Map<string, Promise<void>>()
/** A per-key lock held by the mock transaction `tx` until it ends. */
async function takeLock(tx: any, key: string) {
  if (!tx?.held || tx.held.has(key)) return
  const before = lockQueues.get(key) ?? Promise.resolve()
  let release!: () => void
  const mine = new Promise<void>((resolve) => { release = resolve })
  const queued = before.then(() => mine)
  lockQueues.set(key, queued)
  tx.held.set(key, () => {
    release()
    if (lockQueues.get(key) === queued) lockQueues.delete(key)
  })
  await before
}

// ─── The app, and Meta ───────────────────────────────────────────────────────

const app = new Hono()
app.onError((err, c) =>
  err instanceof AppError
    ? c.json({ success: false, message: err.message, code: err.code }, err.statusCode as 400)
    : c.json({ success: false, message: String(err) }, 500)
)
app.route('/api/v1/vendors/me/book/enquiries', routes.garageChannelRoutes as any)
app.route('/api/v1/vendors/me/book/enquiries', enquiriesRoutes as any)
app.route('/api/v1/meta', routes.metaPublicRoutes)
app.route('/api/v1/webhooks/meta', routes.metaWebhookRoutes)
app.route('/api/v1/admin', routes.adminEnquiriesRoutes as any)
app.route('/api/v1/fake-meta', fakeMetaRoutes)

const BASE = '/api/v1/vendors/me/book/enquiries'
type Who = keyof typeof PEOPLE | 'admin' | null

async function call(method: string, path: string, who: Who, body?: unknown, headers: Record<string, string> = {}) {
  const h: Record<string, string> = { 'content-type': 'application/json', ...headers }
  if (who === 'admin') h.Cookie = `access_token=${await signAdminToken()}`
  else if (who) {
    h.Cookie = `access_token=${await signAccessToken({ sub: PEOPLE[who], aud: 'vendor', isCustomer: false, isVendorOwner: true })}`
    if (who === 'otherOwner') h['X-Vendor-Id'] = OTHER_GARAGE
  }
  const response = await app.request(path.startsWith('/api') ? path : `${BASE}${path}`, {
    method,
    headers: h,
    redirect: 'manual',
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  })
  const json = (await response.json().catch(() => ({}))) as { code?: string; data?: any; [k: string]: any }
  return { status: response.status, body: json, location: response.headers.get('location') }
}

const outbox = async (to?: string) =>
  (await (await app.request(`/api/v1/fake-meta/outbox${to ? `?to=${encodeURIComponent(to)}` : ''}`)).json()).data as any[]

/** Sign and post a webhook, then wait for the background read. */
async function hook(payload: unknown, secret: string, signature?: string) {
  const raw = JSON.stringify(payload)
  const res = await call('POST', '/api/v1/webhooks/meta', null, raw, {
    'x-hub-signature-256': signature ?? `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`,
  })
  await settle()
  return res
}

async function settle() {
  for (let i = 0; i < 200; i += 1) {
    if (events.every((e) => e.processedAt || e.errorCode) && i > 2) return
    await Bun.sleep(2)
  }
}

const igDm = (from: string, mid: string, text: string, extra: Record<string, unknown> = {}) => ({
  object: 'instagram',
  entry: [{ id: IG_ACCOUNT, time: Date.now(), messaging: [{ sender: { id: from }, recipient: { id: IG_ACCOUNT }, timestamp: Date.now(), message: { mid, text, ...extra } }] }],
})
const igEcho = (to: string, mid: string, text: string) => ({
  object: 'instagram',
  entry: [{ id: IG_ACCOUNT, messaging: [{ sender: { id: IG_ACCOUNT }, recipient: { id: to }, timestamp: Date.now(), message: { mid, text, is_echo: true } }] }],
})
const igComment = (from: string, commentId: string, text: string, username = 'karthik.cars') => ({
  object: 'instagram',
  entry: [{ id: IG_ACCOUNT, time: Math.floor(Date.now() / 1000), changes: [{ field: 'comments', value: { id: commentId, text, from: { id: from, username }, media: { id: 'MEDIA-1' } } }] }],
})
const wa = (field: string, value: Record<string, unknown>) => ({
  object: 'whatsapp_business_account',
  entry: [{ id: WABA, changes: [{ field, value: { messaging_product: 'whatsapp', metadata: { phone_number_id: PHONE_ID }, ...value } }] }],
})
const waText = (waId: string, msgId: string, text: string, userId = `IN.${waId}`) =>
  wa('messages', {
    contacts: [{ profile: { name: 'Karthik Raja' }, wa_id: waId, user_id: userId }],
    messages: [{ from: waId, from_user_id: userId, id: msgId, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }],
  })

/** The login's redirect back: the one-time pending id it carries. */
function pendingOf(location: string | null): string {
  const url = new URL(location ?? 'x:')
  expect(url.searchParams.get('ig') ?? url.searchParams.get('wa')).toBe('finish')
  return url.searchParams.get('pending')!
}

/** An Instagram login through the real routes (fake Meta), up to the redirect back. */
async function instagramLogin(code = `ig-${IG_ACCOUNT}`, who: 'owner' | 'otherOwner' = 'owner') {
  const start = await call('POST', '/connect/instagram/start', who, { return: 'web' })
  const state = new URL(start.body.data.url).searchParams.get('state')!
  return call('GET', `/api/v1/meta/instagram/callback?code=${code}&state=${encodeURIComponent(state)}`, null)
}

/** Instagram connected for the garage: the login, then the owner finishing it. */
async function connectInstagram(account = IG_ACCOUNT) {
  const back = await instagramLogin(`ig-${account}`)
  expect(back.location).toStartWith('https://vendor.test/book/enquiries/connect?ig=finish&pending=')
  const done = await call('POST', '/connect/instagram/finish', 'owner', { pending: pendingOf(back.location) })
  expect(done.status).toBe(200)
  return done
}

async function connectWhatsApp(event = 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING') {
  const res = await call('POST', '/connect/whatsapp/complete', 'owner', { code: 'wa-1', waba_id: WABA, phone_number_id: PHONE_ID, event })
  expect(res.status).toBe(200)
  return res
}

const enquiryFor = (key: string) => enquiries.find((e) => e.igUserId === key || e.waId === key)
const threadOf = (enquiryId: string) => messages.filter((m) => m.enquiryId === enquiryId)

beforeAll(() => {
  patch(membersRepository, 'listActiveVendorSeats', async (userId: string) => SEATS.filter((s) => s.userId === userId))
  patch(membersRepository, 'findActiveVendorSeat', async (vendorId: string, userId: string) =>
    SEATS.find((s) => s.vendorId === vendorId && s.userId === userId)
  )
  patch(membersRepository, 'findActivePlatformRow', async () => undefined)
  patch(pushService, 'notify', (recipient: unknown, message: any) => { pushes.push({ recipient, ...message }) })
  patch(pushService, 'sendNow', async (recipient: unknown, message: any) => { pushes.push({ recipient, ...message }); return null })
  installRepo()
  setGraphFetch(graphFetch)
  setEnquiryAiClient(fakeEnquiryAi())
})

/** Meta for the module: the fake routes, each call noted. */
async function graphFetch(url: string, init?: RequestInit): Promise<Response> {
  {
    graphCalls.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`)
    if (typeof init?.body === 'string') graphBodies.push({ path: new URL(url).pathname, body: init.body })
    return app.request(url.replace('http://fake.test', ''), init as RequestInit)
  }
}

beforeEach(() => {
  Object.assign(envValues, {
    garageBook: true, enquiries: true, metaFake: true, metaFakeBaseUrl: 'http://fake.test', igMetaAppId: 'IGAPP',
    igMetaAppSecret: IG_SECRET, igLoginConfigId: '2256696635263477', igRedirectUri: 'https://api.test/api/v1/meta/instagram/callback',
    waMetaAppId: 'WAAPP', waMetaAppSecret: WA_SECRET, waEsConfigId: 'WACONFIG', metaWebhookVerifyToken: VERIFY,
    metaTokenKeys: [randomBytes(32)], vendorSiteUrl: 'https://vendor.test', enquiryAiRateLimit: 1000, enquiryAiReadsPerHour: 60,
  })
  now = new Date()
  garages = {
    [GARAGE]: { businessName: 'Sample Car Care', enabled: true, aiEnabled: true, deletedAt: null },
    [OTHER_GARAGE]: { businessName: 'Other Garage', enabled: true, aiEnabled: false, deletedAt: null },
  }
  enquiries = []
  messages = []
  connections = []
  events = []
  handoffs = []
  pendings = []
  pins = {}
  earlyStatuses = []
  aiReads = {}
  rules = []
  sends = []
  deletions = []
  audits = []
  pushes = []
  hours = []
  graphCalls = []
  graphBodies = []
  bookings = {}
})

afterAll(() => {
  setGraphFetch(null)
  setEnquiryAiClient(undefined)
  for (const [object, key, value] of originals.reverse()) object[key] = value
  Object.assign(envValues, savedEnv)
})

// ─── The pilot and who may ──────────────────────────────────────────────────

describe('switched off, and who may', () => {
  test('ENQUIRIES off: a 404 before auth', async () => {
    envValues.enquiries = false
    expect((await call('GET', '/channels', null)).status).toBe(404)
  })

  test('a garage not in the pilot: a 404 for every seat', async () => {
    garages[GARAGE]!.enabled = false
    expect((await call('GET', '/channels', 'owner')).status).toBe(404)
    expect((await call('POST', `/${id(8797)}/reply`, 'operator', { text: 'Hi', clientId: 'client-0001' })).status).toBe(404)
  })

  test('connecting and automations are the owner’s; staff see the channels', async () => {
    expect((await call('GET', '/channels', 'operator')).status).toBe(200)
    expect((await call('POST', '/connect/instagram/start', 'operator', {})).status).toBe(403)
    expect((await call('POST', '/connect/whatsapp/config', 'operator')).status).toBe(403)
    expect((await call('GET', '/automations', 'operator')).status).toBe(403)
    expect((await call('POST', '/channels/instagram/disconnect', 'operator')).status).toBe(403)
  })

  test('a channel whose Meta app isn’t set up: 503 with a code, and shown as unavailable', async () => {
    envValues.igMetaAppSecret = undefined
    const res = await call('POST', '/connect/instagram/start', 'owner', {})
    expect(res.status).toBe(503)
    expect(res.body.code).toBe('ENQUIRY_IG_OFF')
    expect((await call('GET', '/channels', 'owner')).body.data.instagram.available).toBe(false)
    envValues.metaTokenKeys = []
    expect((await call('POST', '/connect/whatsapp/config', 'owner')).body.code).toBe('ENQUIRY_WA_OFF')
  })
})

// ─── Instagram's login ───────────────────────────────────────────────────────

describe('connecting Instagram', () => {
  test('the dialog URL carries the config, redirect URI, code response, login prompt and a signed state', async () => {
    const res = await call('POST', '/connect/instagram/start', 'owner', { return: 'app' })
    const url = new URL(res.body.data.url)
    expect(url.pathname).toBe(`/api/v1/fake-meta/${env.metaGraphVersion}/dialog/oauth`)
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'IGAPP',
      config_id: '2256696635263477',
      redirect_uri: 'https://api.test/api/v1/meta/instagram/callback',
      response_type: 'code',
      prompt: 'login',
    })
    expect(url.searchParams.get('state')).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)
  })

  test('one account: connected, subscribed, the token sealed; back to the portal page', async () => {
    await connectInstagram()
    const row = connections.find((c) => c.channel === 'instagram')
    expect(row).toMatchObject({ vendorId: GARAGE, status: 'connected', externalAccountId: IG_ACCOUNT, igUsername: 'e2e_garage_000101' })
    expect(row.tokenCiphertext).toStartWith('v1.')
    expect(row.tokenCiphertext).not.toContain('fake-token')
    expect(graphCalls).toContain(`POST /api/v1/fake-meta/${env.metaGraphVersion}/${IG_ACCOUNT}/subscribed_apps`)
    const view = (await call('GET', '/channels', 'operator')).body.data.instagram
    expect(view).toMatchObject({ status: 'connected', account: { id: IG_ACCOUNT, username: 'e2e_garage_000101' } })
    expect(JSON.stringify(view)).not.toContain('v1.')
  })

  test('the app’s login comes back to the app', async () => {
    const start = await call('POST', '/connect/instagram/start', 'owner', { return: 'app' })
    const state = new URL(start.body.data.url).searchParams.get('state')!
    const back = await call('GET', `/api/v1/meta/instagram/callback?error=access_denied&state=${encodeURIComponent(state)}`, null)
    expect(back.location).toBe('detliogarages://book/enquiries/connect?error=ig_cancelled')
  })

  test('a forged or old state, no account, messages off, an account on another garage', async () => {
    const back = async (query: string) => (await call('GET', `/api/v1/meta/instagram/callback?${query}`, null)).location
    expect(await back('code=ig-1&state=forged.state')).toEndWith('error=ig_failed')
    const start = await call('POST', '/connect/instagram/start', 'owner', {})
    const state = encodeURIComponent(new URL(start.body.data.url).searchParams.get('state')!)
    expect(await back(`code=ig-none&state=${state}`)).toEndWith('error=ig_no_account')
    expect(await back(`code=bad&state=${state}`)).toEndWith('error=ig_failed')
    // Found at the finish, when the account is subscribed and saved.
    const finish = async (code: string) =>
      call('POST', '/connect/instagram/finish', 'owner', { pending: pendingOf(await back(`code=${code}&state=${state}`)) })
    expect((await finish('ig-off')).body.code).toBe('ENQUIRY_IG_MESSAGES_OFF')
    connections.push({ id: uuid(), vendorId: OTHER_GARAGE, channel: 'instagram', status: 'connected', externalAccountId: '17841400000555' })
    const taken = await finish('ig-17841400000555')
    expect(taken.status).toBe(409)
    expect(taken.body.code).toBe('ENQUIRY_IG_TAKEN')
    expect(connections.filter((c) => c.vendorId === GARAGE && c.status === 'connected')).toHaveLength(0)
  })

  test('the login only leaves a pending id: nothing is connected until the owner finishes it', async () => {
    const back = await instagramLogin()
    expect(back.location).not.toContain('token')
    expect(connections).toHaveLength(0)
    expect(graphCalls.some((c) => c.endsWith('/subscribed_apps'))).toBe(false)
    expect(pendings).toEqual([expect.objectContaining({ channel: 'instagram', vendorId: GARAGE, userId: PEOPLE.owner })])
    expect(pendings[0].hash).not.toBe(pendingOf(back.location))
    expect(pendings[0].sealed).toStartWith('v1.')
    expect(pendings[0].sealed).not.toContain('fake-token')
  })

  test('a forwarded link: another garage’s owner finishing it is refused, and the link is spent', async () => {
    const pending = pendingOf((await instagramLogin()).location)
    const hijack = await call('POST', '/connect/instagram/finish', 'otherOwner', { pending })
    expect(hijack.status).toBe(403)
    expect(hijack.body.code).toBe('ENQUIRY_CONNECT_OTHER_GARAGE')
    expect(connections).toHaveLength(0)
    // Spent: the owner starts again.
    const late = await call('POST', '/connect/instagram/finish', 'owner', { pending })
    expect(late.status).toBe(410)
    expect(late.body.code).toBe('ENQUIRY_CONNECT_EXPIRED')
  })

  test('finishing: once only, within 15 minutes, owners only, a well-formed id', async () => {
    const pending = pendingOf((await instagramLogin()).location)
    expect((await call('POST', '/connect/instagram/finish', 'operator', { pending })).status).toBe(403)
    expect((await call('POST', '/connect/instagram/finish', 'owner', { pending: 'short' })).status).toBe(400)
    expect((await call('POST', '/connect/instagram/finish', 'owner', { pending })).status).toBe(200)
    expect((await call('POST', '/connect/instagram/finish', 'owner', { pending })).body.code).toBe('ENQUIRY_CONNECT_EXPIRED')
    const old = pendingOf((await instagramLogin()).location)
    pendings.at(-1).expiresAt = new Date(Date.now() - 1000)
    expect((await call('POST', '/connect/instagram/finish', 'owner', { pending: old })).status).toBe(410)
  })

  test('an expired state', async () => {
    const start = await call('POST', '/connect/instagram/start', 'owner', {})
    const state = new URL(start.body.data.url).searchParams.get('state')!
    const later = await channelsHooksCallback(state, new Date(Date.now() + 16 * 60_000))
    expect(later).toEndWith('error=ig_expired')
  })

  test('several accounts: the owner picks one', async () => {
    const start = await call('POST', '/connect/instagram/start', 'owner', {})
    const state = encodeURIComponent(new URL(start.body.data.url).searchParams.get('state')!)
    const back = await call('GET', `/api/v1/meta/instagram/callback?code=ig-17841400000201-17841400000202&state=${state}`, null)
    const finished = await call('POST', '/connect/instagram/finish', 'owner', { pending: pendingOf(back.location) })
    expect(finished.body.data.instagram.status).toBe('choosing')
    const view = (await call('GET', '/channels', 'owner')).body.data.instagram
    expect(view.status).toBe('choosing')
    expect(view.choices.map((c: any) => c.id)).toEqual(['17841400000201', '17841400000202'])
    expect((await call('POST', '/connect/instagram/pick', 'owner', { accountId: '17841400000999' })).body.code).toBe('ENQUIRY_IG_PICK_EXPIRED')
    const picked = await call('POST', '/connect/instagram/pick', 'owner', { accountId: '17841400000202' })
    expect(picked.body.data.instagram).toMatchObject({ status: 'connected', account: { id: '17841400000202' }, choices: null })
  })

  test('disconnect: unsubscribed, token gone, threads kept', async () => {
    await connectInstagram()
    await hook(igDm('IGSID-D', 'mid.d1', 'hello'), IG_SECRET)
    const res = await call('POST', '/channels/instagram/disconnect', 'owner')
    expect(res.body.data.instagram.status).toBe('disconnected')
    expect(connections[0].tokenCiphertext).toBeNull()
    expect(graphCalls).toContain(`DELETE /api/v1/fake-meta/${env.metaGraphVersion}/${IG_ACCOUNT}/subscribed_apps`)
    expect(messages).toHaveLength(1)
    // Webhooks for a disconnected account are dropped.
    await hook(igDm('IGSID-D', 'mid.d2', 'still there?'), IG_SECRET)
    expect(messages).toHaveLength(1)
  })
})

async function channelsHooksCallback(state: string, at: Date) {
  const { channelsService } = await import('./enquiry-channels.service.js')
  return channelsService.instagramCallback({ code: `ig-${IG_ACCOUNT}`, state }, at)
}

// ─── Webhooks ────────────────────────────────────────────────────────────────

describe('Meta’s webhooks', () => {
  test('the subscription check answers the challenge for the right token only', async () => {
    const ok = await app.request(`/api/v1/webhooks/meta?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=12345`)
    expect(ok.status).toBe(200)
    expect(await ok.text()).toBe('12345')
    const bad = await app.request('/api/v1/webhooks/meta?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1')
    expect(bad.status).toBe(403)
  })

  test('a bad signature, the other app’s secret, or an unknown object: refused, nothing stored', async () => {
    expect((await hook(igDm('X', 'm', 'hi'), IG_SECRET, 'sha256=00')).status).toBe(401)
    expect((await hook(waText('919840011223', 'w', 'hi'), IG_SECRET)).status).toBe(401)
    expect((await hook({ object: 'page', entry: [] }, IG_SECRET)).status).toBe(400)
    expect(events).toHaveLength(0)
  })

  test('the signature is checked on the raw bytes before anything is parsed', async () => {
    const post = (raw: string, signature: string) =>
      call('POST', '/api/v1/webhooks/meta', null, raw, { 'x-hub-signature-256': signature })
    const sign = (raw: string, secret: string) => `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`
    // Not JSON, unsigned or wrongly signed: 401, never a parse error.
    expect((await post('{not json', 'sha256=00')).status).toBe(401)
    expect((await post('{not json', '')).status).toBe(401)
    // Signed, but not JSON: 400.
    expect((await post('{not json', sign('{not json', IG_SECRET))).status).toBe(400)
    // The bytes as sent: the same JSON re-spaced is not what was signed.
    const raw = JSON.stringify(igDm('X', 'm', 'hi'))
    expect((await post(JSON.stringify(JSON.parse(raw), null, 2), sign(raw, IG_SECRET))).status).toBe(401)
    expect(events).toHaveLength(0)
  })

  test('too large: 413 before it is read; a callback’s limit is small', async () => {
    const big = JSON.stringify({ object: 'instagram', entry: [], pad: 'x'.repeat(routes.META_WEBHOOK_MAX_BYTES) })
    const res = await call('POST', '/api/v1/webhooks/meta', null, big, { 'x-hub-signature-256': `sha256=${createHmac('sha256', IG_SECRET).update(big).digest('hex')}` })
    expect(res.status).toBe(413)
    expect(res.body.code).toBe('META_WEBHOOK_TOO_LARGE')
    const callback = await call('POST', '/api/v1/meta/instagram/deauthorize', null, `signed_request=${'x'.repeat(20_000)}`, {
      'content-type': 'application/x-www-form-urlencoded',
    })
    expect(callback.status).toBe(413)
    expect(callback.body.code).toBe('META_CALLBACK_TOO_LARGE')
    expect(events).toHaveLength(0)
  })

  test('ENQUIRIES off on the server: an event is kept, not read, and the sweep leaves it', async () => {
    await connectInstagram()
    envValues.enquiries = false
    const res = await hook(igDm('IGSID-OFF', 'mid.off', 'hello'), IG_SECRET)
    expect(res.status).toBe(200)
    expect(events).toHaveLength(1)
    expect(events[0].processedAt).toBeNull()
    expect(await ingestService.processEvent(events[0].id)).toBe('off')
    expect(events[0].attempts).toBe(0)
    expect(enquiries).toHaveLength(0)
    expect(await automationsOn(GARAGE)).toBe(false)
    envValues.enquiries = true
    await channelHooks.sweep({ dryRun: false })
    expect(enquiryFor('IGSID-OFF')).toBeDefined()
  })

  test('a DM: a new enquiry, the profile and AI reading filled, one push with no name or text', async () => {
    await connectInstagram()
    const res = await hook(igDm('IGSID-1', 'mid.1', 'Ceramic coating for my Creta tomorrow? my number 9840012345'), IG_SECRET)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ received: true })
    const enquiry = enquiryFor('IGSID-1')
    expect(enquiry).toMatchObject({ vendorId: GARAGE, source: 'instagram_dm', status: 'new', contactName: 'Insta Customer' })
    expect(enquiry.car).toBe('Creta')
    expect(enquiry.service).toBe('Ceramic coating')
    expect(enquiry.aiFields).toMatchObject({ car: 'Creta', intent: 'enquiry' })
    expect(threadOf(enquiry.id)).toEqual([expect.objectContaining({ direction: 'in', channel: 'instagram', kind: 'text', externalId: 'mid.1' })])
    expect(pushes).toHaveLength(1)
    expect(pushes[0]).toMatchObject({ title: 'New enquiry on Instagram', body: 'Open it to reply.', tag: `enquiry-${enquiry.id}` })
    expect(JSON.stringify(pushes[0])).not.toMatch(/Creta|Insta Customer|9840012345/)
  })

  test('a delivery twice is kept once; a burst is one push; the garage’s typed fields are never overwritten', async () => {
    await connectInstagram()
    await hook(igDm('IGSID-2', 'mid.2', 'Hi'), IG_SECRET)
    await hook(igDm('IGSID-2', 'mid.2', 'Hi'), IG_SECRET)
    const enquiry = enquiryFor('IGSID-2')
    expect(threadOf(enquiry.id)).toHaveLength(1)
    enquiry.car = 'Hyundai Creta SX (typed)'
    await hook(igDm('IGSID-2', 'mid.3', 'Swift polish please'), IG_SECRET)
    expect(threadOf(enquiry.id)).toHaveLength(2)
    expect(pushes).toHaveLength(1)
    expect(enquiry.car).toBe('Hyundai Creta SX (typed)')
    expect(enquiry.service).toBe('polishing')
  })

  test('a photo is a line, not a download; an echo from the Instagram app is the garage’s reply', async () => {
    await connectInstagram()
    await hook(igDm('IGSID-3', 'mid.4', '', { attachments: [{ type: 'image', payload: { url: 'https://x' } }] }), IG_SECRET)
    const enquiry = enquiryFor('IGSID-3')
    expect(threadOf(enquiry.id)[0]).toMatchObject({ kind: 'media', body: '[photo]' })
    await hook(igEcho('IGSID-3', 'mid.5', 'Send me your car model'), IG_SECRET)
    expect(threadOf(enquiry.id)[1]).toMatchObject({ direction: 'out', kind: 'text', body: 'Send me your car model' })
    expect(enquiry.status).toBe('replied')
    expect(enquiry.firstReplyAt).toBeInstanceOf(Date)
  })

  test('a failed read is retried by the sweep', async () => {
    await connectInstagram()
    const original = (channelsRepository as any).createEnquiry
    let failures = 1
    ;(channelsRepository as any).createEnquiry = async (...args: unknown[]) => {
      if (failures-- > 0) throw new Error('db blip')
      return original(...args)
    }
    await hook(igDm('IGSID-4', 'mid.6', 'hello'), IG_SECRET)
    expect(enquiryFor('IGSID-4')).toBeUndefined()
    expect(events[0].errorCode).toBe('Error')
    // Not due yet: a minute's backoff after the first failure.
    expect(events[0].nextAttemptAt.getTime() - events[0].receivedAt.getTime()).toBeGreaterThanOrEqual(59_000)
    expect(await channelHooks.sweep({ dryRun: false })).toMatchObject({ retried: 0 })
    const swept = await channelHooks.sweep({ dryRun: false }, new Date(Date.now() + 2 * 60_000))
    ;(channelsRepository as any).createEnquiry = original
    expect(swept).toMatchObject({ enabled: true, retried: 1 })
    expect(enquiryFor('IGSID-4')).toBeDefined()
  })

  test('a run that stopped after saving the message: the retry does the steps still owed, once', async () => {
    await connectInstagram()
    const original = automationsEngine.onInbound
    let calls = 0
    patch(automationsEngine, 'onInbound', async (...args: Parameters<typeof original>) => {
      calls += 1
      if (calls === 1) throw new Error('send blip')
      return original(...args)
    })
    const payload = igDm('IGSID-4b', 'mid.6b', 'hello')
    payload.entry[0]!.messaging[0]!.timestamp = Date.now() - 5 * 60_000
    await hook(payload, IG_SECRET)
    const enquiry = enquiryFor('IGSID-4b')
    expect(threadOf(enquiry.id)[0].handledAt ?? null).toBeNull()
    expect(pushes).toHaveLength(1)
    await channelHooks.sweep({ dryRun: false }, new Date(Date.now() + 2 * 60_000))
    expect(calls).toBe(2)
    expect(threadOf(enquiry.id)[0].handledAt).toBeInstanceOf(Date)
    // The push is not sent again; a delivery again after that: nothing owed.
    expect(pushes).toHaveLength(1)
    await hook(payload, IG_SECRET)
    expect(calls).toBe(2)
    expect(threadOf(enquiry.id)).toHaveLength(1)
  })

  test('the AI reads a garage’s messages up to its hourly cap', async () => {
    await connectInstagram()
    envValues.enquiryAiReadsPerHour = 1
    await hook(igDm('IGSID-AI1', 'mid.ai1', 'Ceramic coating for my Creta?'), IG_SECRET)
    await hook(igDm('IGSID-AI2', 'mid.ai2', 'Ceramic coating for my Creta?'), IG_SECRET)
    expect(enquiryFor('IGSID-AI1').aiFields).toMatchObject({ car: 'Creta' })
    expect(enquiryFor('IGSID-AI2').aiFields ?? null).toBeNull()
  })
})

// ─── Replying ────────────────────────────────────────────────────────────────

describe('replying on Instagram', () => {
  test('inside 24 hours: a DM lands in Meta’s outbox, stored, replied, idempotent on clientId', async () => {
    await connectInstagram()
    await hook(igDm('IGSID-5', 'mid.7', 'Price for wash?'), IG_SECRET)
    const enquiry = enquiryFor('IGSID-5')
    const res = await call('POST', `/${enquiry.id}/reply`, 'operator', { text: 'Foam wash is ₹500.', clientId: 'reply-0001' })
    expect(res.status).toBe(200)
    expect(res.body.data.enquiry.status).toBe('replied')
    expect(res.body.data.channel).toMatchObject({ name: 'instagram', connection: 'connected', canReply: true, replyAs: 'dm' })
    const sent = await outbox('IGSID-5')
    expect(sent).toEqual([expect.objectContaining({ channel: 'instagram', from: IG_ACCOUNT, as: 'dm', text: 'Foam wash is ₹500.' })])
    const line = threadOf(enquiry.id).at(-1)
    expect(line).toMatchObject({ direction: 'out', replyKind: 'dm', externalId: sent[0].id, sentByUserId: PEOPLE.operator, clientId: 'reply-0001' })
    await call('POST', `/${enquiry.id}/reply`, 'operator', { text: 'Foam wash is ₹500.', clientId: 'reply-0001' })
    expect(await outbox('IGSID-5')).toHaveLength(1)
    // The echo Instagram sends back for it is folded into the same line.
    await hook(igEcho('IGSID-5', sent[0].id, 'Foam wash is ₹500.'), IG_SECRET)
    expect(threadOf(enquiry.id).filter((m) => m.direction === 'out')).toHaveLength(1)
  })

  test('after 24 hours: ENQUIRY_WINDOW_CLOSED, nothing sent', async () => {
    await connectInstagram()
    await hook(igDm('IGSID-6', 'mid.8', 'hi'), IG_SECRET)
    const enquiry = enquiryFor('IGSID-6')
    threadOf(enquiry.id)[0].at = new Date(Date.now() - 25 * 3_600_000)
    const res = await call('POST', `/${enquiry.id}/reply`, 'owner', { text: 'Sorry for the delay', clientId: 'reply-0002' })
    expect(res.status).toBe(409)
    expect(res.body.code).toBe('ENQUIRY_WINDOW_CLOSED')
    expect(res.body.message).toBe('Reply window closed — reply in the Instagram app.')
    expect(await outbox('IGSID-6')).toHaveLength(0)
    const detail = await call('GET', `/${enquiry.id}`, 'owner')
    expect(detail.body.data.channel).toMatchObject({ canReply: false, replyAs: null, reason: 'ENQUIRY_WINDOW_CLOSED' })
  })

  test('Meta’s errors: rate limit (the line taken back, so the same clientId can try again), too long, a dead token', async () => {
    await connectInstagram()
    await hook(igDm('IGSID-7', 'mid.9', 'hi'), IG_SECRET)
    const enquiry = enquiryFor('IGSID-7')
    const rate = await call('POST', `/${enquiry.id}/reply`, 'owner', { text: 'hello [fail-rate]', clientId: 'reply-0003' })
    expect(rate.status).toBe(429)
    expect(rate.body.code).toBe('ENQUIRY_RATE_LIMITED')
    // The line stays, failed, so the person sees it; the same clientId sends it again on that line.
    const outs = () => threadOf(enquiry.id).filter((m) => m.direction === 'out')
    expect(outs()).toEqual([expect.objectContaining({ status: 'failed', clientId: 'reply-0003' })])
    expect((await call('POST', `/${enquiry.id}/reply`, 'owner', { text: 'hello', clientId: 'reply-0003' })).status).toBe(200)
    expect(outs()).toEqual([expect.objectContaining({ status: 'sent', clientId: 'reply-0003', body: 'hello' })])
    const long = await call('POST', `/${enquiry.id}/reply`, 'owner', { text: 'வ'.repeat(400), clientId: 'reply-0004' })
    expect(long.body.code).toBe('ENQUIRY_TEXT_INVALID')
    const dead = await call('POST', `/${enquiry.id}/reply`, 'owner', { text: 'again [fail-auth]', clientId: 'reply-0005' })
    expect(dead.status).toBe(409)
    expect(dead.body.code).toBe('ENQUIRY_RECONNECT')
    expect(connections[0].status).toBe('needs_reconnect')
    const after = await call('POST', `/${enquiry.id}/reply`, 'owner', { text: 'and again', clientId: 'reply-0006' })
    expect(after.body.code).toBe('ENQUIRY_RECONNECT')
  })

  test('a reply still sending: the same clientId is refused, not sent twice; a stuck one is failed by the sweep', async () => {
    await connectInstagram()
    await hook(igDm('IGSID-7b', 'mid.9b', 'hi'), IG_SECRET)
    const enquiry = enquiryFor('IGSID-7b')
    messages.push({
      id: uuid(), vendorId: GARAGE, enquiryId: enquiry.id, direction: 'out', channel: 'instagram', kind: 'text', body: 'On its way',
      status: 'pending', clientId: 'reply-0030', at: new Date(),
    })
    const again = await call('POST', `/${enquiry.id}/reply`, 'owner', { text: 'On its way', clientId: 'reply-0030' })
    expect(again.status).toBe(409)
    expect(again.body.code).toBe('ENQUIRY_REPLY_SENDING')
    expect(await outbox('IGSID-7b')).toHaveLength(0)
    // The AI and the window rules don't read a line that may never have gone.
    expect((await channelsRepository.thread(GARAGE, enquiry.id)).map((l) => l.body)).toEqual(['hi'])
    const swept = await channelHooks.sweep({ dryRun: false }, new Date(Date.now() + 6 * 60_000))
    expect(swept).toMatchObject({ failedReplies: 1 })
    expect(threadOf(enquiry.id).find((m) => m.clientId === 'reply-0030')).toMatchObject({ status: 'failed', errorCode: 'stale' })
    expect((await call('POST', `/${enquiry.id}/reply`, 'owner', { text: 'On its way', clientId: 'reply-0030' })).status).toBe(200)
    expect(await outbox('IGSID-7b')).toHaveLength(1)
  })

  test('an enquiry typed in by hand has no channel to reply on', async () => {
    enquiries.push({ id: id(8798), vendorId: GARAGE, source: 'call', status: 'new', lastMessageAt: new Date(), createdAt: new Date() })
    const res = await call('POST', `/${id(8798)}/reply`, 'owner', { text: 'hi', clientId: 'reply-0007' })
    expect(res.body.code).toBe('ENQUIRY_NO_CHANNEL')
  })
})

describe('comments', () => {
  test('“price?”: the private-reply DM and the public reply go once; the garage’s own comment is skipped', async () => {
    await connectInstagram()
    await hook(igComment('IGSID-8', 'C-1', 'Price for ceramic?'), IG_SECRET)
    const enquiry = enquiryFor('IGSID-8')
    expect(enquiry).toMatchObject({ source: 'instagram_comment', handle: 'karthik.cars' })
    expect(threadOf(enquiry.id)[0]).toMatchObject({ kind: 'comment', commentId: 'C-1', mediaId: 'MEDIA-1' })
    const priv = await outbox('C-1')
    expect(priv.map((m) => m.as).sort()).toEqual(['private_reply', 'public_reply'])
    expect(priv.find((m) => m.as === 'private_reply').text).toBe(
      `Hi there, thanks for asking! Our services and prices are here: ${env.garageBookSiteUrl}/garage/${GARAGE}. Send your car model and we can tell you the exact price.`
    )
    expect(priv.find((m) => m.as === 'public_reply').text).toBe('Sent you a DM with the prices.')
    expect(threadOf(enquiry.id).filter((m) => m.kind === 'auto').map((m) => m.replyKind).sort()).toEqual(['private_reply', 'public_reply'])
    // The same comment delivered again: nothing more.
    await hook(igComment('IGSID-8', 'C-1', 'Price for ceramic?'), IG_SECRET)
    expect(await outbox('C-1')).toHaveLength(2)
    // The garage's own reply under its post.
    await hook(igComment(IG_ACCOUNT, 'C-2', 'Thanks!', 'e2e_garage_000101'), IG_SECRET)
    expect(messages.some((m) => m.commentId === 'C-2')).toBe(false)
    // An automatic message doesn't count as the garage replying.
    expect(enquiry.status).toBe('new')
  })

  test('Instagram’s echo of an automatic DM, arriving before Detlio records the send, is not the garage replying', async () => {
    await connectInstagram()
    await hook(igDm('IGSID-8b', 'mid.8b', 'hello'), IG_SECRET)
    const enquiry = enquiryFor('IGSID-8b')
    // A rule's send claimed (in flight), its words hashed.
    const { textHash } = await import('./enquiry-channels.send.js')
    sends.push({ id: uuid(), vendorId: GARAGE, enquiryId: enquiry.id, key: 'closed_hours', ref: 'r', status: 'claimed', textHash: textHash('We are closed now'), at: new Date() })
    await hook(igEcho('IGSID-8b', 'mid.8c', 'We are closed now'), IG_SECRET)
    expect(threadOf(enquiry.id).at(-1)).toMatchObject({ direction: 'out', kind: 'auto', automationKey: 'closed_hours' })
    expect(enquiry.status).toBe('new')
    expect(enquiry.firstReplyAt ?? null).toBeNull()
    // A person typing in the Instagram app is a reply.
    await hook(igEcho('IGSID-8b', 'mid.8d', 'Hi, how can we help?'), IG_SECRET)
    expect(enquiry.status).toBe('replied')
  })

  test('a comment that doesn’t ask the price: one private reply by hand, then the window is closed', async () => {
    await connectInstagram()
    await hook(igComment('IGSID-9', 'C-3', 'Nice work!'), IG_SECRET)
    const enquiry = enquiryFor('IGSID-9')
    expect(await outbox('C-3')).toHaveLength(0)
    const first = await call('POST', `/${enquiry.id}/reply`, 'owner', { text: 'Thank you! Want a quote?', clientId: 'reply-0010' })
    expect(first.status).toBe(200)
    expect((await outbox('C-3'))[0]).toMatchObject({ as: 'private_reply' })
    const second = await call('POST', `/${enquiry.id}/reply`, 'owner', { text: 'Hello?', clientId: 'reply-0011' })
    expect(second.body.code).toBe('ENQUIRY_WINDOW_CLOSED')
    const pub = await call('POST', `/${enquiry.id}/public-reply`, 'owner', { text: 'DM sent!', clientId: 'reply-0012' })
    expect(pub.status).toBe(200)
    expect((await outbox('C-3')).map((m) => m.as)).toEqual(['private_reply', 'public_reply'])
    // Their answer is a DM: it joins the same enquiry and opens the 24 hours.
    await hook(igDm('IGSID-9', 'mid.10', 'Yes, for my Swift'), IG_SECRET)
    expect(enquiries.filter((e) => e.igUserId === 'IGSID-9')).toHaveLength(1)
    expect((await call('POST', `/${enquiry.id}/reply`, 'owner', { text: 'Swift ceramic is ₹9,000', clientId: 'reply-0013' })).status).toBe(200)
  })
})

describe('the automatic-message cap', () => {
  test('a send still in flight counts: a second rule at the same moment is skipped, not sent', async () => {
    await connectInstagram()
    hours = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, openTime: '09:00', closeTime: '19:00', isClosed: true }))
    await hook(igComment('IGSID-CAP', 'C-CAP', 'nice'), IG_SECRET)
    const enquiry = enquiryFor('IGSID-CAP')
    sends.push({ id: uuid(), vendorId: GARAGE, enquiryId: enquiry.id, key: 'price_comment', ref: 'in-flight', status: 'claimed', at: new Date() })
    await hook(igDm('IGSID-CAP', 'mid.cap', 'Are you open?'), IG_SECRET)
    expect(await outbox('IGSID-CAP')).toHaveLength(0)
    expect(sends.find((x) => x.key === 'closed_hours')).toMatchObject({ status: 'skipped', errorCode: 'cap' })
  })
})

describe('closed hours', () => {
  test('outside opening hours: the garage’s words once, with when it opens; not again within 12 hours', async () => {
    await connectInstagram()
    // Closed every day but in two days' time.
    const open = new Date(Date.now() + 2 * 86_400_000)
    const weekday = new Date(open.getTime() + 5.5 * 3_600_000).getUTCDay()
    hours = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, openTime: '09:00', closeTime: '19:00', isClosed: d !== weekday }))
    await hook(igDm('IGSID-10', 'mid.11', 'Are you open?'), IG_SECRET)
    const sent = await outbox('IGSID-10')
    expect(sent).toHaveLength(1)
    expect(sent[0].text).toMatch(/^Hi Insta, thanks for your message! Sample Car Care is closed right now\. We open on \w{3} \d{1,2} \w{3} at 9 AM and will reply then\.$/)
    await hook(igDm('IGSID-10', 'mid.12', 'Hello??'), IG_SECRET)
    expect(await outbox('IGSID-10')).toHaveLength(1)
  })

  test('turned off by the owner: nothing', async () => {
    await connectInstagram()
    hours = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, openTime: '09:00', closeTime: '19:00', isClosed: true }))
    const saved = await call('PUT', '/automations', 'owner', { rules: [{ key: 'closed_hours', enabled: false }] })
    expect(saved.status).toBe(200)
    await hook(igDm('IGSID-11', 'mid.13', 'Hi'), IG_SECRET)
    expect(await outbox('IGSID-11')).toHaveLength(0)
  })
})

// ─── WhatsApp ────────────────────────────────────────────────────────────────

describe('connecting WhatsApp', () => {
  test('the config and a one-time handoff for the page outside the app', async () => {
    const config = await call('POST', '/connect/whatsapp/config', 'owner')
    expect(config.body.data).toMatchObject({ appId: 'WAAPP', configId: 'WACONFIG', graphVersion: env.metaGraphVersion })
    const handoff = config.body.data.handoff as string
    expect(handoffs[0].hash).not.toBe(handoff)
    const peek = await call('POST', '/api/v1/meta/whatsapp/handoff', null, { handoff })
    expect(peek.body.data).toMatchObject({ appId: 'WAAPP', garage: 'Sample Car Care' })
    const done = await call('POST', '/api/v1/meta/whatsapp/complete', null, {
      handoff, code: 'wa-2', waba_id: WABA, phone_number_id: PHONE_ID, event: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING',
    })
    expect(done.status).toBe(200)
    // Nothing connected yet: a pending id for the garage app's owner to finish.
    const pending = done.body.data.pending as string
    expect(done.body.data).toMatchObject({ garage: 'Sample Car Care', appUrl: `detliogarages://book/enquiries/connect?wa=finish&pending=${pending}` })
    expect(JSON.stringify(done.body)).not.toContain('fake-token')
    expect(connections).toHaveLength(0)
    expect(graphCalls.some((c) => c.endsWith('/subscribed_apps'))).toBe(false)
    const finished = await call('POST', '/connect/whatsapp/finish', 'owner', { pending })
    expect(finished.status).toBe(200)
    expect(finished.body.data.whatsapp).toMatchObject({ status: 'connected', account: { id: PHONE_ID, onBusinessApp: true } })
    const again = await call('POST', '/api/v1/meta/whatsapp/complete', null, {
      handoff, code: 'wa-2', waba_id: WABA, phone_number_id: PHONE_ID, event: 'FINISH',
    })
    expect(again.status).toBe(410)
    expect(again.body.code).toBe('ENQUIRY_HANDOFF_EXPIRED')
  })

  test('a handoff link opened by another garage’s owner: its finish refused, nothing connected', async () => {
    const config = await call('POST', '/connect/whatsapp/config', 'owner')
    const done = await call('POST', '/api/v1/meta/whatsapp/complete', null, {
      handoff: config.body.data.handoff, code: 'wa-4', waba_id: WABA, phone_number_id: PHONE_ID, event: 'FINISH',
    })
    const hijack = await call('POST', '/connect/whatsapp/finish', 'otherOwner', { pending: done.body.data.pending })
    expect(hijack.status).toBe(403)
    expect(hijack.body.code).toBe('ENQUIRY_CONNECT_OTHER_GARAGE')
    expect(connections).toHaveLength(0)
    expect((await call('POST', '/connect/whatsapp/finish', 'owner', { pending: done.body.data.pending })).body.code).toBe('ENQUIRY_CONNECT_EXPIRED')
    // An Instagram pending id is not a WhatsApp one.
    const ig = pendingOf((await instagramLogin()).location)
    expect((await call('POST', '/connect/whatsapp/finish', 'owner', { pending: ig })).status).toBe(410)
  })

  test('a number not on the WABA the page named: refused before anything is kept', async () => {
    const res = await call('POST', '/connect/whatsapp/complete', 'owner', { code: 'wa-5', waba_id: WABA, phone_number_id: '106540352242999', event: 'FINISH' })
    expect(res.status).toBe(409)
    expect(res.body.code).toBe('ENQUIRY_WA_NUMBER_MISMATCH')
    expect(connections).toHaveLength(0)
    expect(graphCalls.some((c) => c.endsWith('/register') || c.endsWith('/subscribed_apps'))).toBe(false)
  })

  test('coexistence: subscribed, not registered, templates asked for; history not synced', async () => {
    const res = await connectWhatsApp()
    const row = connections.find((c) => c.channel === 'whatsapp')
    expect(row).toMatchObject({ status: 'connected', wabaId: WABA, externalAccountId: PHONE_ID, onBusinessApp: true })
    expect(pins).toEqual({})
    expect(graphCalls).toContain(`POST /api/v1/fake-meta/${env.metaGraphVersion}/${WABA}/subscribed_apps`)
    expect(graphCalls.some((c) => c.endsWith('/register'))).toBe(false)
    expect(graphCalls.some((c) => c.includes('history') || c.includes('smb_app_data'))).toBe(false)
    expect(res.body.data.whatsapp.templates).toEqual([
      { name: 'detlio_booking_confirmed', status: 'PENDING' },
      { name: 'detlio_booking_reminder', status: 'PENDING' },
    ])
  })

  test('a new number: registered with a 6-digit PIN, kept sealed, and the same PIN after a disconnect', async () => {
    await connectWhatsApp('FINISH')
    expect(graphCalls).toContain(`POST /api/v1/fake-meta/${env.metaGraphVersion}/${PHONE_ID}/register`)
    const sealed = pins[`${GARAGE}:${PHONE_ID}`]!
    expect(sealed).toStartWith('v1.')
    const pinOf = (n: number) => JSON.parse(graphBodies.filter((b) => b.path.endsWith('/register'))[n]!.body).pin
    expect(pinOf(0)).toMatch(/^\d{6}$/)
    expect(sealed).not.toContain(pinOf(0))
    await call('POST', '/channels/whatsapp/disconnect', 'owner')
    expect(pins[`${GARAGE}:${PHONE_ID}`]).toBe(sealed)
    await connectWhatsApp('FINISH')
    expect(pinOf(1)).toBe(pinOf(0))
  })

  test('a number with a two-step PIN Detlio doesn’t know: ENQUIRY_WA_PIN_MISMATCH', async () => {
    const res = await call('POST', '/connect/whatsapp/complete', 'owner', { code: 'wa-pinmismatch', waba_id: WABA, phone_number_id: PHONE_ID, event: 'FINISH' })
    expect(res.status).toBe(409)
    expect(res.body.code).toBe('ENQUIRY_WA_PIN_MISMATCH')
    expect(connections).toHaveLength(0)
  })

  test('a number on another garage: refused; no number picked: refused', async () => {
    connections.push({ id: uuid(), vendorId: OTHER_GARAGE, channel: 'whatsapp', status: 'connected', externalAccountId: PHONE_ID, wabaId: '1' })
    const taken = await call('POST', '/connect/whatsapp/complete', 'owner', { code: 'wa-3', waba_id: WABA, phone_number_id: PHONE_ID, event: 'FINISH' })
    expect(taken.body.code).toBe('ENQUIRY_WA_TAKEN')
    const none = await call('POST', '/connect/whatsapp/complete', 'owner', { code: 'wa-3', waba_id: WABA, event: 'FINISH_ONLY_WABA' })
    expect(none.body.code).toBe('ENQUIRY_WA_NO_NUMBER')
  })

})

describe('WhatsApp messages', () => {
  test('inbound, a reply to the wa_id, then delivery and read; the business app’s echo; template and account updates', async () => {
    await connectWhatsApp()
    await hook(waText('919840011223', 'wamid.in1', 'Hi, foam wash today?'), WA_SECRET)
    const enquiry = enquiryFor('919840011223')
    expect(enquiry).toMatchObject({ source: 'whatsapp', phone: '9840011223', contactName: 'Karthik Raja', waUserId: 'IN.919840011223' })
    expect(pushes[0].title).toBe('New enquiry on WhatsApp')
    const res = await call('POST', `/${enquiry.id}/reply`, 'operator', { text: 'Yes, 4 PM free', clientId: 'reply-0020' })
    expect(res.status).toBe(200)
    const [sent] = await outbox('919840011223')
    expect(sent).toMatchObject({ channel: 'whatsapp', from: PHONE_ID, as: 'text', text: 'Yes, 4 PM free' })
    const statuses = (status: string) => wa('messages', { statuses: [{ id: sent.id, status, timestamp: String(Math.floor(Date.now() / 1000)), recipient_id: '919840011223' }] })
    await hook(statuses('read'), WA_SECRET)
    await hook(statuses('delivered'), WA_SECRET)
    expect(threadOf(enquiry.id).find((m) => m.externalId === sent.id).status).toBe('read')

    await hook(
      wa('smb_message_echoes', { message_echoes: [{ from: '919800000000', to: '919840011223', id: 'wamid.e1', type: 'text', text: { body: 'See you at 4' } }] }),
      WA_SECRET
    )
    expect(threadOf(enquiry.id).at(-1)).toMatchObject({ direction: 'out', body: 'See you at 4' })

    await hook(
      wa('message_template_status_update', { event: 'APPROVED', message_template_name: 'detlio_booking_confirmed', message_template_id: 5 }),
      WA_SECRET
    )
    expect(connections[0].templates.detlio_booking_confirmed.status).toBe('APPROVED')
    await hook(wa('account_update', { event: 'PARTNER_REMOVED' }), WA_SECRET)
    expect(connections[0]).toMatchObject({ status: 'disconnected', tokenCiphertext: null, lastErrorCode: 'partner_removed' })
  })

  test('an enquiry typed in as WhatsApp with the phone gets the thread', async () => {
    await connectWhatsApp()
    enquiries.push({ id: id(8799), vendorId: GARAGE, source: 'whatsapp', status: 'follow_up', phone: '9840055555', lastMessageAt: new Date(), createdAt: new Date() })
    await hook(waText('919840055555', 'wamid.in2', 'Any update?'), WA_SECRET)
    expect(enquiries.filter((e) => e.phone === '9840055555')).toHaveLength(1)
    expect(enquiries.find((e) => e.id === id(8799))).toMatchObject({ waId: '919840055555', waUserId: 'IN.919840055555' })
  })

  test('a failed status that beats Meta’s answer to the send is applied when the id is set', async () => {
    await connectWhatsApp()
    await hook(waText('919840088888', 'wamid.in5', 'hi'), WA_SECRET)
    const enquiry = enquiryFor('919840088888')
    setGraphFetch(async (url, init) => {
      const res = await graphFetch(url, init)
      if (new URL(url).pathname.endsWith('/messages')) {
        const sentId = ((await res.clone().json()) as any).messages[0].id
        await hook(
          wa('messages', {
            statuses: [{ id: sentId, status: 'failed', timestamp: String(Math.floor(Date.now() / 1000)), recipient_id: '919840088888', errors: [{ code: 131026 }] }],
          }),
          WA_SECRET
        )
        expect(earlyStatuses).toHaveLength(1)
      }
      return res
    })
    try {
      expect((await call('POST', `/${enquiry.id}/reply`, 'owner', { text: 'Hello', clientId: 'reply-0022' })).status).toBe(200)
    } finally {
      setGraphFetch(graphFetch)
    }
    expect(threadOf(enquiry.id).find((m) => m.clientId === 'reply-0022')).toMatchObject({ status: 'failed' })
    expect(earlyStatuses).toHaveLength(0)
  })

  test('two first messages naming the person differently, at once: one enquiry', async () => {
    await connectWhatsApp()
    const ts = String(Math.floor(Date.now() / 1000))
    const both = waText('919840099999', 'wamid.c1', 'hi')
    const phoneOnly = wa('messages', {
      contacts: [{ profile: { name: 'Karthik Raja' }, wa_id: '919840099999' }],
      messages: [{ from: '919840099999', id: 'wamid.c2', timestamp: ts, type: 'text', text: { body: 'there?' } }],
    })
    const userOnly = wa('messages', {
      contacts: [{ profile: { name: 'Karthik Raja' }, user_id: 'IN.919840099999' }],
      messages: [{ from_user_id: 'IN.919840099999', id: 'wamid.c3', timestamp: ts, type: 'text', text: { body: 'hello?' } }],
    })
    await Promise.all([hook(phoneOnly, WA_SECRET), hook(both, WA_SECRET), hook(userOnly, WA_SECRET)])
    await settle()
    const mine = enquiries.filter((e) => e.waId === '919840099999' || e.waUserId === 'IN.919840099999')
    expect(mine).toHaveLength(1)
    expect(threadOf(mine[0].id)).toHaveLength(3)
  })

  test('outside 24 hours: refused', async () => {
    await connectWhatsApp()
    await hook(waText('919840066666', 'wamid.in3', 'hi'), WA_SECRET)
    const enquiry = enquiryFor('919840066666')
    threadOf(enquiry.id)[0].at = new Date(Date.now() - 25 * 3_600_000)
    const res = await call('POST', `/${enquiry.id}/reply`, 'owner', { text: 'hi', clientId: 'reply-0021' })
    expect(res.body).toMatchObject({ code: 'ENQUIRY_WINDOW_CLOSED', message: 'Reply window closed — reply in the WhatsApp Business app.' })
  })
})

// ─── Automations ─────────────────────────────────────────────────────────────

describe('automations (owner)', () => {
  test('the defaults, then a change saved; bad variables refused', async () => {
    const res = await call('GET', '/automations', 'owner')
    expect(res.body.data.rules.map((r: any) => [r.key, r.enabled])).toEqual([
      ['closed_hours', true], ['price_comment', true], ['follow_up_nudge', true],
      ['booking_confirmation', true], ['day_before_reminder', false], ['thanks', false],
    ])
    const bad = await call('PUT', '/automations', 'owner', { rules: [{ key: 'thanks', enabled: true, text: 'Thanks {phone}' }] })
    expect(bad.status).toBe(400)
    expect(bad.body.code).toBe('ENQUIRY_AUTOMATION_TEXT')
    const nudgeText = await call('PUT', '/automations', 'owner', { rules: [{ key: 'follow_up_nudge', enabled: true, text: 'x' }] })
    expect(nudgeText.body.code).toBe('ENQUIRY_AUTOMATION_INVALID')
    const good = await call('PUT', '/automations', 'owner', {
      ai: false,
      rules: [
        { key: 'thanks', enabled: true, text: 'Thanks {name}! See you again at {garage}.' },
        { key: 'price_comment', enabled: true, settings: { publicReply: false } },
      ],
    })
    expect(good.status).toBe(200)
    expect(good.body.data.ai.enabled).toBe(false)
    expect(good.body.data.rules.find((r: any) => r.key === 'thanks')).toMatchObject({ enabled: true, text: 'Thanks {name}! See you again at {garage}.' })
    expect(good.body.data.rules.find((r: any) => r.key === 'price_comment').settings.publicReply).toBe(false)
  })

  test('booking confirmation: in-window text, else the approved template, else a note', async () => {
    await connectWhatsApp()
    await hook(waText('919840077777', 'wamid.in4', 'Book me'), WA_SECRET)
    const enquiry = enquiryFor('919840077777')
    const at = new Date('2026-12-12T04:30:00Z')
    await automationsEngine.onBooked({ vendorId: GARAGE, enquiryId: enquiry.id, ref: 'job-1', at, services: ['Foam wash'] })
    expect((await outbox('919840077777')).at(-1)).toMatchObject({
      as: 'text',
      text: 'Hi Karthik, your Foam wash at Sample Car Care is booked for Sat 12 Dec, 10 AM. See you then!',
    })
    // The same booking again: claimed already.
    await automationsEngine.onBooked({ vendorId: GARAGE, enquiryId: enquiry.id, ref: 'job-1', at, services: ['Foam wash'] })
    expect(await outbox('919840077777')).toHaveLength(1)
    // Outside the window, template not approved yet: a note.
    threadOf(enquiry.id).find((m) => m.direction === 'in').at = new Date(Date.now() - 30 * 3_600_000)
    await automationsEngine.onBooked({ vendorId: GARAGE, enquiryId: enquiry.id, ref: 'job-2', at, services: ['Foam wash'] })
    expect(threadOf(enquiry.id).at(-1)).toMatchObject({ kind: 'system', body: 'Couldn’t send the booking confirmation: the WhatsApp template isn’t approved yet' })
    // Approved: the template.
    connections[0].templates.detlio_booking_confirmed.status = 'APPROVED'
    await automationsEngine.onBooked({ vendorId: GARAGE, enquiryId: enquiry.id, ref: 'job-3', at, services: ['Foam wash'] })
    expect((await outbox('919840077777')).at(-1)).toMatchObject({
      as: 'template',
      template: { name: 'detlio_booking_confirmed', params: ['Foam wash', 'Sat 12 Dec, 10 AM', 'Sample Car Care'] },
    })
    expect(threadOf(enquiry.id).at(-1)).toMatchObject({ kind: 'auto', replyKind: 'template', automationKey: 'booking_confirmation' })
  })

  test('a pay-link booking paid: the enquiry booked, a line, the confirmation', async () => {
    await connectInstagram()
    await hook(igDm('IGSID-12', 'mid.14', 'link pls'), IG_SECRET)
    const enquiry = enquiryFor('IGSID-12')
    messages.push({ id: uuid(), vendorId: GARAGE, enquiryId: enquiry.id, direction: 'out', channel: 'note', kind: 'system', body: 'Pay link sent', payLinkId: 'LINK-1', status: 'sent', at: new Date() })
    bookings['B-1'] = { id: 'B-1', ownLinkId: 'LINK-1', scheduledAt: new Date('2026-12-12T04:30:00Z'), vendorId: GARAGE, status: 'pending' }
    await channelHooks.linkPaidBooking('B-1')
    expect(enquiry).toMatchObject({ status: 'booked', bookingId: 'B-1' })
    expect(threadOf(enquiry.id).some((m) => m.body === 'Paid online · booked for Sat 12 Dec, 10 AM')).toBe(true)
    expect((await outbox('IGSID-12')).at(-1).text).toMatch(/your Foam wash at Sample Car Care is booked for Sat 12 Dec, 10 AM/)
    // Paid again (the other consumer): nothing more.
    await channelHooks.linkPaidBooking('B-1')
    expect(await outbox('IGSID-12')).toHaveLength(1)
  })

  test('the nudge: one push, no name, once per unanswered message', async () => {
    await connectInstagram()
    await hook(igDm('IGSID-13', 'mid.15', 'hello'), IG_SECRET)
    const enquiry = enquiryFor('IGSID-13')
    enquiry.lastInboundAt = new Date(Date.now() - 21 * 3_600_000)
    pushes = []
    await channelHooks.sweep({ dryRun: false })
    await channelHooks.sweep({ dryRun: false })
    expect(pushes).toEqual([expect.objectContaining({ title: 'An enquiry is waiting', body: 'About 4 hours left to reply on Instagram.' })])
  })
})

// ─── AI drafts ───────────────────────────────────────────────────────────────

describe('the AI draft', () => {
  test('from the price list, never sent; off when the garage turned AI off', async () => {
    await connectInstagram()
    await hook(igDm('IGSID-14', 'mid.16', 'foam wash price? I am Karthik, 9840012345'), IG_SECRET)
    const enquiry = enquiryFor('IGSID-14')
    const res = await call('POST', `/${enquiry.id}/draft`, 'operator')
    expect(res.status).toBe(200)
    expect(res.body.data.draft).toStartWith('Thanks for your message! Foam wash is ₹500.00.')
    expect(await outbox('IGSID-14')).toHaveLength(0)
    garages[GARAGE]!.aiEnabled = false
    expect((await call('POST', `/${enquiry.id}/draft`, 'operator')).body.code).toBe('ENQUIRY_AI_OFF')
  })
})

// ─── Meta's callbacks ────────────────────────────────────────────────────────

describe('deauthorize and data deletion', () => {
  test('deauthorize: the person’s connections disconnected; a bad signed_request refused', async () => {
    await connectInstagram()
    const userId = connections[0].metaUserId
    const bad = await call('POST', '/api/v1/meta/instagram/deauthorize', null, `signed_request=${makeSignedRequest({ user_id: userId }, 'wrong')}`, {
      'content-type': 'application/x-www-form-urlencoded',
    })
    expect(bad.status).toBe(400)
    const ok = await call('POST', '/api/v1/meta/instagram/deauthorize', null, `signed_request=${makeSignedRequest({ user_id: userId }, IG_SECRET)}`, {
      'content-type': 'application/x-www-form-urlencoded',
    })
    expect(ok.status).toBe(200)
    expect(connections[0]).toMatchObject({ status: 'disconnected', tokenCiphertext: null, lastErrorCode: 'deauthorized' })
    expect(deletions.at(-1)).toMatchObject({ kind: 'deauthorize', completed: true, connections: 1 })
  })

  test('matched on debug_token’s app-scoped id too; an id matching nothing is kept pending for ops', async () => {
    await connectInstagram()
    const ids: string[] = connections[0].metaUserIds
    expect(ids).toHaveLength(2)
    const asid = ids.find((x) => x !== connections[0].metaUserId)!
    const form = { 'content-type': 'application/x-www-form-urlencoded' }
    await call('POST', '/api/v1/meta/instagram/deauthorize', null, `signed_request=${makeSignedRequest({ user_id: asid }, IG_SECRET)}`, form)
    expect(connections[0].status).toBe('disconnected')
    const res = await call('POST', '/api/v1/meta/instagram/data-deletion', null, `signed_request=${makeSignedRequest({ user_id: '999999' }, IG_SECRET)}`, form)
    expect(res.status).toBe(200)
    expect(deletions.at(-1)).toMatchObject({ kind: 'data_deletion', completed: false, connections: 0 })
    expect((await call('GET', `/api/v1/meta/data-deletion/${res.body.confirmation_code}`, null)).body.data.status).toBe('pending')
    expect(await channelHooks.sweep({ dryRun: true })).toMatchObject({ pendingMetaRequests: 1 })
    expect(await channelHooks.sweep({ dryRun: false })).toMatchObject({ pendingMetaRequests: 1 })
  })

  test('data deletion: messages and Meta’s ids gone, a confirmation code and a status URL', async () => {
    await connectInstagram()
    await hook(igDm('IGSID-15', 'mid.17', 'Ceramic coating for my Creta? I am Ravi'), IG_SECRET)
    expect(enquiries[0]).toMatchObject({ contactName: 'Insta Customer', car: 'Creta' })
    const userId = connections[0].metaUserId
    const res = await call('POST', '/api/v1/meta/instagram/data-deletion', null, `signed_request=${makeSignedRequest({ user_id: userId }, IG_SECRET)}`, {
      'content-type': 'application/x-www-form-urlencoded',
    })
    expect(res.status).toBe(200)
    expect(res.body.confirmation_code).toMatch(/^[a-f0-9]{20}$/)
    expect(res.body.url).toBe(`http://localhost/api/v1/meta/data-deletion/${res.body.confirmation_code}`)
    expect(messages).toHaveLength(0)
    expect(enquiries[0]).toMatchObject({ igUserId: null, contactName: null, handle: null, phone: null, car: null, aiFields: null })
    expect(events).toHaveLength(0)
    expect(connections[0]).toMatchObject({ status: 'disconnected', externalAccountId: null, metaUserIds: null })
    expect(deletions[0]).toMatchObject({ app: 'instagram', kind: 'data_deletion', completed: true, connections: 1, messages: 1 })
    expect(deletions[0].userHash).not.toContain(userId)
    const status = await call('GET', `/api/v1/meta/data-deletion/${res.body.confirmation_code}`, null)
    expect(status.body.data).toMatchObject({ status: 'complete' })
    expect((await call('GET', '/api/v1/meta/data-deletion/ffffffffffffffffffff', null)).status).toBe(404)
  })
})

// ─── Admin ───────────────────────────────────────────────────────────────────

describe('admin: the pilot switch', () => {
  const url = `/api/v1/admin/vendors/${GARAGE}/enquiries`

  test('read, switched off and on, audited; refused for the Bin and for a garage seat', async () => {
    expect((await call('GET', url, 'admin')).body.data).toMatchObject({ enabled: true, serverOn: true, lastChange: null })
    const off = await call('PUT', url, 'admin', { enabled: false })
    expect(off.body.data).toMatchObject({ enabled: false, lastChange: { by: 'admin' } })
    expect(audits).toEqual([expect.objectContaining({ action: 'enquiries_switched', vendorId: GARAGE, before: true, after: false })])
    expect((await call('GET', '/channels', 'owner')).status).toBe(404)
    garages[GARAGE]!.deletedAt = new Date()
    expect((await call('PUT', url, 'admin', { enabled: true })).status).toBe(409)
    expect((await call('PUT', url, 'owner', { enabled: true })).status).toBeGreaterThanOrEqual(401)
  })
})

// The handoff fixture leaks nothing: handoff codes and tokens never appear in a channels answer.
describe('what the apps see', () => {
  test('no token, PIN or Meta user id in the channels answer', async () => {
    await connectWhatsApp('FINISH')
    const text = JSON.stringify((await call('GET', '/channels', 'owner')).body)
    expect(text).not.toMatch(/v1\.[0-9a-f]{8}\./)
    expect(text).not.toContain(connections[0].metaUserId)
  })

  test('the ingest service reads nothing for an event that names no connected account', async () => {
    await hook(igDm('IGSID-X', 'mid.x', 'hi'), IG_SECRET)
    expect(enquiries).toHaveLength(0)
    expect(events[0].processedAt).toBeInstanceOf(Date)
    expect(ingestService).toBeDefined()
  })
})
