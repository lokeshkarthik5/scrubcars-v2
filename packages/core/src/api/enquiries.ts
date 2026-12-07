import { apiClient } from './client'
import type { OwnJob } from './garage-book'
import type {
  EnquiryImportField,
  EnquirySource,
  EnquiryStatus,
  EnquiryTab,
  LostReason,
  ManualSource,
  SourceGroup,
} from '../enquiries'

/**
 * Enquiries' API (0088): /vendors/me/book/enquiries. A 404 while ENQUIRIES
 * (or Garage Book) is off. Money (`bookedValuePaise`, a job's `totalPaise`)
 * is the owner seat's only, so it is optional here.
 */

export interface EnquiryAssignee {
  /** "seat:<user id>" or "member:<team member id>". */
  ref: string
  name: string | null
}

export interface Enquiry {
  id: string
  source: EnquirySource
  sourceGroup: SourceGroup
  status: EnquiryStatus
  lostReason: LostReason | null
  name: string | null
  phone: string | null
  handle: string | null
  car: string | null
  service: string | null
  wanted: string | null
  note: string | null
  followUpAt: string | null
  dueToday: boolean
  assignee: EnquiryAssignee | null
  garageCustomerId: string | null
  garageJobId: string | null
  bookingId: string | null
  lastMessageAt: string
  /** The newest line of its thread. */
  lastLine: string | null
  /** It came in on a connected Instagram or WhatsApp (0089). Absent from an older API. */
  onChannel?: boolean
  /** When the customer last wrote (0089). */
  lastInboundAt?: string | null
  /** Details the AI read and nobody has typed over yet (0089): shown as suggested. */
  aiSuggested?: Array<'car' | 'service' | 'wanted'>
  /** False once a new message arrives, until someone opens it. */
  seen: boolean
  createdAt: string
}

export interface EnquiryMessage {
  id: string
  direction: 'in' | 'out'
  channel: 'instagram' | 'whatsapp' | 'note'
  kind: 'text' | 'comment' | 'media' | 'auto' | 'system'
  body: string
  /** received, sent, delivered, read or failed (0089: WhatsApp's ticks). */
  status: string
  createdAt: string
  /** Who wrote a note, by name. */
  by: string | null
  /** How an Instagram/WhatsApp line went (0089): dm, private_reply, public_reply, template. */
  replyKind?: string | null
  /** The automation that sent it, when one did (0089). */
  automation?: string | null
  /** Meta's refusal on a failed line (0089). */
  errorCode?: string | null
  /** A refused reply's clientId: Try again sends it once more on the same line (0089). */
  retryClientId?: string | null
}

/**
 * How a reply to an Instagram or WhatsApp enquiry can go now (0089): the
 * channel, whether it is connected, and until when a reply can go.
 */
export interface EnquiryChannelBlock {
  name: 'instagram' | 'whatsapp'
  connection:
    | 'connected'
    | 'choosing'
    | 'needs_reconnect'
    | 'disconnected'
    | 'unavailable'
  canReply: boolean
  /** dm: inside 24 h of their last message; private_reply: one DM answering a comment. */
  replyAs: 'dm' | 'private_reply' | null
  closesAt: string | null
  /** Why it can't reply here: ENQUIRY_RECONNECT, ENQUIRY_NOT_CONNECTED or ENQUIRY_WINDOW_CLOSED. */
  reason: string | null
  /** A comment enquiry can also get a public reply under the comment. */
  canReplyPublicly: boolean
}

export interface EnquiryDetail {
  enquiry: Enquiry
  /** From a connected Instagram or WhatsApp (0089); null when typed in. Absent from an older API. */
  channel?: EnquiryChannelBlock | null
  messages: EnquiryMessage[]
  /** The job it was booked as at the garage. */
  job: {
    id: string
    scheduledAt: string
    status: string
    holdsDetlioSlot: boolean
    totalPaise?: number
  } | null
  /** "Your price": the price-list service its words name. */
  price: {
    serviceId: string
    name: string
    pricePaise: number
    durationMins: number | null
  } | null
}

export interface EnquiryList {
  items: Enquiry[]
  nextCursor: string | null
  counts: {
    new: number
    followUp: number
    booked: number
    lost: number
    all: number
  }
  bySource: Record<SourceGroup, number>
  dueToday: number
}

export interface EnquiryPerson {
  ref: string
  name: string
  kind: 'seat' | 'member'
  you: boolean
}

export interface EnquirySlots {
  date: string
  durationMins: number
  slots: string[]
  /** Booked-up times, shown crossed out. */
  taken: string[]
  isClosed: boolean
  paused: boolean
}

export interface NewEnquiry {
  clientId: string
  source: ManualSource
  name?: string
  phone?: string
  car?: string
  service?: string
  wanted?: string
  note?: string
  followUpAt?: string | null
  assignee?: string | null
}

export type EnquiryPatch = Partial<{
  status: EnquiryStatus
  lostReason: LostReason
  name: string | null
  phone: string | null
  car: string | null
  service: string | null
  wanted: string | null
  note: string | null
  followUpAt: string | null
  assignee: string | null
}>

export interface BookEnquiryInput {
  clientId: string
  serviceIds: string[]
  custom?: { label: string; pricePaise: number; durationMins?: number }
  date: string
  slot: string
  payment: 'garage'
  assignee?: string | null
}

export interface PayLinkInput {
  serviceIds: string[]
  date: string
  slot?: string
  mode?: 'dropin' | 'doorstep' | 'pickup'
}

export interface EnquiryImportRow {
  name: string | null
  phone: string | null
  car: string | null
  service: string | null
  note: string | null
  askedOn: string | null
  followUp: string | null
  unsure: string[]
  problem: string | null
  duplicate: 'enquiry' | 'file' | null
}

export interface EnquiryImportRead {
  headers: Array<{ header: string; field: EnquiryImportField | null }>
  rows: EnquiryImportRow[]
  counts: {
    rows: number
    ready: number
    duplicates: number
    noPhone: number
    unsure: number
  }
}

export interface EnquiryStats {
  month: string
  total: number
  booked: number
  open: number
  conversionPct: number
  /** Owner only. */
  bookedValuePaise?: number
  avgFirstReplyMins: number | null
  bySource: Array<{ group: SourceGroup; total: number; booked: number }>
  lost: Array<{ reason: LostReason; count: number }>
  previous: {
    month: string
    total: number
    booked: number
    conversionPct: number
  }
}

const BASE = '/vendors/me/book/enquiries'
const json = (body: unknown) => ({ body: JSON.stringify(body) })

export function getEnquiries(params: {
  tab: EnquiryTab
  source?: SourceGroup
  q?: string
  cursor?: string
  limit?: number
}): Promise<EnquiryList> {
  return apiClient(BASE, {
    params: {
      tab: params.tab,
      source: params.source,
      q: params.q?.trim() || undefined,
      cursor: params.cursor,
      limit: params.limit,
    },
  })
}

export function getEnquiry(id: string): Promise<EnquiryDetail> {
  return apiClient(`${BASE}/${id}`)
}

export function addEnquiry(
  input: NewEnquiry
): Promise<EnquiryDetail & { created: boolean }> {
  return apiClient(BASE, { method: 'POST', ...json(input) })
}

export function updateEnquiry(
  id: string,
  patch: EnquiryPatch
): Promise<EnquiryDetail> {
  return apiClient(`${BASE}/${id}`, { method: 'PATCH', ...json(patch) })
}

export function deleteEnquiry(id: string): Promise<{ deleted: true }> {
  return apiClient(`${BASE}/${id}`, { method: 'DELETE' })
}

export function addEnquiryNote(
  id: string,
  body: string
): Promise<EnquiryDetail> {
  return apiClient(`${BASE}/${id}/notes`, { method: 'POST', ...json({ body }) })
}

export function getEnquiryPeople(): Promise<{ people: EnquiryPerson[] }> {
  return apiClient(`${BASE}/people`)
}

export function getEnquirySlots(
  id: string,
  params: { date: string; serviceIds: string[]; durationMins?: number }
): Promise<EnquirySlots> {
  return apiClient(`${BASE}/${id}/slots`, {
    params: {
      date: params.date,
      serviceIds:
        params.serviceIds.length > 0 ? params.serviceIds.join(',') : undefined,
      durationMins: params.durationMins,
    },
  })
}

export function bookEnquiry(
  id: string,
  input: BookEnquiryInput
): Promise<EnquiryDetail & { bookedJob: OwnJob; created: boolean }> {
  return apiClient(`${BASE}/${id}/book`, { method: 'POST', ...json(input) })
}

export function enquiryPayLink(
  id: string,
  input: PayLinkInput
): Promise<
  EnquiryDetail & { url: string; message: string; whatsAppUrl: string | null }
> {
  return apiClient(`${BASE}/${id}/pay-link`, { method: 'POST', ...json(input) })
}

export function readEnquiryList(input: {
  name: string
  dataBase64: string
  columns?: Array<EnquiryImportField | null>
}): Promise<EnquiryImportRead> {
  return apiClient(`${BASE}/import/extract`, { method: 'POST', ...json(input) })
}

export function addEnquiryList(input: {
  batchId: string
  rows: Array<
    Pick<
      EnquiryImportRow,
      'name' | 'phone' | 'car' | 'service' | 'note' | 'askedOn' | 'followUp'
    >
  >
}): Promise<{
  added: number
  duplicates: number
  skipped: number
  alreadyIn: number
}> {
  return apiClient(`${BASE}/import/commit`, { method: 'POST', ...json(input) })
}

export function getEnquiryStats(month?: string): Promise<EnquiryStats> {
  return apiClient(`${BASE}/stats`, { params: { month } })
}
