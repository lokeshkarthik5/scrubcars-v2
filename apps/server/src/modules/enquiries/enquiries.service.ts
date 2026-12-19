import type { garageEnquiries } from '../../db/schema.js'
import { env } from '../../lib/env.js'
import { AppError } from '../../lib/errors.js'
import {
  bookedByHandLine,
  bookedLine,
  DEFAULT_JOB_MINS,
  dueToday,
  endOfTodayIst,
  ENQUIRY_LIMITS,
  FOLLOW_UP_SWEEP,
  followUpRefusal,
  givenToLine,
  isOpen,
  LOST_REASON_WORDS,
  lostLine,
  OPEN_STATUSES,
  payLinkLine,
  payLinkMessage,
  reopenedLine,
  searchTerms,
  SOURCE_GROUPS,
  sourceGroup,
  sourcesIn,
  statusAfterAction,
  tabStatuses,
  type EnquiryStatus,
  type LostReason,
  type SourceGroup,
} from '../../lib/enquiries.js'
import {
  enquiryRowsFromTable,
  markDuplicates,
  type EnquiryImportField,
} from '../../lib/enquiries-import.js'
import { parseCsv } from '../../lib/garage-import/tally.js'
import { rupeesToPaise } from '../../lib/garage-book.js'
import { istDateKey, istMidnight } from '../../lib/ist.js'
import { logger } from '../../lib/logger.js'
import {
  garageEnquiryBooked,
  garageEnquiryFollowUp,
  garageEnquiryGiven,
} from '../../lib/push-messages.js'
import { looksLikeXlsx, readXlsxRows } from '../../lib/xlsx-read.js'
import { bookingsRepository } from '../bookings/bookings.repository.js'
import {
  garageBookService,
  slotRefusal,
} from '../garage-book/garage-book.service.js'
import { garageBookRepository } from '../garage-book/garage-book.repository.js'
import { linkRepository } from '../garage-book/garage-book-link.repository.js'
import { teamRepository } from '../garage-book/garage-book-team.repository.js'
import {
  isOwner,
  money,
  normalisePhone,
  notFound,
  whatsAppUrl,
  type Viewer,
} from '../garage-book/garage-book.viewer.js'
import { channelsRepository } from '../enquiry-channels/enquiry-channels.repository.js'
import { channelHooks } from '../enquiry-channels/enquiry-channels.hooks.js'
import { channelBlock } from '../enquiry-channels/enquiry-channels.view.js'
import { ownLinkService } from '../own-link/own-link.service.js'
import { pushService } from '../push/push.service.js'
import { jobSlots } from '../vendors/vendors.service.js'
import {
  enquiriesRepository as repo,
  type EnquiryRow,
  type MessageRow,
} from './enquiries.repository.js'
import type {
  BookInput,
  CreateEnquiryInput,
  ImportCommitInput,
  ImportExtractInput,
  ListQuery,
  PayLinkInput,
  SlotsQuery,
  UpdateEnquiryInput,
} from './enquiries.validation.js'

/**
 * Enquiries (0088; ENQUIRIES-SPEC.md part A): the people who asked but
 * haven't booked, in one inbox in Garage Book. Typed in by hand (a call, a
 * walk-in, a WhatsApp on the garage's own phone, a referral), or brought in
 * from an Excel or CSV list; followed up, given to someone, and turned into
 * a booking: at the garage (a Garage Book job that holds its Detlio slot) or
 * through the Detlio checkout link.
 *
 * Every seat works the inbox. Money (the booked value in Stats) is the
 * owner's, through money(); bringing in a list is the owner's route.
 * Logs carry ids and counts, never a name or phone.
 */

const log = logger.child({ module: 'enquiries' })

type Assignee = { kind: 'seat'; id: string } | { kind: 'member'; id: string }

function parseAssignee(ref: string | null | undefined): Assignee | null {
  if (!ref) return null
  const [kind, id] = ref.split(':') as ['seat' | 'member', string]
  return { kind, id: id.toLowerCase() }
}

const assigneeRef = (
  row: Pick<EnquiryRow, 'assignedUserId' | 'assignedMemberId'>
): string | null =>
  row.assignedUserId
    ? `seat:${row.assignedUserId}`
    : row.assignedMemberId
      ? `member:${row.assignedMemberId}`
      : null

const tidy = (value: string | null | undefined): string | null => {
  const line = (value ?? '').replace(/\s+/g, ' ').trim()
  return line || null
}

/** The inbox's cursor: the last card's time and id. */
function encodeCursor(row: Pick<EnquiryRow, 'lastMessageAt' | 'id'>): string {
  return Buffer.from(`${row.lastMessageAt.toISOString()}|${row.id}`).toString(
    'base64url'
  )
}

function decodeCursor(
  cursor: string | undefined
): { at: Date; id: string } | null {
  if (!cursor) return null
  const [at, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|')
  const when = new Date(at ?? '')
  if (Number.isNaN(when.getTime()) || !id || !/^[0-9a-f-]{36}$/i.test(id)) {
    throw new AppError(
      400,
      'That page link is out of date. Pull to refresh.',
      'INVALID_CURSOR'
    )
  }
  return { at: when, id }
}

/** One enquiry as every screen shows it. A phone is the garage's own data: every seat sees it, to call. */
function enquiryView(row: EnquiryRow, now: Date) {
  return {
    id: row.id,
    source: row.source,
    sourceGroup: sourceGroup(row.source),
    status: row.status,
    lostReason: row.lostReason,
    name: row.contactName,
    phone: row.phone,
    handle: row.handle,
    car: row.car,
    service: row.service,
    wanted: row.wanted,
    note: row.note,
    followUpAt: row.followUpAt,
    dueToday: isOpen(row.status) && dueToday(row.followUpAt, now),
    assignee: assigneeRef(row)
      ? { ref: assigneeRef(row)!, name: row.assigneeName }
      : null,
    garageCustomerId: row.garageCustomerId,
    garageJobId: row.garageJobId,
    bookingId: row.bookingId,
    lastMessageAt: row.lastMessageAt,
    lastLine: row.lastLine,
    // Came in on a connected Instagram or WhatsApp (0089).
    onChannel: row.onChannel === true,
    lastInboundAt: row.lastInboundAt ?? null,
    aiSuggested: aiSuggested(row),
    seen: row.seenAt !== null,
    createdAt: row.createdAt,
  }
}

function messageView(row: MessageRow) {
  return {
    id: row.id,
    direction: row.direction,
    channel: row.channel,
    kind: row.kind,
    body: row.body,
    status: row.status,
    createdAt: row.createdAt,
    by: row.byName,
    // 0089: how an Instagram line went (dm, private_reply, public_reply,
    // template) and which automation sent it, when one did.
    replyKind: row.replyKind ?? null,
    automation: row.automationKey ?? null,
    // Meta's refusal on a failed line (a WhatsApp delivery that failed).
    errorCode: row.status === 'failed' ? (row.errorCode ?? null) : null,
    // A refused reply stays on the thread; sending it again with the same
    // clientId reuses that line (0089), so the screens' Try again needs it.
    retryClientId:
      row.status === 'failed' && row.direction === 'out' && row.channel !== 'note' ? (row.clientId ?? null) : null,
  }
}

/**
 * The details the AI read (0089) and nobody has typed over since: the screens
 * mark them "suggested" until the garage edits them.
 */
function aiSuggested(row: EnquiryRow): Array<'car' | 'service' | 'wanted'> {
  const read = row.aiFields
  if (!read) return []
  return (['car', 'service', 'wanted'] as const).filter(
    (key) => typeof read[key] === 'string' && row[key] !== null && read[key] === row[key]
  )
}

/** A month's first and last instant in IST, and the month before. */
function monthRange(month: string) {
  const [year, m] = month.split('-').map(Number) as [number, number]
  const next =
    m === 12 ? `${year + 1}-01` : `${year}-${String(m + 1).padStart(2, '0')}`
  const previous =
    m === 1 ? `${year - 1}-12` : `${year}-${String(m - 1).padStart(2, '0')}`
  return {
    from: istMidnight(`${month}-01`),
    to: istMidnight(`${next}-01`),
    previous,
  }
}

const pct = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 100) : 0

/** 10:00 IST on a day: when an imported date's follow-up falls due, and when it is taken to have been asked. */
const tenAm = (dateKey: string) => new Date(`${dateKey}T10:00:00+05:30`)

async function enquiryOr404(
  viewer: Viewer,
  id: string,
  executor?: Parameters<typeof repo.byId>[2]
) {
  const row = await repo.byId(viewer.vendorId, id, executor)
  if (!row) notFound('Enquiry')
  return row
}

/** A person picked in "Give to": one of the garage's active seats, or one of its team members. */
async function checkAssignee(
  viewer: Viewer,
  assignee: Assignee
): Promise<string> {
  if (assignee.kind === 'seat') {
    const seat = (await repo.seats(viewer.vendorId)).find(
      (row) => row.userId === assignee.id
    )
    if (!seat)
      throw new AppError(
        400,
        'That person isn’t on your team any more. Pick someone else.',
        'UNKNOWN_PERSON'
      )
    return seat.name
  }
  const member = await teamRepository.member(viewer.vendorId, assignee.id)
  if (!member)
    throw new AppError(
      400,
      'That person isn’t on your team any more. Pick someone else.',
      'UNKNOWN_PERSON'
    )
  return member.name
}

const assigneeColumns = (assignee: Assignee | null) => ({
  assignedUserId: assignee?.kind === 'seat' ? assignee.id : null,
  assignedMemberId: assignee?.kind === 'member' ? assignee.id : null,
})

/** The services picked, from the garage's active price list, with how long they take together. */
async function pickedServices(viewer: Viewer, serviceIds: string[]) {
  if (serviceIds.length === 0) return { services: [], durationMins: 0 }
  const list = await garageBookRepository.priceList(viewer.vendorId)
  const services = serviceIds.map((id) => {
    const service = list.find((row) => row.id === id)
    if (!service)
      throw new AppError(
        400,
        'One of those services is not on your price list.',
        'UNKNOWN_SERVICE'
      )
    return service
  })
  return {
    services,
    durationMins: services.reduce(
      (sum, service) => sum + (service.durationMins ?? 0),
      0
    ),
  }
}

/** A job's length: the services' own, a custom job's, else an hour; never outside 15 min–12 h. */
function jobMinutes(
  servicesMins: number,
  customMins: number | undefined
): number {
  const mins = servicesMins + (customMins ?? 0) || DEFAULT_JOB_MINS
  return Math.min(
    ENQUIRY_LIMITS.durationMax,
    Math.max(ENQUIRY_LIMITS.durationMin, mins)
  )
}

async function garageForSlots(viewer: Viewer) {
  const vendor = await repo.vendor(viewer.vendorId)
  if (!vendor) notFound('Garage')
  return vendor
}

/** The day's times for a job of this length, the booked-up ones apart (the same rule Detlio customers get). */
async function daySlots(
  viewer: Viewer,
  date: string,
  durationMins: number,
  serviceIds: string[]
) {
  const vendor = await garageForSlots(viewer)
  const day = await jobSlots(
    vendor,
    { date, bookingType: 'dropin', durationMins, serviceIds },
    // The garage's own job: a pause or a holiday it set doesn't hide times.
    { withTaken: true, ownJob: true }
  )
  return { vendor, day }
}

export const enquiriesService = {
  async list(viewer: Viewer, query: ListQuery, now = new Date()) {
    const statuses = tabStatuses(query.tab)
    const { words, digits } = searchTerms(tidy(query.q))
    const limit = query.limit ?? ENQUIRY_LIMITS.pageSize
    const rows = await repo.list(viewer.vendorId, {
      statuses,
      sources: query.source ? sourcesIn(query.source) : null,
      words,
      digits,
      after: decodeCursor(query.cursor),
      limit: limit + 1,
    })
    const page = rows.slice(0, limit)
    const counts = await repo.counts(viewer.vendorId, endOfTodayIst(now))

    const byTab = { new: 0, followUp: 0, booked: 0, lost: 0, all: 0 }
    const bySource = Object.fromEntries(
      SOURCE_GROUPS.map((group) => [group, 0])
    ) as Record<SourceGroup, number>
    let due = 0
    for (const row of counts) {
      byTab.all += row.n
      if (row.status === 'new') byTab.new += row.n
      else if (row.status === 'replied' || row.status === 'follow_up')
        byTab.followUp += row.n
      else if (row.status === 'booked') byTab.booked += row.n
      else byTab.lost += row.n
      // The chips count what the tab shows.
      if (!statuses || statuses.includes(row.status))
        bySource[sourceGroup(row.source)] += row.n
      due += row.due
    }
    return {
      items: page.map((row) => enquiryView(row, now)),
      nextCursor:
        rows.length > limit ? encodeCursor(page[page.length - 1]!) : null,
      counts: byTab,
      bySource,
      dueToday: due,
    }
  },

  /** One enquiry and its thread; opening it marks it seen. */
  async get(viewer: Viewer, id: string, now = new Date()) {
    const row = await enquiryOr404(viewer, id)
    if (!row.seenAt) await repo.markSeen(viewer.vendorId, id, now)
    return this.detail(viewer, { ...row, seenAt: row.seenAt ?? now }, now)
  },

  /** The enquiry screen's whole answer: it, its thread, its job and its price-list match. */
  async detail(viewer: Viewer, row: EnquiryRow, now: Date) {
    const messages = await repo.messages(viewer.vendorId, row.id)
    const job = row.garageJobId
      ? await garageBookRepository.job(viewer.vendorId, row.garageJobId)
      : null
    // "Your price": the price-list service its words name, when one does.
    let price: {
      serviceId: string
      name: string
      pricePaise: number
      durationMins: number | null
    } | null = null
    if (row.service) {
      const wanted = row.service.trim().toLowerCase()
      const match = (
        await garageBookRepository.priceList(viewer.vendorId)
      ).find((service) => service.name.trim().toLowerCase() === wanted)
      if (match) {
        price = {
          serviceId: match.id,
          name: match.name,
          pricePaise: rupeesToPaise(match.price),
          durationMins: match.durationMins,
        }
      }
    }
    // From a connected Instagram or WhatsApp (0089): how a reply can go now.
    const facts = row.onChannel
      ? await channelsRepository.facts(viewer.vendorId, row.id)
      : null
    const channel = facts ? await channelBlock(facts, now) : null
    return {
      enquiry: enquiryView(row, now),
      channel,
      messages: messages.map(messageView),
      job: job
        ? {
            id: job.id,
            scheduledAt: job.scheduledAt,
            status: job.status,
            holdsDetlioSlot: job.holdsDetlioSlot,
            totalPaise: money(viewer, job.totalPaise),
          }
        : null,
      price,
    }
  },

  async create(viewer: Viewer, input: CreateEnquiryInput, now = new Date()) {
    const phone = normalisePhone(input.phone)
    const followUpAt = input.followUpAt ? new Date(input.followUpAt) : null
    if (followUpAt) {
      const refusal = followUpRefusal(followUpAt, now)
      if (refusal) throw new AppError(400, refusal, 'FOLLOW_UP_OUT_OF_RANGE')
    }
    const assignee = parseAssignee(input.assignee)
    if (assignee) await checkAssignee(viewer, assignee)

    const result = await repo.transaction(async (tx) => {
      await repo.lockClientId(tx, viewer.vendorId, input.clientId)
      const existing = await repo.byClientId(
        tx,
        viewer.vendorId,
        input.clientId
      )
      if (existing) return { id: existing.id, created: false }
      const id = await repo.insert(tx, {
        vendorId: viewer.vendorId,
        source: input.source,
        status: followUpAt ? 'follow_up' : 'new',
        contactName: tidy(input.name),
        phone,
        car: tidy(input.car),
        service: tidy(input.service),
        wanted: tidy(input.wanted),
        note: tidy(input.note),
        followUpAt,
        ...assigneeColumns(assignee),
        lastMessageAt: now,
        // Typed in by the garage: it has seen it.
        seenAt: now,
        clientId: input.clientId,
        createdBy: viewer.userId,
        createdAt: now,
        updatedAt: now,
      })
      return { id, created: true }
    })
    if (result.created) {
      log.info(
        {
          vendorId: viewer.vendorId,
          enquiryId: result.id,
          source: input.source,
        },
        'enquiries:added'
      )
      if (assignee?.kind === 'seat' && assignee.id !== viewer.userId) {
        pushService.notify(
          {
            audience: 'garage',
            vendorId: viewer.vendorId,
            userId: assignee.id,
          },
          garageEnquiryGiven(result.id)
        )
      }
    }
    const row = await enquiryOr404(viewer, result.id)
    return { ...(await this.detail(viewer, row, now)), created: result.created }
  },

  async update(
    viewer: Viewer,
    id: string,
    patch: UpdateEnquiryInput,
    now = new Date()
  ) {
    const byName = await repo.userName(viewer.userId)
    const assignee =
      patch.assignee === undefined ? undefined : parseAssignee(patch.assignee)
    const assigneeName = assignee ? await checkAssignee(viewer, assignee) : null
    let givenTo: string | null = null

    await repo.transaction(async (tx) => {
      await repo.lock(tx, id)
      const row = await enquiryOr404(viewer, id, tx)
      const data: Partial<typeof garageEnquiries.$inferInsert> = {}
      const lines: string[] = []

      // The details, as typed: empty clears.
      if (patch.name !== undefined) data.contactName = tidy(patch.name)
      if (patch.phone !== undefined) data.phone = normalisePhone(patch.phone)
      if (patch.car !== undefined) data.car = tidy(patch.car)
      if (patch.service !== undefined) data.service = tidy(patch.service)
      if (patch.wanted !== undefined) data.wanted = tidy(patch.wanted)
      if (patch.note !== undefined) data.note = tidy(patch.note)
      const name =
        data.contactName !== undefined ? data.contactName : row.contactName
      const phone = data.phone !== undefined ? data.phone : row.phone
      if (!name && !phone && !row.handle) {
        throw new AppError(
          400,
          'Keep a name or a phone number, so you know who it is.',
          'NEEDS_NAME_OR_PHONE'
        )
      }

      let status: EnquiryStatus = row.status
      if (patch.followUpAt !== undefined) {
        if (patch.followUpAt === null) {
          data.followUpAt = null
          data.followUpSentAt = null
        } else {
          const at = new Date(patch.followUpAt)
          const refusal = followUpRefusal(at, now)
          if (refusal)
            throw new AppError(400, refusal, 'FOLLOW_UP_OUT_OF_RANGE')
          data.followUpAt = at
          // A new time sends its push again when it comes.
          data.followUpSentAt = null
          status = statusAfterAction(status, 'follow_up')
        }
      }

      if (patch.status !== undefined && patch.status !== row.status) {
        // Booked with a job that holds its slot: the job is the truth. It is
        // cancelled in Jobs, which sends this back to Follow up by itself.
        if (row.garageJobId) {
          throw new AppError(
            409,
            'It has a job booked. Cancel the job in Jobs first.',
            'ENQUIRY_HAS_JOB'
          )
        }
        status = patch.status
        if (status === 'lost') {
          data.lostReason = patch.lostReason as LostReason
          lines.push(lostLine(patch.lostReason as LostReason, byName))
        } else {
          data.lostReason = null
          if (status === 'booked') lines.push(bookedByHandLine(byName))
          else if (!isOpen(row.status)) lines.push(reopenedLine(byName))
        }
      } else if (
        patch.status === 'lost' &&
        patch.lostReason &&
        patch.lostReason !== row.lostReason
      ) {
        // Already lost: only the reason changes.
        data.lostReason = patch.lostReason
      }
      if (status !== row.status) data.status = status
      // Anything done to a new one is a reply, for Stats' "first reply".
      if (row.status === 'new' && status !== 'new' && !row.firstReplyAt)
        data.firstReplyAt = now

      if (
        assignee !== undefined &&
        assigneeRef(row) !==
          (assignee ? `${assignee.kind}:${assignee.id}` : null)
      ) {
        Object.assign(data, assigneeColumns(assignee))
        lines.push(givenToLine(assigneeName, byName))
        if (assignee?.kind === 'seat' && assignee.id !== viewer.userId)
          givenTo = assignee.id
      }

      if (Object.keys(data).length > 0)
        await repo.update(tx, viewer.vendorId, id, data)
      for (const body of lines) {
        await repo.addMessage(tx, {
          vendorId: viewer.vendorId,
          enquiryId: id,
          kind: 'system',
          body,
          sentByUserId: viewer.userId,
          at: now,
        })
      }
    })

    if (givenTo)
      pushService.notify(
        { audience: 'garage', vendorId: viewer.vendorId, userId: givenTo },
        garageEnquiryGiven(id)
      )
    log.info(
      { vendorId: viewer.vendorId, enquiryId: id, fields: Object.keys(patch) },
      'enquiries:updated'
    )
    return this.detail(viewer, await enquiryOr404(viewer, id), now)
  },

  async remove(viewer: Viewer, id: string, now = new Date()) {
    if (!(await repo.softDelete(viewer.vendorId, id, now))) notFound('Enquiry')
    log.info({ vendorId: viewer.vendorId, enquiryId: id }, 'enquiries:deleted')
    return { deleted: true }
  },

  /** A note in its thread: for the team, never sent to the customer. */
  async addNote(viewer: Viewer, id: string, body: string, now = new Date()) {
    await repo.transaction(async (tx) => {
      await repo.lock(tx, id)
      const row = await enquiryOr404(viewer, id, tx)
      await repo.addMessage(tx, {
        vendorId: viewer.vendorId,
        enquiryId: id,
        kind: 'text',
        body: body.trim(),
        sentByUserId: viewer.userId,
        at: now,
      })
      const status = statusAfterAction(row.status, 'note')
      if (
        status !== row.status ||
        (row.status === 'new' && !row.firstReplyAt)
      ) {
        await repo.update(tx, viewer.vendorId, id, {
          status,
          ...(row.firstReplyAt ? {} : { firstReplyAt: now }),
        })
      }
    })
    return this.detail(viewer, await enquiryOr404(viewer, id), now)
  },

  /** Who an enquiry can be given to: the app's seats and the team's people, by name. */
  async people(viewer: Viewer) {
    const seats = await repo.seats(viewer.vendorId)
    const members = await teamRepository.members(viewer.vendorId)
    return {
      people: [
        ...seats.map((seat) => ({
          ref: `seat:${seat.userId}`,
          name: seat.name,
          kind: 'seat' as const,
          you: seat.userId === viewer.userId,
        })),
        ...members.map((member) => ({
          ref: `member:${member.id}`,
          name: member.name,
          kind: 'member' as const,
          you: false,
        })),
      ],
    }
  },

  /** "Book it"'s times for a day: free ones, and the booked-up ones to show crossed out. */
  async slots(viewer: Viewer, id: string, query: SlotsQuery) {
    await enquiryOr404(viewer, id)
    const picked = await pickedServices(viewer, query.serviceIds)
    // The same length "Book it" writes: the services plus the custom line.
    const durationMins = jobMinutes(picked.durationMins, query.durationMins)
    const { day } = await daySlots(
      viewer,
      query.date,
      durationMins,
      query.serviceIds
    )
    return {
      date: query.date,
      durationMins,
      slots: day.slots,
      taken: day.taken ?? [],
      isClosed: day.isClosed,
      paused: day.paused,
    }
  },

  /**
   * "Book it" at the garage: a Garage Book job for the enquiry's customer
   * that holds its Detlio slot. Anti-bypass first (a phone that has paid
   * for a Detlio booking here books on Detlio), then the time against the
   * day's room, again inside the transaction under the vendor-day lock.
   * A resend (same clientId) answers with the job already made.
   */
  async book(viewer: Viewer, id: string, input: BookInput, now = new Date()) {
    const row = await enquiryOr404(viewer, id)
    if (
      row.phone &&
      (await linkRepository.bookedOnDetlio(viewer.vendorId, row.phone))
    ) {
      throw new AppError(
        409,
        'They’ve booked you on Detlio before, so this one books on Detlio too. Send them the online link.',
        'ENQUIRY_USE_DETLIO'
      )
    }
    const assignee = parseAssignee(input.assignee)
    if (assignee) await checkAssignee(viewer, assignee)
    const picked = await pickedServices(viewer, input.serviceIds)
    const durationMins = jobMinutes(
      picked.durationMins,
      input.custom?.durationMins
    )
    const scheduledAt = new Date(input.slot)
    if (istDateKey(scheduledAt) !== input.date) {
      throw new AppError(
        400,
        'That time isn’t on the day you picked.',
        'ENQUIRY_SLOT_NOT_OPEN'
      )
    }

    // Before the transaction: is it one of the day's times at all? (A
    // resend of a booking already made skips this: its time is its own.)
    const existingJob = await garageBookRepository.jobByClientId(
      viewer.vendorId,
      input.clientId
    )
    if (!existingJob) {
      const { day } = await daySlots(
        viewer,
        input.date,
        durationMins,
        input.serviceIds
      )
      const slot = scheduledAt.toISOString()
      if (!day.slots.includes(slot)) {
        if (day.taken?.includes(slot)) throw slotRefusal('slot_full')
        if (day.paused) throw slotRefusal('paused')
        if (day.isClosed) throw slotRefusal('closed')
        throw new AppError(
          400,
          'That time isn’t open. Pick one from the list.',
          'ENQUIRY_SLOT_NOT_OPEN'
        )
      }
    }
    const byName = await repo.userName(viewer.userId)

    const result = await repo.transaction(async (tx) => {
      // Lock order: enquiry → vendor-day → the job's clientId → phone (AGENTS.md).
      await repo.lock(tx, id)
      const current = await enquiryOr404(viewer, id, tx)
      const again = await garageBookRepository.jobByClientId(
        viewer.vendorId,
        input.clientId,
        tx
      )
      if (again)
        return {
          jobId: again.id,
          created: false,
          garageCustomerId: again.garageCustomerId,
        }
      if (current.status === 'booked') {
        throw new AppError(
          409,
          'This enquiry is already booked.',
          'ENQUIRY_ALREADY_BOOKED'
        )
      }
      const refusal = await bookingsRepository.checkGarageCanTake(tx, {
        vendorId: viewer.vendorId,
        scheduledAt,
        durationMins,
        ownJob: true,
      })
      if (refusal) throw slotRefusal(refusal)

      const lines = [
        ...picked.services.map((service) => ({
          serviceId: service.id,
          qty: 1,
        })),
        ...(input.custom
          ? [
              {
                label: input.custom.label,
                pricePaise: input.custom.pricePaise,
                qty: 1,
              },
            ]
          : []),
      ]
      // Linked to a customer the garage has since deleted (P-11): booked as
      // from the enquiry's own details, as if it had never been linked.
      const linked = current.garageCustomerId
        ? await garageBookRepository.ownCustomer(viewer.vendorId, current.garageCustomerId, tx)
        : null
      const written = await garageBookService.writeJob(
        tx,
        viewer,
        {
          clientId: input.clientId,
          customer: linked
            ? { id: linked.id }
            : {
                ...(current.contactName ? { name: current.contactName } : {}),
                ...(current.phone ? { phone: current.phone } : {}),
                ...(current.car ? { model: current.car } : {}),
              },
          lines,
          scheduledAt: scheduledAt.toISOString(),
          status: 'booked',
          // Paid at the garage: cash until they say otherwise on the job.
          payment: 'cash',
        },
        now,
        { durationMins, enquiryId: id }
      )
      if (assignee?.kind === 'member') {
        await teamRepository.replaceWorkers(
          tx,
          viewer.vendorId,
          { kind: 'own', id: written.jobId },
          [assignee.id]
        )
      }
      await repo.update(tx, viewer.vendorId, id, {
        status: 'booked',
        lostReason: null,
        garageCustomerId: written.garageCustomerId,
        garageJobId: written.jobId,
        // Given to someone, or (null) to nobody; left out, as it was.
        ...(input.assignee !== undefined ? assigneeColumns(assignee) : {}),
        ...(current.firstReplyAt ? {} : { firstReplyAt: now }),
      })
      await repo.addMessage(tx, {
        vendorId: viewer.vendorId,
        enquiryId: id,
        kind: 'system',
        body: bookedLine(scheduledAt, byName),
        sentByUserId: viewer.userId,
        at: now,
      })
      return written
    })

    if (result.created) {
      log.info(
        {
          vendorId: viewer.vendorId,
          enquiryId: id,
          jobId: result.jobId,
          durationMins,
        },
        'enquiries:booked'
      )
      // From a connected Instagram or WhatsApp (0089): the confirmation,
      // in the garage's words, if it has that automation on.
      if (row.onChannel) {
        channelHooks.bookedAtGarage({
          vendorId: viewer.vendorId,
          enquiryId: id,
          jobId: result.jobId,
          at: scheduledAt,
          services: [
            ...picked.services.map((service) => service.name),
            ...(input.custom ? [input.custom.label] : []),
          ],
        })
      }
      if (assignee?.kind === 'seat' && assignee.id !== viewer.userId) {
        pushService.notify(
          {
            audience: 'garage',
            vendorId: viewer.vendorId,
            userId: assignee.id,
          },
          garageEnquiryBooked(id, scheduledAt, now)
        )
      }
    }
    const written = await garageBookService.afterWrite(viewer, result)
    return {
      ...(await this.detail(viewer, await enquiryOr404(viewer, id), now)),
      bookedJob: written.job,
      created: result.created,
    }
  },

  /**
   * "Online link": the garage's signed pay link (0087) for these services on
   * this day (and time), with the enquiry's id in it, plus the WhatsApp to
   * send it in. Paid through it, the booking carries the online payment fee
   * (not commission), and Enquiries marks this enquiry booked (0089: the
   * system line keeps the link's id). 503 OWN_LINK_OFF without
   * OWN_LINK_SECRET.
   */
  async payLink(
    viewer: Viewer,
    id: string,
    input: PayLinkInput,
    now = new Date()
  ) {
    const row = await enquiryOr404(viewer, id)
    const picked = await pickedServices(viewer, input.serviceIds)
    const vendor = await garageForSlots(viewer)
    const link = ownLinkService.sign(
      {
        vendorId: viewer.vendorId,
        enquiryId: id,
        serviceIds: input.serviceIds,
        date: input.date,
        slot: input.slot ? new Date(input.slot).toISOString() : null,
        mode: (input.mode as 'dropin' | 'doorstep' | 'pickup' | undefined) ?? null,
      },
      now
    )
    const url = link.url
    const names = picked.services.map((service) => service.name)
    const at = input.slot ? new Date(input.slot) : null
    const text = payLinkMessage({
      name: row.contactName,
      services: names,
      garage: vendor.businessName,
      at,
      url,
    })

    await repo.transaction(async (tx) => {
      await repo.lock(tx, id)
      const current = await enquiryOr404(viewer, id, tx)
      await repo.addMessage(tx, {
        vendorId: viewer.vendorId,
        enquiryId: id,
        kind: 'system',
        body: payLinkLine(at, names, input.date),
        sentByUserId: viewer.userId,
        at: now,
        payLinkId: link.linkId,
      })
      const status = statusAfterAction(current.status, 'pay_link')
      await repo.update(tx, viewer.vendorId, id, {
        status,
        ...(current.firstReplyAt ? {} : { firstReplyAt: now }),
      })
    })
    log.info(
      {
        vendorId: viewer.vendorId,
        enquiryId: id,
        linkId: link.linkId,
        services: names.length,
      },
      'enquiries:pay_link'
    )
    return {
      url,
      expiresAt: link.expiresAt.toISOString(),
      message: text,
      whatsAppUrl: row.phone ? whatsAppUrl(row.phone, text) : null,
      ...(await this.detail(viewer, await enquiryOr404(viewer, id), now)),
    }
  },

  // ─── Bring in a list (owner) ───────────────────────────────────────────────

  /** The file read, nothing stored: its columns, its rows and which are already in. */
  async importExtract(
    viewer: Viewer,
    input: ImportExtractInput,
    now = new Date()
  ) {
    const today = istDateKey(now)
    const bytes = Buffer.from(input.dataBase64, 'base64')
    let table: string[][]
    try {
      table = looksLikeXlsx(bytes)
        ? readXlsxRows(bytes)
        : parseCsv(bytes.toString('utf8'))
    } catch {
      throw new AppError(
        422,
        'Couldn’t open that file. Save it from Excel as .xlsx or .csv and try again.',
        'IMPORT_UNREADABLE'
      )
    }
    const read = enquiryRowsFromTable(
      table,
      today,
      input.columns as ReadonlyArray<EnquiryImportField | null> | undefined
    )
    if (!read) {
      throw new AppError(
        422,
        'Couldn’t find a Name or Phone column. Put the column names in the first row and try again.',
        'IMPORT_UNREADABLE'
      )
    }
    if (read.overLimit) {
      throw new AppError(
        422,
        `That file has more than ${ENQUIRY_LIMITS.importRowsMax.toLocaleString('en-IN')} rows. Split it and bring in each part.`,
        'IMPORT_TOO_MANY'
      )
    }
    const phones = Array.from(
      new Set(read.rows.flatMap((row) => (row.phone ? [row.phone] : [])))
    )
    const rows = markDuplicates(
      read.rows,
      await repo.openPhones(viewer.vendorId, phones)
    )
    log.info(
      { vendorId: viewer.vendorId, rows: rows.length },
      'enquiries:import_read'
    )
    return {
      headers: read.headers.map((header, i) => ({
        header,
        field: read.fields[i] ?? null,
      })),
      rows,
      counts: {
        rows: rows.length,
        ready: rows.filter((row) => !row.duplicate && (row.name || row.phone))
          .length,
        duplicates: rows.filter((row) => row.duplicate).length,
        noPhone: rows.filter((row) => !row.phone).length,
        unsure: rows.filter((row) => row.unsure.length > 0).length,
      },
    }
  },

  /**
   * The rows the owner checked, added: duplicates (an open enquiry's phone,
   * or a phone earlier in the list) left out, a resend of the same batch
   * adding nothing twice. Seen already, so a list doesn't flood New; a
   * follow-up date already gone is taken as sent, so it doesn't push.
   */
  async importCommit(
    viewer: Viewer,
    input: ImportCommitInput,
    now = new Date()
  ) {
    const phones = Array.from(
      new Set(input.rows.flatMap((row) => (row.phone ? [row.phone] : [])))
    )
    const open = await repo.openPhones(viewer.vendorId, phones)
    const today = istDateKey(now)
    const seen = new Set<string>()
    const values: Array<typeof garageEnquiries.$inferInsert> = []
    let duplicates = 0
    let skipped = 0
    input.rows.forEach((row, i) => {
      const name = tidy(row.name)
      if (!name && !row.phone) {
        skipped += 1
        return
      }
      if (row.phone && (open.has(row.phone) || seen.has(row.phone))) {
        duplicates += 1
        return
      }
      if (row.phone) seen.add(row.phone)
      const asked =
        row.askedOn && row.askedOn <= today ? tenAm(row.askedOn) : now
      const followUpAt = row.followUp ? tenAm(row.followUp) : null
      values.push({
        vendorId: viewer.vendorId,
        source: 'import',
        status: followUpAt ? 'follow_up' : 'new',
        contactName: name,
        phone: row.phone,
        car: tidy(row.car),
        service: tidy(row.service),
        note: tidy(row.note),
        followUpAt,
        followUpSentAt:
          followUpAt && followUpAt.getTime() <= now.getTime() ? now : null,
        lastMessageAt: asked,
        seenAt: now,
        clientId: `imp-${input.batchId}-${i}`,
        createdBy: viewer.userId,
        createdAt: asked,
        updatedAt: now,
      })
    })
    const added =
      values.length > 0
        ? await repo.transaction((tx) => repo.insertMany(tx, values))
        : 0
    log.info(
      { vendorId: viewer.vendorId, added, duplicates, skipped },
      'enquiries:imported'
    )
    return { added, duplicates, skipped, alreadyIn: values.length - added }
  },

  // ─── Stats ─────────────────────────────────────────────────────────────────

  /** A month's enquiries by when they came in: how many booked, from where, why the rest were lost. */
  async stats(viewer: Viewer, monthKey: string | undefined, now = new Date()) {
    const month = monthKey ?? istDateKey(now).slice(0, 7)
    const range = monthRange(month)
    const rows = await repo.statsRows(viewer.vendorId, range.from, range.to)
    const previousRange = monthRange(range.previous)
    const previousRows = await repo.statsRows(
      viewer.vendorId,
      previousRange.from,
      previousRange.to
    )
    // The booked value is money: read for the owner only, left out for staff.
    const bookedValuePaise = isOwner(viewer)
      ? await repo.bookedValuePaise(viewer.vendorId, range.from, range.to)
      : undefined

    const total = rows.reduce((sum, row) => sum + row.n, 0)
    const booked = rows
      .filter((row) => row.status === 'booked')
      .reduce((sum, row) => sum + row.n, 0)
    const replied = rows.reduce((sum, row) => sum + row.replied, 0)
    const replyMins = rows.reduce((sum, row) => sum + row.replyMins, 0)
    const bySource = SOURCE_GROUPS.map((group) => {
      const mine = rows.filter((row) => sourceGroup(row.source) === group)
      return {
        group,
        total: mine.reduce((sum, row) => sum + row.n, 0),
        booked: mine
          .filter((row) => row.status === 'booked')
          .reduce((sum, row) => sum + row.n, 0),
      }
    }).filter((row) => row.total > 0)
    const lost = (Object.keys(LOST_REASON_WORDS) as LostReason[])
      .map((reason) => ({
        reason,
        count: rows
          .filter((row) => row.status === 'lost' && row.lostReason === reason)
          .reduce((sum, row) => sum + row.n, 0),
      }))
      .filter((row) => row.count > 0)
    const previousTotal = previousRows.reduce((sum, row) => sum + row.n, 0)
    const previousBooked = previousRows
      .filter((row) => row.status === 'booked')
      .reduce((sum, row) => sum + row.n, 0)

    return {
      month,
      total,
      booked,
      open: rows
        .filter((row) =>
          (OPEN_STATUSES as readonly string[]).includes(row.status)
        )
        .reduce((sum, row) => sum + row.n, 0),
      conversionPct: pct(booked, total),
      bookedValuePaise,
      avgFirstReplyMins: replied > 0 ? Math.round(replyMins / replied) : null,
      bySource,
      lost,
      previous: {
        month: range.previous,
        total: previousTotal,
        booked: previousBooked,
        conversionPct: pct(previousBooked, previousTotal),
      },
    }
  },

  // ─── The follow-up sweep (ops pending digest, every 10 min) ────────────────

  /**
   * Follow-ups that came due, each claimed before its push so it goes at
   * most once: to the seat it was given to, or the whole garage. Batched and
   * time-boxed; a dry run only counts. Reads nothing while off.
   */
  async sweepFollowUps(options: { dryRun: boolean }, now = new Date()) {
    if (!env.garageBook || !env.enquiries) return { enabled: false as const }
    if (options.dryRun)
      return {
        enabled: true as const,
        due: await repo.countDueFollowUps(now, FOLLOW_UP_SWEEP.batch),
        sent: 0,
      }
    const started = Date.now()
    let sent = 0
    let failed = 0
    while (
      sent + failed < FOLLOW_UP_SWEEP.batch &&
      Date.now() - started < FOLLOW_UP_SWEEP.budgetMs
    ) {
      const claimed = await repo.claimDueFollowUp(now)
      if (!claimed) break
      try {
        await pushService.sendNow(
          {
            audience: 'garage',
            vendorId: claimed.vendorId,
            ...(claimed.userId ? { userId: claimed.userId } : {}),
          },
          garageEnquiryFollowUp(claimed.id)
        )
        sent += 1
      } catch (err) {
        failed += 1
        log.error(
          { err, enquiryId: claimed.id },
          'enquiries:follow_up_push_failed'
        )
      }
    }
    if (sent + failed > 0)
      log.info({ sent, failed }, 'enquiries:follow_ups_swept')
    return { enabled: true as const, sent, failed }
  },

  /** For the admin's read-only view of a garage's book. */
  adminCounts(vendorId: string) {
    return repo.adminCounts(vendorId)
  },
}
