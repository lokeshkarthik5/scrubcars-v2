import { and, eq, sql, type SQL } from 'drizzle-orm'
import { db } from '../../db/index.js'
import {
  garageEnquiries,
  garageEnquiryMessages,
  vendors,
} from '../../db/schema.js'
import type {
  EnquiryLostReason,
  EnquirySource,
  EnquiryStatus,
} from '../../db/schema.js'
import { OPEN_STATUSES } from '../../lib/enquiries.js'
import { num, type Tx } from '../garage-book/garage-book.repository.js'

/**
 * Enquiries' reads and writes (0088). Every read is scoped to the garage
 * resolveTenant produced, and one runs at a time (never Promise.all: see
 * one-read-at-a-time.test.ts).
 */

type Executor = Tx | typeof db

export interface EnquiryRow {
  id: string
  vendorId: string
  source: EnquirySource
  status: EnquiryStatus
  lostReason: EnquiryLostReason | null
  contactName: string | null
  phone: string | null
  handle: string | null
  car: string | null
  service: string | null
  wanted: string | null
  note: string | null
  followUpAt: Date | null
  followUpSentAt: Date | null
  assignedUserId: string | null
  assignedMemberId: string | null
  /** The seat's or team member's name, when it is given to someone. */
  assigneeName: string | null
  garageCustomerId: string | null
  garageJobId: string | null
  bookingId: string | null
  aiFields: Record<string, unknown> | null
  lastMessageAt: Date
  firstReplyAt: Date | null
  seenAt: Date | null
  clientId: string | null
  createdAt: Date
  /** The newest line of its thread, for the inbox card. */
  lastLine: string | null
  /** It came in on a connected Instagram or WhatsApp (0089): Meta's contact id is on it. */
  onChannel?: boolean
  /** When the customer last wrote (0089). */
  lastInboundAt?: Date | null
}

export interface MessageRow {
  id: string
  direction: 'in' | 'out'
  channel: 'instagram' | 'whatsapp' | 'note'
  kind: 'text' | 'comment' | 'media' | 'auto' | 'system'
  body: string
  status: string
  createdAt: Date
  byName: string | null
  replyKind?: string | null
  automationKey?: string | null
  /** Why Meta refused or failed it (0089), on a failed line. */
  errorCode?: string | null
  /** The reply's clientId (0089): a failed reply is sent again with it. */
  clientId?: string | null
}

export interface ListFilter {
  statuses: readonly EnquiryStatus[] | null
  sources: readonly EnquirySource[] | null
  /** Words to find in the name, handle, car, service or "wanted". */
  words: string | null
  /** Digits to find in the phone. */
  digits: string | null
  after: { at: Date; id: string } | null
  limit: number
}

const date = (value: unknown): Date | null =>
  value === null || value === undefined ? null : new Date(value as string)

type RawEnquiry = {
  id: string
  vendor_id: string
  source: EnquirySource
  status: EnquiryStatus
  lost_reason: EnquiryLostReason | null
  contact_name: string | null
  phone: string | null
  handle: string | null
  car: string | null
  service: string | null
  wanted: string | null
  note: string | null
  follow_up_at: string | Date | null
  follow_up_sent_at: string | Date | null
  assigned_user_id: string | null
  assigned_member_id: string | null
  assignee_name: string | null
  garage_customer_id: string | null
  garage_job_id: string | null
  booking_id: string | null
  ai_fields: Record<string, unknown> | null
  last_message_at: string | Date
  first_reply_at: string | Date | null
  seen_at: string | Date | null
  client_id: string | null
  created_at: string | Date
  last_line: string | null
  on_channel?: boolean
  last_inbound_at?: string | Date | null
}

function toRow(raw: RawEnquiry): EnquiryRow {
  return {
    id: raw.id,
    vendorId: raw.vendor_id,
    source: raw.source,
    status: raw.status,
    lostReason: raw.lost_reason,
    contactName: raw.contact_name,
    phone: raw.phone,
    handle: raw.handle,
    car: raw.car,
    service: raw.service,
    wanted: raw.wanted,
    note: raw.note,
    followUpAt: date(raw.follow_up_at),
    followUpSentAt: date(raw.follow_up_sent_at),
    assignedUserId: raw.assigned_user_id,
    assignedMemberId: raw.assigned_member_id,
    assigneeName: raw.assignee_name,
    garageCustomerId: raw.garage_customer_id,
    garageJobId: raw.garage_job_id,
    bookingId: raw.booking_id,
    aiFields: raw.ai_fields,
    lastMessageAt: date(raw.last_message_at)!,
    firstReplyAt: date(raw.first_reply_at),
    seenAt: date(raw.seen_at),
    clientId: raw.client_id,
    createdAt: date(raw.created_at)!,
    lastLine: raw.last_line,
    onChannel: raw.on_channel === true,
    lastInboundAt: date(raw.last_inbound_at),
  }
}

async function readEnquiries(
  executor: Executor,
  where: SQL,
  tail: SQL = sql``
): Promise<EnquiryRow[]> {
  const rows = await executor.execute<RawEnquiry>(sql`
    SELECT e.id, e.vendor_id, e.source, e.status, e.lost_reason, e.contact_name, e.phone, e.handle,
           e.car, e.service, e.wanted, e.note, e.follow_up_at, e.follow_up_sent_at,
           e.assigned_user_id, e.assigned_member_id, coalesce(u.name, m.name) AS assignee_name,
           e.garage_customer_id, e.garage_job_id, e.booking_id, e.ai_fields,
           e.last_message_at, e.first_reply_at, e.seen_at, e.client_id, e.created_at, e.last_inbound_at,
           (e.ig_user_id IS NOT NULL OR e.wa_user_id IS NOT NULL OR e.wa_id IS NOT NULL) AS on_channel,
           (SELECT gm.body FROM garage_enquiry_messages gm
             WHERE gm.enquiry_id = e.id ORDER BY gm.created_at DESC, gm.id DESC LIMIT 1) AS last_line
      FROM garage_enquiries e
      LEFT JOIN users u ON u.id = e.assigned_user_id
      LEFT JOIN garage_team_members m ON m.id = e.assigned_member_id AND m.deleted_at IS NULL
     WHERE ${where}
     ${tail}
  `)
  return Array.from(rows).map(toRow)
}

const inList = (values: readonly string[]) =>
  sql.join(
    values.map((value) => sql`${value}`),
    sql`, `
  )

/** `like` text with its wildcards taken literally. */
export function likePattern(words: string): string {
  return `%${words.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
}

export const enquiriesRepository = {
  transaction<T>(work: (tx: Tx) => Promise<T>) {
    return db.transaction(work)
  },

  /** Serialises everything done to one enquiry, taken before it is read (lock order: enquiry first). */
  async lock(tx: Tx, enquiryId: string) {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`garage-enquiry:${enquiryId}`})::bigint)`
    )
  },

  /** Serialises a manual add's resends, so one clientId is one enquiry. */
  async lockClientId(tx: Tx, vendorId: string, clientId: string) {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`garage-enquiry-client:${vendorId}:${clientId}`})::bigint)`
    )
  },

  async list(vendorId: string, filter: ListFilter): Promise<EnquiryRow[]> {
    const parts: SQL[] = [
      sql`e.vendor_id = ${vendorId}`,
      sql`e.deleted_at IS NULL`,
    ]
    if (filter.statuses)
      parts.push(sql`e.status IN (${inList(filter.statuses)})`)
    if (filter.sources) parts.push(sql`e.source IN (${inList(filter.sources)})`)
    if (filter.words || filter.digits) {
      const any: SQL[] = []
      if (filter.words) {
        const like = likePattern(filter.words)
        for (const column of [
          sql`e.contact_name`,
          sql`e.handle`,
          sql`e.car`,
          sql`e.service`,
          sql`e.wanted`,
        ]) {
          any.push(sql`${column} ILIKE ${like}`)
        }
      }
      if (filter.digits)
        any.push(sql`e.phone LIKE ${likePattern(filter.digits)}`)
      parts.push(sql`(${sql.join(any, sql` OR `)})`)
    }
    if (filter.after) {
      parts.push(
        sql`(e.last_message_at, e.id) < (${filter.after.at.toISOString()}::timestamptz, ${filter.after.id}::uuid)`
      )
    }
    return readEnquiries(
      db,
      sql.join(parts, sql` AND `),
      sql`ORDER BY e.last_message_at DESC, e.id DESC LIMIT ${filter.limit}`
    )
  },

  /** How many there are of each source and status, and how many open ones are due by `dueBefore`. */
  async counts(vendorId: string, dueBefore: Date) {
    const rows = await db.execute<{
      source: EnquirySource
      status: EnquiryStatus
      n: number | string
      due: number | string
    }>(sql`
      SELECT source, status, count(*) AS n,
             count(*) FILTER (WHERE follow_up_at IS NOT NULL AND follow_up_at < ${dueBefore.toISOString()}::timestamptz
                                AND status IN (${inList(OPEN_STATUSES)})) AS due
        FROM garage_enquiries
       WHERE vendor_id = ${vendorId} AND deleted_at IS NULL
       GROUP BY source, status
    `)
    return Array.from(rows).map((row) => ({
      source: row.source,
      status: row.status,
      n: num(row.n),
      due: num(row.due),
    }))
  },

  async byId(
    vendorId: string,
    id: string,
    executor: Executor = db
  ): Promise<EnquiryRow | null> {
    const [row] = await readEnquiries(
      executor,
      sql`e.id = ${id} AND e.vendor_id = ${vendorId} AND e.deleted_at IS NULL`
    )
    return row ?? null
  },

  async byClientId(
    tx: Tx,
    vendorId: string,
    clientId: string
  ): Promise<EnquiryRow | null> {
    const [row] = await readEnquiries(
      tx,
      sql`e.vendor_id = ${vendorId} AND e.client_id = ${clientId}`
    )
    return row ?? null
  },

  /** Its thread, oldest first: the newest `limit` lines. */
  async messages(
    vendorId: string,
    enquiryId: string,
    limit = 500
  ): Promise<MessageRow[]> {
    const rows = await db.execute<{
      id: string
      direction: MessageRow['direction']
      channel: MessageRow['channel']
      kind: MessageRow['kind']
      body: string
      status: string
      created_at: string | Date
      by_name: string | null
      reply_kind: string | null
      automation_key: string | null
      error_code: string | null
      client_id: string | null
    }>(sql`
      SELECT gm.id, gm.direction, gm.channel, gm.kind, gm.body, gm.status, gm.created_at, u.name AS by_name,
             gm.reply_kind, gm.automation_key, gm.error_code, gm.client_id
        FROM garage_enquiry_messages gm
        LEFT JOIN users u ON u.id = gm.sent_by_user_id
       WHERE gm.vendor_id = ${vendorId} AND gm.enquiry_id = ${enquiryId}
       ORDER BY gm.created_at DESC, gm.id DESC
       LIMIT ${limit}
    `)
    return Array.from(rows)
      .map((row) => ({
        id: row.id,
        direction: row.direction,
        channel: row.channel,
        kind: row.kind,
        body: row.body,
        status: row.status,
        createdAt: new Date(row.created_at),
        replyKind: row.reply_kind,
        automationKey: row.automation_key,
        errorCode: row.error_code,
        clientId: row.client_id,
        byName: row.by_name,
      }))
      .reverse()
  },

  async markSeen(vendorId: string, id: string, at: Date) {
    await db
      .update(garageEnquiries)
      .set({ seenAt: at })
      .where(
        and(
          eq(garageEnquiries.id, id),
          eq(garageEnquiries.vendorId, vendorId),
          sql`${garageEnquiries.seenAt} is null`
        )
      )
  },

  async insert(
    tx: Tx,
    data: typeof garageEnquiries.$inferInsert
  ): Promise<string> {
    const [row] = await tx
      .insert(garageEnquiries)
      .values(data)
      .returning({ id: garageEnquiries.id })
    return row!.id
  },

  /** Imported rows, a chunk at a time; a row whose clientId is already in is skipped. Answers how many went in. */
  async insertMany(
    tx: Tx,
    rows: Array<typeof garageEnquiries.$inferInsert>
  ): Promise<number> {
    let added = 0
    for (let start = 0; start < rows.length; start += 500) {
      const chunk = rows.slice(start, start + 500)
      const inserted = await tx
        .insert(garageEnquiries)
        .values(chunk)
        .onConflictDoNothing({
          target: [garageEnquiries.vendorId, garageEnquiries.clientId],
          where: sql`client_id is not null`,
        })
        .returning({ id: garageEnquiries.id })
      added += inserted.length
    }
    return added
  },

  async update(
    executor: Executor,
    vendorId: string,
    id: string,
    data: Partial<typeof garageEnquiries.$inferInsert>
  ) {
    await executor
      .update(garageEnquiries)
      .set({ ...data, updatedAt: new Date() })
      .where(
        and(eq(garageEnquiries.id, id), eq(garageEnquiries.vendorId, vendorId))
      )
  },

  async softDelete(vendorId: string, id: string, at: Date) {
    const rows = await db
      .update(garageEnquiries)
      .set({ deletedAt: at, updatedAt: at })
      .where(
        and(
          eq(garageEnquiries.id, id),
          eq(garageEnquiries.vendorId, vendorId),
          sql`${garageEnquiries.deletedAt} is null`
        )
      )
      .returning({ id: garageEnquiries.id })
    return rows.length > 0
  },

  /** A line in its thread (a note or a system line), which also moves it to the top of the inbox. */
  async addMessage(
    executor: Executor,
    data: {
      vendorId: string
      enquiryId: string
      kind: 'text' | 'system'
      body: string
      sentByUserId: string | null
      at: Date
      /** A pay link's id (0089): a booking paid through it finds the enquiry by it. */
      payLinkId?: string | null
    }
  ) {
    const [row] = await executor
      .insert(garageEnquiryMessages)
      .values({
        vendorId: data.vendorId,
        enquiryId: data.enquiryId,
        direction: 'out',
        channel: 'note',
        kind: data.kind,
        body: data.body,
        sentByUserId: data.sentByUserId,
        status: 'sent',
        payLinkId: data.payLinkId ?? null,
        createdAt: data.at,
      })
      .returning({ id: garageEnquiryMessages.id })
    await executor
      .update(garageEnquiries)
      .set({ lastMessageAt: data.at, updatedAt: data.at })
      .where(
        and(
          eq(garageEnquiries.id, data.enquiryId),
          eq(garageEnquiries.vendorId, data.vendorId)
        )
      )
    return row!.id
  },

  /** The garage's seats (owner and staff) that can be given an enquiry: names only. */
  async seats(vendorId: string) {
    const rows = await db.execute<{
      user_id: string
      name: string
      role: string
    }>(sql`
      SELECT m.user_id, u.name, m.role
        FROM user_member_mapping m
        JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
       WHERE m.vendor_id = ${vendorId} AND m.status = 'active' AND m.role IN ('vendor_admin', 'vendor_operator')
       ORDER BY m.role, u.name
    `)
    return Array.from(rows).map((row) => ({
      userId: row.user_id,
      name: row.name,
      role: row.role,
    }))
  },

  /** What the slot list reads of the garage, and its name for a pay link's message. */
  /** Whether Detlio has switched Enquiries on for this garage (0089, the pilot). */
  async enabledFor(vendorId: string): Promise<boolean> {
    const [row] = await db
      .select({ on: vendors.enquiriesEnabled })
      .from(vendors)
      .where(eq(vendors.id, vendorId))
      .limit(1)
    return row?.on === true
  },

  async vendor(vendorId: string) {
    const [row] = await db
      .select({
        id: vendors.id,
        businessName: vendors.businessName,
        bookingsPausedAt: vendors.bookingsPausedAt,
        slotIntervalMins: vendors.slotIntervalMins,
        bays: vendors.bays,
        jobsPerDay: vendors.jobsPerDay,
      })
      .from(vendors)
      .where(and(eq(vendors.id, vendorId), sql`${vendors.deletedAt} is null`))
      .limit(1)
    return row ?? null
  },

  async userName(userId: string): Promise<string | null> {
    const rows = await db.execute<{ name: string }>(
      sql`SELECT name FROM users WHERE id = ${userId} LIMIT 1`
    )
    return Array.from(rows)[0]?.name ?? null
  },

  /** Which of these phones are on an open enquiry already. */
  async openPhones(vendorId: string, phones: string[]): Promise<Set<string>> {
    if (phones.length === 0) return new Set()
    const rows = await db.execute<{ phone: string }>(sql`
      SELECT DISTINCT phone FROM garage_enquiries
       WHERE vendor_id = ${vendorId} AND deleted_at IS NULL AND status IN (${inList(OPEN_STATUSES)})
         AND phone IN (${inList(phones)})
    `)
    return new Set(Array.from(rows).map((row) => row.phone))
  },

  /** The month's enquiries, by source, status and lost reason, with their first-reply times. */
  async statsRows(vendorId: string, from: Date, to: Date) {
    const rows = await db.execute<{
      source: EnquirySource
      status: EnquiryStatus
      lost_reason: EnquiryLostReason | null
      n: number | string
      replied: number | string
      reply_mins: number | string | null
    }>(sql`
      SELECT source, status, lost_reason, count(*) AS n,
             count(first_reply_at) AS replied,
             sum(greatest(0, extract(epoch FROM (first_reply_at - created_at)) / 60)) AS reply_mins
        FROM garage_enquiries
       WHERE vendor_id = ${vendorId} AND deleted_at IS NULL
         AND created_at >= ${from.toISOString()}::timestamptz AND created_at < ${to.toISOString()}::timestamptz
       GROUP BY source, status, lost_reason
    `)
    return Array.from(rows).map((row) => ({
      source: row.source,
      status: row.status,
      lostReason: row.lost_reason,
      n: num(row.n),
      replied: num(row.replied),
      replyMins: num(row.reply_mins),
    }))
  },

  /** What the month's enquiries booked at the garage came to: their jobs' totals, cancelled ones left out. */
  async bookedValuePaise(
    vendorId: string,
    from: Date,
    to: Date
  ): Promise<number> {
    const rows = await db.execute<{ total: number | string | null }>(sql`
      SELECT coalesce(sum(j.total_paise), 0) AS total
        FROM garage_enquiries e
        JOIN garage_jobs j ON j.id = e.garage_job_id AND j.vendor_id = e.vendor_id
       WHERE e.vendor_id = ${vendorId} AND e.deleted_at IS NULL AND e.status = 'booked' AND j.status <> 'cancelled'
         AND e.created_at >= ${from.toISOString()}::timestamptz AND e.created_at < ${to.toISOString()}::timestamptz
    `)
    return num(Array.from(rows)[0]?.total)
  },

  /**
   * Claims the next follow-up that came due (sets follow_up_sent_at), so a
   * second run never sends it again. Answers who it goes to: the seat it was
   * given to while that seat is still active, else the whole garage. Null
   * when there is none left. Garages in the Bin are left alone.
   */
  async claimDueFollowUp(
    now: Date
  ): Promise<{ id: string; vendorId: string; userId: string | null } | null> {
    const rows = await db.execute<{
      id: string
      vendor_id: string
      user_id: string | null
    }>(sql`
      UPDATE garage_enquiries e
         SET follow_up_sent_at = ${now.toISOString()}::timestamptz
       WHERE e.id = (
         SELECT d.id FROM garage_enquiries d
           JOIN vendors v ON v.id = d.vendor_id AND v.deleted_at IS NULL
          WHERE d.follow_up_at IS NOT NULL AND d.follow_up_at <= ${now.toISOString()}::timestamptz
            AND d.follow_up_sent_at IS NULL AND d.deleted_at IS NULL
            AND d.status IN (${inList(OPEN_STATUSES)})
          ORDER BY d.follow_up_at
          LIMIT 1
          FOR UPDATE OF d SKIP LOCKED
       )
       RETURNING e.id, e.vendor_id,
         CASE WHEN EXISTS (
           SELECT 1 FROM user_member_mapping m
            WHERE m.user_id = e.assigned_user_id AND m.vendor_id = e.vendor_id AND m.status = 'active'
              AND m.role IN ('vendor_admin', 'vendor_operator')
         ) THEN e.assigned_user_id ELSE NULL END AS user_id
    `)
    const row = Array.from(rows)[0]
    return row
      ? { id: row.id, vendorId: row.vendor_id, userId: row.user_id }
      : null
  },

  /** How many follow-ups are due and not yet sent (a dry run's count). */
  async countDueFollowUps(now: Date, limit: number): Promise<number> {
    const rows = await db.execute<{ n: number | string }>(sql`
      SELECT count(*) AS n FROM (
        SELECT 1 FROM garage_enquiries d
          JOIN vendors v ON v.id = d.vendor_id AND v.deleted_at IS NULL
         WHERE d.follow_up_at IS NOT NULL AND d.follow_up_at <= ${now.toISOString()}::timestamptz
           AND d.follow_up_sent_at IS NULL AND d.deleted_at IS NULL
           AND d.status IN (${inList(OPEN_STATUSES)})
         LIMIT ${limit}
      ) due
    `)
    return num(Array.from(rows)[0]?.n)
  },

  /** For the admin's read-only Garage Book view: how many, and how many booked. */
  async adminCounts(vendorId: string) {
    const rows = await db.execute<{
      total: number | string
      booked: number | string
      open: number | string
    }>(sql`
      SELECT count(*) AS total,
             count(*) FILTER (WHERE status = 'booked') AS booked,
             count(*) FILTER (WHERE status IN (${inList(OPEN_STATUSES)})) AS open
        FROM garage_enquiries WHERE vendor_id = ${vendorId} AND deleted_at IS NULL
    `)
    const row = Array.from(rows)[0]
    return {
      total: num(row?.total),
      booked: num(row?.booked),
      open: num(row?.open),
    }
  },
}
