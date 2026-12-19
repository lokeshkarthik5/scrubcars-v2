/**
 * A number first added as garage staff or a garage owner has an account with
 * no customer flag. Signing in to the customer app must make it a customer,
 * or every customer route (profile, addresses, bookings) answers "Customer
 * access required". Signing in to the garage app must not change the flag.
 *
 * Only the database (auth and members repositories) is stood in for.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test'

const { env } = await import('../../lib/env.js')
const { deriveOtpKey, otpDigest } = await import('../../lib/otp.js')
const { membersRepository } = await import('../members/members.repository.js')
const { authRepository } = await import('./auth.repository.js')
const { authService } = await import('./auth.service.js')

const STAFF_ID = 'e2e00000-0000-4000-8000-000000007101'
const STAFF_PHONE = '9000071111'
const CODE = '482913'

type Patchable = Record<string, unknown>
const originals: Array<[Patchable, string, unknown]> = []
function patch(target: object, key: string, value: unknown) {
  const object = target as Patchable
  originals.push([object, key, object[key]])
  object[key] = value
}

let account = { isCustomer: false, isVendorOwner: false }
let written: Array<Record<string, unknown>> = []

beforeAll(() => {
  const key = deriveOtpKey(env.jwtSecret)
  const row = (purpose: string) => ({
    id: 'otp-1',
    phone: STAFF_PHONE,
    otpCode: otpDigest(key, CODE, STAFF_PHONE, purpose),
    purpose,
    attempts: 0,
    verified: false,
    expiresAt: new Date(Date.now() + 60_000),
    createdAt: new Date(),
  })
  const user = () => ({
    id: STAFF_ID,
    name: 'Staff Person',
    phone: STAFF_PHONE,
    email: null,
    status: 'active',
    phoneVerified: true,
    deletedAt: null,
    ...account,
  })
  patch(authRepository, 'findUserByPhone', async () => user())
  patch(authRepository, 'updateUser', async (_id: string, data: Record<string, unknown>) => {
    written.push(data)
    return [{ ...user(), ...data }]
  })
  patch(authRepository, 'sumRecentOtpAttempts', async () => [{ value: 0 }])
  patch(authRepository, 'findLatestValidOtp', async (_phone: string, purpose: string) => row(purpose))
  patch(authRepository, 'claimOtpAttempt', async () => [{ attempts: 1 }])
  patch(authRepository, 'markOtpVerified', async () => [{ id: 'otp-1' }])
  patch(authRepository, 'createRefreshToken', async () => [])
  patch(membersRepository, 'hasActiveVendorSeat', async () => true)
  patch(membersRepository, 'listActiveVendorSeats', async () => [])
})

beforeEach(() => {
  account = { isCustomer: false, isVendorOwner: false }
  written = []
})

afterAll(() => {
  for (const [object, key, value] of originals.reverse()) object[key] = value
})

const signIn = (audience: 'customer' | 'vendor') =>
  authService.verifyOtp({ phone: STAFF_PHONE, otp: CODE, purpose: 'login', audience })

describe('signing in to the customer app with a staff-first account', () => {
  test('marks the account as a customer', async () => {
    await signIn('customer')
    expect(written).toEqual([{ phoneVerified: true, isCustomer: true }])
  })

  test('the session it returns is a customer session', async () => {
    const session = await signIn('customer')
    expect(session.user.isCustomer).toBe(true)
  })

  test('an account that is already a customer is left as it is', async () => {
    account = { isCustomer: true, isVendorOwner: false }
    await signIn('customer')
    expect(written).toEqual([{ phoneVerified: true }])
  })

  test('signing in to the garage app does not make anyone a customer', async () => {
    account = { isCustomer: false, isVendorOwner: true }
    await signIn('vendor')
    expect(written).toEqual([{ phoneVerified: true }])
  })
})

// D-04: a phone that stayed signed in to the customer app from before the
// sign-in rule never signs in again; it refreshes. The refresh must set the
// flag too, or Home keeps answering 403 CUSTOMER_REQUIRED.
describe('refreshing a customer-app session with a staff-first account', () => {
  let revoked: string[] = []
  beforeAll(() => {
    const user = () => ({
      id: STAFF_ID,
      name: 'Staff Person',
      phone: STAFF_PHONE,
      email: null,
      status: 'active',
      phoneVerified: true,
      deletedAt: null,
      ...account,
    })
    patch(authRepository, 'findActiveRefreshToken', async () => ({ id: 'rt-1', userId: STAFF_ID }))
    patch(authRepository, 'findUserById', async () => user())
    patch(authRepository, 'revokeRefreshToken', async (id: string) => {
      revoked.push(id)
      return []
    })
  })
  beforeEach(() => {
    revoked = []
  })

  test('the customer app’s refresh marks the account as a customer', async () => {
    const session = await authService.refreshSession('raw-token', 'customer')
    expect(written).toEqual([{ isCustomer: true }])
    expect(session.user.isCustomer).toBe(true)
    expect(revoked).toEqual(['rt-1'])
  })

  test('an account that is already a customer writes nothing', async () => {
    account = { isCustomer: true, isVendorOwner: false }
    const session = await authService.refreshSession('raw-token', 'customer')
    expect(written).toEqual([])
    expect(session.user.isCustomer).toBe(true)
  })

  test('the garage app’s refresh and the websites’ never make anyone a customer', async () => {
    account = { isCustomer: false, isVendorOwner: true }
    await authService.refreshSession('raw-token', 'vendor')
    await authService.refreshSession('raw-token')
    expect(written).toEqual([])
  })
})
