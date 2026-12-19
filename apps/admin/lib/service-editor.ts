/**
 * The services editor's row model, shared by the add and edit garage pages.
 *
 * Both pages used to carry their own copy of the row type, the duration
 * units and the payload mapping, and the copies had started to differ. This
 * is the one copy. What makes a row ready to save stays in service-rows.ts;
 * this file is how a row is built, shown and sent. Pure, so it is tested
 * here rather than in a page.
 */
import type {
  AdminVendorDetail,
  UpdateVendorServiceInput,
} from '@repo/core/api/admin'
import type { ServiceTemplateShape } from '@repo/core/service-templates'
import type { ServiceCategory, ServiceMedia } from '@repo/core/types'
import { CATEGORY_LABELS, NEW_CATEGORIES, PLAIN_CATEGORY_ORDER } from '@repo/core/categories'
import { categoryHintFor } from '@repo/core/category-hints'
import { CATEGORY_COMMISSION_PERCENT } from '@repo/core/commission-rates'
import {
  commissionRateValue,
  type PricingType,
  type ServiceRowFields,
} from './service-rows'

export type DurationUnit = 'min' | 'hour' | 'day'

/** A plain service's category: packages are not edited here. */
export type PlainCategory = Exclude<ServiceCategory, 'package'>

export interface ServiceRow extends ServiceRowFields {
  /**
   * Who this row is to React and to the page: the service id once it has
   * one, a made-up `new-…` before. Never sent.
   */
  key: string
  category: PlainCategory
  durationUnit: DurationUnit
  // Photos and the video are stored per service row, so they exist only once
  // the service itself does — a row never saved has nowhere to attach them.
  // Saved the moment they change (the ⋯'s "Photos and video"), never by the
  // page's Save changes.
  media: ServiceMedia[]
  /**
   * "Not this" on the "Looks like Repairs · Move" hint (0080): the hint is
   * hidden for good. Sent with Save changes, like any other edit.
   */
  categoryHintDismissed: boolean
}

const DURATION_FACTOR: Record<DurationUnit, number> = {
  min: 1,
  hour: 60,
  day: 1440,
}

export const DURATION_UNITS: Array<{ value: DurationUnit; label: string }> = [
  { value: 'min', label: 'Minutes' },
  { value: 'hour', label: 'Hours' },
  { value: 'day', label: 'Days' },
]

/** The lengths most services take, offered as one tap on the row's chip. */
export const DURATION_PRESETS = [30, 45, 60, 90, 120] as const

/** A value + unit as minutes to send; blank or zero is undefined (omitted). */
export function durationToMins(
  value: string,
  unit: DurationUnit
): number | undefined {
  const n = Number(value)
  return n > 0 ? Math.round(n * DURATION_FACTOR[unit]) : undefined
}

/**
 * Stored minutes in the largest clean unit (120 → 2 hours), for editing.
 * None set (null, 0064) is an empty box.
 */
export function minsToDuration(
  stored: number | null
): Pick<ServiceRow, 'durationValue' | 'durationUnit'> {
  const mins = stored ?? 0
  if (mins > 0 && mins % 1440 === 0)
    return { durationValue: String(mins / 1440), durationUnit: 'day' }
  if (mins > 0 && mins % 60 === 0)
    return { durationValue: String(mins / 60), durationUnit: 'hour' }
  return { durationValue: mins > 0 ? String(mins) : '', durationUnit: 'min' }
}

/**
 * The row's duration in minutes, or undefined when none is set: the slot
 * calendar then holds the default 60 minutes and the row says "Duration not
 * set" (0064).
 */
export const rowDurationMins = (
  row: Pick<ServiceRow, 'durationValue' | 'durationUnit'>
) => durationToMins(row.durationValue, row.durationUnit)

/**
 * A duration as the row's chip says it: minutes up to the presets ("90
 * min"), then hours ("3 h", "2 h 30 min"), and whole days ("1 day").
 */
export function durationLabel(mins: number): string {
  if (mins % 1440 === 0) return mins === 1440 ? '1 day' : `${mins / 1440} days`
  if (mins <= 120) return `${mins} min`
  const hours = Math.floor(mins / 60)
  const rest = mins % 60
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}

/**
 * What the pricing select calls each type. Labels only: the stored values
 * are unchanged, and these are the words the owner chose for the editor.
 */
export const PRICING_OPTIONS: Array<{ value: PricingType; label: string }> = [
  { value: 'per_vehicle', label: 'By car type' },
  { value: 'flat', label: 'Same for all cars' },
  { value: 'on_inspection', label: 'After inspection' },
]

/**
 * The editor's groups: one heading per category that has services, in the
 * order used everywhere (packages/core/src/categories.ts), each with
 * Detlio's commission on it. They were two commission groups ("Wash and
 * standard", "Detailing") until the mechanical and body work arrived (0080).
 */
export interface ServiceGroup {
  key: PlainCategory
  category: PlainCategory
  label: string
  /** Detlio's commission on the category, in percent. */
  commissionPercent: number
  rows: GroupedRow[]
}

export interface GroupedRow {
  row: ServiceRow
  /** 1-based position on screen, across every group: "Service 3". */
  number: number
}

/**
 * The rows under their category headings, in the order they are held within
 * each one. A category with no rows is left out.
 */
export function groupRows(rows: readonly ServiceRow[]): ServiceGroup[] {
  let number = 0
  return PLAIN_CATEGORY_ORDER.map((category) => ({
    key: category,
    category,
    label: CATEGORY_LABELS[category],
    commissionPercent: CATEGORY_COMMISSION_PERCENT[category],
    rows: rows
      .filter((row) => row.category === category)
      .map((row): GroupedRow => ({ row, number: ++number })),
  })).filter((group) => group.rows.length > 0)
}

/** "Car wash", "Repairs": the heading a category is listed under. */
export const serviceGroupLabel = (category: PlainCategory) => CATEGORY_LABELS[category]

/**
 * The template chips, one line per category in the order used everywhere
 * ("Each one arrives under its own heading"). A category with none left is
 * left out.
 */
export function templatesByCategory<T extends { category: PlainCategory }>(templates: readonly T[]) {
  return PLAIN_CATEGORY_ORDER.map((category) => ({
    category,
    label: CATEGORY_LABELS[category],
    templates: templates.filter((template) => template.category === category),
  })).filter((line) => line.templates.length > 0)
}

/**
 * Add service's picker (0080): the eight categories, each with Detlio's
 * commission, the new ones marked. A template skips it: it knows its own.
 */
export const CATEGORY_PICKER = PLAIN_CATEGORY_ORDER.map((category) => ({
  category,
  label: CATEGORY_LABELS[category],
  commissionPercent: CATEGORY_COMMISSION_PERCENT[category],
  isNew: NEW_CATEGORIES.includes(category),
}))

/**
 * "3 of these look like they belong in a new category": how many rows in
 * Others show a "Looks like" hint, and the hint each one shows.
 */
export function rowCategoryHint(row: Pick<ServiceRow, 'name' | 'category' | 'categoryHintDismissed'>) {
  return categoryHintFor({ name: row.name, category: row.category, hintDismissed: row.categoryHintDismissed })
}

export function othersHintNote(rows: readonly ServiceRow[]): string | null {
  const count = rows.filter((row) => rowCategoryHint(row)).length
  if (count === 0) return null
  return count === 1
    ? '1 of these looks like it belongs in a new category. Nothing moves until you tap Move; then Save changes as usual.'
    : `${count} of these look like they belong in a new category. Nothing moves until you tap Move; then Save changes as usual.`
}

let nextNewKey = 0
/** A key for a row that has no id yet. Unique for the page's lifetime. */
export const newRowKey = () => `new-${++nextNewKey}`

/**
 * A blank row, in the category Add service's picker chose. Priced by car
 * type, since most garages charge a hatchback less than an SUV and the three
 * boxes are then already on screen.
 */
export function emptyServiceRow(category: PlainCategory = 'car_wash'): ServiceRow {
  return {
    key: newRowKey(),
    media: [],
    name: '',
    description: '',
    category,
    pricingType: 'per_vehicle',
    price: '',
    priceHatchback: '',
    priceSedan: '',
    priceSuv: '',
    durationValue: '',
    durationUnit: 'min',
    commissionRate: '',
    approxPrice: '',
    approxPriceMax: '',
    categoryHintDismissed: false,
  }
}

/**
 * A row filled from a ready-made service. The prices stay empty — each garage
 * charges its own — so the row asks for them before the garage can be saved.
 */
export function serviceRowFromTemplate(template: ServiceTemplateShape): ServiceRow {
  return {
    ...emptyServiceRow(),
    name: template.name,
    description: template.description,
    category: template.category,
    pricingType: template.pricingType,
    ...minsToDuration(template.durationMins),
  }
}

// Decimal columns arrive as strings; drop the trailing ".00" for display.
const decToInput = (v: string | null): string =>
  v == null ? '' : String(Number(v))

/** A stored service as the editor holds it. */
export function toServiceRow(
  s: AdminVendorDetail['services'][number]
): ServiceRow {
  return {
    key: s.id,
    id: s.id,
    media: s.media ?? [],
    name: s.name,
    description: s.description ?? '',
    // Admin never loads packages (the API leaves them out), so a stored
    // service here is always a plain one.
    category: s.category as PlainCategory,
    pricingType: s.pricingType,
    price:
      s.pricingType === 'per_vehicle' ||
      // A free inspection's fee box starts empty, never "0" (0073).
      (s.pricingType === 'on_inspection' && !(Number(s.price) > 0))
        ? ''
        : decToInput(s.price),
    priceHatchback: decToInput(s.priceHatchback),
    priceSedan: decToInput(s.priceSedan),
    priceSuv: decToInput(s.priceSuv),
    ...minsToDuration(s.durationMins),
    commissionRate: decToInput(s.commissionRate ?? null),
    approxPrice:
      s.pricingType === 'on_inspection' && Number(s.approxPrice ?? 0) > 0
        ? decToInput(s.approxPrice ?? null)
        : '',
    // Its top as a range (0090): only with an approx price.
    approxPriceMax:
      s.pricingType === 'on_inspection' && Number(s.approxPrice ?? 0) > 0 && Number(s.approxPriceMax ?? 0) > 0
        ? decToInput(s.approxPriceMax ?? null)
        : '',
    categoryHintDismissed: Boolean(s.categoryHintDismissedAt),
  }
}

/**
 * The row as the API takes it. Only the prices its pricing type uses are
 * sent; a blank or zero price is left out, which the API refuses — the
 * editor holds the save before that can happen (servicesSaveBlock) — except
 * an inspection fee, which is optional (0073).
 */
export function toServicePayload(row: ServiceRow): UpdateVendorServiceInput {
  const pos = (v: string) => (Number(v) > 0 ? Number(v) : undefined)
  // Left out when empty: an API from before 0064 would refuse null, and the
  // new one stores no duration for a service sent without one.
  const durationMins = rowDurationMins(row)
  return {
    ...(row.id && { id: row.id }),
    name: row.name.trim(),
    ...(row.description.trim() && { description: row.description.trim() }),
    category: row.category,
    pricingType: row.pricingType,
    ...(durationMins != null && { durationMins }),
    // Always sent, so emptying the box clears it (an older API ignores it).
    commissionRate: commissionRateValue(row.commissionRate ?? ''),
    // "Not this" on the category hint (0080), saved with everything else.
    categoryHintDismissed: row.categoryHintDismissed,
    ...(row.pricingType === 'per_vehicle'
      ? {
          priceHatchback: pos(row.priceHatchback),
          priceSedan: pos(row.priceSedan),
          priceSuv: pos(row.priceSuv),
        }
      : row.pricingType === 'on_inspection'
        ? // The fee is optional (0073): left out is a free inspection. The
          // approx price is always sent, so emptying the box clears it.
          // So is its top (0090): only with an approx price, null clears it.
          {
            price: pos(row.price),
            approxPrice: pos(row.approxPrice ?? '') ?? null,
            approxPriceMax: pos(row.approxPrice ?? '') ? (pos(row.approxPriceMax ?? '') ?? null) : null,
          }
        : { price: pos(row.price) }),
  }
}

// ─── Hide, and Undo ──────────────────────────────────────────────────────────

/** The id of the saved row just before this one (null when it is first): where Undo puts it back. */
export function rowBefore(
  rows: ReadonlyArray<{ id?: string | null }>,
  id: string
): string | null {
  const at = rows.findIndex((row) => row.id === id)
  return at > 0 ? (rows[at - 1]?.id ?? null) : null
}

/**
 * The row back in the list: after `afterId` (an Undo, where it stood), or
 * first when that was the first row or the one before it has gone; at the
 * end when there is no place to go back to (Show again). Never twice: a row
 * already in the list (a second Undo, or Show again pressed too) leaves the
 * list as it is.
 */
export function restoreRow<T extends { id?: string | null }>(
  rows: T[],
  row: T,
  afterId?: string | null
): T[] {
  if (rows.some((r) => r.id === row.id)) return rows
  if (afterId === undefined) return [...rows, row]
  const after = afterId === null ? -1 : rows.findIndex((r) => r.id === afterId)
  const at = after + 1
  return [...rows.slice(0, at), row, ...rows.slice(at)]
}

/** Whether a saved service has edits in the draft that are not saved yet. */
export function rowHasUnsavedChanges(
  saved: ServiceRow[],
  draft: ServiceRow[],
  id: string
): boolean {
  const before = saved.find((row) => row.id === id)
  const now = draft.find((row) => row.id === id)
  if (!before || !now) return false
  return JSON.stringify(before) !== JSON.stringify(now)
}
