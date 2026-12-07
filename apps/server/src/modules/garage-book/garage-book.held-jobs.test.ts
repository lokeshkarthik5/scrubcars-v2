/**
 * A Garage Book job booked from an enquiry holds its Detlio slot (0088).
 * Editing one keeps that honest: a move is re-checked against the garage's
 * room (refused if taken meanwhile), and cancelling or moving one frees its
 * old time for the slot alerts and sends its enquiry back to Follow up.
 * Plain walk-ins are untouched by any of it (decision 3).
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'bun:test'

process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test'

const { garageBookRepository } = await import('./garage-book.repository.js')
const { garageBookService } = await import('./garage-book.service.js')
const { bookingsRepository } =
  await import('../bookings/bookings.repository.js')
const { slotAlertsService } =
  await import('../slot-alerts/slot-alerts.service.js')

const GARAGE = 'e2e00000-0000-4000-8000-000000008580'
const JOB = 'e2e00000-0000-4000-8000-000000008581'
const ENQUIRY = 'e2e00000-0000-4000-8000-000000008582'
const OWNER = {
  vendorId: GARAGE,
  userId: 'e2e00000-0000-4000-8000-000000008583',
  role: 'vendor_admin' as const,
}

type Patchable = Record<string, unknown>
const originals: Array<[Patchable, string, unknown]> = []
function patch(target: object, key: string, value: unknown) {
  const object = target as Patchable
  originals.push([object, key, object[key]])
  object[key] = value
}

const DAY = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)
const at = (time: string) => new Date(`${DAY}T${time}:00+05:30`)

let job: Record<string, unknown>
let checks: Array<Record<string, unknown>> = []
let refusal: string | null = null
let freed: Array<{ booking: Record<string, unknown>; reason: string }> = []
let cancelled: Array<{ enquiryId: string; jobId: string; line: string }> = []
let notes: Array<{ enquiryId: string; line: string }> = []
let updates: Array<Record<string, unknown>> = []

beforeAll(() => {
  const repo = garageBookRepository as unknown as Patchable
  patch(repo, 'transaction', async (work: (tx: unknown) => Promise<unknown>) =>
    work({})
  )
  patch(repo, 'lockJob', async () => undefined)
  patch(repo, 'lockCustomer', async () => undefined)
  patch(repo, 'job', async () => ({ ...job }))
  patch(repo, 'replaceLines', async () => undefined)
  patch(repo, 'setOwed', async () => undefined)
  patch(
    repo,
    'updateJob',
    async (
      _tx: unknown,
      _v: string,
      _id: string,
      data: Record<string, unknown>
    ) => {
      updates.push(data)
      Object.assign(job, data)
    }
  )
  patch(
    repo,
    'enquiryJobCancelled',
    async (
      _tx: unknown,
      _v: string,
      enquiryId: string,
      jobId: string,
      line: string
    ) => {
      cancelled.push({ enquiryId, jobId, line })
    }
  )
  patch(
    repo,
    'enquiryNote',
    async (_tx: unknown, _v: string, enquiryId: string, line: string) => {
      notes.push({ enquiryId, line })
    }
  )
  patch(
    bookingsRepository,
    'checkGarageCanTake',
    async (_tx: unknown, params: Record<string, unknown>) => {
      checks.push(params)
      return refusal
    }
  )
  patch(
    slotAlertsService,
    'capacityFreed',
    (booking: Record<string, unknown>, reason: string) => {
      freed.push({ booking, reason })
    }
  )
})

beforeEach(() => {
  job = {
    id: JOB,
    garageCustomerId: 'e2e00000-0000-4000-8000-000000008584',
    customerName: 'Karthik',
    customerPhone: '9840011223',
    scheduledAt: at('10:00'),
    status: 'booked',
    paymentMethod: 'cash',
    totalPaise: 1_200_000,
    remindInDays: null,
    doneAt: null,
    createdAt: new Date(),
    lines: [
      {
        serviceId: null,
        label: 'Ceramic coating',
        pricePaise: 1_200_000,
        qty: 1,
      },
    ],
    visitNumber: 1,
    origin: 'walk_in',
    holdsDetlioSlot: true,
    durationMins: 180,
    enquiryId: ENQUIRY,
  }
  checks = []
  refusal = null
  freed = []
  cancelled = []
  notes = []
  updates = []
})

afterAll(() => {
  for (const [object, key, value] of originals.reverse()) object[key] = value
})

describe('a job that holds its Detlio slot', () => {
  test('moving it re-checks the new time, not counting itself, then frees the old one', async () => {
    const result = await garageBookService.updateJob(OWNER, JOB, {
      scheduledAt: at('14:00').toISOString(),
    })
    expect(checks).toEqual([
      {
        vendorId: GARAGE,
        scheduledAt: at('14:00'),
        durationMins: 180,
        excludeGarageJobId: JOB,
        // The garage's own job: a pause or holiday doesn't stop the move.
        ownJob: true,
      },
    ])
    expect(freed).toEqual([
      {
        booking: {
          vendorId: GARAGE,
          scheduledAt: at('10:00'),
          durationMins: 180,
        },
        reason: 'garage_job_freed',
      },
    ])
    expect(notes).toHaveLength(1)
    expect(notes[0]!.enquiryId).toBe(ENQUIRY)
    expect(notes[0]!.line).toMatch(/^The booking moved to .+, 2 PM$/)
    expect(result).toMatchObject({
      holdsDetlioSlot: true,
      durationMins: 180,
      enquiryId: ENQUIRY,
    })
  })

  test('a move onto a time taken meanwhile is refused, and nothing changes', async () => {
    refusal = 'slot_full'
    await expect(
      garageBookService.updateJob(OWNER, JOB, {
        scheduledAt: at('14:00').toISOString(),
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'ENQUIRY_SLOT_TAKEN',
    })
    expect(updates).toEqual([])
    expect(freed).toEqual([])
  })

  test('cancelling it frees its time and sends the enquiry back to Follow up', async () => {
    await garageBookService.updateJob(OWNER, JOB, { status: 'cancelled' })
    expect(checks).toEqual([])
    expect(freed).toEqual([
      {
        booking: {
          vendorId: GARAGE,
          scheduledAt: at('10:00'),
          durationMins: 180,
        },
        reason: 'garage_job_freed',
      },
    ])
    expect(cancelled).toHaveLength(1)
    expect(cancelled[0]).toMatchObject({ enquiryId: ENQUIRY, jobId: JOB })
    expect(cancelled[0]!.line).toEndWith('was cancelled')
  })

  test('starting or finishing it keeps or lets go of the time without a re-check', async () => {
    await garageBookService.updateJob(OWNER, JOB, { status: 'in_progress' })
    expect(freed).toEqual([])
    await garageBookService
      .updateJob(OWNER, JOB, { status: 'done' })
      .catch(() => undefined)
    expect(checks).toEqual([])
  })
})

describe('a plain walk-in (decision 3)', () => {
  test('moving or cancelling it touches no Detlio slot', async () => {
    job.holdsDetlioSlot = false
    job.durationMins = null
    job.enquiryId = null
    await garageBookService.updateJob(OWNER, JOB, {
      scheduledAt: at('14:00').toISOString(),
    })
    await garageBookService.updateJob(OWNER, JOB, { status: 'cancelled' })
    expect(checks).toEqual([])
    expect(freed).toEqual([])
    expect(cancelled).toEqual([])
    expect(notes).toEqual([])
  })
})
