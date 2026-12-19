/**
 * Enquiries (0088) through the real routes and the real auth and tenant
 * middleware. Only the database is stood in for: an in-memory enquiries
 * table and thread, and the few Garage Book, team, booking and push reads
 * the module makes (put back afterwards).
 *
 * What it holds the module to:
 *   - ENQUIRIES or GARAGE_BOOK off: every route is a 404, before auth.
 *   - Staff (vendor_operator) work the inbox but can't bring in a list, and
 *     Stats leave the booked value (money) out for them.
 *   - A resend of a manual add (same clientId) adds nothing new.
 *   - WhatsApp and Shared are sources a garage can type in; Instagram and
 *     import are not.
 *   - "Book it": anti-bypass first, the time must be one of the day's, the
 *     garage's room is re-checked in the transaction, and the job written
 *     holds its Detlio slot for the services' length, linked to the enquiry.
 *   - The follow-up sweep claims each before its push, to the seat it was
 *     given to or the whole garage, and the push carries no name or phone.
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

const { Hono } = await import('hono')
const { env } = await import('../../lib/env.js')
const { AppError } = await import('../../lib/errors.js')
const { signAccessToken } = await import('../../lib/jwt.js')
const { membersRepository } = await import('../members/members.repository.js')
const { pushService } = await import('../push/push.service.js')
const { bookingsRepository } =
  await import('../bookings/bookings.repository.js')
const { vendorsRepository } = await import('../vendors/vendors.repository.js')
const { garageBookRepository } =
  await import('../garage-book/garage-book.repository.js')
const { garageBookService } =
  await import('../garage-book/garage-book.service.js')
const { linkRepository } =
  await import('../garage-book/garage-book-link.repository.js')
const { teamRepository } =
  await import('../garage-book/garage-book-team.repository.js')
const { enquiriesRepository } = await import('./enquiries.repository.js')
const { enquiriesRoutes } = await import('./enquiries.routes.js')
const { enquiriesService } = await import('./enquiries.service.js')
const { addDays, istDateKey } = await import('../../lib/ist.js')
const { verifyOwnLink } = await import('../../lib/own-link.js')

const GARAGE = 'e2e00000-0000-4000-8000-000000008590'
const PEOPLE = {
  owner: 'e2e00000-0000-4000-8000-000000008591',
  operator: 'e2e00000-0000-4000-8000-000000008592',
}
const SEATS = [
  {
    userId: PEOPLE.owner,
    vendorId: GARAGE,
    role: 'vendor_admin' as const,
    name: 'Ravi Kumar',
  },
  {
    userId: PEOPLE.operator,
    vendorId: GARAGE,
    role: 'vendor_operator' as const,
    name: 'Suresh M',
  },
]
const MEMBER = 'e2e00000-0000-4000-8000-000000008593'
const SERVICE = 'e2e00000-0000-4000-8000-000000008594'
const CUSTOMER = 'e2e00000-0000-4000-8000-000000008595'
const JOB = 'e2e00000-0000-4000-8000-000000008596'
const DETLIO_PHONE = '9840055555'

type Patchable = Record<string, unknown>
const originals: Array<[Patchable, string, unknown]> = []
function patch(target: object, key: string, value: unknown) {
  const object = target as Patchable
  originals.push([object, key, object[key]])
  object[key] = value
}

const envValues = env as unknown as Record<string, unknown>
const savedEnv = {
  garageBook: envValues.garageBook,
  enquiries: envValues.enquiries,
  ownLinkSecret: envValues.ownLinkSecret,
}
const LINK_SECRET = 'route-test-own-link-secret-0123456789abcdef'
// The pilot switch (0089): Detlio has turned Enquiries on for this garage.
let pilotOn = true

// A day four days ahead, so the hour's notice never matters.
const DAY = addDays(istDateKey(new Date()), 4)
const at = (time: string) => new Date(`${DAY}T${time}:00+05:30`)

type Stored = Record<string, unknown> & { id: string; vendorId: string }
let enquiries: Stored[] = []
let messages: Array<{
  enquiryId: string
  kind: string
  body: string
  sentByUserId: string | null
  at: Date
  payLinkId?: string | null
}> = []
let pushes: Array<{
  recipient: Record<string, unknown>
  title: string
  body: string
  url: string
}> = []
let written: Array<{ input: Record<string, unknown>; held: unknown }> = []
let refusal: string | null = null
let busy: Array<{ start: Date; durationMins: number }> = []
let workers: Array<{ id: string; memberIds: string[] }> = []
let counter = 0

const uuid = () =>
  `e2e00000-0000-4000-8000-${String(8600 + ++counter).padStart(12, '0')}`

function rowOf(stored: Stored) {
  const thread = messages.filter((m) => m.enquiryId === stored.id)
  const seat = SEATS.find((s) => s.userId === stored.assignedUserId)
  return {
    source: 'call',
    status: 'new',
    lostReason: null,
    contactName: null,
    phone: null,
    handle: null,
    car: null,
    service: null,
    wanted: null,
    note: null,
    followUpAt: null,
    followUpSentAt: null,
    assignedUserId: null,
    assignedMemberId: null,
    garageCustomerId: null,
    garageJobId: null,
    bookingId: null,
    aiFields: null,
    firstReplyAt: null,
    seenAt: null,
    clientId: null,
    lastMessageAt: new Date(),
    createdAt: new Date(),
    ...stored,
    assigneeName:
      seat?.name ?? (stored.assignedMemberId === MEMBER ? 'Mani' : null),
    lastLine: thread.length ? thread[thread.length - 1]!.body : null,
  }
}

beforeAll(() => {
  patch(membersRepository, 'listActiveVendorSeats', async (userId: string) =>
    SEATS.filter((s) => s.userId === userId)
  )
  patch(
    membersRepository,
    'findActiveVendorSeat',
    async (vendorId: string, userId: string) =>
      SEATS.find((s) => s.vendorId === vendorId && s.userId === userId)
  )
  patch(membersRepository, 'findActivePlatformRow', async () => undefined)

  const repo = enquiriesRepository as unknown as Patchable
  patch(repo, 'transaction', async (work: (tx: unknown) => Promise<unknown>) =>
    work({})
  )
  patch(repo, 'enabledFor', async (vendorId: string) => pilotOn && vendorId === GARAGE)
  patch(repo, 'lock', async () => undefined)
  patch(repo, 'lockClientId', async () => undefined)
  patch(
    repo,
    'list',
    async (
      vendorId: string,
      filter: {
        statuses: string[] | null
        sources: string[] | null
        limit: number
      }
    ) =>
      enquiries
        .filter((e) => e.vendorId === vendorId && !e.deletedAt)
        .filter(
          (e) =>
            !filter.statuses ||
            filter.statuses.includes((e.status as string) ?? 'new')
        )
        .filter(
          (e) => !filter.sources || filter.sources.includes(e.source as string)
        )
        .map(rowOf)
        .slice(0, filter.limit)
  )
  patch(repo, 'counts', async (vendorId: string) => {
    const groups = new Map<
      string,
      { source: string; status: string; n: number; due: number }
    >()
    for (const e of enquiries.filter(
      (x) => x.vendorId === vendorId && !x.deletedAt
    )) {
      const key = `${e.source}|${e.status}`
      const group = groups.get(key) ?? {
        source: e.source as string,
        status: e.status as string,
        n: 0,
        due: 0,
      }
      group.n += 1
      groups.set(key, group)
    }
    return [...groups.values()]
  })
  patch(repo, 'byId', async (vendorId: string, id: string) => {
    const found = enquiries.find(
      (e) => e.id === id && e.vendorId === vendorId && !e.deletedAt
    )
    return found ? rowOf(found) : null
  })
  patch(
    repo,
    'byClientId',
    async (_tx: unknown, vendorId: string, clientId: string) => {
      const found = enquiries.find(
        (e) => e.clientId === clientId && e.vendorId === vendorId
      )
      return found ? rowOf(found) : null
    }
  )
  patch(repo, 'messages', async (_v: string, enquiryId: string) =>
    messages
      .filter((m) => m.enquiryId === enquiryId)
      .map((m, i) => ({
        id: `m${i}`,
        direction: 'out',
        channel: 'note',
        kind: m.kind,
        body: m.body,
        status: 'sent',
        createdAt: m.at,
        byName: null,
      }))
  )
  patch(repo, 'markSeen', async (_v: string, id: string, when: Date) => {
    const found = enquiries.find((e) => e.id === id)
    if (found && !found.seenAt) found.seenAt = when
  })
  patch(repo, 'insert', async (_tx: unknown, data: Record<string, unknown>) => {
    const id = uuid()
    enquiries.push({ ...data, id, vendorId: data.vendorId as string })
    return id
  })
  patch(
    repo,
    'insertMany',
    async (_tx: unknown, rows: Array<Record<string, unknown>>) => {
      let added = 0
      for (const data of rows) {
        if (enquiries.some((e) => e.clientId === data.clientId)) continue
        enquiries.push({
          ...data,
          id: uuid(),
          vendorId: data.vendorId as string,
        })
        added += 1
      }
      return added
    }
  )
  patch(
    repo,
    'update',
    async (
      _tx: unknown,
      _v: string,
      id: string,
      data: Record<string, unknown>
    ) => {
      Object.assign(
        enquiries.find((e) => e.id === id)!,
        data
      )
    }
  )
  patch(repo, 'softDelete', async (_v: string, id: string, when: Date) => {
    const found = enquiries.find((e) => e.id === id && !e.deletedAt)
    if (!found) return false
    found.deletedAt = when
    return true
  })
  patch(
    repo,
    'addMessage',
    async (
      _tx: unknown,
      data: {
        enquiryId: string
        kind: string
        body: string
        sentByUserId: string | null
        at: Date
        payLinkId?: string | null
      }
    ) => {
      messages.push(data)
      return `m${messages.length}`
    }
  )
  patch(repo, 'seats', async () =>
    SEATS.map((s) => ({ userId: s.userId, name: s.name, role: s.role }))
  )
  patch(
    repo,
    'userName',
    async (userId: string) =>
      SEATS.find((s) => s.userId === userId)?.name ?? null
  )
  patch(repo, 'vendor', async () => ({
    id: GARAGE,
    businessName: 'Sample Car Care',
    bookingsPausedAt: null,
    slotIntervalMins: 60,
    bays: 1,
    jobsPerDay: null,
  }))
  patch(
    repo,
    'openPhones',
    async (vendorId: string, phones: string[]) =>
      new Set(
        enquiries
          .filter(
            (e) =>
              e.vendorId === vendorId &&
              !e.deletedAt &&
              ['new', 'replied', 'follow_up'].includes(e.status as string)
          )
          .map((e) => e.phone as string)
          .filter((phone) => phones.includes(phone))
      )
  )
  patch(repo, 'statsRows', async () => [
    {
      source: 'call',
      status: 'booked',
      lostReason: null,
      n: 3,
      replied: 3,
      replyMins: 30,
    },
    {
      source: 'call',
      status: 'lost',
      lostReason: 'price',
      n: 1,
      replied: 1,
      replyMins: 10,
    },
    {
      source: 'instagram_dm',
      status: 'new',
      lostReason: null,
      n: 4,
      replied: 0,
      replyMins: 0,
    },
  ])
  patch(repo, 'bookedValuePaise', async () => 1_200_000)
  patch(repo, 'claimDueFollowUp', async (now: Date) => {
    const due = enquiries.find(
      (e) =>
        e.followUpAt &&
        (e.followUpAt as Date).getTime() <= now.getTime() &&
        !e.followUpSentAt &&
        !e.deletedAt &&
        ['new', 'replied', 'follow_up'].includes(e.status as string)
    )
    if (!due) return null
    due.followUpSentAt = now
    return {
      id: due.id,
      vendorId: due.vendorId,
      userId: (due.assignedUserId as string | null) ?? null,
    }
  })
  patch(repo, 'countDueFollowUps', async () => 0)

  const book = garageBookRepository as unknown as Patchable
  patch(book, 'priceList', async () => [
    {
      id: SERVICE,
      name: 'Ceramic coating',
      price: '12000.00',
      durationMins: 180,
      isAddon: false,
    },
  ])
  patch(book, 'jobByClientId', async (_v: string, clientId: string) =>
    written.some((w) => w.input.clientId === clientId)
      ? { id: JOB, garageCustomerId: CUSTOMER }
      : null
  )
  patch(book, 'job', async (_v: string, id: string) =>
    id === JOB
      ? {
          id: JOB,
          scheduledAt: at('10:00'),
          status: 'booked',
          holdsDetlioSlot: true,
          totalPaise: 1_200_000,
        }
      : null
  )
  patch(
    garageBookService,
    'writeJob',
    async (
      _tx: unknown,
      _viewer: unknown,
      input: Record<string, unknown>,
      _now: Date,
      held: unknown
    ) => {
      written.push({ input, held })
      return { jobId: JOB, created: true, garageCustomerId: CUSTOMER }
    }
  )
  patch(
    garageBookService,
    'afterWrite',
    async (_viewer: unknown, result: { jobId: string; created: boolean }) => ({
      job: { id: result.jobId },
      created: result.created,
    })
  )
  patch(
    linkRepository,
    'bookedOnDetlio',
    async (_v: string, phone: string) => phone === DETLIO_PHONE
  )
  patch(teamRepository, 'member', async (_v: string, id: string) =>
    id === MEMBER ? { id: MEMBER, name: 'Mani' } : null
  )
  patch(teamRepository, 'members', async () => [
    {
      id: MEMBER,
      name: 'Mani',
      role: 'Washer',
      phone: null,
      offOn: null,
      createdAt: new Date(),
    },
  ])
  patch(
    teamRepository,
    'replaceWorkers',
    async (
      _tx: unknown,
      _v: string,
      target: { id: string },
      memberIds: string[]
    ) => {
      workers.push({ id: target.id, memberIds })
    }
  )
  patch(bookingsRepository, 'checkGarageCanTake', async () => refusal)
  patch(bookingsRepository, 'findClosure', async () => null)
  patch(bookingsRepository, 'listCapacityHolders', async () => busy)
  patch(vendorsRepository, 'findWorkingHoursForDay', async () => ({
    openTime: '09:00',
    closeTime: '18:00',
    isClosed: false,
  }))
  patch(
    pushService,
    'notify',
    (
      recipient: Record<string, unknown>,
      message: { title: string; body: string; url: string }
    ) => {
      pushes.push({
        recipient,
        title: message.title,
        body: message.body,
        url: message.url,
      })
    }
  )
  patch(
    pushService,
    'sendNow',
    async (
      recipient: Record<string, unknown>,
      message: { title: string; body: string; url: string }
    ) => {
      pushes.push({
        recipient,
        title: message.title,
        body: message.body,
        url: message.url,
      })
      return null
    }
  )
})

beforeEach(() => {
  envValues.garageBook = true
  envValues.enquiries = true
  envValues.ownLinkSecret = LINK_SECRET
  pilotOn = true
  enquiries = []
  messages = []
  pushes = []
  written = []
  workers = []
  refusal = null
  busy = []
})

afterAll(() => {
  for (const [object, key, value] of originals.reverse()) object[key] = value
  Object.assign(envValues, savedEnv)
})

const app = new Hono()
app.onError((err, c) =>
  err instanceof AppError
    ? c.json(
        { success: false, message: err.message, code: err.code },
        err.statusCode as 400
      )
    : c.json({ success: false, message: String(err) }, 500)
)
app.route('/vendors/me/book/enquiries', enquiriesRoutes)

type Who = keyof typeof PEOPLE | null
const BASE = '/vendors/me/book/enquiries'

async function call(method: string, path: string, who: Who, body?: unknown) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (who) {
    const token = await signAccessToken({
      sub: PEOPLE[who],
      aud: 'vendor',
      isCustomer: false,
      isVendorOwner: true,
    })
    headers.Cookie = `access_token=${token}`
  }
  // The list's own path has no trailing slash ("/?tab=" is "?tab=").
  const url =
    path === '/' || path.startsWith('/?')
      ? `${BASE}${path.slice(1)}`
      : `${BASE}${path}`
  const response = await app.request(url, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json = (await response.json().catch(() => ({}))) as {
    code?: string
    data?: any
  }
  return { status: response.status, body: json, headers: response.headers }
}

async function add(body: Record<string, unknown> = {}, who: Who = 'owner') {
  return call('POST', '/', who, {
    clientId: `client-${++counter}`,
    source: 'call',
    name: 'Karthik R',
    ...body,
  })
}

describe('switched off', () => {
  test('every route is a 404 before auth while ENQUIRIES is off', async () => {
    envValues.enquiries = false
    for (const [method, path] of [
      ['GET', '/'],
      ['POST', '/'],
      ['GET', '/stats'],
      ['POST', '/import/extract'],
      ['GET', `/${GARAGE}`],
      ['POST', `/${GARAGE}/book`],
    ] as const) {
      expect((await call(method, path, null, {})).status).toBe(404)
    }
  })

  test('and while Garage Book is off, whatever ENQUIRIES says', async () => {
    envValues.garageBook = false
    expect((await call('GET', '/', 'owner')).status).toBe(404)
  })

  test('a garage Detlio hasn’t switched on (the pilot) gets a 404 on every route, owner or staff', async () => {
    pilotOn = false
    for (const [method, path, who] of [
      ['GET', '/', 'owner'],
      ['POST', '/', 'operator'],
      ['GET', '/stats', 'owner'],
      ['POST', '/import/extract', 'owner'],
      ['GET', `/${GARAGE}`, 'operator'],
      ['POST', `/${GARAGE}/pay-link`, 'owner'],
    ] as const) {
      const res = await call(method, path, who, {})
      expect(res.status).toBe(404)
      expect(res.body.code).toBe('NOT_FOUND')
    }
    pilotOn = true
    expect((await call('GET', '/', 'owner')).status).toBe(200)
  })

  test('the sweep reads nothing while off', async () => {
    envValues.enquiries = false
    expect(await enquiriesService.sweepFollowUps({ dryRun: false })).toEqual({
      enabled: false,
    })
  })
})

describe('adding by hand', () => {
  test('signed out is refused', async () => {
    expect((await call('GET', '/', null)).status).toBe(401)
  })

  test('a call: added as new, seen already, phone kept as ten digits', async () => {
    const res = await add({
      phone: '+91 98400-11223',
      car: 'Creta',
      service: 'Ceramic coating',
      wanted: 'Sat morning',
    })
    expect(res.status).toBe(201)
    expect(res.body.data.created).toBe(true)
    expect(res.body.data.enquiry).toMatchObject({
      source: 'call',
      sourceGroup: 'call',
      status: 'new',
      name: 'Karthik R',
      phone: '9840011223',
      car: 'Creta',
      seen: true,
    })
    // "Your price" from the price list.
    expect(res.body.data.price).toMatchObject({
      serviceId: SERVICE,
      pricePaise: 1_200_000,
      durationMins: 180,
    })
    expect(res.headers.get('cache-control')).toBe('private, no-store')
  })

  test('a resend with the same clientId adds nothing new', async () => {
    const first = await call('POST', '/', 'operator', {
      clientId: 'client-same-1',
      source: 'walk_in',
      name: 'Anu',
    })
    const again = await call('POST', '/', 'operator', {
      clientId: 'client-same-1',
      source: 'walk_in',
      name: 'Anu',
    })
    expect(first.status).toBe(201)
    expect(again.status).toBe(200)
    expect(again.body.data.created).toBe(false)
    expect(again.body.data.enquiry.id).toBe(first.body.data.enquiry.id)
    expect(enquiries).toHaveLength(1)
  })

  test('WhatsApp and Shared can be typed in; Instagram and import cannot', async () => {
    expect(
      (await add({ source: 'whatsapp' })).body.data.enquiry.sourceGroup
    ).toBe('whatsapp')
    expect(
      (await add({ source: 'shared' })).body.data.enquiry.sourceGroup
    ).toBe('shared')
    expect((await add({ source: 'referral' })).status).toBe(201)
    expect((await add({ source: 'instagram_dm' })).status).toBe(400)
    expect((await add({ source: 'import' })).status).toBe(400)
  })

  test('a name or a phone is needed, and a phone must be one', async () => {
    expect((await add({ name: undefined })).status).toBe(400)
    expect((await add({ name: undefined, phone: '9840011223' })).status).toBe(
      201
    )
    const bad = await add({ phone: '12345' })
    expect(bad.status).toBe(400)
    expect(bad.body.code).toBe('INVALID_PHONE')
  })

  test('with a follow-up it goes straight to Follow up', async () => {
    const res = await add({ followUpAt: at('18:00').toISOString() })
    expect(res.body.data.enquiry.status).toBe('follow_up')
    expect(
      (
        await add({
          followUpAt: new Date(Date.now() - 3 * 3600_000).toISOString(),
        })
      ).body.code
    ).toBe('FOLLOW_UP_OUT_OF_RANGE')
  })

  test('given to another seat on adding: that seat gets a push with no name in it', async () => {
    const res = await add({ assignee: `seat:${PEOPLE.operator}` })
    expect(res.body.data.enquiry.assignee).toEqual({
      ref: `seat:${PEOPLE.operator}`,
      name: 'Suresh M',
    })
    expect(pushes).toEqual([
      {
        recipient: {
          audience: 'garage',
          vendorId: GARAGE,
          userId: PEOPLE.operator,
        },
        title: 'An enquiry for you',
        body: 'Open it to call or message them.',
        url: `/book/enquiries/${res.body.data.enquiry.id}`,
      },
    ])
    expect(
      (await add({ assignee: 'seat:e2e00000-0000-4000-8000-000000000001' }))
        .body.code
    ).toBe('UNKNOWN_PERSON')
  })

  test('the body is strict', async () => {
    expect((await add({ vendorId: GARAGE })).status).toBe(400)
  })
})

describe('the inbox', () => {
  test('tabs with counts, source chips for the tab, and newest first', async () => {
    await add({ source: 'call' })
    await add({ source: 'walk_in', followUpAt: at('18:00').toISOString() })
    await add({ source: 'whatsapp' })
    const res = await call('GET', '/?tab=new', 'operator')
    expect(res.status).toBe(200)
    expect(res.body.data.items).toHaveLength(2)
    expect(res.body.data.counts).toEqual({
      new: 2,
      followUp: 1,
      booked: 0,
      lost: 0,
      all: 3,
    })
    expect(res.body.data.bySource).toMatchObject({
      call: 1,
      whatsapp: 1,
      walk_in: 0,
    })
    const chips = await call('GET', '/?tab=all&source=walk_in', 'operator')
    expect(chips.body.data.items).toHaveLength(1)
    expect((await call('GET', '/?tab=nope', 'operator')).status).toBe(400)
    expect((await call('GET', '/?cursor=bad', 'operator')).body.code).toBe(
      'INVALID_CURSOR'
    )
  })

  test('opening one marks it seen and answers its thread', async () => {
    const id = (await add()).body.data.enquiry.id
    enquiries[0]!.seenAt = null
    const res = await call('GET', `/${id}`, 'operator')
    expect(res.body.data.enquiry.seen).toBe(true)
    expect(enquiries[0]!.seenAt).toBeInstanceOf(Date)
    expect((await call('GET', `/${CUSTOMER}`, 'operator')).status).toBe(404)
  })

  test('people: the seats and the team, by name only', async () => {
    const res = await call('GET', '/people', 'operator')
    expect(res.body.data.people).toEqual([
      {
        ref: `seat:${PEOPLE.owner}`,
        name: 'Ravi Kumar',
        kind: 'seat',
        you: false,
      },
      {
        ref: `seat:${PEOPLE.operator}`,
        name: 'Suresh M',
        kind: 'seat',
        you: true,
      },
      { ref: `member:${MEMBER}`, name: 'Mani', kind: 'member', you: false },
    ])
  })
})

describe('working one', () => {
  test('a note moves a new one to Follow up and counts as the first reply', async () => {
    const id = (await add()).body.data.enquiry.id
    const res = await call('POST', `/${id}/notes`, 'operator', {
      body: 'Called, wants Saturday',
    })
    expect(res.status).toBe(201)
    expect(res.body.data.enquiry.status).toBe('follow_up')
    expect(res.body.data.messages.map((m: { body: string }) => m.body)).toEqual(
      ['Called, wants Saturday']
    )
    expect(enquiries[0]!.firstReplyAt).toBeInstanceOf(Date)
    expect(
      (await call('POST', `/${id}/notes`, 'operator', { body: '  ' })).status
    ).toBe(400)
  })

  test('Mark lost needs a reason; Reopen clears it', async () => {
    const id = (await add()).body.data.enquiry.id
    expect(
      (await call('PATCH', `/${id}`, 'owner', { status: 'lost' })).status
    ).toBe(400)
    expect(
      (await call('PATCH', `/${id}`, 'owner', { lostReason: 'price' })).status
    ).toBe(400)
    const lost = await call('PATCH', `/${id}`, 'owner', {
      status: 'lost',
      lostReason: 'price',
    })
    expect(lost.body.data.enquiry).toMatchObject({
      status: 'lost',
      lostReason: 'price',
    })
    expect(lost.body.data.messages.at(-1).body).toBe(
      'Marked lost: price too high · Ravi'
    )
    const reopened = await call('PATCH', `/${id}`, 'owner', {
      status: 'follow_up',
    })
    expect(reopened.body.data.enquiry).toMatchObject({
      status: 'follow_up',
      lostReason: null,
    })
    expect(reopened.body.data.messages.at(-1).body).toBe('Opened again · Ravi')
  })

  test('Mark booked by hand, and the details edited (empty clears)', async () => {
    const id = (await add({ car: 'Creta' })).body.data.enquiry.id
    const res = await call('PATCH', `/${id}`, 'operator', {
      status: 'booked',
      car: '',
      wanted: 'Sun 10am',
    })
    expect(res.body.data.enquiry).toMatchObject({
      status: 'booked',
      car: null,
      wanted: 'Sun 10am',
    })
    expect(res.body.data.messages.at(-1).body).toBe('Marked booked · Suresh')
    expect(
      (await call('PATCH', `/${id}`, 'operator', { name: '' })).body.code
    ).toBe('NEEDS_NAME_OR_PHONE')
    expect((await call('PATCH', `/${id}`, 'operator', {})).status).toBe(400)
  })

  test('one booked with a job can’t be reopened or lost by hand: its job is cancelled in Jobs', async () => {
    const id = (await add()).body.data.enquiry.id
    enquiries[0]!.status = 'booked'
    enquiries[0]!.garageJobId = 'e2e00000-0000-4000-8000-000000008599'
    for (const status of ['follow_up', 'lost'] as const) {
      const res = await call('PATCH', `/${id}`, 'owner', {
        status,
        ...(status === 'lost' ? { lostReason: 'price' } : {}),
      })
      expect(res.status).toBe(409)
      expect(res.body.code).toBe('ENQUIRY_HAS_JOB')
    }
    expect(enquiries[0]!.status).toBe('booked')
    // Its details can still be edited.
    expect(
      (await call('PATCH', `/${id}`, 'owner', { car: 'Creta' })).status
    ).toBe(200)
  })

  test('a new follow-up time sends its push again when due', async () => {
    const id = (await add()).body.data.enquiry.id
    enquiries[0]!.followUpSentAt = new Date()
    await call('PATCH', `/${id}`, 'operator', {
      followUpAt: at('18:00').toISOString(),
    })
    expect(enquiries[0]).toMatchObject({
      followUpAt: at('18:00'),
      followUpSentAt: null,
      status: 'follow_up',
    })
    await call('PATCH', `/${id}`, 'operator', { followUpAt: null })
    expect(enquiries[0]).toMatchObject({
      followUpAt: null,
      followUpSentAt: null,
    })
  })

  test('Give to: a line in the thread, and a push to that seat (not to yourself)', async () => {
    const id = (await add()).body.data.enquiry.id
    const res = await call('PATCH', `/${id}`, 'owner', {
      assignee: `member:${MEMBER}`,
    })
    expect(res.body.data.enquiry.assignee).toEqual({
      ref: `member:${MEMBER}`,
      name: 'Mani',
    })
    expect(res.body.data.messages.at(-1).body).toBe('Given to Mani by Ravi')
    expect(pushes).toHaveLength(0)
    await call('PATCH', `/${id}`, 'owner', {
      assignee: `seat:${PEOPLE.operator}`,
    })
    expect(pushes.map((p) => p.recipient.userId)).toEqual([PEOPLE.operator])
    await call('PATCH', `/${id}`, 'owner', { assignee: `seat:${PEOPLE.owner}` })
    expect(pushes).toHaveLength(1)
    const cleared = await call('PATCH', `/${id}`, 'owner', { assignee: null })
    expect(cleared.body.data.enquiry.assignee).toBeNull()
  })

  test('Delete hides it', async () => {
    const id = (await add()).body.data.enquiry.id
    expect((await call('DELETE', `/${id}`, 'operator')).status).toBe(200)
    expect((await call('GET', `/${id}`, 'operator')).status).toBe(404)
    expect((await call('DELETE', `/${id}`, 'operator')).status).toBe(404)
  })
})

describe('Book it', () => {
  const bookBody = (extra: Record<string, unknown> = {}) => ({
    clientId: `book-${++counter}-x`,
    serviceIds: [SERVICE],
    date: DAY,
    slot: at('10:00').toISOString(),
    payment: 'garage',
    ...extra,
  })

  test('the day’s times, the booked-up ones apart, for the service’s length', async () => {
    const id = (await add()).body.data.enquiry.id
    busy = [{ start: at('14:00'), durationMins: 60 }]
    const res = await call(
      'GET',
      `/${id}/slots?date=${DAY}&serviceIds=${SERVICE}`,
      'operator'
    )
    expect(res.status).toBe(200)
    expect(res.body.data.durationMins).toBe(180)
    // 09:00–18:00, three hours, one bay: 14:00–15:00 is taken, so 12, 13 and 14 can't start.
    expect(res.body.data.slots).toEqual(
      [at('09:00'), at('10:00'), at('11:00'), at('15:00')].map((d) =>
        d.toISOString()
      )
    )
    expect(res.body.data.taken).toEqual(
      [at('12:00'), at('13:00'), at('14:00')].map((d) => d.toISOString())
    )
    // A custom job with no service is an hour unless it says.
    const custom = await call(
      'GET',
      `/${id}/slots?date=${DAY}&durationMins=90`,
      'operator'
    )
    expect(custom.body.data.durationMins).toBe(90)
  })

  test('books a job that holds its Detlio slot, linked to the enquiry', async () => {
    const id = (await add({ phone: '9840011223', car: 'Creta' })).body.data
      .enquiry.id
    const res = await call(
      'POST',
      `/${id}/book`,
      'owner',
      bookBody({ assignee: `seat:${PEOPLE.operator}` })
    )
    expect(res.status).toBe(201)
    expect(written).toHaveLength(1)
    expect(written[0]!.held).toEqual({ durationMins: 180, enquiryId: id })
    expect(written[0]!.input).toMatchObject({
      customer: { name: 'Karthik R', phone: '9840011223', model: 'Creta' },
      lines: [{ serviceId: SERVICE, qty: 1 }],
      scheduledAt: at('10:00').toISOString(),
      status: 'booked',
      payment: 'cash',
    })
    expect(res.body.data.enquiry).toMatchObject({
      status: 'booked',
      garageJobId: JOB,
      garageCustomerId: CUSTOMER,
    })
    expect(res.body.data.job).toMatchObject({
      id: JOB,
      holdsDetlioSlot: true,
      totalPaise: 1_200_000,
    })
    expect(res.body.data.messages.at(-1).body).toMatch(
      /^Booked .+, 10 AM by Ravi$/
    )
    // The seat on the job gets a push with the time only.
    expect(pushes).toHaveLength(1)
    expect(pushes[0]).toMatchObject({
      recipient: { userId: PEOPLE.operator },
      title: 'A job for you',
    })
    expect(pushes[0]!.body).not.toContain('Karthik')
  })

  test('linked to a customer since deleted (P-11): booked from the enquiry’s own details', async () => {
    const DELETED = 'e2e00000-0000-4000-8000-000000008596'
    const book = garageBookRepository as unknown as Patchable
    patch(book, 'ownCustomer', async (_v: string, id: string) => (id === CUSTOMER ? { id: CUSTOMER } : null))

    const gone = (await add({ phone: '9840011224', car: 'Creta' })).body.data.enquiry.id
    enquiries.find((e) => e.id === gone)!.garageCustomerId = DELETED
    expect((await call('POST', `/${gone}/book`, 'owner', bookBody())).status).toBe(201)
    expect(written.at(-1)!.input.customer).toEqual({ name: 'Karthik R', phone: '9840011224', model: 'Creta' })

    const kept = (await add({ phone: '9840011225' })).body.data.enquiry.id
    enquiries.find((e) => e.id === kept)!.garageCustomerId = CUSTOMER
    expect((await call('POST', `/${kept}/book`, 'owner', bookBody())).status).toBe(201)
    expect(written.at(-1)!.input.customer).toEqual({ id: CUSTOMER })
  })

  test('a resend answers with the job already made', async () => {
    const id = (await add()).body.data.enquiry.id
    const body = bookBody()
    expect((await call('POST', `/${id}/book`, 'owner', body)).status).toBe(201)
    const again = await call('POST', `/${id}/book`, 'owner', body)
    expect(again.status).toBe(200)
    expect(written).toHaveLength(1)
  })

  test('a team member on the job is written as its worker', async () => {
    const id = (await add()).body.data.enquiry.id
    await call(
      'POST',
      `/${id}/book`,
      'operator',
      bookBody({ assignee: `member:${MEMBER}` })
    )
    expect(workers).toEqual([{ id: JOB, memberIds: [MEMBER] }])
  })

  test('a custom line: its own length, else an hour', async () => {
    const id = (await add()).body.data.enquiry.id
    await call(
      'POST',
      `/${id}/book`,
      'operator',
      bookBody({
        serviceIds: [],
        custom: { label: 'Dent fix', pricePaise: 150_000 },
      })
    )
    expect(written[0]!.held).toEqual({ durationMins: 60, enquiryId: id })
    expect(written[0]!.input.lines).toEqual([
      { label: 'Dent fix', pricePaise: 150_000, qty: 1 },
    ])
    expect(
      (
        await call(
          'POST',
          `/${id}/book`,
          'operator',
          bookBody({ serviceIds: [] })
        )
      ).status
    ).toBe(400)
  })

  test('anti-bypass first: a phone that paid for a Detlio booking here books on Detlio', async () => {
    const id = (await add({ phone: DETLIO_PHONE })).body.data.enquiry.id
    const res = await call('POST', `/${id}/book`, 'owner', bookBody())
    expect(res.status).toBe(409)
    expect(res.body.code).toBe('ENQUIRY_USE_DETLIO')
    expect(written).toHaveLength(0)
  })

  test('a booked-up time is refused as taken; a time not on the list as not open', async () => {
    const id = (await add()).body.data.enquiry.id
    busy = [{ start: at('10:00'), durationMins: 60 }]
    const taken = await call('POST', `/${id}/book`, 'owner', bookBody())
    expect([taken.status, taken.body.code]).toEqual([409, 'ENQUIRY_SLOT_TAKEN'])
    const shut = await call(
      'POST',
      `/${id}/book`,
      'owner',
      bookBody({ slot: at('20:00').toISOString() })
    )
    expect([shut.status, shut.body.code]).toEqual([
      400,
      'ENQUIRY_SLOT_NOT_OPEN',
    ])
    const otherDay = await call(
      'POST',
      `/${id}/book`,
      'owner',
      bookBody({ date: addDays(DAY, 1) })
    )
    expect(otherDay.body.code).toBe('ENQUIRY_SLOT_NOT_OPEN')
    expect(written).toHaveLength(0)
  })

  test('the re-check in the transaction refuses a clash that came in meanwhile', async () => {
    const id = (await add()).body.data.enquiry.id
    refusal = 'slot_full'
    const res = await call('POST', `/${id}/book`, 'owner', bookBody())
    expect([res.status, res.body.code]).toEqual([409, 'ENQUIRY_SLOT_TAKEN'])
    expect(written).toHaveLength(0)
    expect(enquiries[0]!.status).toBe('new')
  })

  test('an enquiry already booked is not booked twice', async () => {
    const id = (await add()).body.data.enquiry.id
    enquiries[0]!.status = 'booked'
    expect(
      (await call('POST', `/${id}/book`, 'owner', bookBody())).body.code
    ).toBe('ENQUIRY_ALREADY_BOOKED')
  })

  test('the times count the custom line too, as Book it does: a 30-min service + Other doesn’t offer 5:30 at a garage shutting at 6', async () => {
    const id = (await add()).body.data.enquiry.id
    const repo = enquiriesRepository as unknown as Patchable
    const book = garageBookRepository as unknown as Patchable
    const vendor = repo.vendor as () => Promise<Record<string, unknown>>
    const priceList = book.priceList
    repo.vendor = async () => ({ ...(await vendor()), slotIntervalMins: 30 })
    book.priceList = async () => [
      { id: SERVICE, name: 'Foam wash', price: '500.00', durationMins: 30, isAddon: false },
    ]
    try {
      const alone = await call('GET', `/${id}/slots?date=${DAY}&serviceIds=${SERVICE}`, 'operator')
      expect(alone.body.data.durationMins).toBe(30)
      expect(alone.body.data.slots).toContain(at('17:30').toISOString())
      const withOther = await call(
        'GET',
        `/${id}/slots?date=${DAY}&serviceIds=${SERVICE}&durationMins=30`,
        'operator'
      )
      expect(withOther.body.data.durationMins).toBe(60)
      expect(withOther.body.data.slots).not.toContain(at('17:30').toISOString())
      expect(withOther.body.data.slots.at(-1)).toBe(at('17:00').toISOString())
      // And Book it refuses 5:30 for the same job.
      const res = await call(
        'POST',
        `/${id}/book`,
        'owner',
        bookBody({
          slot: at('17:30').toISOString(),
          custom: { label: 'Dent fix', pricePaise: 50_000, durationMins: 30 },
        })
      )
      expect(res.body.code).toBe('ENQUIRY_SLOT_NOT_OPEN')
    } finally {
      repo.vendor = vendor
      book.priceList = priceList
    }
  })

  test('a paused garage still books its own job, and the re-check is told it is the garage’s own', async () => {
    const id = (await add()).body.data.enquiry.id
    const repo = enquiriesRepository as unknown as Patchable
    const vendor = repo.vendor as () => Promise<Record<string, unknown>>
    const check = (bookingsRepository as unknown as Patchable).checkGarageCanTake
    const seen: Array<Record<string, unknown>> = []
    repo.vendor = async () => ({ ...(await vendor()), bookingsPausedAt: new Date() })
    ;(bookingsRepository as unknown as Patchable).checkGarageCanTake = async (
      _tx: unknown,
      params: Record<string, unknown>
    ) => {
      seen.push(params)
      return refusal
    }
    try {
      const slots = await call('GET', `/${id}/slots?date=${DAY}&serviceIds=${SERVICE}`, 'operator')
      expect(slots.body.data.paused).toBe(false)
      expect(slots.body.data.slots).toContain(at('10:00').toISOString())
      const res = await call('POST', `/${id}/book`, 'owner', bookBody())
      expect(res.status).toBe(201)
      expect(seen).toEqual([expect.objectContaining({ ownJob: true, durationMins: 180 })])
      // Room still decides: full is still refused, paused or not.
      const other = (await add()).body.data.enquiry.id
      refusal = 'slot_full'
      const full = await call('POST', `/${other}/book`, 'owner', bookBody())
      expect([full.status, full.body.code]).toEqual([409, 'ENQUIRY_SLOT_TAKEN'])
    } finally {
      repo.vendor = vendor
      ;(bookingsRepository as unknown as Patchable).checkGarageCanTake = check
    }
  })

  test('a holiday the garage set doesn’t hide its own times', async () => {
    const id = (await add()).body.data.enquiry.id
    const closure = (bookingsRepository as unknown as Patchable).findClosure
    ;(bookingsRepository as unknown as Patchable).findClosure = async () => ({ id: 'holiday' })
    try {
      const slots = await call('GET', `/${id}/slots?date=${DAY}&serviceIds=${SERVICE}`, 'operator')
      expect(slots.body.data.isClosed).toBe(false)
      expect(slots.body.data.slots.length).toBeGreaterThan(0)
    } finally {
      ;(bookingsRepository as unknown as Patchable).findClosure = closure
    }
  })

  test('Book it with nobody picked clears who it was given to', async () => {
    const id = (await add({ assignee: `seat:${PEOPLE.operator}` })).body.data.enquiry.id
    expect(enquiries[0]!.assignedUserId).toBe(PEOPLE.operator)
    const res = await call('POST', `/${id}/book`, 'owner', bookBody({ assignee: null }))
    expect(res.status).toBe(201)
    expect(enquiries[0]!.assignedUserId).toBeNull()
    expect(enquiries[0]!.assignedMemberId).toBeNull()
    expect(res.body.data.enquiry.assignee).toBeNull()
    // Left out, it stays as it was.
    const kept = (await add({ assignee: `member:${MEMBER}` })).body.data.enquiry.id
    await call('POST', `/${kept}/book`, 'owner', bookBody())
    expect(enquiries[1]!.assignedMemberId).toBe(MEMBER)
  })

  test('only "At the garage" books here: the body is strict', async () => {
    const id = (await add()).body.data.enquiry.id
    expect(
      (
        await call(
          'POST',
          `/${id}/book`,
          'owner',
          bookBody({ payment: 'online' })
        )
      ).status
    ).toBe(400)
    expect(
      (
        await call(
          'POST',
          `/${id}/book`,
          'owner',
          bookBody({ serviceIds: [CUSTOMER] })
        )
      ).body.code
    ).toBe('UNKNOWN_SERVICE')
  })
})

describe('Pay link', () => {
  test('the garage’s signed pay link for the services, day and time, with the enquiry in it, and the WhatsApp to send it in', async () => {
    const id = (await add({ phone: '9840011223' })).body.data.enquiry.id
    const slot = at('10:00').toISOString()
    const res = await call('POST', `/${id}/pay-link`, 'operator', {
      serviceIds: [SERVICE],
      date: DAY,
      slot,
    })
    expect(res.status).toBe(200)
    const url = new URL(res.body.data.url)
    expect(url.pathname).toBe(`/book/${GARAGE}`)
    expect(url.searchParams.get('service')).toBe(SERVICE)
    expect(url.searchParams.get('date')).toBe(DAY)
    expect(url.searchParams.get('slot')).toBe(slot)
    expect(url.searchParams.get('mode')).toBeNull()
    // The own-customer token (0087), signed, naming this garage and enquiry.
    const verdict = verifyOwnLink(url.searchParams.get('own'), new Date(), LINK_SECRET)
    expect(verdict).toMatchObject({ ok: true, vendorId: GARAGE, enquiryId: id })
    expect(new Date(res.body.data.expiresAt).getTime()).toBeGreaterThan(Date.now())
    // The system line keeps the link's id: a booking paid through it finds the enquiry.
    const line = messages.filter((m) => m.enquiryId === id).at(-1)!
    expect(line.payLinkId).toBe(verdict.ok ? verdict.linkId : 'none')
    expect(res.body.data.message).toMatch(
      /^Hi Karthik, book Ceramic coating at Sample Car Care for .+ here: https:\/\//
    )
    expect(res.body.data.whatsAppUrl).toStartWith(
      'https://wa.me/919840011223?text='
    )
    expect(res.body.data.enquiry.status).toBe('replied')
    expect(res.body.data.messages.at(-1).body).toMatch(
      /^Pay link sent for .+ · Ceramic coating$/
    )
  })

  test('no OWN_LINK_SECRET: 503 OWN_LINK_OFF, and nothing written', async () => {
    const id = (await add()).body.data.enquiry.id
    const before = messages.length
    envValues.ownLinkSecret = null
    const res = await call('POST', `/${id}/pay-link`, 'operator', {
      serviceIds: [SERVICE],
      date: DAY,
    })
    expect(res.status).toBe(503)
    expect(res.body.code).toBe('OWN_LINK_OFF')
    expect(messages.length).toBe(before)
  })

  test('doorstep rides in the link; no phone means no WhatsApp', async () => {
    const id = (await add()).body.data.enquiry.id
    const res = await call('POST', `/${id}/pay-link`, 'operator', {
      serviceIds: [SERVICE],
      date: DAY,
      mode: 'doorstep',
    })
    expect(new URL(res.body.data.url).searchParams.get('mode')).toBe('doorstep')
    expect(res.body.data.whatsAppUrl).toBeNull()
    expect(
      (
        await call('POST', `/${id}/pay-link`, 'operator', {
          serviceIds: [],
          date: DAY,
        })
      ).status
    ).toBe(400)
  })
})

describe('Bring in a list (owner)', () => {
  const csv = (text: string) => Buffer.from(text).toString('base64')

  test('staff can’t', async () => {
    expect(
      (
        await call('POST', '/import/extract', 'operator', {
          name: 'a.csv',
          dataBase64: csv('Name\nA'),
        })
      ).status
    ).toBe(403)
    expect(
      (
        await call('POST', '/import/commit', 'operator', {
          batchId: 'batch-0001',
          rows: [],
        })
      ).status
    ).toBe(403)
  })

  test('reads the file, matches the columns and marks duplicates; nothing is stored', async () => {
    await add({ phone: '9840011223' })
    const file =
      'Customer Name,Mobile No,Car,Enquiry for,Remarks\nKarthik,98400 11223,Creta,Ceramic,\nAnu,9840099887,i20,Wash,Sat\nAnu again,9840099887,,,\nNo phone,,Swift,,\n'
    const res = await call('POST', '/import/extract', 'owner', {
      name: 'leads.csv',
      dataBase64: csv(file),
    })
    expect(res.status).toBe(200)
    expect(
      res.body.data.headers.map((h: { field: string }) => h.field)
    ).toEqual(['name', 'phone', 'car', 'service', 'note'])
    expect(
      res.body.data.rows.map((r: { duplicate: string | null }) => r.duplicate)
    ).toEqual(['enquiry', null, 'file', null])
    expect(res.body.data.counts).toEqual({
      rows: 4,
      ready: 2,
      duplicates: 2,
      noPhone: 1,
      unsure: 0,
    })
    expect(enquiries).toHaveLength(1)
  })

  test('a file with no name or phone column is said plainly', async () => {
    const res = await call('POST', '/import/extract', 'owner', {
      name: 'x.csv',
      dataBase64: csv('Car,Service\nCreta,Wash\n'),
    })
    expect([res.status, res.body.code]).toEqual([422, 'IMPORT_UNREADABLE'])
  })

  test('commit: duplicates left out, seen already, follow-ups gone by taken as sent; a resend adds nothing', async () => {
    await add({ phone: '9840011223' })
    const row = (extra: Record<string, unknown>) => ({
      name: 'A',
      phone: null,
      car: null,
      service: null,
      note: null,
      askedOn: null,
      followUp: null,
      ...extra,
    })
    const today = istDateKey(new Date())
    const body = {
      batchId: 'batch-0001',
      rows: [
        row({ phone: '9840011223' }),
        row({
          name: 'Anu',
          phone: '9840099887',
          askedOn: addDays(today, -3),
          followUp: addDays(today, -1),
        }),
        row({ name: 'Anu again', phone: '9840099887' }),
        row({ name: 'Mani', followUp: addDays(today, 2) }),
        row({ name: null }),
      ],
    }
    const res = await call('POST', '/import/commit', 'owner', body)
    expect(res.status).toBe(201)
    expect(res.body.data).toEqual({
      added: 2,
      duplicates: 2,
      skipped: 1,
      alreadyIn: 0,
    })
    const anu = enquiries.find((e) => e.contactName === 'Anu')!
    expect(anu).toMatchObject({ source: 'import', status: 'follow_up' })
    expect(anu.seenAt).toBeInstanceOf(Date)
    expect(anu.followUpSentAt).toBeInstanceOf(Date)
    expect(istDateKey(anu.createdAt as Date)).toBe(addDays(today, -3))
    const mani = enquiries.find((e) => e.contactName === 'Mani')!
    expect(mani).toMatchObject({ status: 'follow_up', followUpSentAt: null })
    const again = await call('POST', '/import/commit', 'owner', body)
    // Anu's phone is now open: a duplicate; Mani's row is already in.
    expect(again.body.data.added).toBe(0)
  })
})

describe('Stats', () => {
  test('the owner sees the booked value; staff get the same counts without it', async () => {
    const owner = await call('GET', '/stats?month=2026-11', 'owner')
    expect(owner.body.data).toMatchObject({
      month: '2026-11',
      total: 8,
      booked: 3,
      open: 4,
      conversionPct: 38,
      bookedValuePaise: 1_200_000,
      avgFirstReplyMins: 10,
      bySource: [
        { group: 'instagram', total: 4, booked: 0 },
        { group: 'call', total: 4, booked: 3 },
      ],
      lost: [{ reason: 'price', count: 1 }],
      previous: { month: '2026-10', total: 8, booked: 3 },
    })
    const staff = await call('GET', '/stats?month=2026-11', 'operator')
    expect(staff.status).toBe(200)
    expect(staff.body.data.bookedValuePaise).toBeUndefined()
    expect(staff.body.data.total).toBe(8)
    expect((await call('GET', '/stats?month=2026-13', 'owner')).status).toBe(
      400
    )
  })
})

describe('the follow-up sweep', () => {
  test('each due one claimed then pushed: to its seat, or the garage; the words carry nothing of theirs', async () => {
    const past = new Date(Date.now() - 60_000)
    enquiries.push(
      {
        id: uuid(),
        vendorId: GARAGE,
        status: 'follow_up',
        followUpAt: past,
        assignedUserId: PEOPLE.operator,
        contactName: 'Karthik',
        phone: '9840011223',
      },
      {
        id: uuid(),
        vendorId: GARAGE,
        status: 'new',
        followUpAt: past,
        contactName: 'Anu',
      },
      { id: uuid(), vendorId: GARAGE, status: 'booked', followUpAt: past },
      {
        id: uuid(),
        vendorId: GARAGE,
        status: 'follow_up',
        followUpAt: new Date(Date.now() + 3600_000),
      }
    )
    const summary = await enquiriesService.sweepFollowUps({ dryRun: false })
    expect(summary).toEqual({ enabled: true, sent: 2, failed: 0 })
    expect(pushes.map((p) => p.recipient)).toEqual([
      { audience: 'garage', vendorId: GARAGE, userId: PEOPLE.operator },
      { audience: 'garage', vendorId: GARAGE },
    ])
    for (const push of pushes) {
      expect(push.title).toBe('Time to follow up')
      expect(push.body).toBe('An enquiry is waiting for your call or message.')
      expect(push.url).toStartWith('/book/enquiries/')
    }
    // A second run sends nothing again.
    expect(await enquiriesService.sweepFollowUps({ dryRun: false })).toEqual({
      enabled: true,
      sent: 0,
      failed: 0,
    })
  })

  test('a dry run only counts', async () => {
    expect(await enquiriesService.sweepFollowUps({ dryRun: true })).toEqual({
      enabled: true,
      due: 0,
      sent: 0,
    })
  })
})
