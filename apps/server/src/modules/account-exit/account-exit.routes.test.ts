/**
 * Staff leave / delete-account requests (0084) through the real routes, auth
 * and tenant middleware, and the real leave and delete services; only the
 * database is stood in for (put back afterwards).
 *
 * The rules: any seat but the garage's owner asks, with a reason, and may
 * cancel until Detlio acts; a support session is refused. One open request
 * per kind. A delete request is refused while something has to finish
 * first. Admin approves (the leave or the delete runs for THAT person; a
 * blocked delete refuses the approval and the request stays open) or
 * declines with a note the person then sees; both are audited. The old
 * instant leave answers a garage app from before with 409.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test'

const { Hono } = await import('hono')
const { AppError } = await import('../../lib/errors.js')
const { signAccessToken, signAdminToken } = await import('../../lib/jwt.js')
const { membersRepository } = await import('../members/members.repository.js')
const { membersRoutes } = await import('../members/members.routes.js')
const { accountRepository } = await import('../account/account.repository.js')
const { refundsService } = await import('../refunds/refunds.service.js')
const { giftCreditService } = await import('../gift-credit/gift-credit.service.js')
const { giftsService } = await import('../gifts/gifts.service.js')
const { shineScoreService } = await import('../shine-score/shine-score.service.js')
const { accountExitRepository } = await import('./account-exit.repository.js')
const { accountExitRoutes, adminAccountExitRoutes } = await import('./account-exit.routes.js')
const { shownRequest } = await import('./account-exit.service.js')

const id = (n: number) => `e2e00000-0000-4000-8000-${String(n).padStart(12, '0')}`
const PEOPLE = { owner: id(5301), staff: id(5302), coAdmin: id(5303), superAdmin: id(5304) }
const GARAGE = id(5310)
const OTHER_GARAGE = id(5311)

type Seat = { id: string; userId: string; vendorId: string; role: 'vendor_admin' | 'vendor_operator' }
let seats: Seat[]

type Row = {
  id: string
  userId: string
  vendorId: string
  kind: 'leave' | 'delete'
  reason: string
  status: 'open' | 'cancelled' | 'approved' | 'declined'
  cancelledAt: Date | null
  teamNote: string | null
  decidedBy: string | null
  decidedAt: Date | null
  createdAt: Date
  updatedAt: Date
}
let requests: Row[]
let audits: Array<{ action: string; actor: { name: string }; kind: string; userId: string; detail: Record<string, unknown> }>
let anonymised: string[]
let openBookings: Array<{ id: string; status: string }>
let staffSeatReads: number

type Patchable = Record<string, unknown>
const originals: Array<[Patchable, string, unknown]> = []
function patch(target: object, key: string, value: unknown) {
  const object = target as Patchable
  originals.push([object, key, object[key]])
  object[key] = value
}

const isOpenOfKind = (r: Row, userId: string, vendorId: string, kind: string) =>
  r.userId === userId && r.kind === kind && r.status === 'open' && (kind === 'delete' || r.vendorId === vendorId)

beforeAll(() => {
  // The tenant middleware's reads.
  patch(membersRepository, 'listActiveVendorSeats', async (userId: string) => seats.filter((s) => s.userId === userId))
  patch(membersRepository, 'findActiveVendorSeat', async (vendorId: string, userId: string) =>
    seats.find((s) => s.vendorId === vendorId && s.userId === userId)
  )
  patch(membersRepository, 'findActivePlatformRow', async (userId: string) =>
    userId === PEOPLE.superAdmin ? { role: 'super_admin' } : undefined
  )
  patch(membersRepository, 'findUserById', async (userId: string) =>
    userId === PEOPLE.superAdmin ? { id: userId, name: 'Signed-in Sam', phone: '9000009999' } : undefined
  )
  patch(membersRepository, 'findVendorForSupport', async (vendorId: string) => (vendorId === GARAGE ? { id: vendorId } : undefined))
  patch(membersRepository, 'logInternalAccess', async () => undefined)
  // The leave service's.
  patch(membersRepository, 'findVendorById', async (vendorId: string) =>
    vendorId === GARAGE ? { id: GARAGE, ownerId: PEOPLE.owner } : undefined
  )
  patch(membersRepository, 'findMembership', async (vendorId: string, userId: string) =>
    seats.find((s) => s.vendorId === vendorId && s.userId === userId)
  )
  patch(membersRepository, 'deleteMembership', async (seatId: string) => {
    seats = seats.filter((s) => s.id !== seatId)
    return []
  })
  patch(membersRepository, 'countActiveVendorSeats', async (userId: string) => [
    { value: seats.filter((s) => s.userId === userId).length },
  ])
  patch(membersRepository, 'setVendorOwnerFlag', async () => [])

  // The delete service's.
  patch(accountRepository, 'findUser', async (userId: string) =>
    Object.values(PEOPLE).includes(userId) ? { id: userId, deletedAt: anonymised.includes(userId) ? new Date() : null } : undefined
  )
  patch(accountRepository, 'ownsGarage', async (userId: string) => userId === PEOPLE.owner)
  patch(accountRepository, 'hasStaffSeat', async () => {
    staffSeatReads += 1
    return true
  })
  patch(accountRepository, 'listOpenBookings', async () => openBookings)
  patch(accountRepository, 'hasOpenCheckout', async () => false)
  patch(accountRepository, 'listOpenClaims', async () => [])
  patch(accountRepository, 'anonymise', async (input: { userId: string }) => {
    anonymised.push(input.userId)
    seats = seats.filter((s) => s.userId !== input.userId)
    return { avatarKey: null, avatarUrl: null, endedBookingIds: [], shineScanIds: [] }
  })
  patch(refundsService, 'listOwedForUser', async () => [])
  patch(giftCreditService, 'availablePaise', async () => 0)
  patch(giftsService, 'unredeemedBought', async () => [])
  patch(shineScoreService, 'scheduleDeleteScans', () => undefined)

  // The requests themselves.
  patch(accountExitRepository, 'findGarage', async (vendorId: string) =>
    vendorId === GARAGE
      ? { id: GARAGE, businessName: 'Marina Auto Spa', ownerId: PEOPLE.owner }
      : vendorId === OTHER_GARAGE
        ? { id: OTHER_GARAGE, businessName: 'Adyar Car Care', ownerId: id(5399) }
        : null
  )
  patch(accountExitRepository, 'userName', async () => 'Selvi Raman')
  patch(accountExitRepository, 'listMine', async (userId: string, vendorId: string) =>
    requests
      .filter((r) => r.userId === userId && (r.vendorId === vendorId || r.kind === 'delete'))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
  )
  patch(accountExitRepository, 'insert', async (values: Pick<Row, 'userId' | 'vendorId' | 'kind' | 'reason'>) => {
    if (requests.some((r) => isOpenOfKind(r, values.userId, values.vendorId, values.kind))) return null
    const now = new Date(Date.now() + requests.length)
    const row: Row = {
      id: id(5320 + requests.length),
      status: 'open',
      cancelledAt: null,
      teamNote: null,
      decidedBy: null,
      decidedAt: null,
      createdAt: now,
      updatedAt: now,
      ...values,
    }
    requests.push(row)
    return row
  })
  patch(accountExitRepository, 'cancelOpen', async (userId: string, vendorId: string, kind: string, at: Date) => {
    const open = requests.find((r) => isOpenOfKind(r, userId, vendorId, kind))
    if (!open) return null
    Object.assign(open, { status: 'cancelled', cancelledAt: at })
    return open
  })
  patch(accountExitRepository, 'findById', async (requestId: string) => requests.find((r) => r.id === requestId) ?? null)
  patch(accountExitRepository, 'claim', async (requestId: string, decidedBy: string, at: Date) => {
    const row = requests.find((r) => r.id === requestId && r.status === 'open')
    if (!row) return null
    Object.assign(row, { status: 'approved', decidedBy, decidedAt: at })
    return { ...row }
  })
  patch(accountExitRepository, 'unclaim', async (requestId: string) => {
    const row = requests.find((r) => r.id === requestId && r.status === 'approved')
    if (row) Object.assign(row, { status: 'open', decidedBy: null, decidedAt: null })
  })
  patch(accountExitRepository, 'approveOthersOpen', async (userId: string, exceptId: string, decidedBy: string, at: Date) => {
    const others = requests.filter((r) => r.userId === userId && r.status === 'open' && r.id !== exceptId)
    for (const row of others) Object.assign(row, { status: 'approved', decidedBy, decidedAt: at })
    return others.length
  })
  patch(accountExitRepository, 'decline', async (requestId: string, note: string, decidedBy: string, at: Date) => {
    const row = requests.find((r) => r.id === requestId && r.status === 'open')
    if (!row) return null
    Object.assign(row, { status: 'declined', teamNote: note, decidedBy, decidedAt: at })
    return row
  })
  patch(
    accountExitRepository,
    'audit',
    async (action: string, actor: { name: string }, request: Row, _garage: string | null, detail: Record<string, unknown>) => {
      audits.push({ action, actor, kind: request.kind, userId: request.userId, detail })
    }
  )
  const adminRow = (r: Row) => ({
    request: r,
    garageName: r.vendorId === GARAGE ? 'Marina Auto Spa' : 'Adyar Car Care',
    personName: 'Selvi Raman',
    personPhone: '9000005302',
  })
  patch(accountExitRepository, 'listOpen', async () => requests.filter((r) => r.status === 'open').map(adminRow))
  patch(accountExitRepository, 'listOpenForGarage', async (vendorId: string) =>
    requests
      .filter((r) => r.vendorId === vendorId && r.status === 'open')
      .map((r) => ({
        ...adminRow(r),
        seatStatus: seats.some((s) => s.userId === r.userId && s.vendorId === r.vendorId) ? 'active' : null,
      }))
  )
})

beforeEach(() => {
  seats = [
    { id: id(5330), userId: PEOPLE.owner, vendorId: GARAGE, role: 'vendor_admin' },
    { id: id(5331), userId: PEOPLE.staff, vendorId: GARAGE, role: 'vendor_operator' },
    { id: id(5332), userId: PEOPLE.coAdmin, vendorId: GARAGE, role: 'vendor_admin' },
    { id: id(5333), userId: PEOPLE.staff, vendorId: OTHER_GARAGE, role: 'vendor_operator' },
  ]
  requests = []
  audits = []
  anonymised = []
  openBookings = []
  staffSeatReads = 0
})

afterAll(() => {
  for (const [object, key, value] of originals.reverse()) object[key] = value
})

const app = new Hono()
app.onError((err, c) =>
  err instanceof AppError
    ? c.json({ success: false, message: err.message, code: err.code }, err.statusCode as 400)
    : c.json({ success: false, message: String(err) }, 500)
)
app.route('/vendors/me/exit-requests', accountExitRoutes)
app.route('/vendors/me/members', membersRoutes)
app.route('/admin', adminAccountExitRoutes)

type Who = keyof typeof PEOPLE | 'breakGlass'

async function call(
  method: string,
  path: string,
  who: Who,
  body?: unknown,
  garage = GARAGE
): Promise<{ status: number; body: { code?: string; message?: string; data?: any } }> {
  const token =
    who === 'breakGlass'
      ? await signAdminToken()
      : await signAccessToken({ sub: PEOPLE[who], aud: 'vendor', isCustomer: false, isVendorOwner: true })
  const response = await app.request(path, {
    method,
    headers: { Cookie: `access_token=${token}`, 'content-type': 'application/json', 'X-Vendor-Id': garage },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  return { status: response.status, body: (await response.json()) as { code?: string; data?: any } }
}

const ask = (kind: 'leave' | 'delete', who: Who = 'staff', reason = 'Moving to another city', garage = GARAGE) =>
  call('POST', '/vendors/me/exit-requests', who, { kind, reason }, garage)

describe('the staff login asks', () => {
  test('a leave request with a reason, shown on the card, and cancelled', async () => {
    expect((await call('GET', '/vendors/me/exit-requests', 'staff')).body.data).toEqual({ leave: null, delete: null })
    const asked = await ask('leave')
    expect(asked.status).toBe(201)
    expect(asked.body.data).toMatchObject({ kind: 'leave', status: 'open', reason: 'Moving to another city' })
    expect((await call('GET', '/vendors/me/exit-requests', 'staff')).body.data).toMatchObject({
      leave: { status: 'open' },
      delete: null,
    })
    // Nothing happened yet: the seat is still there.
    expect(seats.some((s) => s.userId === PEOPLE.staff && s.vendorId === GARAGE)).toBe(true)

    const cancelled = await call('POST', '/vendors/me/exit-requests/cancel', 'staff', { kind: 'leave' })
    expect(cancelled.status).toBe(200)
    expect(cancelled.body.data).toMatchObject({ status: 'cancelled' })
    expect((await call('GET', '/vendors/me/exit-requests', 'staff')).body.data).toEqual({ leave: null, delete: null })
  })

  test('one open request per kind; nothing to cancel is a 409', async () => {
    await ask('leave')
    const again = await ask('leave')
    expect(again.status).toBe(409)
    expect(again.body.code).toBe('EXIT_ALREADY_REQUESTED')
    // A delete is its own kind.
    expect((await ask('delete')).status).toBe(201)
    // One delete per person, whichever garage they ask from.
    const fromOther = await ask('delete', 'staff', 'Leaving the trade', OTHER_GARAGE)
    expect(fromOther.body.code).toBe('EXIT_ALREADY_REQUESTED')
    // ...and the other garage's card shows it.
    expect((await call('GET', '/vendors/me/exit-requests', 'staff', undefined, OTHER_GARAGE)).body.data).toMatchObject({
      leave: null,
      delete: { status: 'open' },
    })
    await call('POST', '/vendors/me/exit-requests/cancel', 'staff', { kind: 'leave' })
    const nothing = await call('POST', '/vendors/me/exit-requests/cancel', 'staff', { kind: 'leave' })
    expect(nothing.status).toBe(409)
    expect(nothing.body.code).toBe('EXIT_REQUEST_NOT_OPEN')
  })

  test('a reason of 3 to 500 characters is required, and the kind must be known', async () => {
    expect((await ask('leave', 'staff', '  a ')).status).toBe(400)
    expect((await ask('leave', 'staff', 'x'.repeat(501))).status).toBe(400)
    expect((await call('POST', '/vendors/me/exit-requests', 'staff', { kind: 'quit', reason: 'Bye bye' })).status).toBe(400)
    expect(requests).toEqual([])
  })

  test('a co-admin who is not the owner may ask; the owner may not, nor a support session', async () => {
    expect((await ask('leave', 'coAdmin')).status).toBe(201)
    const owner = await ask('leave', 'owner')
    expect(owner.status).toBe(403)
    expect(owner.body.code).toBe('GARAGE_OWNER_CANNOT_EXIT')
    expect((await ask('delete', 'owner')).body.code).toBe('GARAGE_OWNER_CANNOT_EXIT')
    const support = await ask('leave', 'superAdmin')
    expect(support.status).toBe(403)
    expect(support.body.code).toBe('EXIT_REQUEST_SELF_ONLY')
    expect((await call('GET', '/vendors/me/exit-requests', 'superAdmin')).body.data).toEqual({ leave: null, delete: null })
    expect(requests.map((r) => r.userId)).toEqual([PEOPLE.coAdmin])
  })

  test('the delete sheet lists what has to finish first, without "ask from the garage app"; a blocked delete is not sent', async () => {
    openBookings = [{ id: id(5340), status: 'confirmed' }]
    const preview = await call('GET', '/vendors/me/exit-requests/deletion', 'staff')
    expect(preview.status).toBe(200)
    expect(preview.body.data.blockers.map((b: { code: string }) => b.code)).toEqual(['ACCOUNT_HAS_OPEN_BOOKING'])
    const refused = await ask('delete')
    expect(refused.status).toBe(409)
    expect(refused.body.code).toBe('ACCOUNT_HAS_OPEN_BOOKING')
    expect(requests).toEqual([])
    expect(staffSeatReads).toBe(0)

    openBookings = []
    expect((await call('GET', '/vendors/me/exit-requests/deletion', 'staff')).body.data).toEqual({ canDelete: true, blockers: [] })
  })
})

describe('the old instant endpoints', () => {
  test('DELETE /vendors/me/members/me answers a staff seat 409 and changes nothing; the owner keeps OWNER_IMMUTABLE', async () => {
    const refused = await call('DELETE', '/vendors/me/members/me', 'staff')
    expect(refused.status).toBe(409)
    expect(refused.body.code).toBe('LEAVE_NEEDS_REQUEST')
    expect(refused.body.message).toContain('Update the garage app')
    expect(seats.filter((s) => s.userId === PEOPLE.staff)).toHaveLength(2)
    expect((await call('DELETE', '/vendors/me/members/me', 'owner')).body.code).toBe('OWNER_IMMUTABLE')
  })
})

describe('Detlio decides', () => {
  test('admin lists the open requests, everywhere and on the garage page', async () => {
    await ask('leave')
    const all = await call('GET', '/admin/exit-requests', 'breakGlass')
    expect(all.status).toBe(200)
    expect(all.body.data).toMatchObject([
      { kind: 'leave', vendorId: GARAGE, garageName: 'Marina Auto Spa', personName: 'Selvi Raman', personPhone: '9000005302' },
    ])
    const page = await call('GET', `/admin/vendors/${GARAGE}/exit-requests`, 'breakGlass')
    expect(page.body.data).toMatchObject([{ kind: 'leave', onTeam: true, reason: 'Moving to another city' }])
    expect((await call('GET', '/admin/exit-requests', 'staff')).status).toBe(403)
  })

  test('approving a leave takes THAT person off this garage only, and is audited', async () => {
    const { body } = await ask('leave')
    const approved = await call('POST', `/admin/exit-requests/${body.data.id}/approve`, 'breakGlass', {})
    expect(approved.status).toBe(200)
    expect(approved.body.data).toMatchObject({ status: 'approved', alreadyOffTeam: false })
    expect(seats.filter((s) => s.userId === PEOPLE.staff).map((s) => s.vendorId)).toEqual([OTHER_GARAGE])
    expect(seats.some((s) => s.userId === PEOPLE.owner)).toBe(true)
    expect(audits).toMatchObject([{ action: 'staff_exit_approved', actor: { name: 'admin' }, kind: 'leave', userId: PEOPLE.staff }])
    // Done: no longer open, and a second approve is refused.
    const again = await call('POST', `/admin/exit-requests/${body.data.id}/approve`, 'breakGlass', {})
    expect(again.body.code).toBe('EXIT_REQUEST_NOT_OPEN')
  })

  test('a leave whose seat is already gone (removed from Team) just closes as approved', async () => {
    const { body } = await ask('leave')
    seats = seats.filter((s) => !(s.userId === PEOPLE.staff && s.vendorId === GARAGE))
    expect((await call('GET', `/admin/vendors/${GARAGE}/exit-requests`, 'breakGlass')).body.data).toMatchObject([
      { onTeam: false },
    ])
    const approved = await call('POST', `/admin/exit-requests/${body.data.id}/approve`, 'breakGlass', {})
    expect(approved.body.data).toMatchObject({ status: 'approved', alreadyOffTeam: true })
  })

  test('approving a delete that is blocked fails with the blocker, and the request stays open', async () => {
    const { body } = await ask('delete')
    openBookings = [{ id: id(5341), status: 'confirmed' }]
    const refused = await call('POST', `/admin/exit-requests/${body.data.id}/approve`, 'breakGlass', {})
    expect(refused.status).toBe(409)
    expect(refused.body.code).toBe('ACCOUNT_HAS_OPEN_BOOKING')
    expect(refused.body.message).toContain(`#${id(5341).slice(0, 8).toUpperCase()}`)
    expect(anonymised).toEqual([])
    expect(requests[0]).toMatchObject({ status: 'open', decidedBy: null })
    expect(audits).toEqual([])
    // The person can still cancel it.
    expect((await call('POST', '/vendors/me/exit-requests/cancel', 'staff', { kind: 'delete' })).status).toBe(200)
  })

  test('approving a delete deletes THAT person (not the admin), closes their other open requests, and is audited', async () => {
    await ask('leave', 'staff', 'Leaving soon', OTHER_GARAGE)
    const { body } = await ask('delete')
    const approved = await call('POST', `/admin/exit-requests/${body.data.id}/approve`, 'breakGlass', {})
    expect(approved.status).toBe(200)
    expect(approved.body.data).toMatchObject({ kind: 'delete', status: 'approved' })
    expect(anonymised).toEqual([PEOPLE.staff])
    expect(seats.some((s) => s.userId === PEOPLE.staff)).toBe(false)
    expect(requests.every((r) => r.status === 'approved')).toBe(true)
    expect(audits).toMatchObject([{ action: 'staff_exit_approved', kind: 'delete', userId: PEOPLE.staff, detail: { otherRequestsClosed: 1 } }])
    // The approval skips only the "ask Detlio" check: the staff seat isn't read.
    expect(staffSeatReads).toBe(0)
  })

  test('only the owner approves a delete; any admin approves a leave or declines', async () => {
    // Signed-in Sam is a platform admin but not the owner.
    const del = (await ask('delete')).body.data
    const refused = await call('POST', `/admin/exit-requests/${del.id}/approve`, 'superAdmin', {})
    expect(refused.status).toBe(403)
    expect(refused.body.code).toBe('ADMIN_OWNER_ONLY')
    expect(anonymised).toEqual([])
    expect(requests.find((r) => r.id === del.id)).toMatchObject({ status: 'open', decidedBy: null })
    expect(audits).toEqual([])
    const declined = await call('POST', `/admin/exit-requests/${del.id}/decline`, 'superAdmin', { note: 'Call us first.' })
    expect(declined.status).toBe(200)

    const leave = (await ask('leave')).body.data
    expect((await call('POST', `/admin/exit-requests/${leave.id}/approve`, 'superAdmin', {})).status).toBe(200)
  })

  test('declining needs a note; the person sees it on their card and can ask again', async () => {
    const { body } = await ask('leave')
    expect((await call('POST', `/admin/exit-requests/${body.data.id}/decline`, 'breakGlass', { note: ' ' })).status).toBe(400)
    const declined = await call('POST', `/admin/exit-requests/${body.data.id}/decline`, 'breakGlass', {
      note: 'Please finish this week’s jobs first.',
    })
    expect(declined.status).toBe(200)
    expect(declined.body.data).toMatchObject({ status: 'declined', teamNote: 'Please finish this week’s jobs first.' })
    expect(seats.filter((s) => s.userId === PEOPLE.staff)).toHaveLength(2)
    expect(audits).toMatchObject([{ action: 'staff_exit_declined', kind: 'leave', detail: { note: 'Please finish this week’s jobs first.' } }])

    expect((await call('GET', '/vendors/me/exit-requests', 'staff')).body.data).toMatchObject({
      leave: { status: 'declined', teamNote: 'Please finish this week’s jobs first.' },
    })
    expect((await ask('leave')).status).toBe(201)
    expect((await call('GET', '/vendors/me/exit-requests', 'staff')).body.data.leave).toMatchObject({ status: 'open' })
    // A decided request can't be declined again.
    expect((await call('POST', `/admin/exit-requests/${body.data.id}/decline`, 'breakGlass', { note: 'No' })).body.code).toBe(
      'EXIT_REQUEST_NOT_OPEN'
    )
  })

  test('an unknown request is a 404, and the person cannot reach the admin routes', async () => {
    expect((await call('POST', `/admin/exit-requests/${id(5399)}/approve`, 'breakGlass', {})).status).toBe(404)
    const { body } = await ask('leave')
    expect((await call('POST', `/admin/exit-requests/${body.data.id}/approve`, 'staff', {})).status).toBe(403)
    expect(seats.filter((s) => s.userId === PEOPLE.staff)).toHaveLength(2)
  })
})

describe('shownRequest', () => {
  const base = { userId: PEOPLE.staff, vendorId: GARAGE, reason: 'Moving', cancelledAt: null, teamNote: null, updatedAt: new Date() }
  const now = new Date('2026-12-05T10:00:00Z')
  test('the open one, else a decline from the last 30 days, else nothing', () => {
    const declined = { ...base, id: 'b', kind: 'leave' as const, status: 'declined' as const, teamNote: 'No', decidedBy: 'Sam', decidedAt: new Date('2026-12-01T10:00:00Z'), createdAt: new Date('2026-11-30T10:00:00Z') }
    expect(shownRequest([declined], 'leave', now)?.id).toBe('b')
    expect(shownRequest([declined], 'leave', new Date('2027-01-05T10:00:00Z'))).toBeNull()
    const cancelled = { ...declined, id: 'c', status: 'cancelled' as const, teamNote: null, decidedBy: null, decidedAt: null, createdAt: new Date('2026-12-02T10:00:00Z') }
    expect(shownRequest([cancelled, declined], 'leave', now)).toBeNull()
    expect(shownRequest([cancelled, declined], 'delete', now)).toBeNull()
  })
})
