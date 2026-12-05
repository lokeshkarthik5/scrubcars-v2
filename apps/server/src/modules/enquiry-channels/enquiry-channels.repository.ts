import { sql, type SQL } from 'drizzle-orm'
import { db } from '../../db/index.js'
import type {
  ChannelName,
  ChannelStatus,
  ChannelTemplateState,
  EnquiryAutomationKey,
  EnquiryReplyKind,
  EnquirySource,
  EnquiryStatus,
} from '../../db/schema.js'
import { OPEN_STATUSES } from '../../lib/enquiries.js'
import { num, type Tx } from '../garage-book/garage-book.repository.js'

/**
 * Enquiries part B's reads and writes (0089): connected accounts, Meta's
 * webhook inbox, the threads' channel messages, the automations and their
 * claims. Raw SQL where a partial unique index decides (ON CONFLICT … WHERE).
 * One read at a time (one-read-at-a-time.test.ts); logs never here.
 */

type Executor = Tx | typeof db

/** The audit action every flip of a garage's Enquiries switch is logged as. */
export const ENQUIRIES_AUDIT_ACTION = 'enquiries_switched'

const date = (value: unknown): Date | null =>
  value === null || value === undefined ? null : new Date(value as string)
const iso = (value: Date) => value.toISOString()
const inList = (values: readonly string[]) =>
  sql.join(
    values.map((value) => sql`${value}`),
    sql`, `
  )

export interface ConnectionRow {
  id: string
  vendorId: string
  channel: ChannelName
  status: ChannelStatus
  externalAccountId: string | null
  igUsername: string | null
  accountChoices: Array<{ id: string; username: string | null }> | null
  clientBusinessId: string | null
  wabaId: string | null
  businessId: string | null
  displayPhone: string | null
  verifiedName: string | null
  onBusinessApp: boolean | null
  platformType: string | null
  metaUserId: string | null
  tokenCiphertext: string | null
  pinCiphertext: string | null
  templates: Record<string, ChannelTemplateState> | null
  connectedAt: Date | null
  lastEventAt: Date | null
  lastErrorCode: string | null
  updatedAt: Date
}

type RawConnection = Record<string, unknown>

function toConnection(raw: RawConnection): ConnectionRow {
  return {
    id: raw.id as string,
    vendorId: raw.vendor_id as string,
    channel: raw.channel as ChannelName,
    status: raw.status as ChannelStatus,
    externalAccountId: (raw.external_account_id as string | null) ?? null,
    igUsername: (raw.ig_username as string | null) ?? null,
    accountChoices: (raw.account_choices as ConnectionRow['accountChoices']) ?? null,
    clientBusinessId: (raw.client_business_id as string | null) ?? null,
    wabaId: (raw.waba_id as string | null) ?? null,
    businessId: (raw.business_id as string | null) ?? null,
    displayPhone: (raw.display_phone as string | null) ?? null,
    verifiedName: (raw.verified_name as string | null) ?? null,
    onBusinessApp: (raw.on_business_app as boolean | null) ?? null,
    platformType: (raw.platform_type as string | null) ?? null,
    metaUserId: (raw.meta_user_id as string | null) ?? null,
    tokenCiphertext: (raw.token_ciphertext as string | null) ?? null,
    pinCiphertext: (raw.pin_ciphertext as string | null) ?? null,
    templates: (raw.templates as ConnectionRow['templates']) ?? null,
    connectedAt: date(raw.connected_at),
    lastEventAt: date(raw.last_event_at),
    lastErrorCode: (raw.last_error_code as string | null) ?? null,
    updatedAt: date(raw.updated_at)!,
  }
}

async function connections(executor: Executor, where: SQL): Promise<ConnectionRow[]> {
  const rows = await executor.execute<RawConnection>(sql`SELECT * FROM garage_channel_connections WHERE ${where}`)
  return Array.from(rows).map(toConnection)
}

/** What a connect writes. Undefined leaves a column as it is; null clears it. */
export interface ConnectionWrite {
  status: ChannelStatus
  externalAccountId?: string | null
  igUsername?: string | null
  accountChoices?: Array<{ id: string; username: string | null }> | null
  clientBusinessId?: string | null
  wabaId?: string | null
  businessId?: string | null
  displayPhone?: string | null
  verifiedName?: string | null
  onBusinessApp?: boolean | null
  platformType?: string | null
  metaUserId?: string | null
  tokenCiphertext?: string | null
  pinCiphertext?: string | null
  templates?: Record<string, ChannelTemplateState> | null
  connectedBy?: string | null
  connectedAt?: Date | null
  lastErrorCode?: string | null
}

const COLUMN: Record<keyof ConnectionWrite, string> = {
  status: 'status',
  externalAccountId: 'external_account_id',
  igUsername: 'ig_username',
  accountChoices: 'account_choices',
  clientBusinessId: 'client_business_id',
  wabaId: 'waba_id',
  businessId: 'business_id',
  displayPhone: 'display_phone',
  verifiedName: 'verified_name',
  onBusinessApp: 'on_business_app',
  platformType: 'platform_type',
  metaUserId: 'meta_user_id',
  tokenCiphertext: 'token_ciphertext',
  pinCiphertext: 'pin_ciphertext',
  templates: 'templates',
  connectedBy: 'connected_by',
  connectedAt: 'connected_at',
  lastErrorCode: 'last_error_code',
}

const JSON_COLUMNS = new Set(['accountChoices', 'templates'])

function valueSql(key: keyof ConnectionWrite, value: unknown): SQL {
  if (value === null) return sql`NULL`
  if (JSON_COLUMNS.has(key)) return sql`${JSON.stringify(value)}::jsonb`
  if (value instanceof Date) return sql`${iso(value)}::timestamptz`
  return sql`${value}`
}

export interface ChannelEnquiryFacts {
  id: string
  vendorId: string
  source: EnquirySource
  status: EnquiryStatus
  contactName: string | null
  handle: string | null
  phone: string | null
  car: string | null
  service: string | null
  wanted: string | null
  igUserId: string | null
  waUserId: string | null
  waId: string | null
  lastInboundAt: Date | null
  firstReplyAt: Date | null
  aiFields: Record<string, unknown> | null
  garageJobId: string | null
  bookingId: string | null
}

function toFacts(raw: Record<string, unknown>): ChannelEnquiryFacts {
  return {
    id: raw.id as string,
    vendorId: raw.vendor_id as string,
    source: raw.source as EnquirySource,
    status: raw.status as EnquiryStatus,
    contactName: (raw.contact_name as string | null) ?? null,
    handle: (raw.handle as string | null) ?? null,
    phone: (raw.phone as string | null) ?? null,
    car: (raw.car as string | null) ?? null,
    service: (raw.service as string | null) ?? null,
    wanted: (raw.wanted as string | null) ?? null,
    igUserId: (raw.ig_user_id as string | null) ?? null,
    waUserId: (raw.wa_user_id as string | null) ?? null,
    waId: (raw.wa_id as string | null) ?? null,
    lastInboundAt: date(raw.last_inbound_at),
    firstReplyAt: date(raw.first_reply_at),
    aiFields: (raw.ai_fields as Record<string, unknown> | null) ?? null,
    garageJobId: (raw.garage_job_id as string | null) ?? null,
    bookingId: (raw.booking_id as string | null) ?? null,
  }
}

const FACT_COLUMNS = sql.raw(`e.id, e.vendor_id, e.source, e.status, e.contact_name, e.handle, e.phone, e.car, e.service,
  e.wanted, e.ig_user_id, e.wa_user_id, e.wa_id, e.last_inbound_at, e.first_reply_at, e.ai_fields,
  e.garage_job_id, e.booking_id`)

export interface ChannelMessageWrite {
  vendorId: string
  enquiryId: string
  direction: 'in' | 'out'
  channel: ChannelName | 'note'
  kind: 'text' | 'comment' | 'media' | 'auto' | 'system'
  body: string
  externalId?: string | null
  sentByUserId?: string | null
  automationKey?: EnquiryAutomationKey | null
  status: 'received' | 'sent' | 'delivered' | 'read' | 'failed'
  errorCode?: string | null
  commentId?: string | null
  mediaId?: string | null
  replyToCommentId?: string | null
  replyKind?: EnquiryReplyKind | null
  payLinkId?: string | null
  clientId?: string | null
  at: Date
}

export interface ThreadLine {
  direction: 'in' | 'out'
  kind: string
  body: string
  createdAt: Date
}

export interface GarageFacts {
  id: string
  businessName: string
  enquiriesEnabled: boolean
  aiEnabled: boolean
  deleted: boolean
}

export interface AutomationRow {
  key: EnquiryAutomationKey
  enabled: boolean
  text: string | null
  settings: Record<string, unknown>
}

export const channelsRepository = {
  transaction<T>(work: (tx: Tx) => Promise<T>) {
    return db.transaction(work)
  },

  /** Serialises everything done to one enquiry (the same lock as Part A's, so a reply and a note queue). */
  async lockEnquiry(tx: Tx, enquiryId: string) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`garage-enquiry:${enquiryId}`})::bigint)`)
  },

  /** One contact on one garage's channel at a time: two webhooks for a new contact make one enquiry. */
  async lockContact(tx: Tx, vendorId: string, source: string, key: string) {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`garage-enquiry-contact:${vendorId}:${source}:${key}`})::bigint)`
    )
  },

  /** A garage's connect writes: one at a time per garage and channel. */
  async lockConnection(tx: Tx, vendorId: string, channel: ChannelName) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`garage-channel:${vendorId}:${channel}`})::bigint)`)
  },

  // ─── The garage ─────────────────────────────────────────────────────────────

  async garage(vendorId: string): Promise<GarageFacts | null> {
    const rows = await db.execute<{
      id: string
      business_name: string
      enquiries_enabled: boolean
      enquiry_ai_enabled: boolean
      deleted_at: string | null
    }>(sql`
      SELECT id, business_name, enquiries_enabled, enquiry_ai_enabled, deleted_at
        FROM vendors WHERE id = ${vendorId} LIMIT 1
    `)
    const row = Array.from(rows)[0]
    return row
      ? {
          id: row.id,
          businessName: row.business_name,
          enquiriesEnabled: row.enquiries_enabled,
          aiEnabled: row.enquiry_ai_enabled,
          deleted: row.deleted_at !== null,
        }
      : null
  },

  async setAiEnabled(vendorId: string, enabled: boolean) {
    await db.execute(sql`UPDATE vendors SET enquiry_ai_enabled = ${enabled} WHERE id = ${vendorId}`)
  },

  /** The garage's weekly hours and its holidays from today for two weeks (the closed-hours reply). */
  async hours(vendorId: string, fromKey: string, toKey: string) {
    const hours = await db.execute<{ day_of_week: number; open_time: string; close_time: string; is_closed: boolean }>(sql`
      SELECT day_of_week, open_time::text AS open_time, close_time::text AS close_time, is_closed
        FROM vendor_working_hours WHERE vendor_id = ${vendorId}
    `)
    const closures = await db.execute<{ date: string }>(sql`
      SELECT date::text AS date FROM vendor_closures
       WHERE vendor_id = ${vendorId} AND date >= ${fromKey}::date AND date <= ${toKey}::date
    `)
    return {
      hours: Array.from(hours).map((row) => ({
        dayOfWeek: Number(row.day_of_week),
        openTime: row.open_time,
        closeTime: row.close_time,
        isClosed: row.is_closed,
      })),
      holidays: new Set(Array.from(closures).map((row) => row.date)),
    }
  },

  /** The garage's live price list (the AI's services and the draft's prices). */
  async services(vendorId: string) {
    const rows = await db.execute<{ id: string; name: string; price: string; duration_mins: number | null }>(sql`
      SELECT id, name, price::text AS price, duration_mins FROM services
       WHERE vendor_id = ${vendorId} AND is_active = true AND deleted_at IS NULL
       ORDER BY name LIMIT 60
    `)
    return Array.from(rows).map((row) => ({
      id: row.id,
      name: row.name,
      price: row.price,
      durationMins: row.duration_mins === null ? null : Number(row.duration_mins),
    }))
  },

  /** Names Detlio holds for the garage's team: taken out of anything the AI reads. */
  async teamNames(vendorId: string): Promise<string[]> {
    const rows = await db.execute<{ name: string | null }>(sql`
      SELECT u.name FROM user_member_mapping m JOIN users u ON u.id = m.user_id
       WHERE m.vendor_id = ${vendorId} AND m.status = 'active'
      UNION ALL
      SELECT t.name FROM garage_team_members t WHERE t.vendor_id = ${vendorId} AND t.deleted_at IS NULL
    `)
    return Array.from(rows).flatMap((row) => (row.name ? [row.name] : []))
  },

  /** Whether this seat is still an active owner of the garage (a handoff's completion). */
  async isActiveOwner(vendorId: string, userId: string): Promise<boolean> {
    const rows = await db.execute<{ n: number | string }>(sql`
      SELECT count(*) AS n FROM user_member_mapping
       WHERE vendor_id = ${vendorId} AND user_id = ${userId} AND status = 'active' AND role = 'vendor_admin'
    `)
    return num(Array.from(rows)[0]?.n) > 0
  },

  // ─── Connections ────────────────────────────────────────────────────────────

  async connection(vendorId: string, channel: ChannelName, executor: Executor = db): Promise<ConnectionRow | null> {
    return (await connections(executor, sql`vendor_id = ${vendorId} AND channel = ${channel}`))[0] ?? null
  },

  async connectionsOf(vendorId: string): Promise<ConnectionRow[]> {
    return connections(db, sql`vendor_id = ${vendorId} ORDER BY channel`)
  },

  /** The live connection on this account (an IG account id, a WhatsApp phone number id). */
  async connectionByAccount(channel: ChannelName, accountId: string, executor: Executor = db): Promise<ConnectionRow | null> {
    return (
      (await connections(
        executor,
        sql`channel = ${channel} AND external_account_id = ${accountId} AND status <> 'disconnected' LIMIT 1`
      ))[0] ?? null
    )
  },

  async connectionsByWaba(wabaId: string): Promise<ConnectionRow[]> {
    return connections(db, sql`channel = 'whatsapp' AND waba_id = ${wabaId} AND status <> 'disconnected'`)
  },

  async connectionsByMetaUser(channel: ChannelName, metaUserId: string): Promise<ConnectionRow[]> {
    return connections(db, sql`channel = ${channel} AND meta_user_id = ${metaUserId}`)
  },

  /** Insert or update the garage's row for the channel. Throws Postgres 23505 when the account is another garage's. */
  async saveConnection(tx: Executor, vendorId: string, channel: ChannelName, write: ConnectionWrite, now: Date): Promise<string> {
    const entries = Object.entries(write).filter(([, value]) => value !== undefined) as Array<[keyof ConnectionWrite, unknown]>
    const columns = sql.join(
      entries.map(([key]) => sql.raw(COLUMN[key])),
      sql`, `
    )
    const values = sql.join(
      entries.map(([key, value]) => valueSql(key, value)),
      sql`, `
    )
    const updates = sql.join(
      entries.map(([key]) => sql.raw(`${COLUMN[key]} = EXCLUDED.${COLUMN[key]}`)),
      sql`, `
    )
    const rows = await tx.execute<{ id: string }>(sql`
      INSERT INTO garage_channel_connections (vendor_id, channel, ${columns}, disconnected_at, created_at, updated_at)
      VALUES (${vendorId}, ${channel}, ${values}, NULL, ${iso(now)}::timestamptz, ${iso(now)}::timestamptz)
      ON CONFLICT (vendor_id, channel) DO UPDATE SET ${updates},
        disconnected_at = NULL, updated_at = EXCLUDED.updated_at
      RETURNING id
    `)
    return Array.from(rows)[0]!.id
  },

  async updateConnection(id: string, write: Partial<ConnectionWrite> & { lastEventAt?: Date }, now: Date, executor: Executor = db) {
    const sets: SQL[] = []
    for (const [key, value] of Object.entries(write)) {
      if (value === undefined) continue
      if (key === 'lastEventAt') sets.push(sql`last_event_at = ${iso(value as Date)}::timestamptz`)
      else sets.push(sql`${sql.raw(COLUMN[key as keyof ConnectionWrite])} = ${valueSql(key as keyof ConnectionWrite, value)}`)
    }
    if (sets.length === 0) return
    await executor.execute(
      sql`UPDATE garage_channel_connections SET ${sql.join(sets, sql`, `)}, updated_at = ${iso(now)}::timestamptz WHERE id = ${id}`
    )
  },

  /** The connection marked so the garage reconnects; only a live one, so a disconnect isn't undone. */
  async markNeedsReconnect(id: string, errorCode: string, now: Date) {
    await db.execute(sql`
      UPDATE garage_channel_connections
         SET status = 'needs_reconnect', last_error_code = ${errorCode}, updated_at = ${iso(now)}::timestamptz
       WHERE id = ${id} AND status = 'connected'
    `)
  },

  async touchEvent(id: string, at: Date) {
    await db.execute(sql`
      UPDATE garage_channel_connections SET last_event_at = ${iso(at)}::timestamptz
       WHERE id = ${id} AND (last_event_at IS NULL OR last_event_at < ${iso(at)}::timestamptz)
    `)
  },

  /** Disconnected: the token, PIN and account choices gone; the account's ids kept for the garage's own record. */
  async disconnect(id: string, now: Date, options: { wipeAccount?: boolean; errorCode?: string | null } = {}, executor: Executor = db) {
    await executor.execute(sql`
      UPDATE garage_channel_connections
         SET status = 'disconnected', token_ciphertext = NULL, pin_ciphertext = NULL, account_choices = NULL,
             disconnected_at = ${iso(now)}::timestamptz, updated_at = ${iso(now)}::timestamptz,
             last_error_code = ${options.errorCode ?? null}
             ${options.wipeAccount
               ? sql`, external_account_id = NULL, ig_username = NULL, client_business_id = NULL, waba_id = NULL,
                    business_id = NULL, display_phone = NULL, verified_name = NULL, meta_user_id = NULL, templates = NULL`
               : sql``}
       WHERE id = ${id}
    `)
  },

  // ─── Handoffs (the WhatsApp connect page in the phone's browser) ───────────

  async createHandoff(input: { hash: string; vendorId: string; userId: string; expiresAt: Date }) {
    await db.execute(sql`
      INSERT INTO meta_connect_handoffs (token_hash, vendor_id, user_id, channel, expires_at)
      VALUES (${input.hash}, ${input.vendorId}, ${input.userId}, 'whatsapp', ${iso(input.expiresAt)}::timestamptz)
    `)
  },

  /** The handoff, if it is unused and unexpired (not used up by reading it). */
  async peekHandoff(hash: string, now: Date): Promise<{ vendorId: string; userId: string; expiresAt: Date } | null> {
    const rows = await db.execute<{ vendor_id: string; user_id: string; expires_at: string }>(sql`
      SELECT vendor_id, user_id, expires_at FROM meta_connect_handoffs
       WHERE token_hash = ${hash} AND used_at IS NULL AND expires_at > ${iso(now)}::timestamptz
    `)
    const row = Array.from(rows)[0]
    return row ? { vendorId: row.vendor_id, userId: row.user_id, expiresAt: new Date(row.expires_at) } : null
  },

  /** Use the handoff up, once: the second caller gets null. */
  async consumeHandoff(hash: string, now: Date): Promise<{ vendorId: string; userId: string } | null> {
    const rows = await db.execute<{ vendor_id: string; user_id: string }>(sql`
      UPDATE meta_connect_handoffs SET used_at = ${iso(now)}::timestamptz
       WHERE token_hash = ${hash} AND used_at IS NULL AND expires_at > ${iso(now)}::timestamptz
      RETURNING vendor_id, user_id
    `)
    const row = Array.from(rows)[0]
    return row ? { vendorId: row.vendor_id, userId: row.user_id } : null
  },

  async purgeHandoffs(before: Date) {
    await db.execute(sql`DELETE FROM meta_connect_handoffs WHERE expires_at < ${iso(before)}::timestamptz`)
  },

  // ─── Meta's webhook inbox ───────────────────────────────────────────────────

  async storeEvent(object: string, payload: unknown, now: Date): Promise<string> {
    const rows = await db.execute<{ id: string }>(sql`
      INSERT INTO meta_webhook_events (object, payload, signature_verified, received_at)
      VALUES (${object}, ${JSON.stringify(payload)}::jsonb, true, ${iso(now)}::timestamptz)
      RETURNING id
    `)
    return Array.from(rows)[0]!.id
  },

  /**
   * Claim an event to process: this one, or (id null) the oldest still to
   * do. A claim older than 5 minutes is a run that died, and is taken over.
   */
  async claimEvent(id: string | null, now: Date): Promise<{ id: string; object: string; payload: unknown; receivedAt: Date; attempts: number } | null> {
    const stale = iso(new Date(now.getTime() - 5 * 60_000))
    const pick = id
      ? sql`SELECT id FROM meta_webhook_events WHERE id = ${id} AND processed_at IS NULL
              AND (claimed_at IS NULL OR claimed_at < ${stale}::timestamptz) FOR UPDATE SKIP LOCKED`
      : sql`SELECT id FROM meta_webhook_events WHERE processed_at IS NULL AND attempts < 10
              AND (claimed_at IS NULL OR claimed_at < ${stale}::timestamptz)
              ORDER BY received_at LIMIT 1 FOR UPDATE SKIP LOCKED`
    const rows = await db.execute<{ id: string; object: string; payload: unknown; received_at: string; attempts: number }>(sql`
      UPDATE meta_webhook_events SET claimed_at = ${iso(now)}::timestamptz, attempts = attempts + 1
       WHERE id = (${pick})
      RETURNING id, object, payload, received_at, attempts
    `)
    const row = Array.from(rows)[0]
    return row
      ? { id: row.id, object: row.object, payload: row.payload, receivedAt: new Date(row.received_at), attempts: Number(row.attempts) }
      : null
  },

  async finishEvent(id: string, now: Date, errorCode: string | null) {
    await db.execute(
      errorCode
        ? sql`UPDATE meta_webhook_events SET claimed_at = NULL, error_code = ${errorCode} WHERE id = ${id}`
        : sql`UPDATE meta_webhook_events SET processed_at = ${iso(now)}::timestamptz, error_code = NULL WHERE id = ${id}`
    )
  },

  async countPendingEvents(): Promise<number> {
    const rows = await db.execute<{ n: number | string }>(
      sql`SELECT count(*) AS n FROM meta_webhook_events WHERE processed_at IS NULL AND attempts < 10`
    )
    return num(Array.from(rows)[0]?.n)
  },

  /** Processed events, and ones given up on, after 14 days: the messages are in the threads. */
  async purgeEvents(before: Date): Promise<number> {
    const rows = await db.execute<{ id: string }>(sql`
      DELETE FROM meta_webhook_events WHERE id IN (
        SELECT id FROM meta_webhook_events WHERE received_at < ${iso(before)}::timestamptz
         AND (processed_at IS NOT NULL OR attempts >= 10) LIMIT 500)
      RETURNING id
    `)
    return Array.from(rows).length
  },

  // ─── Threads ────────────────────────────────────────────────────────────────

  async facts(vendorId: string, enquiryId: string, executor: Executor = db): Promise<ChannelEnquiryFacts | null> {
    const rows = await executor.execute<Record<string, unknown>>(sql`
      SELECT ${FACT_COLUMNS} FROM garage_enquiries e
       WHERE e.id = ${enquiryId} AND e.vendor_id = ${vendorId} AND e.deleted_at IS NULL
    `)
    const row = Array.from(rows)[0]
    return row ? toFacts(row) : null
  },

  /**
   * The contact's latest open enquiry on this garage's channel: on Instagram
   * (a DM or a comment enquiry) by the IGSID; on WhatsApp by the
   * business-scoped id, the wa_id, or (one typed in as WhatsApp) the phone.
   */
  async openEnquiryFor(
    tx: Executor,
    vendorId: string,
    channel: ChannelName,
    key: { igUserId?: string | null; waUserId?: string | null; waId?: string | null; phone?: string | null }
  ): Promise<ChannelEnquiryFacts | null> {
    const match: SQL[] = []
    if (key.igUserId) match.push(sql`e.ig_user_id = ${key.igUserId}`)
    if (key.waUserId) match.push(sql`e.wa_user_id = ${key.waUserId}`)
    if (key.waId) match.push(sql`e.wa_id = ${key.waId}`)
    if (key.phone) match.push(sql`(e.phone = ${key.phone} AND e.wa_user_id IS NULL AND e.wa_id IS NULL)`)
    if (match.length === 0) return null
    const rows = await tx.execute<Record<string, unknown>>(sql`
      SELECT ${FACT_COLUMNS} FROM garage_enquiries e
       WHERE e.vendor_id = ${vendorId} AND e.deleted_at IS NULL
         AND e.source IN (${inList(channel === 'instagram' ? ['instagram_dm', 'instagram_comment'] : ['whatsapp'])})
         AND e.status IN (${inList(OPEN_STATUSES)}) AND (${sql.join(match, sql` OR `)})
       ORDER BY e.last_message_at DESC LIMIT 1
    `)
    const row = Array.from(rows)[0]
    return row ? toFacts(row) : null
  },

  async createEnquiry(
    tx: Executor,
    data: {
      vendorId: string
      source: EnquirySource
      contactName: string | null
      handle: string | null
      phone: string | null
      igUserId: string | null
      waUserId: string | null
      waId: string | null
      at: Date
      /** An echo (the garage wrote first, from its own app) starts it as replied and seen. */
      startedByGarage: boolean
    }
  ): Promise<string> {
    const rows = await tx.execute<{ id: string }>(sql`
      INSERT INTO garage_enquiries (vendor_id, source, status, contact_name, handle, phone, ig_user_id, wa_user_id, wa_id,
        last_message_at, last_inbound_at, first_reply_at, seen_at, created_at, updated_at)
      VALUES (${data.vendorId}, ${data.source}, ${data.startedByGarage ? 'replied' : 'new'}, ${data.contactName},
        ${data.handle}, ${data.phone}, ${data.igUserId}, ${data.waUserId}, ${data.waId},
        ${iso(data.at)}::timestamptz, ${data.startedByGarage ? null : iso(data.at)}::timestamptz,
        ${data.startedByGarage ? iso(data.at) : null}::timestamptz, ${data.startedByGarage ? iso(data.at) : null}::timestamptz,
        ${iso(data.at)}::timestamptz, ${iso(data.at)}::timestamptz)
      RETURNING id
    `)
    return Array.from(rows)[0]!.id
  },

  /** A line in the thread; null when Meta's id is already there (a webhook delivered twice). */
  async addMessage(tx: Executor, data: ChannelMessageWrite): Promise<string | null> {
    const rows = await tx.execute<{ id: string }>(sql`
      INSERT INTO garage_enquiry_messages (vendor_id, enquiry_id, direction, channel, kind, body, external_id,
        sent_by_user_id, automation_key, status, error_code, comment_id, media_id, reply_to_comment_id, reply_kind,
        pay_link_id, client_id, status_at, created_at)
      VALUES (${data.vendorId}, ${data.enquiryId}, ${data.direction}, ${data.channel}, ${data.kind}, ${data.body},
        ${data.externalId ?? null}, ${data.sentByUserId ?? null}, ${data.automationKey ?? null}, ${data.status},
        ${data.errorCode ?? null}, ${data.commentId ?? null}, ${data.mediaId ?? null}, ${data.replyToCommentId ?? null},
        ${data.replyKind ?? null}, ${data.payLinkId ?? null}, ${data.clientId ?? null},
        ${iso(data.at)}::timestamptz, ${iso(data.at)}::timestamptz)
      ON CONFLICT DO NOTHING
      RETURNING id
    `)
    return Array.from(rows)[0]?.id ?? null
  },

  /** Whether Meta's id is already in this garage's threads. */
  async hasExternal(vendorId: string, externalId: string, executor: Executor = db): Promise<boolean> {
    const rows = await executor.execute<{ n: number | string }>(sql`
      SELECT count(*) AS n FROM garage_enquiry_messages WHERE vendor_id = ${vendorId} AND external_id = ${externalId}
    `)
    return num(Array.from(rows)[0]?.n) > 0
  },

  /**
   * After a message in: it moves to the top, opens the reply window, and is
   * new to the garage again (the red dot). Its contact keys and name fill
   * in where they were empty.
   */
  async touchInbound(
    tx: Executor,
    enquiryId: string,
    at: Date,
    fill: { contactName?: string | null; handle?: string | null; phone?: string | null; waId?: string | null; waUserId?: string | null }
  ) {
    await tx.execute(sql`
      UPDATE garage_enquiries SET
        last_message_at = GREATEST(last_message_at, ${iso(at)}::timestamptz),
        last_inbound_at = GREATEST(coalesce(last_inbound_at, ${iso(at)}::timestamptz), ${iso(at)}::timestamptz),
        seen_at = NULL,
        contact_name = coalesce(contact_name, ${fill.contactName ?? null}),
        handle = coalesce(handle, ${fill.handle ?? null}),
        phone = coalesce(phone, ${fill.phone ?? null}),
        wa_id = coalesce(wa_id, ${fill.waId ?? null}),
        wa_user_id = coalesce(wa_user_id, ${fill.waUserId ?? null}),
        updated_at = ${iso(at)}::timestamptz
       WHERE id = ${enquiryId}
    `)
  },

  /** After a reply out (from Detlio, or the garage's own app): replied, first reply kept. */
  async touchOutbound(tx: Executor, enquiryId: string, at: Date) {
    await tx.execute(sql`
      UPDATE garage_enquiries SET
        last_message_at = GREATEST(last_message_at, ${iso(at)}::timestamptz),
        status = CASE WHEN status = 'new' THEN 'replied' ELSE status END,
        first_reply_at = coalesce(first_reply_at, ${iso(at)}::timestamptz),
        seen_at = coalesce(seen_at, ${iso(at)}::timestamptz),
        updated_at = ${iso(at)}::timestamptz
       WHERE id = ${enquiryId}
    `)
  },

  /** An automatic message out: the enquiry moves up the list, its status as it was. */
  async touchLastMessage(tx: Executor, enquiryId: string, at: Date) {
    await tx.execute(sql`
      UPDATE garage_enquiries SET last_message_at = GREATEST(last_message_at, ${iso(at)}::timestamptz),
        updated_at = ${iso(at)}::timestamptz WHERE id = ${enquiryId}
    `)
  },

  async setProfile(enquiryId: string, profile: { contactName: string | null; handle: string | null }) {
    await db.execute(sql`
      UPDATE garage_enquiries SET contact_name = coalesce(contact_name, ${profile.contactName}),
        handle = coalesce(handle, ${profile.handle}) WHERE id = ${enquiryId}
    `)
  },

  async setAiFields(enquiryId: string, aiFields: Record<string, unknown>, fill: Partial<Record<'car' | 'service' | 'wanted', string>>) {
    await db.execute(sql`
      UPDATE garage_enquiries SET ai_fields = ${JSON.stringify(aiFields)}::jsonb
        ${fill.car !== undefined ? sql`, car = ${fill.car}` : sql``}
        ${fill.service !== undefined ? sql`, service = ${fill.service}` : sql``}
        ${fill.wanted !== undefined ? sql`, wanted = ${fill.wanted}` : sql``}
       WHERE id = ${enquiryId}
    `)
  },

  /** A delivery update for a message Detlio sent: forward only (sent → delivered → read); failed wins. */
  async updateDelivery(vendorId: string, externalId: string, status: string, errorCode: string | null, at: Date): Promise<{ enquiryId: string } | null> {
    const rows = await db.execute<{ enquiry_id: string }>(sql`
      UPDATE garage_enquiry_messages SET status = ${status}, error_code = ${errorCode}, status_at = ${iso(at)}::timestamptz
       WHERE vendor_id = ${vendorId} AND external_id = ${externalId} AND direction = 'out'
         AND (${status} = 'failed' OR (status <> 'failed' AND
           (CASE status WHEN 'sent' THEN 1 WHEN 'delivered' THEN 2 WHEN 'read' THEN 3 ELSE 0 END) <
           (CASE ${status} WHEN 'sent' THEN 1 WHEN 'delivered' THEN 2 WHEN 'read' THEN 3 ELSE 0 END)))
      RETURNING enquiry_id
    `)
    const row = Array.from(rows)[0]
    return row ? { enquiryId: row.enquiry_id } : null
  },

  /** The thread as the AI and the window rules read it: the latest lines, oldest first. */
  async thread(vendorId: string, enquiryId: string, limit = 20): Promise<ThreadLine[]> {
    const rows = await db.execute<{ direction: 'in' | 'out'; kind: string; body: string; created_at: string }>(sql`
      SELECT direction, kind, body, created_at FROM garage_enquiry_messages
       WHERE vendor_id = ${vendorId} AND enquiry_id = ${enquiryId} AND channel <> 'note'
       ORDER BY created_at DESC, id DESC LIMIT ${limit}
    `)
    return Array.from(rows)
      .map((row) => ({ direction: row.direction, kind: row.kind, body: row.body, createdAt: new Date(row.created_at) }))
      .reverse()
  },

  /** The enquiry's comments, newest first, and whether each has had its private reply. */
  async comments(vendorId: string, enquiryId: string) {
    const rows = await db.execute<{ comment_id: string; media_id: string | null; created_at: string; replied: boolean }>(sql`
      SELECT c.comment_id, c.media_id, c.created_at, EXISTS (
        SELECT 1 FROM garage_enquiry_messages r
         WHERE r.vendor_id = c.vendor_id AND r.reply_to_comment_id = c.comment_id AND r.reply_kind = 'private_reply'
           AND r.status <> 'failed'
      ) AS replied
        FROM garage_enquiry_messages c
       WHERE c.vendor_id = ${vendorId} AND c.enquiry_id = ${enquiryId} AND c.direction = 'in' AND c.comment_id IS NOT NULL
       ORDER BY c.created_at DESC LIMIT 20
    `)
    return Array.from(rows).map((row) => ({
      commentId: row.comment_id,
      mediaId: row.media_id,
      at: new Date(row.created_at),
      privateReplied: row.replied,
    }))
  },

  /**
   * When the customer last wrote a message (not a comment): what opens the
   * 24-hour reply window. A comment opens only its private reply.
   */
  async lastInboundMessage(vendorId: string, enquiryId: string, executor: Executor = db): Promise<Date | null> {
    const rows = await executor.execute<{ at: string | null }>(sql`
      SELECT max(created_at) AS at FROM garage_enquiry_messages
       WHERE vendor_id = ${vendorId} AND enquiry_id = ${enquiryId} AND direction = 'in' AND comment_id IS NULL
    `)
    return date(Array.from(rows)[0]?.at)
  },

  /**
   * A message Detlio sent whose echo (the webhook of it going out) was
   * stored first: it becomes this send's line (who sent it, its clientId).
   */
  async adoptEcho(
    tx: Executor,
    vendorId: string,
    externalId: string,
    data: Pick<ChannelMessageWrite, 'sentByUserId' | 'clientId' | 'replyKind' | 'automationKey' | 'replyToCommentId' | 'kind'>
  ): Promise<string | null> {
    const rows = await tx.execute<{ id: string }>(sql`
      UPDATE garage_enquiry_messages SET sent_by_user_id = coalesce(sent_by_user_id, ${data.sentByUserId ?? null}),
        client_id = coalesce(client_id, ${data.clientId ?? null}), reply_kind = coalesce(reply_kind, ${data.replyKind ?? null}),
        automation_key = coalesce(automation_key, ${data.automationKey ?? null}),
        reply_to_comment_id = coalesce(reply_to_comment_id, ${data.replyToCommentId ?? null}), kind = ${data.kind}
       WHERE vendor_id = ${vendorId} AND external_id = ${externalId} AND direction = 'out'
      RETURNING id
    `)
    return Array.from(rows)[0]?.id ?? null
  },

  async messageByClientId(enquiryId: string, clientId: string) {
    const rows = await db.execute<{ id: string }>(sql`
      SELECT id FROM garage_enquiry_messages WHERE enquiry_id = ${enquiryId} AND client_id = ${clientId}
    `)
    return Array.from(rows)[0] ?? null
  },

  /** The enquiry a pay link was sent from (its system line keeps the link's id). */
  async enquiryForPayLink(linkId: string): Promise<{ enquiryId: string; vendorId: string } | null> {
    const rows = await db.execute<{ enquiry_id: string; vendor_id: string }>(sql`
      SELECT enquiry_id, vendor_id FROM garage_enquiry_messages WHERE pay_link_id = ${linkId} LIMIT 1
    `)
    const row = Array.from(rows)[0]
    return row ? { enquiryId: row.enquiry_id, vendorId: row.vendor_id } : null
  },

  /** A booking paid through the enquiry's pay link: linked, and booked if it was still open. */
  async linkBooking(tx: Executor, enquiryId: string, bookingId: string, at: Date): Promise<boolean> {
    const rows = await tx.execute<{ id: string }>(sql`
      UPDATE garage_enquiries SET booking_id = ${bookingId},
        status = CASE WHEN status IN (${inList(OPEN_STATUSES)}) THEN 'booked' ELSE status END,
        lost_reason = CASE WHEN status IN (${inList(OPEN_STATUSES)}) THEN NULL ELSE lost_reason END,
        first_reply_at = coalesce(first_reply_at, ${iso(at)}::timestamptz),
        updated_at = ${iso(at)}::timestamptz
       WHERE id = ${enquiryId} AND booking_id IS NULL
      RETURNING id
    `)
    return Array.from(rows).length > 0
  },

  async bookingFacts(bookingId: string) {
    const rows = await db.execute<{ id: string; own_link_id: string | null; scheduled_at: string; vendor_id: string; status: string }>(sql`
      SELECT id, own_link_id, scheduled_at, vendor_id, status FROM bookings WHERE id = ${bookingId}
    `)
    const row = Array.from(rows)[0]
    return row
      ? { id: row.id, ownLinkId: row.own_link_id, scheduledAt: new Date(row.scheduled_at), vendorId: row.vendor_id, status: row.status }
      : null
  },

  async bookingServiceNames(bookingId: string): Promise<string[]> {
    const rows = await db.execute<{ name: string }>(sql`
      SELECT name FROM booking_items WHERE booking_id = ${bookingId} AND is_addon = false ORDER BY sort_order, id
    `)
    return Array.from(rows).map((row) => row.name)
  },

  /** A Garage Book job's time, status, services and the enquiry it came from. */
  async job(vendorId: string, jobId: string) {
    const rows = await db.execute<{ id: string; scheduled_at: string; status: string; done_at: string | null; enquiry_id: string | null }>(sql`
      SELECT id, scheduled_at, status, done_at, enquiry_id FROM garage_jobs WHERE id = ${jobId} AND vendor_id = ${vendorId}
    `)
    const row = Array.from(rows)[0]
    if (!row) return null
    const lines = await db.execute<{ label: string }>(sql`
      SELECT coalesce(s.name, l.label) AS label FROM garage_job_lines l LEFT JOIN services s ON s.id = l.service_id
       WHERE l.job_id = ${jobId} ORDER BY l.id
    `)
    return {
      id: row.id,
      scheduledAt: new Date(row.scheduled_at),
      status: row.status,
      doneAt: date(row.done_at),
      enquiryId: row.enquiry_id,
      services: Array.from(lines).map((line) => line.label).filter(Boolean),
    }
  },

  // ─── Automations ────────────────────────────────────────────────────────────

  async automations(vendorId: string): Promise<AutomationRow[]> {
    const rows = await db.execute<{ key: EnquiryAutomationKey; enabled: boolean; text: string | null; settings: Record<string, unknown> }>(sql`
      SELECT key, enabled, text, settings FROM garage_enquiry_automations WHERE vendor_id = ${vendorId}
    `)
    return Array.from(rows).map((row) => ({ key: row.key, enabled: row.enabled, text: row.text, settings: row.settings ?? {} }))
  },

  async saveAutomation(vendorId: string, row: AutomationRow, userId: string, now: Date) {
    await db.execute(sql`
      INSERT INTO garage_enquiry_automations (vendor_id, key, enabled, text, settings, updated_by, updated_at)
      VALUES (${vendorId}, ${row.key}, ${row.enabled}, ${row.text}, ${JSON.stringify(row.settings)}::jsonb, ${userId}, ${iso(now)}::timestamptz)
      ON CONFLICT (vendor_id, key) DO UPDATE SET enabled = EXCLUDED.enabled, text = EXCLUDED.text,
        settings = EXCLUDED.settings, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at
    `)
  },

  /** Claim a send; null when it was claimed before (by this run or another). */
  async claimSend(vendorId: string, enquiryId: string, key: EnquiryAutomationKey, ref: string, now: Date): Promise<string | null> {
    const rows = await db.execute<{ id: string }>(sql`
      INSERT INTO garage_enquiry_automation_sends (vendor_id, enquiry_id, key, ref, status, created_at, updated_at)
      VALUES (${vendorId}, ${enquiryId}, ${key}, ${ref.slice(0, 128)}, 'claimed', ${iso(now)}::timestamptz, ${iso(now)}::timestamptz)
      ON CONFLICT (enquiry_id, key, ref) DO NOTHING
      RETURNING id
    `)
    return Array.from(rows)[0]?.id ?? null
  },

  async finishSend(id: string, status: 'sent' | 'skipped' | 'failed', now: Date, extra: { errorCode?: string | null; messageId?: string | null } = {}) {
    await db.execute(sql`
      UPDATE garage_enquiry_automation_sends SET status = ${status}, error_code = ${extra.errorCode ?? null},
        message_id = ${extra.messageId ?? null}, updated_at = ${iso(now)}::timestamptz WHERE id = ${id}
    `)
  },

  /** When automatic messages last went to this enquiry's contact: any capped rule's, and this rule's. */
  async lastSends(enquiryId: string, key: EnquiryAutomationKey): Promise<{ anyCapped: Date | null; sameRule: Date | null }> {
    const rows = await db.execute<{ any_capped: string | null; same_rule: string | null }>(sql`
      SELECT max(created_at) FILTER (WHERE key NOT IN ('booking_confirmation', 'follow_up_nudge')) AS any_capped,
             max(created_at) FILTER (WHERE key = ${key}) AS same_rule
        FROM garage_enquiry_automation_sends WHERE enquiry_id = ${enquiryId} AND status = 'sent'
    `)
    const row = Array.from(rows)[0]
    return { anyCapped: date(row?.any_capped), sameRule: date(row?.same_rule) }
  },

  // ─── The sweeps' candidates ─────────────────────────────────────────────────

  /**
   * Channel enquiries whose customer's last message is 20–24 hours old and
   * still unanswered (no reply since), open, at a garage with Enquiries on,
   * not yet nudged for that message.
   */
  async nudgeCandidates(now: Date, limit: number) {
    const rows = await db.execute<{ id: string; vendor_id: string; last_inbound_at: string; user_id: string | null }>(sql`
      SELECT e.id, e.vendor_id, e.last_inbound_at,
        CASE WHEN EXISTS (
          SELECT 1 FROM user_member_mapping m WHERE m.user_id = e.assigned_user_id AND m.vendor_id = e.vendor_id
             AND m.status = 'active' AND m.role IN ('vendor_admin', 'vendor_operator')
        ) THEN e.assigned_user_id ELSE NULL END AS user_id
        FROM garage_enquiries e JOIN vendors v ON v.id = e.vendor_id AND v.deleted_at IS NULL AND v.enquiries_enabled
       WHERE e.last_inbound_at IS NOT NULL AND e.deleted_at IS NULL
         AND e.last_inbound_at <= ${iso(new Date(now.getTime() - 20 * 3_600_000))}::timestamptz
         AND e.last_inbound_at > ${iso(new Date(now.getTime() - 24 * 3_600_000))}::timestamptz
         AND e.status IN (${inList(OPEN_STATUSES)})
         AND e.source IN ('instagram_dm', 'instagram_comment', 'whatsapp')
         AND NOT EXISTS (
           SELECT 1 FROM garage_enquiry_messages o WHERE o.enquiry_id = e.id AND o.direction = 'out'
              AND o.kind NOT IN ('system', 'auto') AND o.channel <> 'note' AND o.created_at >= e.last_inbound_at)
         AND NOT EXISTS (
           SELECT 1 FROM garage_enquiry_automation_sends s WHERE s.enquiry_id = e.id AND s.key = 'follow_up_nudge'
              AND s.ref = to_char(e.last_inbound_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
       ORDER BY e.last_inbound_at LIMIT ${limit}
    `)
    return Array.from(rows).map((row) => ({
      id: row.id,
      vendorId: row.vendor_id,
      lastInboundAt: new Date(row.last_inbound_at),
      userId: row.user_id,
    }))
  },

  /** Held jobs from channel enquiries on an IST day, still booked (the day-before reminder). */
  async reminderCandidates(dayStart: Date, dayEnd: Date, limit: number) {
    const rows = await db.execute<{ job_id: string; vendor_id: string; enquiry_id: string }>(sql`
      SELECT j.id AS job_id, j.vendor_id, j.enquiry_id
        FROM garage_jobs j
        JOIN garage_enquiries e ON e.id = j.enquiry_id AND e.deleted_at IS NULL
        JOIN vendors v ON v.id = j.vendor_id AND v.deleted_at IS NULL AND v.enquiries_enabled
       WHERE j.status = 'booked' AND j.scheduled_at >= ${iso(dayStart)}::timestamptz AND j.scheduled_at < ${iso(dayEnd)}::timestamptz
         AND e.source IN ('instagram_dm', 'instagram_comment', 'whatsapp')
         AND NOT EXISTS (SELECT 1 FROM garage_enquiry_automation_sends s
              WHERE s.enquiry_id = e.id AND s.key = 'day_before_reminder' AND s.ref = j.id::text)
       ORDER BY j.scheduled_at LIMIT ${limit}
    `)
    return Array.from(rows).map((row) => ({ jobId: row.job_id, vendorId: row.vendor_id, enquiryId: row.enquiry_id }))
  },

  /** Jobs from channel enquiries marked done 2–26 hours ago (the thanks). */
  async thanksCandidates(now: Date, limit: number) {
    const rows = await db.execute<{ job_id: string; vendor_id: string; enquiry_id: string }>(sql`
      SELECT j.id AS job_id, j.vendor_id, j.enquiry_id
        FROM garage_jobs j
        JOIN garage_enquiries e ON e.id = j.enquiry_id AND e.deleted_at IS NULL
        JOIN vendors v ON v.id = j.vendor_id AND v.deleted_at IS NULL AND v.enquiries_enabled
       WHERE j.status = 'done'
         AND j.done_at <= ${iso(new Date(now.getTime() - 2 * 3_600_000))}::timestamptz
         AND j.done_at > ${iso(new Date(now.getTime() - 26 * 3_600_000))}::timestamptz
         AND e.source IN ('instagram_dm', 'instagram_comment', 'whatsapp')
         AND NOT EXISTS (SELECT 1 FROM garage_enquiry_automation_sends s
              WHERE s.enquiry_id = e.id AND s.key = 'thanks' AND s.ref = j.id::text)
       ORDER BY j.done_at LIMIT ${limit}
    `)
    return Array.from(rows).map((row) => ({ jobId: row.job_id, vendorId: row.vendor_id, enquiryId: row.enquiry_id }))
  },

  /** A person's reply, claimed before it goes (unique per enquiry + clientId): the line's id, or null when already there. */
  async claimOutbound(tx: Executor, data: ChannelMessageWrite): Promise<string | null> {
    return channelsRepository.addMessage(tx, data)
  },

  /** Meta took it: its id on the line (an echo stored first with the same id is folded in). */
  async confirmOutbound(tx: Executor, vendorId: string, id: string, externalId: string | null) {
    if (!externalId) return
    await tx.execute(sql`
      DELETE FROM garage_enquiry_messages WHERE vendor_id = ${vendorId} AND external_id = ${externalId}
         AND id <> ${id} AND direction = 'out' AND client_id IS NULL
    `)
    await tx.execute(sql`UPDATE garage_enquiry_messages SET external_id = ${externalId} WHERE id = ${id}`)
  },

  /** Meta refused it: the claimed line goes, so the same clientId can try again. */
  async dropOutbound(id: string) {
    await db.execute(sql`DELETE FROM garage_enquiry_messages WHERE id = ${id}`)
  },

  // ─── Admin: the pilot switch ────────────────────────────────────────────────

  async adminGarage(vendorId: string) {
    const rows = await db.execute<{
      id: string
      business_name: string
      enquiries_enabled: boolean
      enquiry_ai_enabled: boolean
      deleted_at: string | null
      purged_at: string | null
    }>(sql`
      SELECT id, business_name, enquiries_enabled, enquiry_ai_enabled, deleted_at, purged_at
        FROM vendors WHERE id = ${vendorId} LIMIT 1
    `)
    const row = Array.from(rows)[0]
    return row
      ? {
          id: row.id,
          businessName: row.business_name,
          enabled: row.enquiries_enabled,
          aiEnabled: row.enquiry_ai_enabled,
          deletedAt: date(row.deleted_at),
          purgedAt: date(row.purged_at),
        }
      : null
  },

  /** The switch saved under the garage's row lock, with an admin_audit_log row of before and after. */
  async setEnabledByAdmin(input: { vendorId: string; enabled: boolean; actor: { sub: string; name: string } }) {
    return db.transaction(async (tx) => {
      const rows = await tx.execute<{ enquiries_enabled: boolean; business_name: string }>(sql`
        SELECT enquiries_enabled, business_name FROM vendors WHERE id = ${input.vendorId} FOR UPDATE
      `)
      const row = Array.from(rows)[0]
      if (!row) return undefined
      await tx.execute(sql`UPDATE vendors SET enquiries_enabled = ${input.enabled} WHERE id = ${input.vendorId}`)
      await tx.execute(sql`
        INSERT INTO admin_audit_log (action, actor_sub, actor_name, summary, detail)
        VALUES (${ENQUIRIES_AUDIT_ACTION}, ${input.actor.sub.slice(0, 200)}, ${input.actor.name.slice(0, 100)},
          ${JSON.stringify({ vendorId: input.vendorId, garage: row.business_name })}::jsonb,
          ${JSON.stringify({ before: row.enquiries_enabled, after: input.enabled })}::jsonb)
      `)
      return { before: row.enquiries_enabled }
    })
  },

  async lastAdminChange(vendorId: string) {
    const rows = await db.execute<{ actor_name: string; created_at: string }>(sql`
      SELECT actor_name, created_at FROM admin_audit_log
       WHERE action = ${ENQUIRIES_AUDIT_ACTION} AND summary->>'vendorId' = ${vendorId}
       ORDER BY created_at DESC LIMIT 1
    `)
    const row = Array.from(rows)[0]
    return row ? { actorName: row.actor_name, createdAt: new Date(row.created_at) } : null
  },

  // ─── Data deletion ──────────────────────────────────────────────────────────

  /**
   * A Meta data-deletion request for these connections: every message that
   * came through or went out on the channel, the contact keys Meta gave, and
   * the connection's token and account ids. The enquiries stay (what the
   * garage typed itself: name, phone, car, notes), with no channel thread.
   */
  async deleteChannelData(connection: ConnectionRow, now: Date): Promise<number> {
    return db.transaction(async (tx) => {
      const deleted = await tx.execute<{ id: string }>(sql`
        DELETE FROM garage_enquiry_messages WHERE vendor_id = ${connection.vendorId} AND channel = ${connection.channel}
        RETURNING id
      `)
      await tx.execute(
        connection.channel === 'instagram'
          ? sql`UPDATE garage_enquiries SET ig_user_id = NULL, ai_fields = NULL
                 WHERE vendor_id = ${connection.vendorId} AND source IN ('instagram_dm', 'instagram_comment')`
          : sql`UPDATE garage_enquiries SET wa_user_id = NULL, wa_id = NULL, ai_fields = NULL
                 WHERE vendor_id = ${connection.vendorId} AND source = 'whatsapp'`
      )
      await channelsRepository.disconnect(connection.id, now, { wipeAccount: true, errorCode: 'data_deleted' }, tx)
      return Array.from(deleted).length
    })
  },

  async recordDeletion(input: { code: string; app: ChannelName; userHash: string; connections: number; messages: number; now: Date }) {
    await db.execute(sql`
      INSERT INTO meta_data_deletions (confirmation_code, app, meta_user_hash, connections, messages_deleted, requested_at, completed_at)
      VALUES (${input.code}, ${input.app}, ${input.userHash}, ${input.connections}, ${input.messages},
        ${iso(input.now)}::timestamptz, ${iso(input.now)}::timestamptz)
    `)
  },

  async deletion(code: string) {
    const rows = await db.execute<{ app: string; requested_at: string; completed_at: string | null }>(sql`
      SELECT app, requested_at, completed_at FROM meta_data_deletions WHERE confirmation_code = ${code}
    `)
    const row = Array.from(rows)[0]
    return row ? { app: row.app, requestedAt: new Date(row.requested_at), completedAt: date(row.completed_at) } : null
  },
}
