import { z } from 'zod'
import { BOOKING_TYPES } from '../../lib/booking-types.js'
import {
  ENQUIRY_LIMITS,
  ENQUIRY_STATUSES,
  ENQUIRY_TABS,
  LOST_REASONS,
  MANUAL_SOURCES,
  SOURCE_GROUPS,
} from '../../lib/enquiries.js'
import { ENQUIRY_IMPORT_FIELDS } from '../../lib/enquiries-import.js'

/**
 * Enquiries' requests (0088). Every body `.strict()`; the vendor is never in
 * one (resolveTenant's alone).
 */

const dateKey = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'A date as YYYY-MM-DD')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`)
    return (
      !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
    )
  }, 'A real date')
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'A month as YYYY-MM')
const clientId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,64}$/, 'clientId: 8–64 letters, digits, - or _')
/** Typed text: trimmed; an empty one clears the field. */
const text = (max: number) => z.string().trim().max(max)
/** An Indian mobile however it was typed; the service keeps ten digits. */
const phone = z.string().trim().max(20)
const when = z.string().datetime({ offset: true })
/** Who follows it up: a seat ("seat:<user id>") or a team member ("member:<id>"). */
export const ASSIGNEE_REF = /^(seat|member):[0-9a-fA-F-]{36}$/
const assignee = z.string().regex(ASSIGNEE_REF, 'A person from the list')

export const enquiryIdParamSchema = z.object({ id: z.string().uuid() })

export const listQuerySchema = z.object({
  tab: z.enum(ENQUIRY_TABS).default('new'),
  source: z.enum(SOURCE_GROUPS).optional(),
  q: z.string().trim().max(60).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(ENQUIRY_LIMITS.pageSize).optional(),
})

const fields = {
  name: text(ENQUIRY_LIMITS.nameMax),
  phone,
  car: text(ENQUIRY_LIMITS.carMax),
  service: text(ENQUIRY_LIMITS.serviceMax),
  wanted: text(ENQUIRY_LIMITS.wantedMax),
  note: text(ENQUIRY_LIMITS.noteMax),
}

/** `POST /`: one typed in by hand. `clientId` is made on the phone, so a resend is the same enquiry. */
export const createEnquirySchema = z
  .object({
    clientId,
    source: z.enum(MANUAL_SOURCES),
    name: fields.name.optional(),
    phone: fields.phone.optional(),
    car: fields.car.optional(),
    service: fields.service.optional(),
    wanted: fields.wanted.optional(),
    note: fields.note.optional(),
    followUpAt: when.nullable().optional(),
    assignee: assignee.nullable().optional(),
  })
  .strict()
  .refine((body) => Boolean(body.name?.trim() || body.phone?.trim()), {
    message: 'Add a name or a phone number',
    path: ['name'],
  })

export const updateEnquirySchema = z
  .object({
    status: z.enum(ENQUIRY_STATUSES).optional(),
    lostReason: z.enum(LOST_REASONS).optional(),
    name: fields.name.nullable().optional(),
    phone: fields.phone.nullable().optional(),
    car: fields.car.nullable().optional(),
    service: fields.service.nullable().optional(),
    wanted: fields.wanted.nullable().optional(),
    note: fields.note.nullable().optional(),
    /** Set (which sends its push again when due) or null to clear. */
    followUpAt: when.nullable().optional(),
    assignee: assignee.nullable().optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, {
    message: 'Nothing to change',
  })
  .refine(
    (patch) => patch.status === 'lost' || patch.lostReason === undefined,
    {
      message: 'A reason goes with Mark lost',
      path: ['lostReason'],
    }
  )
  .refine(
    (patch) => patch.status !== 'lost' || patch.lostReason !== undefined,
    {
      message: 'Pick why it was lost',
      path: ['lostReason'],
    }
  )

export const noteSchema = z
  .object({ body: z.string().trim().min(1).max(ENQUIRY_LIMITS.messageMax) })
  .strict()

const serviceIds = z.array(z.string().uuid()).max(10)

export const slotsQuerySchema = z.object({
  date: dateKey,
  /** Comma-separated price-list ids. */
  serviceIds: z
    .string()
    .max(400)
    .optional()
    .transform((value) =>
      value
        ? value
            .split(',')
            .map((id) => id.trim())
            .filter(Boolean)
        : []
    )
    .pipe(serviceIds),
  /** A custom job's length, when no service says. */
  durationMins: z.coerce
    .number()
    .int()
    .min(ENQUIRY_LIMITS.durationMin)
    .max(ENQUIRY_LIMITS.durationMax)
    .optional(),
})

/** `POST /:id/book`: "Book it", at the garage. */
export const bookSchema = z
  .object({
    clientId,
    serviceIds: serviceIds.default([]),
    custom: z
      .object({
        label: z.string().trim().min(1).max(ENQUIRY_LIMITS.serviceMax),
        pricePaise: z.number().int().min(0).max(10_000_000),
        durationMins: z
          .number()
          .int()
          .min(ENQUIRY_LIMITS.durationMin)
          .max(ENQUIRY_LIMITS.durationMax)
          .optional(),
      })
      .strict()
      .optional(),
    date: dateKey,
    slot: when,
    payment: z.literal('garage'),
    assignee: assignee.nullable().optional(),
  })
  .strict()
  .refine((body) => body.serviceIds.length > 0 || body.custom !== undefined, {
    message: 'Pick a service or type the job',
    path: ['serviceIds'],
  })

/** `POST /:id/pay-link`: the Detlio checkout for these services, on this day (and time). */
export const payLinkSchema = z
  .object({
    serviceIds: serviceIds.min(1),
    date: dateKey,
    slot: when.optional(),
    mode: z.enum(BOOKING_TYPES as unknown as [string, ...string[]]).optional(),
  })
  .strict()

export const importExtractSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    dataBase64: z.string().min(1).max(4_000_000),
    /** The owner's own choice of what each column holds, from the column-match step. */
    columns: z
      .array(z.enum(ENQUIRY_IMPORT_FIELDS).nullable())
      .max(60)
      .optional(),
  })
  .strict()

const importRow = z
  .object({
    name: text(ENQUIRY_LIMITS.nameMax).nullable(),
    phone: z
      .string()
      .regex(/^[1-9]\d{9}$/)
      .nullable(),
    car: text(ENQUIRY_LIMITS.carMax).nullable(),
    service: text(ENQUIRY_LIMITS.serviceMax).nullable(),
    note: text(ENQUIRY_LIMITS.noteMax).nullable(),
    askedOn: dateKey.nullable(),
    followUp: dateKey.nullable(),
  })
  .strict()

export const importCommitSchema = z
  .object({
    /** Made on the phone for this file, so a resend adds nothing twice. */
    batchId: z.string().regex(/^[A-Za-z0-9_-]{8,40}$/),
    rows: z.array(importRow).min(1).max(ENQUIRY_LIMITS.importRowsMax),
  })
  .strict()

export const statsQuerySchema = z.object({ month: month.optional() })

export type ListQuery = z.infer<typeof listQuerySchema>
export type CreateEnquiryInput = z.infer<typeof createEnquirySchema>
export type UpdateEnquiryInput = z.infer<typeof updateEnquirySchema>
export type SlotsQuery = z.infer<typeof slotsQuerySchema>
export type BookInput = z.infer<typeof bookSchema>
export type PayLinkInput = z.infer<typeof payLinkSchema>
export type ImportExtractInput = z.infer<typeof importExtractSchema>
export type ImportCommitInput = z.infer<typeof importCommitSchema>
