import { env, isAnyPushEnabled } from '../../lib/env.js'
import { AppError } from '../../lib/errors.js'
import {
  DEFAULT_INTERVAL_DAYS,
  DEFAULT_REMINDER_MESSAGE,
  GARAGE_BOOK_LIMITS,
  canMoveJob,
  customerRef,
  dayBounds,
  dueFor,
  fillReminder,
  formatIndianPlate,
  isDue,
  istMonth,
  messageRefusal,
  monthBounds,
  parseCustomerRef,
  percentChange,
  plateKey,
  previousMonth,
  pushAllowed,
  rupeesToPaise,
  spacedPhone,
  EXPENSE_CATEGORY_WORDS,
  nextMonth,
  type CustomerFilter,
  type DueState,
  type JobPayment,
  type JobStatus,
} from '../../lib/garage-book.js'
import { DEFAULT_JOB_MINS, jobCancelledLine, jobMovedLine } from '../../lib/enquiries.js'
import { addDays, istDateKey } from '../../lib/ist.js'
import { logger } from '../../lib/logger.js'
import { buildXlsx } from '../../lib/xlsx.js'
import { bookingsRepository, type GarageRefusal } from '../bookings/bookings.repository.js'
import { pushService } from '../push/push.service.js'
import { slotAlertsService } from '../slot-alerts/slot-alerts.service.js'
import { enquiriesRepository } from '../enquiries/enquiries.repository.js'
import { garageBookRepository as repo, type CarRow, type DetlioJobRow, type JobRow, type Tx } from './garage-book.repository.js'
import type {
  CarInput,
  CreateCustomerInput,
  CreateJobInput,
  CustomersQuery,
  LineInput,
  MarkPaidInput,
  ReminderMessageInput,
  StatsQuery,
  UpdateCustomerInput,
  UpdateJobInput,
} from './garage-book.validation.js'
import { expensesRepository } from './garage-book-expenses.repository.js'
import { expensesService } from './garage-book-expenses.service.js'
import { momentsService } from './garage-book-moments.service.js'
import { paymentDetailsService } from './garage-book-pay.service.js'
import { plansService } from './garage-book-plans.service.js'
import { stockRepository } from './garage-book-stock.repository.js'
import { stockService } from './garage-book-stock.service.js'
import { teamRepository } from './garage-book-team.repository.js'
import { teamService } from './garage-book-team.service.js'
import {
  carLabel,
  isOwner,
  money,
  normalisePhone,
  normalisePhoneSafe,
  notFound,
  whatsAppUrl,
  type Viewer,
} from './garage-book.viewer.js'

export { normalisePhone, whatsAppUrl, type Viewer }

/**
 * Garage Book (0072). Who may see what is decided here, once:
 *
 *   - `owner` (vendor_admin) sees money; staff (vendor_operator) never do.
 *     Every figure in paise, and every Detlio booking amount, is left out
 *     of a staff response (`money()`), and the money routes are owner-only
 *     in garage-book.routes.ts.
 *   - A Detlio customer never carries a phone number: their rows are built
 *     from the booking's user name and car only, and a reminder to one
 *     returns no number either.
 *
 * Stages 2 and 3 (0074) live beside it, one file per concern: team,
 * expenses, bills and payment details, the booking link, bringing in a book,
 * stock, and the moments.
 */

function cleanPlate(plate: string | null | undefined): string | null {
  const text = plate?.trim()
  return text ? formatIndianPlate(text) : null
}

/** A held job's time refused by the garage's room (0088): the words "Book it" and a move both show. */
export function slotRefusal(refusal: GarageRefusal): AppError {
  if (refusal === 'closed') return new AppError(400, 'You’re closed that day. Pick another day.', 'GARAGE_CLOSED_THAT_DAY')
  if (refusal === 'paused') {
    return new AppError(409, 'New bookings are paused. Resume them in Settings first.', 'GARAGE_PAUSED')
  }
  return new AppError(409, 'That time was just taken. Pick another.', 'ENQUIRY_SLOT_TAKEN')
}

function ownJobView(viewer: Viewer, job: JobRow) {
  return {
    source: 'own' as const,
    id: job.id,
    clientId: job.clientId,
    customerId: customerRef({ kind: 'own', id: job.garageCustomerId }),
    name: job.customerName,
    scheduledAt: job.scheduledAt.toISOString(),
    status: job.status,
    doneAt: job.doneAt?.toISOString() ?? null,
    car: job.carId ? { id: job.carId, plate: job.plate, make: job.make, model: job.model } : null,
    lines: job.lines.map((line) => ({
      serviceId: line.serviceId,
      label: line.label,
      qty: line.qty,
      pricePaise: money(viewer, line.pricePaise),
    })),
    payment: job.paymentMethod,
    remindInDays: job.remindInDays,
    visitNumber: job.visitNumber,
    totalPaise: money(viewer, job.totalPaise),
    // 0074: where it came from ("From your link" on Today).
    origin: job.origin,
    // 0088: booked from an enquiry, holding its Detlio slot for this long.
    enquiryId: job.enquiryId,
    holdsDetlioSlot: job.holdsDetlioSlot,
    durationMins: job.durationMins,
    // 0091: paid with this monthly plan's wash ("Plan"), or null.
    plan: job.plan,
  }
}

/** A Detlio booking in the book's list: today's booking fields, never the customer's phone. */
function detlioJobView(viewer: Viewer, booking: DetlioJobRow) {
  return {
    source: 'detlio' as const,
    id: booking.id,
    customerId: customerRef({ kind: 'detlio', id: booking.userId }),
    name: booking.userName,
    scheduledAt: booking.scheduledAt.toISOString(),
    status: booking.status,
    bookingType: booking.bookingType,
    durationMins: booking.durationMins,
    paymentMethod: booking.paymentMethod,
    completedAt: booking.completedAt?.toISOString() ?? null,
    car: { plate: booking.plate, make: booking.make, model: booking.model },
    lines: booking.items.map((label) => ({ label })),
    // What the job took: its payment plus a paid final bill (repository).
    amount: money(viewer, booking.amount),
    // An inspection with no fee (0073): its bill once sent, so the book
    // says "Price on inspection · bill not sent" rather than ₹0. Owner only.
    noFeeInspection: money(viewer, booking.noFeeInspection),
  }
}

async function settingsFor(vendorId: string) {
  const row = await repo.reminderSettings(vendorId)
  return {
    message: row?.message ?? DEFAULT_REMINDER_MESSAGE,
    defaultIntervalDays: row?.defaultIntervalDays ?? DEFAULT_INTERVAL_DAYS,
    custom: Boolean(row),
  }
}

/**
 * The garage's own price list turned into a walk-in's lines. A service not on
 * it is refused. Read in the caller's transaction: on the API's one
 * connection (PG_POOL_MAX unset) a read on `db` inside it never returns.
 */
async function resolveLines(tx: Tx, vendorId: string, lines: LineInput[]) {
  const ids = Array.from(new Set(lines.flatMap((line) => (line.serviceId ? [line.serviceId] : []))))
  const found = new Map((await repo.servicesById(vendorId, ids, tx)).map((service) => [service.id, service]))
  return lines.map((line) => {
    if (line.serviceId) {
      const service = found.get(line.serviceId)
      if (!service) throw new AppError(400, 'One of those services is not on your price list.', 'UNKNOWN_SERVICE')
      return {
        serviceId: service.id,
        label: line.label?.trim() || service.name.slice(0, GARAGE_BOOK_LIMITS.nameMax),
        pricePaise: line.pricePaise ?? rupeesToPaise(service.price),
        qty: line.qty ?? 1,
      }
    }
    return { serviceId: null, label: line.label!.trim(), pricePaise: line.pricePaise!, qty: line.qty ?? 1 }
  })
}

function total(lines: Array<{ pricePaise: number; qty: number }>) {
  return lines.reduce((sum, line) => sum + line.pricePaise * line.qty, 0)
}

function checkWhen(scheduledAt: Date, now: Date) {
  const earliest = now.getTime() - GARAGE_BOOK_LIMITS.pastDays * 86_400_000
  const latest = now.getTime() + GARAGE_BOOK_LIMITS.futureDays * 86_400_000
  if (scheduledAt.getTime() < earliest || scheduledAt.getTime() > latest) {
    throw new AppError(400, 'Pick a time within the last month or the next three months.', 'WHEN_OUT_OF_RANGE')
  }
}

/**
 * A Pay later job owes its total once it is done (and only then): the owed
 * row follows the job's status, payment and lines.
 */
async function syncOwed(tx: Tx, viewer: Viewer, job: { id: string; garageCustomerId: string; status: JobStatus; payment: JobPayment; totalPaise: number }) {
  const owes = job.payment === 'later' && job.status === 'done' && job.totalPaise > 0
  await repo.setOwed(
    tx,
    owes
      ? {
          vendorId: viewer.vendorId,
          garageCustomerId: job.garageCustomerId,
          jobId: job.id,
          amountPaise: job.totalPaise,
          createdBy: viewer.userId,
        }
      : null,
    job.id
  )
}

async function upsertCars(tx: Tx, vendorId: string, customerId: string, cars: CarInput[], existing: CarRow[]) {
  for (const car of cars) {
    const data = {
      plate: car.plate === undefined ? undefined : cleanPlate(car.plate),
      make: car.make === undefined ? undefined : car.make.trim() || null,
      model: car.model === undefined ? undefined : car.model.trim() || null,
      colour: car.colour === undefined ? undefined : car.colour.trim() || null,
      washIntervalDays: car.washIntervalDays,
    }
    const defined = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined))
    if (car.id) {
      if (!existing.some((row) => row.id === car.id)) throw new AppError(404, 'Car not found', 'NOT_FOUND')
      await repo.updateCar(tx, customerId, car.id, defined)
    } else if (data.plate || data.make || data.model) {
      await repo.insertCar(tx, {
        vendorId,
        garageCustomerId: customerId,
        plate: data.plate ?? null,
        make: data.make ?? null,
        model: data.model ?? null,
        colour: data.colour ?? null,
        washIntervalDays: data.washIntervalDays ?? null,
      })
    }
  }
}

/** A car's wash reading: days since its last visit here and how it stands. */
function reading(lastVisitAt: Date | null, intervalDays: number, remindedAt: Date | null, now: Date) {
  const due = dueFor({ lastVisitAt, intervalDays, remindedAt, now })
  return {
    lastVisitAt: lastVisitAt?.toISOString() ?? null,
    daysSinceWash: due.daysSince,
    intervalDays,
    dueOn: due.dueOn,
    dueState: due.state,
  }
}

type CustomerListItem = ReturnType<typeof ownListItem> | ReturnType<typeof detlioListItem>

function ownListItem(
  viewer: Viewer,
  row: Awaited<ReturnType<typeof repo.ownCustomers>>[number],
  now: Date
) {
  // The last visit's reminder decides: off means no reminder; on, the car's own interval wins.
  const interval = row.lastRemindIn === null ? null : (row.lastCarIntervalDays ?? row.lastRemindIn)
  const due = dueFor({ lastVisitAt: row.lastVisitAt, intervalDays: interval, remindedAt: row.remindedAt, now })
  return {
    id: customerRef({ kind: 'own', id: row.id }),
    source: 'own' as const,
    viaDetlio: false,
    name: row.name,
    phone: row.phone,
    cars: row.cars.map((car) => ({ id: car.id, plate: car.plate, make: car.make, model: car.model, colour: car.colour })),
    lastVisitAt: row.lastVisitAt?.toISOString() ?? null,
    visits: row.visits,
    remindedAt: row.remindedAt?.toISOString() ?? null,
    due: { state: due.state, dueOn: due.dueOn, daysSince: due.daysSince, intervalDays: interval },
    spentPaise: money(viewer, row.spentPaise),
    owesPaise: money(viewer, row.owesPaise),
  }
}

function detlioListItem(
  viewer: Viewer,
  row: Awaited<ReturnType<typeof repo.detlioCustomers>>[number],
  defaultInterval: number,
  now: Date
) {
  const interval = row.cars.find((car) => car.washIntervalDays)?.washIntervalDays ?? defaultInterval
  const due = dueFor({ lastVisitAt: row.lastVisitAt, intervalDays: interval, remindedAt: row.remindedAt, now })
  return {
    id: customerRef({ kind: 'detlio', id: row.userId }),
    source: 'detlio' as const,
    viaDetlio: true,
    name: row.name,
    // Never a Detlio customer's number (owner decision, 9 Nov 2026).
    phone: null,
    cars: row.cars.map((car) => ({ id: car.id, plate: car.plate, make: car.make, model: car.model, colour: null })),
    lastVisitAt: row.lastVisitAt?.toISOString() ?? null,
    visits: row.visits,
    remindedAt: row.remindedAt?.toISOString() ?? null,
    due: { state: due.state, dueOn: due.dueOn, daysSince: due.daysSince, intervalDays: interval },
    spentPaise: money(viewer, row.spentPaise),
    owesPaise: money(viewer, 0),
  }
}

/** Plate-shaped text (letters and digits) is looked for in plates too. */
function searchOf(q: string | undefined) {
  const text = q?.trim() || null
  if (!text) return { q: null, plate: null }
  const key = plateKey(text)
  const looksLikePlate = key.length >= 3 && /\d/.test(key)
  return { q: text, plate: looksLikePlate ? key : null }
}

export const garageBookService = {
  // ─── Today and jobs ────────────────────────────────────────────────────────

  async today(viewer: Viewer, date: string | undefined, now = new Date()) {
    const dateKey = date ?? istDateKey(now)
    const { start, end } = dayBounds(dateKey)
    const [jobs, bookings] = [
      await repo.jobsBetween(viewer.vendorId, start, end),
      await repo.detlioJobsBetween(viewer.vendorId, start, end),
    ]
    const live = jobs.filter((job) => job.status !== 'cancelled')
    // Who is on each job (0074), for the "Done by" chips.
    const workers = await teamService.workersFor(
      viewer.vendorId,
      live.map((job) => job.id),
      bookings.map((booking) => booking.id)
    )
    const own = live.map((job) => ({ ...ownJobView(viewer, job), workers: workers.get(`own:${job.id}`) ?? [] }))
    const detlio = bookings.map((booking) => ({
      ...detlioJobView(viewer, booking),
      workers: workers.get(`detlio:${booking.id}`) ?? [],
    }))
    const list = [...own, ...detlio].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    const finished = (row: (typeof list)[number]) =>
      row.source === 'own' ? row.status === 'done' : row.status === 'completed'

    let taken:
      | undefined
      | { ownPaise: number; detlioPaise: number; upiPaise: number; cashPaise: number; plansPaise: number; totalPaise: number }
    let closing: undefined | { jobsDone: number; owing: Array<{ customerId: string; name: string; amountPaise: number }> }
    if (isOwner(viewer)) {
      const t = await repo.takings(viewer.vendorId, start, end)
      taken = {
        ownPaise: t.ownPaise,
        detlioPaise: t.detlioPaise,
        upiPaise: t.upiPaise,
        cashPaise: t.cashPaise,
        // 0091: monthly plans sold today, already inside ownPaise.
        plansPaise: t.plansPaise,
        totalPaise: t.ownPaise + t.detlioPaise,
      }
      closing = {
        jobsDone: list.filter(finished).length,
        owing: jobs
          .filter((job) => job.status === 'done' && job.paymentMethod === 'later' && job.totalPaise > 0)
          .map((job) => ({
            customerId: customerRef({ kind: 'own', id: job.garageCustomerId }),
            name: job.customerName,
            amountPaise: job.totalPaise,
          })),
      }
    }

    return {
      date: dateKey,
      jobs: list,
      counts: { all: list.length, detlio: detlio.length, own: own.length },
      allDone: list.length > 0 && list.every(finished),
      lastStartsAt: list.at(-1)?.scheduledAt ?? null,
      taken,
      closing,
    }
  },

  /**
   * Adds a walk-in. The phone made `clientId`; the same one again (a phone
   * resending what it saved with no signal) returns the job already written,
   * with `created: false`, and writes nothing.
   */
  async createJob(viewer: Viewer, input: CreateJobInput, now = new Date()) {
    const scheduledAt = new Date(input.scheduledAt)
    checkWhen(scheduledAt, now)

    const result = await repo.transaction((tx) => this.writeJob(tx, viewer, input, now))
    return this.afterWrite(viewer, result)
  },

  /** What createJob answers once its transaction is in: the job as the book shows it. */
  async afterWrite(viewer: Viewer, result: { jobId: string; created: boolean }) {
    const job = await repo.job(viewer.vendorId, result.jobId)
    if (!job) notFound('Job')
    const finished = result.created && job.status === 'done' ? await this.afterDone(viewer, job) : {}
    return { job: { ...ownJobView(viewer, job), ...finished }, created: result.created }
  },

  /**
   * createJob's writes, in the caller's transaction. Enquiries' "Book it"
   * (0088) runs it inside its own, after the capacity check, with `held`:
   * the job then holds its Detlio slot for `durationMins` and names the
   * enquiry it came from.
   */
  async writeJob(
    tx: Tx,
    viewer: Viewer,
    input: CreateJobInput,
    now: Date,
    held?: { durationMins: number; enquiryId: string }
  ): Promise<{ jobId: string; created: boolean; garageCustomerId: string }> {
    const scheduledAt = new Date(input.scheduledAt)
    await repo.lockClientId(tx, viewer.vendorId, input.clientId)
    const existing = await repo.jobByClientId(viewer.vendorId, input.clientId, tx)
    if (existing) return { jobId: existing.id, created: false, garageCustomerId: existing.garageCustomerId }

    // Who it is for: one of the garage's own customers, or a new one.
    let customerId: string
    if ('id' in input.customer) {
      const ref = parseCustomerRef(input.customer.id) ?? parseCustomerRef(`own:${input.customer.id}`)
      // A walk-in is only ever for the garage's own customer: a Detlio
      // customer coming in off Detlio would go round the booking.
      if (!ref || ref.kind !== 'own') notFound()
      // Locked before it is read, so a delete (P-11) can't land between the
      // two and leave this job, or a Pay later debt, on a deleted customer.
      await repo.lockCustomer(tx, ref.id)
      const customer = await repo.ownCustomer(viewer.vendorId, ref.id, tx)
      if (!customer) notFound()
      customerId = customer.id
    } else {
      const typedPhone = normalisePhone(input.customer.phone)
      if (typedPhone) await repo.lockPhone(tx, viewer.vendorId, typedPhone)
      const found = typedPhone ? await repo.ownCustomerByPhone(tx, viewer.vendorId, typedPhone) : null
      if (found) await repo.lockCustomer(tx, found.id)
      // Deleted while it was locked for: then the number is free, and this is a new customer.
      const known = found && (await repo.ownCustomer(viewer.vendorId, found.id, tx))
      if (known) customerId = known.id
      else {
        const plate = cleanPlate(input.customer.plate)
        const label = input.customer.name?.trim() || plate || carLabel(input.customer) || 'Walk-in'
        const created = await repo.insertCustomer(tx, {
          vendorId: viewer.vendorId,
          name: label.slice(0, GARAGE_BOOK_LIMITS.nameMax),
          phone: typedPhone,
        })
        customerId = created.id
      }
    }

    // Which car: one of theirs, the one with this plate, or a new one.
    const cars = (await repo.cars([customerId], tx)).get(customerId) ?? []
    let carId: string | null = null
    if (input.carId) {
      if (!cars.some((car) => car.id === input.carId)) notFound('Car')
      carId = input.carId
    } else if (!('id' in input.customer) && (input.customer.plate || input.customer.make || input.customer.model)) {
      const plate = cleanPlate(input.customer.plate)
      const same = plate ? cars.find((car) => car.plate && plateKey(car.plate) === plateKey(plate)) : undefined
      carId =
        same?.id ??
        (
          await repo.insertCar(tx, {
            vendorId: viewer.vendorId,
            garageCustomerId: customerId,
            plate,
            make: input.customer.make?.trim() || null,
            model: input.customer.model?.trim() || null,
          })
        ).id
    } else if (cars.length === 1) {
      carId = cars[0]!.id
    }

    // Paid with a monthly plan's wash (0091): nothing is due on it.
    const onPlan = input.planSubscriptionId !== undefined
    const lines = (await resolveLines(tx, viewer.vendorId, input.lines)).map((line) => (onPlan ? { ...line, pricePaise: 0 } : line))
    const totalPaise = total(lines)
    const status: JobStatus = input.status
    const payment: JobPayment = onPlan ? 'plan' : input.payment
    const job = await repo.insertJob(
      tx,
      {
        vendorId: viewer.vendorId,
        clientId: input.clientId,
        garageCustomerId: customerId,
        carId,
        scheduledAt,
        status,
        paymentMethod: payment,
        totalPaise,
        remindInDays: input.remindInDays ?? null,
        createdBy: viewer.userId,
        doneAt: status === 'done' ? now : null,
        ...(held ? { holdsDetlioSlot: true, durationMins: held.durationMins, enquiryId: held.enquiryId } : {}),
      },
      lines
    )
    if (input.planSubscriptionId) {
      await plansService.redeemInTx(tx, viewer.vendorId, { id: job.id, garageCustomerId: customerId, scheduledAt }, input.planSubscriptionId)
    }
    await syncOwed(tx, viewer, { id: job.id, garageCustomerId: customerId, status, payment, totalPaise })
    return { jobId: job.id, created: true, garageCustomerId: customerId }
  },

  /**
   * A walk-in just became done (0074): its stock comes off (best effort,
   * never failing the job), and the owner hears if it came back after a
   * reminder (moment 5).
   */
  async afterDone(viewer: Viewer, job: JobRow): Promise<{ reminderPaidBack?: { amountPaise: number } }> {
    await stockService.afterWalkInDone(viewer.vendorId, job, viewer.userId)
    if (!isOwner(viewer)) return {}
    try {
      const paidBack = await momentsService.reminderPaidBack(viewer.vendorId, job.id)
      return paidBack ? { reminderPaidBack: paidBack } : {}
    } catch (err) {
      logger.warn({ err, vendorId: viewer.vendorId }, 'garage_book:reminder_paid_back_failed')
      return {}
    }
  },

  async updateJob(viewer: Viewer, jobId: string, patch: UpdateJobInput, now = new Date()) {
    // A job booked from an enquiry holds its Detlio slot (0088): what it held
    // before this edit, freed afterwards if it no longer holds it.
    let freed: { scheduledAt: Date; durationMins: number } | null = null
    const becameDone = await repo.transaction(async (tx) => {
      // Locked before it is read, so two edits at once can't write back a stale status.
      await repo.lockJob(tx, jobId)
      const job = await repo.job(viewer.vendorId, jobId, tx)
      if (!job) notFound('Job')
      // A finished or cancelled job's money is settled: its payment and lines stay as they were
      // (a paid-back record may already stand against a Pay later job).
      const settled = job.status === 'done' || job.status === 'cancelled'
      if (settled && ((patch.payment && patch.payment !== job.paymentMethod) || patch.lines)) {
        throw new AppError(400, 'This job is finished, so its services and payment can’t change.', 'JOB_SETTLED')
      }
      // A plan wash (0091) is paid by the plan: cancel the job to give the wash back.
      if (job.paymentMethod === 'plan' && (patch.payment || patch.lines)) {
        throw new AppError(400, 'This job is paid with a plan. Cancel it to give the wash back.', 'JOB_ON_PLAN')
      }

      const status = patch.status ?? job.status
      if (!canMoveJob(job.status, status)) {
        throw new AppError(400, `A ${job.status.replace('_', ' ')} job can't be marked ${status.replace('_', ' ')}.`, 'INVALID_JOB_STATUS')
      }
      const lines = patch.lines ? await resolveLines(tx, viewer.vendorId, patch.lines) : job.lines
      const totalPaise = total(lines)
      const payment = patch.payment ?? job.paymentMethod
      let scheduledAt: Date | undefined
      if (patch.scheduledAt) {
        scheduledAt = new Date(patch.scheduledAt)
        checkWhen(scheduledAt, now)
      }
      const holding = job.holdsDetlioSlot && (job.status === 'booked' || job.status === 'in_progress')
      const stillHolding = job.holdsDetlioSlot && (status === 'booked' || status === 'in_progress')
      const moved = scheduledAt !== undefined && scheduledAt.getTime() !== job.scheduledAt.getTime()
      if (stillHolding && moved) {
        // Its new time must have room for it, as a Detlio booking's would.
        const refusal = await bookingsRepository.checkGarageCanTake(tx, {
          vendorId: viewer.vendorId,
          scheduledAt: scheduledAt!,
          durationMins: job.durationMins ?? DEFAULT_JOB_MINS,
          excludeGarageJobId: job.id,
          // The garage's own job: a pause or a holiday doesn't stop the move.
          ownJob: true,
        })
        if (refusal) throw slotRefusal(refusal)
      }
      // After the day's room (lock order: job → vendor-day → customer, as "Book it" takes them).
      await repo.lockCustomer(tx, job.garageCustomerId)
      // A plan job moved (0091): still inside its plan's month, or refused
      // (the sale's row is locked after the job and customer locks).
      if (job.plan && moved && status !== 'cancelled') {
        await plansService.moveInTx(tx, viewer.vendorId, job.plan.subscriptionId, scheduledAt!)
      }
      if (holding && (!stillHolding || moved)) {
        freed = { scheduledAt: job.scheduledAt, durationMins: job.durationMins ?? DEFAULT_JOB_MINS }
      }
      if (job.enquiryId && status === 'cancelled' && job.status !== 'cancelled') {
        await repo.enquiryJobCancelled(tx, viewer.vendorId, job.enquiryId, job.id, jobCancelledLine(job.scheduledAt))
      } else if (job.enquiryId && moved && status !== 'cancelled') {
        await repo.enquiryNote(tx, viewer.vendorId, job.enquiryId, jobMovedLine(scheduledAt!))
      }
      if (patch.lines) await repo.replaceLines(tx, job.id, lines)
      // Cancelled: its plan wash (0091) goes back to the plan.
      if (job.plan && status === 'cancelled' && job.status !== 'cancelled') await plansService.releaseInTx(tx, job.id)
      await repo.updateJob(tx, viewer.vendorId, job.id, {
        status,
        paymentMethod: payment,
        totalPaise,
        ...(scheduledAt ? { scheduledAt } : {}),
        doneAt: status === 'done' ? (job.doneAt ?? now) : null,
      })
      await syncOwed(tx, viewer, { id: job.id, garageCustomerId: job.garageCustomerId, status, payment, totalPaise })
      return job.status !== 'done' && status === 'done'
    })
    // After the commit, so the re-check sees the time free (never fails the edit).
    if (freed) {
      const was = freed as { scheduledAt: Date; durationMins: number }
      slotAlertsService.capacityFreed({ vendorId: viewer.vendorId, ...was }, 'garage_job_freed')
    }
    const job = await repo.job(viewer.vendorId, jobId)
    if (!job) notFound('Job')
    const finished = becameDone ? await this.afterDone(viewer, job) : {}
    return { ...ownJobView(viewer, job), ...finished }
  },

  /**
   * Uses one wash of a customer's monthly plan on a job still open (0091):
   * the job is then paid by 'plan', its lines priced 0. The same plan again
   * is a no-op; another plan, or a finished job, is refused.
   */
  async redeemOnJob(viewer: Viewer, jobId: string, subscriptionId: string) {
    await repo.transaction(async (tx) => {
      await repo.lockJob(tx, jobId)
      const job = await repo.job(viewer.vendorId, jobId, tx)
      if (!job) notFound('Job')
      if (job.plan) {
        if (job.plan.subscriptionId === subscriptionId) return
        throw new AppError(409, 'This job is already paid with a plan.', 'JOB_ON_PLAN')
      }
      if (job.status === 'done' || job.status === 'cancelled') {
        throw new AppError(400, 'This job is finished, so its services and payment can’t change.', 'JOB_SETTLED')
      }
      await plansService.redeemInTx(tx, viewer.vendorId, job, subscriptionId)
      await repo.replaceLines(
        tx,
        job.id,
        job.lines.map((line) => ({ ...line, pricePaise: 0 }))
      )
      await repo.updateJob(tx, viewer.vendorId, job.id, { status: job.status, paymentMethod: 'plan', totalPaise: 0, doneAt: job.doneAt })
      await syncOwed(tx, viewer, { id: job.id, garageCustomerId: job.garageCustomerId, status: job.status, payment: 'plan', totalPaise: 0 })
    })
    const job = await repo.job(viewer.vendorId, jobId)
    if (!job) notFound('Job')
    return ownJobView(viewer, job)
  },

  /** The price list a walk-in picks from. Prices are the garage's public ones, so every seat sees them. */
  async services(viewer: Viewer) {
    const rows = await repo.priceList(viewer.vendorId)
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      pricePaise: rupeesToPaise(row.price),
      durationMins: row.durationMins,
      isAddon: row.isAddon,
    }))
  },

  // ─── Customers ─────────────────────────────────────────────────────────────

  async customers(viewer: Viewer, query: CustomersQuery, now = new Date()) {
    const search = searchOf(query.q)
    const settings = await settingsFor(viewer.vendorId)
    const [own, detlio] = [
      await repo.ownCustomers(viewer.vendorId, search),
      await repo.detlioCustomers(viewer.vendorId, search),
    ]
    const ownItems = own.map((row) => ownListItem(viewer, row, now))
    const detlioItems = detlio.map((row) => detlioListItem(viewer, row, settings.defaultIntervalDays, now))
    const all: CustomerListItem[] = [...ownItems, ...detlioItems].sort((a, b) =>
      (b.lastVisitAt ?? '').localeCompare(a.lastVisitAt ?? '')
    )
    const pick = (filter: CustomerFilter) =>
      filter === 'own' ? ownItems : filter === 'detlio' ? detlioItems : all
    let list: CustomerListItem[] = pick(query.filter)
    if (query.due === '1') list = list.filter((row) => isDue(row.due.state))
    return {
      customers: list.slice(0, GARAGE_BOOK_LIMITS.listMax),
      counts: { all: all.length, detlio: detlioItems.length, own: ownItems.length },
      dueCount: all.filter((row) => isDue(row.due.state)).length,
    }
  },

  async customer(viewer: Viewer, refText: string, now = new Date()) {
    const ref = parseCustomerRef(refText)
    if (!ref) notFound()
    const settings = await settingsFor(viewer.vendorId)

    if (ref.kind === 'own') {
      const base = await repo.ownCustomer(viewer.vendorId, ref.id)
      if (!base) notFound()
      const remindedAt = await repo.lastWhatsAppTo(viewer.vendorId, base.id)
      const cars = (await repo.cars([base.id])).get(base.id) ?? []
      const jobs = (await repo.jobsForCustomer(viewer.vendorId, base.id)).filter((job) => job.status !== 'cancelled')
      const done = jobs.filter((job) => job.status === 'done')
      const balance = await repo.balance(viewer.vendorId, base.id)
      // 0091: their monthly plans still running, with washes used and left.
      const plans = await plansService.forCustomer(viewer, base.id, now)
      return {
        id: customerRef(ref),
        source: 'own' as const,
        viaDetlio: false,
        name: base.name,
        phone: base.phone,
        note: base.note,
        since: base.createdAt.toISOString(),
        cars: cars.map((car) => {
          const last = done.filter((job) => job.carId === car.id).sort((a, b) => b.doneAt!.getTime() - a.doneAt!.getTime())[0]
          const interval = car.washIntervalDays ?? last?.remindInDays ?? settings.defaultIntervalDays
          return {
            id: car.id,
            plate: car.plate,
            make: car.make,
            model: car.model,
            colour: car.colour,
            washIntervalDays: car.washIntervalDays,
            wash: reading(last?.doneAt ?? null, interval, remindedAt, now),
          }
        }),
        visits: done.length,
        spentPaise: money(viewer, done.reduce((sum, job) => sum + job.totalPaise, 0)),
        owesPaise: money(viewer, Math.max(0, balance)),
        plans,
        history: jobs
          .slice()
          .reverse()
          .map((job) => ({
            source: 'own' as const,
            id: job.id,
            at: (job.doneAt ?? job.scheduledAt).toISOString(),
            status: job.status,
            lines: job.lines.map((line) => line.label),
            payment: job.paymentMethod,
            amountPaise: money(viewer, job.totalPaise),
          })),
      }
    }

    // A Detlio customer: someone who has booked this garage on Detlio.
    const [row] = await repo.detlioCustomers(viewer.vendorId, { q: null, plate: null }, ref.id)
    if (!row) notFound()
    const bookings = await repo.detlioJobsForUser(viewer.vendorId, ref.id)
    const completed = bookings.filter((booking) => booking.status === 'completed')
    const note = await repo.detlioNote(viewer.vendorId, ref.id)
    return {
      id: customerRef(ref),
      source: 'detlio' as const,
      viaDetlio: true,
      name: row.name,
      phone: null,
      note,
      since: row.firstAt.toISOString(),
      cars: row.cars.map((car) => {
        const last = completed
          .filter((booking) => booking.plate === car.plate && booking.make === car.make && booking.model === car.model)
          .map((booking) => booking.completedAt ?? booking.scheduledAt)
          .sort((a, b) => b.getTime() - a.getTime())[0]
        const interval = car.washIntervalDays ?? settings.defaultIntervalDays
        return {
          id: car.id,
          plate: car.plate,
          make: car.make,
          model: car.model,
          colour: null,
          washIntervalDays: car.washIntervalDays,
          wash: reading(last ?? null, interval, row.remindedAt, now),
        }
      }),
      visits: completed.length,
      spentPaise: money(viewer, row.spentPaise),
      owesPaise: money(viewer, 0),
      // Plans are never sold to a Detlio customer (0091).
      plans: [],
      history: bookings
        .slice()
        .reverse()
        .map((booking) => ({
          source: 'detlio' as const,
          id: booking.id,
          at: (booking.completedAt ?? booking.scheduledAt).toISOString(),
          status: booking.status,
          lines: booking.items,
          payment: booking.paymentMethod,
          amountPaise: money(viewer, rupeesToPaise(booking.amount)),
          noFeeInspection: money(viewer, booking.noFeeInspection),
        })),
    }
  },

  async createCustomer(viewer: Viewer, input: CreateCustomerInput) {
    const phone = normalisePhone(input.phone)
    const id = await repo.transaction(async (tx) => {
      if (phone) {
        await repo.lockPhone(tx, viewer.vendorId, phone)
        const known = await repo.ownCustomerByPhone(tx, viewer.vendorId, phone)
        if (known) {
          throw new AppError(409, 'You already have a customer with that number.', 'CUSTOMER_PHONE_TAKEN')
        }
      }
      const created = await repo.insertCustomer(tx, {
        vendorId: viewer.vendorId,
        name: input.name.trim(),
        phone,
        note: input.note?.trim() || null,
      })
      await upsertCars(tx, viewer.vendorId, created.id, input.cars ?? [], [])
      return created.id
    })
    return this.customer(viewer, customerRef({ kind: 'own', id }))
  },

  async updateCustomer(viewer: Viewer, refText: string, input: UpdateCustomerInput) {
    const ref = parseCustomerRef(refText)
    if (!ref) notFound()
    if (ref.kind === 'detlio') {
      // A Detlio customer belongs to Detlio: the garage may keep a note, and nothing else.
      if (input.name !== undefined || input.phone !== undefined || input.cars !== undefined) {
        throw new AppError(400, 'Only a note can be kept on a Detlio customer.', 'DETLIO_NOTE_ONLY')
      }
      if (!(await repo.detlioCustomerExists(viewer.vendorId, ref.id))) notFound()
      await repo.setDetlioNote(viewer.vendorId, ref.id, input.note?.trim() || null)
      return this.customer(viewer, refText)
    }
    await repo.transaction(async (tx) => {
      const customer = await repo.ownCustomer(viewer.vendorId, ref.id, tx)
      if (!customer) notFound()
      const phone = input.phone === undefined ? undefined : normalisePhone(input.phone)
      if (phone && phone !== customer.phone) {
        await repo.lockPhone(tx, viewer.vendorId, phone)
        const known = await repo.ownCustomerByPhone(tx, viewer.vendorId, phone)
        if (known && known.id !== customer.id) {
          throw new AppError(409, 'You already have a customer with that number.', 'CUSTOMER_PHONE_TAKEN')
        }
      }
      await repo.updateCustomer(tx, viewer.vendorId, customer.id, {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(phone !== undefined ? { phone } : {}),
        ...(input.note !== undefined ? { note: input.note?.trim() || null } : {}),
      })
      if (input.cars) {
        const cars = (await repo.cars([customer.id], tx)).get(customer.id) ?? []
        await upsertCars(tx, viewer.vendorId, customer.id, input.cars, cars)
      }
    })
    return this.customer(viewer, refText)
  },

  /**
   * P-11: the garage deletes one of its own customers. Soft (deleted_at): they
   * leave the list, search and reminders, and their number can be added
   * again, but their old jobs, bills and reminders keep their name. A Detlio
   * customer is Detlio's and can't be deleted here. Refused while they owe
   * money, have a job booked or in progress, or have a monthly plan running,
   * so none of it is lost from view. Refusal codes: DELETE_CUSTOMER_REFUSALS
   * (lib/garage-book.ts).
   */
  async deleteCustomer(viewer: Viewer, refText: string, now = new Date()) {
    const ref = parseCustomerRef(refText) ?? parseCustomerRef(`own:${refText}`)
    if (!ref) notFound()
    if (ref.kind === 'detlio') {
      throw new AppError(
        400,
        'This customer came from Detlio bookings, so they stay in your book. You can only delete your own customers.',
        'DETLIO_CUSTOMER'
      )
    }
    await repo.transaction(async (tx) => {
      const customer = await repo.ownCustomer(viewer.vendorId, ref.id, tx)
      if (!customer) notFound()
      await repo.lockCustomer(tx, customer.id)
      if ((await repo.balance(viewer.vendorId, customer.id, tx)) > 0) {
        throw new AppError(409, 'They still owe you money. Mark it paid first, then delete them.', 'CUSTOMER_OWES')
      }
      // An open job could still become a Pay later debt on a deleted customer.
      if (await repo.hasOpenJobs(tx, viewer.vendorId, customer.id)) {
        throw new AppError(
          409,
          'They have a job booked or in progress. Finish or cancel it first, then delete them.',
          'CUSTOMER_HAS_OPEN_JOBS'
        )
      }
      if (await plansService.hasLive(tx, viewer.vendorId, customer.id, now)) {
        throw new AppError(409, 'They have a monthly plan running. Delete them once it ends.', 'CUSTOMER_HAS_PLAN')
      }
      if (!(await repo.softDeleteCustomer(tx, viewer.vendorId, customer.id, now))) notFound()
    })
    return { deleted: true as const, id: customerRef(ref) }
  },

  // ─── Reminders ─────────────────────────────────────────────────────────────

  async reminders(viewer: Viewer, now = new Date()) {
    const settings = await settingsFor(viewer.vendorId)
    const { customers } = await this.customers(viewer, { filter: 'all' }, now)
    const today = istDateKey(now)
    const weekEnd = addDays(today, 7)
    const sentToday = (remindedAt: string | null) => Boolean(remindedAt && istDateKey(new Date(remindedAt)) === today)
    const entry = (row: CustomerListItem) => ({
      customerId: row.id,
      source: row.source,
      name: row.name,
      car: row.cars[0] ? { plate: row.cars[0].plate, make: row.cars[0].make, model: row.cars[0].model } : null,
      lastVisitAt: row.lastVisitAt,
      daysSince: row.due.daysSince,
      intervalDays: row.due.intervalDays,
      dueOn: row.due.dueOn,
      dueState: row.due.state as DueState,
      channel: row.source === 'own' ? ('whatsapp' as const) : ('detlio_push' as const),
      // An own customer with no mobile has nowhere for a WhatsApp to go.
      canSend: row.source === 'detlio' || Boolean(row.phone && /^[6-9]\d{9}$/.test(row.phone)),
      sentAt: sentToday(row.remindedAt) ? row.remindedAt : null,
    })
    const due = customers.filter((row) => isDue(row.due.state) || sentToday(row.remindedAt)).map(entry)
    // This week: who comes due in the next seven days and hasn't been reminded since their visit.
    const week = customers
      .filter((row) => row.due.dueOn !== null && row.due.dueOn > today && row.due.dueOn <= weekEnd)
      .filter((row) => !(row.remindedAt && row.lastVisitAt && row.remindedAt >= row.lastVisitAt))
      .map(entry)
    // Moment 5: what visits after a reminder came to this month (the money for the owner only).
    const earnings = await momentsService.reminderEarnings(viewer.vendorId, now)
    return {
      message: settings.message,
      defaultIntervalDays: settings.defaultIntervalDays,
      due,
      week,
      earnedThisMonthPaise: money(viewer, earnings.earnedThisMonthPaise),
      cameBack: earnings.cameBack,
    }
  },

  async saveMessage(viewer: Viewer, input: ReminderMessageInput) {
    const refusal = messageRefusal(input.message)
    if (refusal) throw new AppError(400, refusal, 'INVALID_MESSAGE')
    await repo.saveReminderSettings(viewer.vendorId, {
      message: input.message.trim(),
      defaultIntervalDays: input.defaultIntervalDays,
    })
    return settingsFor(viewer.vendorId)
  },

  /**
   * Sends one reminder. An own customer: the wa.me link with the message
   * filled in, and the send logged (the garage presses Send in its own
   * WhatsApp). A Detlio customer: a Detlio app notification, at most one per
   * customer per garage every 7 days, and never a phone number back.
   */
  async sendReminder(viewer: Viewer, refText: string, now = new Date()) {
    const ref = parseCustomerRef(refText)
    if (!ref) notFound()
    const vendor = await repo.vendor(viewer.vendorId)
    if (!vendor) notFound('Garage')

    if (ref.kind === 'own') {
      const customer = await repo.ownCustomer(viewer.vendorId, ref.id)
      if (!customer) notFound()
      if (!customer.phone) throw new AppError(400, 'Add their phone number first.', 'NO_PHONE')
      const settings = await settingsFor(viewer.vendorId)
      const cars = (await repo.cars([customer.id])).get(customer.id) ?? []
      const garagePhone = normalisePhoneSafe(vendor.whatsapp) ?? normalisePhoneSafe(vendor.phone)
      const text = fillReminder(settings.message, {
        name: customer.name,
        car: carLabel(cars[0]),
        garage: vendor.businessName,
        phone: garagePhone ? spacedPhone(garagePhone) : null,
      })
      const url = whatsAppUrl(customer.phone, text)
      if (!url) throw new AppError(400, 'That number is a landline, so it has no WhatsApp.', 'NOT_A_MOBILE')
      const sent = await repo.logSend(
        { vendorId: viewer.vendorId, garageCustomerId: customer.id, channel: 'whatsapp', sentBy: viewer.userId }
      )
      return { channel: 'whatsapp' as const, url, message: text, sentAt: sent.sentAt.toISOString() }
    }

    if (!(await repo.detlioCustomerExists(viewer.vendorId, ref.id))) notFound()
    if (!isAnyPushEnabled()) {
      throw new AppError(409, 'Detlio app notifications are off right now. Try again later.', 'PUSH_OFF')
    }
    const sent = await repo.transaction(async (tx) => {
      await repo.lockPush(tx, viewer.vendorId, ref.id)
      const last = await repo.lastPushTo(tx, viewer.vendorId, ref.id)
      const allowed = pushAllowed(last, now)
      if (!allowed.ok) {
        throw new AppError(429, 'You reminded them in the last 7 days. Detlio sends one a week at most.', 'REMINDER_TOO_SOON', {
          retryAfterSeconds: Math.max(1, Math.ceil((allowed.nextAt!.getTime() - now.getTime()) / 1000)),
        })
      }
      return repo.logSend({ vendorId: viewer.vendorId, userId: ref.id, channel: 'detlio_push', sentBy: viewer.userId }, tx)
    })
    // After the record is written, so a retry can't send twice. The words
    // are fixed ones, never the garage's typed message: a notification shows
    // on a lock screen (lib/push.ts PushMessage).
    pushService.notifyCustomer(ref.id, {
      title: vendor.businessName.slice(0, 60),
      body: 'Your car may be due for a wash. Book your next one in the Detlio app.',
      url: `/garage/${vendor.id}`,
      tag: `garage-reminder:${vendor.id}`,
      category: 'reminder',
      ttlSeconds: 24 * 60 * 60,
      urgency: 'normal',
    })
    return { channel: 'detlio_push' as const, sentAt: sent.sentAt.toISOString() }
  },

  // ─── Money owed (owner) ────────────────────────────────────────────────────

  async owed(viewer: Viewer) {
    const [rows, recent, pay] = [
      await repo.owed(viewer.vendorId),
      await repo.recentPaid(viewer.vendorId),
      await paymentDetailsService.shownOn(viewer.vendorId, 'reminders'),
    ]
    return {
      // 0074: "Pay on GPay/PhonePe 98400 00000" for the Ask on WhatsApp message, when the garage shows it there.
      payLine: pay?.line ?? null,
      totalPaise: rows.reduce((sum, row) => sum + row.balancePaise, 0),
      oldestAt: rows.reduce<Date | null>((oldest, row) => (row.oldestAt && (!oldest || row.oldestAt < oldest) ? row.oldestAt : oldest), null)?.toISOString() ?? null,
      customers: rows.map((row) => ({
        customerId: customerRef({ kind: 'own', id: row.customerId }),
        name: row.name,
        phone: row.phone,
        balancePaise: row.balancePaise,
        jobs: row.jobs,
        lastLabel: row.lastLabel,
        oldestAt: row.oldestAt?.toISOString() ?? null,
      })),
      recent: recent.map((row) => ({ name: row.name, amountPaise: row.amountPaise, method: row.method, at: row.at.toISOString() })),
    }
  },

  async markPaid(viewer: Viewer, refText: string, input: MarkPaidInput) {
    const ref = parseCustomerRef(refText)
    if (!ref || ref.kind !== 'own') notFound()
    await repo.transaction(async (tx) => {
      // A deleted customer's old debt stays in Money owed (owed() lists it), so it can still be settled.
      const customer = await repo.ownCustomer(viewer.vendorId, ref.id, tx, { withDeleted: true })
      if (!customer) notFound()
      await repo.lockCustomer(tx, customer.id)
      const balance = await repo.balance(viewer.vendorId, customer.id, tx)
      if (input.amountPaise > balance) {
        throw new AppError(400, 'That is more than they owe.', 'MORE_THAN_OWED')
      }
      await repo.insertPaid(tx, {
        vendorId: viewer.vendorId,
        garageCustomerId: customer.id,
        amountPaise: input.amountPaise,
        method: input.method,
        createdBy: viewer.userId,
      })
    })
    return this.owed(viewer)
  },

  // ─── Stats (owner) ─────────────────────────────────────────────────────────

  async stats(viewer: Viewer, query: StatsQuery, now = new Date(), options: { readOnly?: boolean } = {}) {
    const month = query.month ?? istMonth(now)
    const bounds = monthBounds(month)
    if (!bounds) throw new AppError(400, 'A month as YYYY-MM', 'INVALID_MONTH')
    const prev = monthBounds(previousMonth(month))!
    // "On October, same days": as far into last month as this month has gone.
    const sofar = Math.min(now.getTime(), bounds.end.getTime()) - bounds.start.getTime()
    const prevEnd = new Date(Math.min(prev.start.getTime() + Math.max(0, sofar), prev.end.getTime()))

    const [current, before, visitors, lastVisitors, owed, spent] = [
      await repo.takings(viewer.vendorId, bounds.start, bounds.end),
      await repo.takings(viewer.vendorId, prev.start, prevEnd),
      await repo.visitors(viewer.vendorId, bounds.start, bounds.end),
      await repo.visitors(viewer.vendorId, prev.start, prev.end),
      await repo.owed(viewer.vendorId),
      await expensesService.spentIn(viewer.vendorId, month, now, { copy: !options.readOnly }),
    ]
    const filter = query.filter
    const sum = (t: typeof current) =>
      filter === 'own' ? t.ownPaise : filter === 'detlio' ? t.detlioPaise : t.ownPaise + t.detlioPaise
    const keep = (row: { source: 'own' | 'detlio' }) => filter === 'all' || row.source === filter
    const thisRefs = new Set(visitors.filter(keep).map((row) => row.ref))
    const lastRefs = lastVisitors.filter(keep).map((row) => row.ref)
    const cameBack = lastRefs.length > 0 ? Math.round((lastRefs.filter((ref) => thisRefs.has(ref)).length / lastRefs.length) * 100) : null
    const fresh = visitors.filter(keep).filter((row) => row.firstEver && row.firstEver >= bounds.start && row.firstEver < bounds.end)

    // Busiest days: the four weeks up to now (or to the month's end, for a past month).
    const busyEnd = new Date(Math.min(now.getTime(), bounds.end.getTime()))
    const busyStart = new Date(busyEnd.getTime() - 28 * 86_400_000)
    const byDow = await repo.jobsByWeekday(viewer.vendorId, busyStart, busyEnd, filter)
    const mondayFirst = [1, 2, 3, 4, 5, 6, 0].map((dow) => byDow[dow]!)

    return {
      month,
      filter,
      takenPaise: sum(current),
      split: { ownPaise: current.ownPaise, detlioPaise: current.detlioPaise },
      changePercent: percentChange(sum(current), sum(before)),
      cameBackPercent: cameBack,
      newCustomers: fresh.length,
      newFromDetlio: fresh.filter((row) => row.source === 'detlio').length,
      // Profit (0074): the whole garage's takings less what it spent; null in a month with no expense written down.
      profitPaise: spent === null ? null : current.ownPaise + current.detlioPaise - spent,
      spentPaise: spent,
      owedPaise: owed.reduce((total, row) => total + row.balancePaise, 0),
      owedCustomers: owed.length,
      busiestDays: mondayFirst,
    }
  },

  // ─── Excel (owner) ─────────────────────────────────────────────────────────

  async exportBook(viewer: Viewer, now = new Date()) {
    const vendor = await repo.vendor(viewer.vendorId)
    if (!vendor) notFound('Garage')
    await expensesService.ensureRepeats(viewer.vendorId, istMonth(now), now)
    const [rows, detlio, owed, team, expenses, stock] = [
      await repo.exportRows(viewer.vendorId),
      await repo.detlioCustomers(viewer.vendorId),
      await repo.owed(viewer.vendorId),
      await teamRepository.members(viewer.vendorId),
      await expensesRepository.all(viewer.vendorId),
      await stockRepository.items(viewer.vendorId, monthBounds(istMonth(now))!.start),
    ]
    const rupees = (paise: number) => Math.round(paise) / 100
    const day = (date: Date | null) => (date ? istDateKey(date) : '')
    const names = new Map(rows.customers.map((customer) => [customer.id, customer.name]))
    // A deleted customer (P-11) is named on their old jobs and payments only.
    const live = rows.customers.filter((customer) => !customer.deletedAt)
    const liveIds = new Set(live.map((customer) => customer.id))
    const bytes = buildXlsx([
      {
        name: 'Customers',
        header: ['Name', 'Phone', 'Source', 'Note', 'Added'],
        rows: [
          ...live.map((c) => [c.name, c.phone ? spacedPhone(c.phone) : '', 'Your customer', c.note ?? '', day(c.createdAt)]),
          // Detlio customers: name only, never a phone number.
          ...detlio.map((c) => [c.name, '', 'Via Detlio', '', day(c.firstAt)]),
        ],
      },
      {
        name: 'Cars',
        header: ['Customer', 'Plate', 'Make', 'Model', 'Colour', 'Wash every (days)'],
        rows: [
          ...rows.cars.filter((car) => liveIds.has(car.garageCustomerId)).map((car) => [names.get(car.garageCustomerId) ?? '', car.plate ?? '', car.make ?? '', car.model ?? '', car.colour ?? '', car.washIntervalDays ?? '']),
          ...detlio.flatMap((c) => c.cars.map((car) => [c.name, car.plate ?? '', car.make, car.model, '', car.washIntervalDays ?? ''])),
        ],
      },
      {
        name: 'Jobs',
        header: ['Date', 'Time', 'Customer', 'Car', 'Services', 'Status', 'Payment', 'Total (₹)'],
        rows: rows.jobs.map((job) => [
          day(job.scheduledAt),
          job.scheduledAt.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }),
          job.customerName,
          [job.plate, carLabel(job)].filter(Boolean).join(' · '),
          job.lines.map((line) => (line.qty > 1 ? `${line.label} ×${line.qty}` : line.label)).join(', '),
          job.status.replace('_', ' '),
          job.paymentMethod === 'later' ? 'Pay later' : job.paymentMethod === 'plan' ? 'Plan' : job.paymentMethod.toUpperCase(),
          rupees(job.totalPaise),
        ]),
      },
      {
        name: 'Payments',
        header: ['Date', 'Customer', 'Kind', 'Method', 'Amount (₹)'],
        rows: rows.payments.map((p) => [
          day(p.createdAt),
          names.get(p.garageCustomerId) ?? '',
          p.kind === 'owed' ? 'Owed' : 'Paid back',
          p.method ? p.method.toUpperCase() : '',
          rupees(p.amountPaise),
        ]),
      },
      {
        name: 'Owed',
        header: ['Customer', 'Phone', 'Owes (₹)', 'Since'],
        rows: owed.map((row) => [row.name, row.phone ? spacedPhone(row.phone) : '', rupees(row.balancePaise), day(row.oldestAt)]),
      },
      // 0074: the team, what was spent, and what is in stock.
      {
        name: 'Team',
        header: ['Name', 'Role', 'Phone', 'Added'],
        rows: team.map((member) => [member.name, member.role ?? '', member.phone ? spacedPhone(member.phone) : '', day(member.createdAt)]),
      },
      {
        name: 'Expenses',
        header: ['Date', 'Category', 'Note', 'Team member', 'Paid by', 'Every month', 'Amount (₹)'],
        rows: expenses
          .slice()
          .reverse()
          .map((row) => [
            row.spentOn,
            EXPENSE_CATEGORY_WORDS[row.category],
            row.note ?? (row.supplierName ? `Order from ${row.supplierName}` : ''),
            row.memberName ?? '',
            row.method ? row.method.toUpperCase() : '',
            row.everyMonth ? 'Yes' : '',
            rupees(row.amountPaise),
          ]),
      },
      {
        name: 'Stock',
        header: ['Item', 'Unit', 'Level', 'Low at', 'Pack size', 'Pack price (₹)', 'Supplier'],
        rows: stock.map((item) => [
          item.name,
          item.unit,
          item.level,
          item.lowAt,
          item.packSize ?? '',
          item.packPricePaise === null ? '' : rupees(item.packPricePaise),
          item.supplierName ?? '',
        ]),
      },
    ])
    const slug = vendor.businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'garage'
    return { bytes, filename: `${slug}-book-${istDateKey(now)}.xlsx` }
  },

  // ─── Admin (Detlio staff, read-only) ───────────────────────────────────────

  async adminView(vendorId: string, now = new Date()) {
    const vendor = await repo.vendor(vendorId)
    if (!vendor) notFound('Garage')
    // Detlio staff see everything a garage's owner sees, and their own
    // customers' numbers: the book is Detlio's to see (owner decision 4).
    const owner: Viewer = { vendorId, userId: '00000000-0000-0000-0000-000000000000', role: 'vendor_admin' }
    const since = new Date(now.getTime() - 90 * 86_400_000)
    const month = istMonth(now)
    const [customers, jobs, owed, stats, teamCount, spent, stock] = [
      await this.customers(owner, { filter: 'all' }, now),
      await repo.jobsBetween(vendorId, since, new Date(now.getTime() + 90 * 86_400_000)),
      await this.owed(owner),
      await this.stats(owner, { filter: 'all' }, now, { readOnly: true }),
      await teamRepository.count(vendorId),
      await expensesRepository.spent(vendorId, `${month}-01`, `${nextMonth(month)}-01`),
      await stockRepository.countItems(vendorId),
    ]
    // Enquiries (0088): counts only, while it is on.
    const enquiries = env.enquiries ? await enquiriesRepository.adminCounts(vendorId) : null
    return {
      vendor: { id: vendor.id, name: vendor.businessName },
      counts: customers.counts,
      customers: customers.customers,
      jobs: jobs.map((job) => ownJobView(owner, job)).reverse(),
      owed,
      stats,
      // 0074: counts only. A look reads; it never copies a monthly expense forward.
      team: { members: teamCount },
      expenses: { month, count: spent.count, spentPaise: spent.totalPaise },
      stock: { items: stock.items, low: stock.low },
      enquiries,
    }
  },
}

