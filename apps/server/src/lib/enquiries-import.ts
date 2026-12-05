/**
 * "Bring in a list" for Enquiries (0088): an Excel, CSV or Google Sheets
 * export of people who asked but did not book, turned into rows the owner
 * checks before anything is added. Pure; the file is read and thrown away by
 * the service, never stored.
 *
 * The same rules as Garage Book's "Bring in your book" (lib/garage-book-
 * import.ts, whose header matching and date reading this reuses): never
 * guess. A phone that doesn't read as ten digits is left out and marked, a
 * date that doesn't read is left empty and marked.
 */
import { ENQUIRY_LIMITS } from './enquiries.js'
import {
  mapHeaders,
  parseVisitDate,
  type ColumnRule,
} from './garage-book-import.js'
import { normalisePhone } from './garage-import/normalise.js'

export const ENQUIRY_IMPORT_FIELDS = [
  'name',
  'phone',
  'car',
  'service',
  'note',
  'askedOn',
  'followUp',
] as const
export type EnquiryImportField = (typeof ENQUIRY_IMPORT_FIELDS)[number]

/**
 * Header words for each field, most particular first: "Follow-up date" is a
 * follow-up before it is a date, "Enquiry for" a service, "Contact name" a
 * name and not a phone.
 */
export const ENQUIRY_COLUMNS: ReadonlyArray<ColumnRule<EnquiryImportField>> = [
  {
    field: 'followUp',
    match: /(follow\s*-?\s*up|call\s*back|next\s*(call|date|contact)|remind)/i,
  },
  {
    field: 'phone',
    match: /(phone|mobile|mob\.?|cell|contact|whats\s*app|ph\.?\s*no)/i,
    not: /name/i,
  },
  {
    field: 'service',
    match:
      /(service|enquir(y|ed)\s*(for|about)|interest|requirement|package|work\s*type)/i,
    not: /date/i,
  },
  {
    field: 'note',
    match: /(remark|note|comment|detail|message|query|feedback)/i,
  },
  { field: 'askedOn', match: /(date|asked|received|created|when)/i },
  { field: 'car', match: /(car|vehicle|model|make)/i },
  { field: 'name', match: /(name|customer|client|party|lead|person)/i },
]

/** One enquiry as read, for the owner to check. */
export interface EnquiryImportRow {
  name: string | null
  phone: string | null
  car: string | null
  service: string | null
  note: string | null
  /** When they asked, as an IST date key. */
  askedOn: string | null
  /** When to follow up, as an IST date key. */
  followUp: string | null
  /** Fields to look at: 'phone', 'askedOn', 'followUp'. */
  unsure: string[]
  /** Why, in one short line ("Phone not clear: 98400 1123"). */
  problem: string | null
}

const tidy = (value: string | null | undefined, max: number): string | null => {
  const line = (value ?? '').replace(/\s+/g, ' ').trim()
  return line ? line.slice(0, max) : null
}

/** One row tidied and checked, every doubt listed in `unsure`. */
export function cleanEnquiryRow(
  raw: Partial<Record<EnquiryImportField, string | null>>,
  today: string
): EnquiryImportRow {
  const unsure: string[] = []
  const problems: string[] = []

  const phoneText = tidy(raw.phone, 40)
  let phone: string | null = null
  if (phoneText) {
    const read = normalisePhone(phoneText)
    if (read.phone) phone = read.phone
    else {
      unsure.push('phone')
      problems.push(`Phone not clear: ${phoneText}`)
    }
  }

  const askedText = tidy(raw.askedOn, 40)
  const askedOn = parseVisitDate(askedText, today)
  if (askedText && !askedOn) {
    unsure.push('askedOn')
    problems.push(`Date not clear: ${askedText}`)
  }

  const followText = tidy(raw.followUp, 40)
  const followUp = parseFollowUpDate(followText, today)
  if (followText && !followUp) {
    unsure.push('followUp')
    problems.push(`Follow-up date not clear: ${followText}`)
  }

  return {
    name: tidy(raw.name, ENQUIRY_LIMITS.nameMax),
    phone,
    car: tidy(raw.car, ENQUIRY_LIMITS.carMax),
    service: tidy(raw.service, ENQUIRY_LIMITS.serviceMax),
    note: tidy(raw.note, ENQUIRY_LIMITS.noteMax),
    askedOn: askedOn && askedOn <= today ? askedOn : null,
    followUp,
    unsure,
    problem: problems.length > 0 ? problems.join(' · ').slice(0, 160) : null,
  }
}

/**
 * A follow-up date as written: as parseVisitDate reads a visit, except that
 * a day and month with no year ("12 Dec") is the next one to come, not the
 * last one gone.
 */
export function parseFollowUpDate(
  text: string | null | undefined,
  today: string
): string | null {
  const value = (text ?? '').trim()
  if (!value) return null
  const read = parseVisitDate(value, today)
  if (!read) return null
  const noYear = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})\.?$/.test(
    value
  )
  if (noYear && read < today) {
    const next = `${Number(read.slice(0, 4)) + 1}${read.slice(4)}`
    // 29 Feb has no next year of its own: leave the date unread rather than guess.
    return Number.isNaN(new Date(`${next}T00:00:00Z`).getTime()) ? null : next
  }
  return read
}

export interface EnquiryTable {
  /** The header row as written. */
  headers: string[]
  /** What each column holds; null for one left out. */
  fields: Array<EnquiryImportField | null>
  rows: EnquiryImportRow[]
  /** Rows the sheet had past the limit (they are not read). */
  overLimit: boolean
}

/**
 * A sheet's rows (header first) as enquiries. The header row is the one of
 * the top ten that names the most columns, a name or phone among them, so a
 * title line above it is fine. `chosen` is the owner's own choice of
 * columns, from the column-match screen, when they changed what Detlio
 * matched. Null when no such row is
 * found (or the choice names neither a name nor a phone).
 */
export function enquiryRowsFromTable(
  table: string[][],
  today: string,
  chosen?: ReadonlyArray<EnquiryImportField | null>
): EnquiryTable | null {
  // The header row is the one of the top ten that names the most fields
  // (a title line such as "Leads Nov" may name one), with a name or phone
  // among them; the first such row on a tie. With the owner's own choice of
  // columns, the first row with anything in it will do.
  let headerIndex = -1
  let best = 0
  table.slice(0, 10).forEach((row, i) => {
    const fields = mapHeaders(row, ENQUIRY_COLUMNS)
    if (!fields.includes('name') && !fields.includes('phone')) return
    const named = new Set(fields.filter(Boolean)).size
    if (named > best) {
      best = named
      headerIndex = i
    }
  })
  if (headerIndex < 0 && chosen)
    headerIndex = table.findIndex((row) =>
      row.some((cell) => (cell ?? '').trim())
    )
  if (headerIndex < 0) return null
  const headers = table[headerIndex]!.map((cell) => (cell ?? '').trim())
  const fields = chosen
    ? headers.map((_, i) => chosen[i] ?? null)
    : mapHeaders(headers, ENQUIRY_COLUMNS)
  if (!fields.includes('name') && !fields.includes('phone')) return null
  const filled = table
    .slice(headerIndex + 1)
    .map((cells) => {
      const raw: Partial<Record<EnquiryImportField, string | null>> = {}
      fields.forEach((field, i) => {
        if (field && raw[field] === undefined) raw[field] = cells[i] ?? null
      })
      return raw
    })
    .filter((raw) => raw.name?.trim() || raw.phone?.trim())
  return {
    headers,
    fields,
    rows: filled
      .slice(0, ENQUIRY_LIMITS.importRowsMax)
      .map((raw) => cleanEnquiryRow(raw, today)),
    overLimit: filled.length > ENQUIRY_LIMITS.importRowsMax,
  }
}

/**
 * Which rows are already in: a phone on an open enquiry, or a phone seen
 * earlier in the same file. Rows with no phone are never duplicates.
 */
export function markDuplicates<T extends { phone: string | null }>(
  rows: readonly T[],
  openPhones: ReadonlySet<string>
): Array<T & { duplicate: 'enquiry' | 'file' | null }> {
  const seen = new Set<string>()
  return rows.map((row) => {
    if (!row.phone) return { ...row, duplicate: null }
    if (openPhones.has(row.phone))
      return { ...row, duplicate: 'enquiry' as const }
    if (seen.has(row.phone)) return { ...row, duplicate: 'file' as const }
    seen.add(row.phone)
    return { ...row, duplicate: null }
  })
}
