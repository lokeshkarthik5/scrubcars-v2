/**
 * The online payment fee for a garage's own customers (owner decision,
 * 6 Dec 2026; 0087).
 *
 * Detlio takes its normal commission on the customers it brings
 * (lib/commission.ts). When a garage sends one of its OWN customers (someone
 * who found it on Instagram, WhatsApp or by phone) a Detlio pay link, the
 * online booking that comes of it is charged an "online payment fee" instead
 * of commission: a per-garage rate (`vendors.own_link_fee_bps`, 0–10%, set by
 * admin), or OWN_LINK_FEE_DEFAULT_BPS (300 = 3%) when the garage has none.
 * It is never called commission, to a garage or anyone. Razorpay's own charge
 * is Detlio's cost either way.
 *
 * The link is the garage's checkout URL with `?own=<token>`: a token signed
 * with OWN_LINK_SECRET (HMAC-SHA256), naming the garage, the link's own id
 * and an expiry 14 days out (and the enquiry it was sent from, when there is
 * one). The booking it pays for keeps the link's id (unique), so a link pays
 * for one booking only.
 *
 * A token that doesn't hold up (missing secret, malformed, tampered,
 * expired, another garage's, already used) never stops the checkout: the
 * booking is an ordinary one with ordinary commission, and only a code is
 * logged. Nor does a good token help a customer Detlio brought: if the
 * customer's phone already has a paid booking at this garage that was not
 * made through an own link, commission applies (the same anti-bypass idea
 * as Garage Book's decision 5).
 *
 * Pure: the caller passes the secret, the clock and the rows.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { normalisePhone } from './leads.js'

/** How long a pay link works after it is made. */
export const OWN_LINK_TTL_DAYS = 14

/** The fee, at most: 10% (the columns' CHECKs say the same). */
export const OWN_LINK_MAX_BPS = 1000

/** The default when OWN_LINK_FEE_DEFAULT_BPS is unset or not a whole number in range: 3%. */
export const OWN_LINK_DEFAULT_BPS = 300

/** A secret shorter than this is no secret: the links are off. */
export const OWN_LINK_SECRET_MIN_LENGTH = 32

/** A token longer than this is not one of ours (the API refuses longer bodies anyway). */
export const OWN_LINK_TOKEN_MAX_LENGTH = 400

const DAY_MS = 24 * 60 * 60 * 1000
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const LINK_ID_RE = /^[A-Za-z0-9_-]{16,32}$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
// Bound into every signature, so a token can never be another HMAC of ours.
const PURPOSE = 'detlio-own-link.v1'

import type { BookingFeeKind } from '../db/schema.js'
export type { BookingFeeKind }

/** OWN_LINK_SECRET, or null (links off) when it is unset or too short. */
export function readOwnLinkSecret(raw: string | undefined): string | null {
  const secret = raw?.trim() ?? ''
  return secret.length >= OWN_LINK_SECRET_MIN_LENGTH ? secret : null
}

/** OWN_LINK_FEE_DEFAULT_BPS: a whole number 0–1000, else 300. */
export function parseOwnLinkDefaultBps(raw: string | undefined): number {
  const text = raw?.trim() ?? ''
  if (!/^\d{1,4}$/.test(text)) return OWN_LINK_DEFAULT_BPS
  const value = Number(text)
  return value <= OWN_LINK_MAX_BPS ? value : OWN_LINK_DEFAULT_BPS
}

/** Basis points as a percent number: 300 → 3, 250 → 2.5. */
export function percentFromBps(bps: number): number {
  return bps / 100
}

/**
 * A percent as typed in admin ("2.5", 3) to basis points, or null when it is
 * not 0–10 with at most two decimals.
 */
export function bpsFromPercent(percent: number): number | null {
  if (!Number.isFinite(percent) || percent < 0 || percent > OWN_LINK_MAX_BPS / 100) return null
  const bps = Math.round(percent * 100)
  // More than two decimals ("2.555") is not a rate anyone set on purpose.
  if (Math.abs(bps - percent * 100) > 1e-6) return null
  return bps
}

/** The garage's rate: its own, or the default. */
export function garageOwnLinkBps(garageBps: number | null | undefined, defaultBps: number): number {
  return typeof garageBps === 'number' && garageBps >= 0 && garageBps <= OWN_LINK_MAX_BPS ? garageBps : defaultBps
}

/**
 * The fee on an amount in paise, rounded to the paisa (half up). Integer
 * maths, so ₹14,999 at 3% is exactly ₹449.97.
 */
export function ownLinkFeePaise(amountPaise: number, bps: number): number {
  if (amountPaise <= 0 || bps <= 0) return 0
  return Math.round((amountPaise * bps) / 10_000)
}

// ─── The signed link ────────────────────────────────────────────────────────

/** What a pay link is for. Only the garage, the enquiry and the expiry are signed. */
export interface OwnLinkInput {
  vendorId: string
  /** The enquiry it was sent from (Garage Book's Enquiries), when there is one. */
  enquiryId?: string | null
  /** The services to open checkout on, in order. */
  serviceIds: string[]
  /** The day to open the picker on, YYYY-MM-DD (IST). */
  date?: string | null
  /** A time to open with chosen, an ISO instant. */
  slot?: string | null
  /** At garage (the default), doorstep or pickup & drop. */
  mode?: 'dropin' | 'doorstep' | 'pickup' | null
}

interface Payload {
  /** The garage. */
  v: string
  /** The link's own id. */
  j: string
  /** Expiry, seconds since the epoch. */
  x: number
  /** The enquiry, when there is one. */
  e?: string
}

const b64url = (buf: Buffer) => buf.toString('base64url')

function sign(secret: string, body: string): Buffer {
  return createHmac('sha256', secret).update(`${PURPOSE}.${body}`).digest()
}

/** A fresh link id: 16 random bytes, 22 characters. */
export function newOwnLinkId(): string {
  return b64url(randomBytes(16))
}

/** The token for a link: `<payload>.<signature>`, both base64url. */
export function ownLinkToken(
  input: { vendorId: string; enquiryId?: string | null; linkId: string; expiresAt: Date },
  secret: string
): string {
  const payload: Payload = {
    v: input.vendorId,
    j: input.linkId,
    x: Math.floor(input.expiresAt.getTime() / 1000),
    ...(input.enquiryId ? { e: input.enquiryId } : {}),
  }
  const body = b64url(Buffer.from(JSON.stringify(payload)))
  return `${body}.${b64url(sign(secret, body))}`
}

/** The checkout path for a link: `/book/<garage>?service=…&date=…&slot=…&mode=…&own=…`. */
export function ownLinkPath(input: OwnLinkInput, token: string): string {
  const params = new URLSearchParams()
  if (input.serviceIds.length > 0) params.set('service', input.serviceIds.join(','))
  if (input.date) params.set('date', input.date)
  if (input.slot) params.set('slot', input.slot)
  if (input.mode && input.mode !== 'dropin') params.set('mode', input.mode)
  params.set('own', token)
  return `/book/${input.vendorId}?${params.toString()}`
}

export interface SignedOwnLink {
  /** The whole link, on the customer site. */
  url: string
  token: string
  linkId: string
  expiresAt: Date
}

/**
 * Make a pay link for one of the garage's own customers: what the Enquiries
 * pay-link endpoint (and the garage's own-link route) send. Throws on input
 * that isn't a link anyone could use (the routes validate first).
 */
export function signOwnLink(
  input: OwnLinkInput,
  now: Date,
  options: { secret: string; siteUrl: string; linkId?: string }
): SignedOwnLink {
  if (!UUID_RE.test(input.vendorId)) throw new Error('signOwnLink: vendorId must be a uuid')
  if (input.enquiryId && !UUID_RE.test(input.enquiryId)) throw new Error('signOwnLink: enquiryId must be a uuid')
  if (input.serviceIds.some((id) => !UUID_RE.test(id))) throw new Error('signOwnLink: serviceIds must be uuids')
  if (input.date && !DATE_RE.test(input.date)) throw new Error('signOwnLink: date must be YYYY-MM-DD')
  if (input.slot && Number.isNaN(Date.parse(input.slot))) throw new Error('signOwnLink: slot must be an ISO time')
  const linkId = options.linkId ?? newOwnLinkId()
  if (!LINK_ID_RE.test(linkId)) throw new Error('signOwnLink: bad link id')
  const expiresAt = new Date(now.getTime() + OWN_LINK_TTL_DAYS * DAY_MS)
  const token = ownLinkToken({ vendorId: input.vendorId, enquiryId: input.enquiryId, linkId, expiresAt }, options.secret)
  return { url: `${options.siteUrl.replace(/\/+$/, '')}${ownLinkPath(input, token)}`, token, linkId, expiresAt }
}

/** Why a token was not taken. Logged as a code; never shown to the customer. */
export type OwnLinkRefusal =
  | 'own_link_off'
  | 'own_link_malformed'
  | 'own_link_bad_signature'
  | 'own_link_expired'
  | 'own_link_other_garage'
  | 'own_link_used'
  | 'own_link_detlio_customer'

export type OwnLinkVerdict =
  | { ok: true; vendorId: string; linkId: string; enquiryId: string | null; expiresAt: Date }
  | { ok: false; code: OwnLinkRefusal }

/** Check a token's signature, shape and expiry. Whose garage it is, and whether it was used, are the caller's. */
export function verifyOwnLink(token: string | null | undefined, now: Date, secret: string | null): OwnLinkVerdict {
  if (!secret) return { ok: false, code: 'own_link_off' }
  if (typeof token !== 'string' || token.length === 0 || token.length > OWN_LINK_TOKEN_MAX_LENGTH) {
    return { ok: false, code: 'own_link_malformed' }
  }
  const parts = token.split('.')
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]+$/.test(parts[1])) {
    return { ok: false, code: 'own_link_malformed' }
  }
  const [body, signature] = parts
  const expected = sign(secret, body)
  const given = Buffer.from(signature, 'base64url')
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { ok: false, code: 'own_link_bad_signature' }
  }
  let payload: Partial<Payload>
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<Payload>
  } catch {
    return { ok: false, code: 'own_link_malformed' }
  }
  if (
    typeof payload !== 'object' ||
    payload === null ||
    typeof payload.v !== 'string' ||
    !UUID_RE.test(payload.v) ||
    typeof payload.j !== 'string' ||
    !LINK_ID_RE.test(payload.j) ||
    typeof payload.x !== 'number' ||
    !Number.isInteger(payload.x) ||
    (payload.e !== undefined && (typeof payload.e !== 'string' || !UUID_RE.test(payload.e)))
  ) {
    return { ok: false, code: 'own_link_malformed' }
  }
  const expiresAt = new Date(payload.x * 1000)
  if (expiresAt.getTime() <= now.getTime()) return { ok: false, code: 'own_link_expired' }
  return { ok: true, vendorId: payload.v.toLowerCase(), linkId: payload.j, enquiryId: payload.e ?? null, expiresAt }
}

// ─── Which fee a checkout carries ───────────────────────────────────────────

export type CheckoutFee =
  | { kind: 'own_link'; rateBps: number; linkId: string }
  | { kind: 'commission'; refusal: OwnLinkRefusal | null }

/**
 * The fee a checkout carries, from its token's verdict and what the database
 * says about it: the online payment fee at the garage's rate when the link
 * is good, this garage's, unused, and the customer isn't one Detlio brought
 * here; commission otherwise, with the reason (null when there was no link).
 */
export function checkoutFee(input: {
  verdict: OwnLinkVerdict | null
  vendorId: string
  /** The link already paid for a booking. */
  used: boolean
  /** The customer's phone (or account) has a paid commission booking at this garage. */
  detlioCustomer: boolean
  garageBps: number | null
  defaultBps: number
}): CheckoutFee {
  const { verdict } = input
  if (!verdict) return { kind: 'commission', refusal: null }
  if (!verdict.ok) return { kind: 'commission', refusal: verdict.code }
  if (verdict.vendorId !== input.vendorId.toLowerCase()) return { kind: 'commission', refusal: 'own_link_other_garage' }
  if (input.used) return { kind: 'commission', refusal: 'own_link_used' }
  if (input.detlioCustomer) return { kind: 'commission', refusal: 'own_link_detlio_customer' }
  return { kind: 'own_link', rateBps: garageOwnLinkBps(input.garageBps, input.defaultBps), linkId: verdict.linkId }
}

/**
 * How far back a customer reach request or a repair-quote request a customer
 * sent the garage (or its branch group) through Detlio makes them one Detlio
 * brought, even if they never paid (owner, 6 Dec 2026: Detlio-brought
 * customers always pay commission).
 */
export const DETLIO_CUSTOMER_WINDOW_DAYS = 180

/** Why a customer counts as one Detlio brought: the log's code, never shown to anyone. */
export type DetlioCustomerReason = 'paid_booking' | 'request' | 'repair_quote'

/**
 * The ways one phone number may be written on an account: its ten digits,
 * with +91, 91 or a leading 0. Matched exactly against users.phone (indexed)
 * rather than normalising every row. None for no usable number (a deleted
 * account's placeholder, say).
 */
export function phoneVariants(phone: string | null | undefined): string[] {
  const digits = normalisePhone(phone)
  if (!digits || digits.length !== 10) return []
  return [digits, `+91${digits}`, `91${digits}`, `0${digits}`]
}

/**
 * The fee a booking copied from another carries (a reschedule, a Guarantee
 * redo): the same kind and rate, never re-read from the garage's setting.
 * The pay link's id stays on the booking it paid for.
 */
export function carriedFee(source: { feeKind: BookingFeeKind; feeRateBps: number | null }): {
  feeKind: BookingFeeKind
  feeRateBps: number | null
} {
  return source.feeKind === 'own_link'
    ? { feeKind: 'own_link', feeRateBps: source.feeRateBps ?? 0 }
    : { feeKind: 'commission', feeRateBps: null }
}
