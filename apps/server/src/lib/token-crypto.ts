/**
 * Secrets at rest and short-lived signed codes for Enquiries' Meta
 * connections (0089). Pure: the keys and the clock are passed in.
 *
 * Tokens (a garage's Instagram or WhatsApp access token, a WhatsApp number's
 * PIN) are sealed with AES-256-GCM under META_TOKEN_KEY, as
 *
 *   v1.<key id>.<iv>.<tag>.<ciphertext>        (base64url parts)
 *
 * The key id is the first 8 hex of SHA-256(key), so a sealed value names the
 * key that opens it: rotating is "set META_TOKEN_KEY to the new key and
 * META_TOKEN_KEY_PREVIOUS to the old one", and every token still opens while
 * new ones are sealed with the new key. A value under a key that is no longer
 * set doesn't open (the garage reconnects). The garage's id and the channel
 * are bound in as associated data, so a sealed token copied to another row
 * doesn't open either.
 *
 * Signed codes (the Instagram login's `state`) are `<payload>.<HMAC>`, the
 * HMAC keyed by a key derived from META_TOKEN_KEY for that purpose only.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const VERSION = 'v1'
const IV_BYTES = 12
const TAG_BYTES = 16

const b64url = (buf: Buffer) => buf.toString('base64url')
const B64URL = /^[A-Za-z0-9_-]+$/

/** The first 8 hex of SHA-256(key): which key sealed a value. */
export function keyId(key: Buffer): string {
  return createHash('sha256').update(key).digest('hex').slice(0, 8)
}

function assertKeys(keys: readonly Buffer[]) {
  if (keys.length === 0 || keys.some((key) => key.length !== 32)) {
    throw new Error('token-crypto: keys must be 32 bytes, the current one first')
  }
}

/** What a sealed value is bound to: opening it anywhere else fails. */
export interface SealContext {
  vendorId: string
  /** 'instagram', 'whatsapp', 'whatsapp-pin'… */
  purpose: string
}

const aad = (context: SealContext) => Buffer.from(`detlio-meta-token.${VERSION}.${context.vendorId}.${context.purpose}`)

/** Seal a secret under the current key (the first). */
export function sealToken(plain: string, keys: readonly Buffer[], context: SealContext): string {
  assertKeys(keys)
  const key = keys[0]!
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES })
  cipher.setAAD(aad(context))
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return [VERSION, keyId(key), b64url(iv), b64url(cipher.getAuthTag()), b64url(body)].join('.')
}

/**
 * Open a sealed secret with whichever of the keys sealed it, or null when it
 * can't be opened (malformed, an unknown version or key, tampered with, or
 * sealed for another garage or purpose).
 */
export function openToken(sealed: string | null | undefined, keys: readonly Buffer[], context: SealContext): string | null {
  if (typeof sealed !== 'string' || keys.length === 0) return null
  const parts = sealed.split('.')
  if (parts.length !== 5) return null
  const [version, id, iv, tag, body] = parts as [string, string, string, string, string]
  if (version !== VERSION || !/^[0-9a-f]{8}$/.test(id)) return null
  if (![iv, tag, body].every((part) => B64URL.test(part))) return null
  const key = keys.find((candidate) => candidate.length === 32 && keyId(candidate) === id)
  if (!key) return null
  const ivBuf = Buffer.from(iv, 'base64url')
  const tagBuf = Buffer.from(tag, 'base64url')
  if (ivBuf.length !== IV_BYTES || tagBuf.length !== TAG_BYTES) return null
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, ivBuf, { authTagLength: TAG_BYTES })
    decipher.setAAD(aad(context))
    decipher.setAuthTag(tagBuf)
    return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

/** Whether a sealed value was sealed with the current key (else it is worth re-sealing). */
export function sealedWithCurrent(sealed: string, keys: readonly Buffer[]): boolean {
  return keys.length > 0 && sealed.split('.')[1] === keyId(keys[0]!)
}

// ─── Signed codes ────────────────────────────────────────────────────────────

/** A key for one purpose, derived from the current token key (never the key itself). */
function purposeKey(key: Buffer, purpose: string): Buffer {
  return createHmac('sha256', key).update(`detlio-meta-sign.${purpose}`).digest()
}

/**
 * `<payload>.<signature>`, both base64url: the payload is JSON with its
 * expiry (`x`, seconds since the epoch) added.
 */
export function signCode(
  payload: Record<string, unknown>,
  options: { keys: readonly Buffer[]; purpose: string; expiresAt: Date }
): string {
  assertKeys(options.keys)
  const body = b64url(Buffer.from(JSON.stringify({ ...payload, x: Math.floor(options.expiresAt.getTime() / 1000) })))
  const signature = createHmac('sha256', purposeKey(options.keys[0]!, options.purpose)).update(body).digest()
  return `${body}.${b64url(signature)}`
}

export type CodeVerdict<T> = { ok: true; payload: T } | { ok: false; code: 'malformed' | 'bad_signature' | 'expired' }

/** Check a signed code against any of the keys (a rotation mid-login still works). */
export function verifyCode<T extends Record<string, unknown>>(
  code: string | null | undefined,
  options: { keys: readonly Buffer[]; purpose: string; now: Date }
): CodeVerdict<T> {
  if (typeof code !== 'string' || code.length === 0 || code.length > 2000) return { ok: false, code: 'malformed' }
  const parts = code.split('.')
  if (parts.length !== 2 || !B64URL.test(parts[0]!) || !B64URL.test(parts[1]!)) return { ok: false, code: 'malformed' }
  const [body, signature] = parts as [string, string]
  const given = Buffer.from(signature, 'base64url')
  const good = options.keys.some((key) => {
    const expected = createHmac('sha256', purposeKey(key, options.purpose)).update(body).digest()
    return expected.length === given.length && timingSafeEqual(expected, given)
  })
  if (!good) return { ok: false, code: 'bad_signature' }
  let payload: T & { x?: unknown }
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T & { x?: unknown }
  } catch {
    return { ok: false, code: 'malformed' }
  }
  if (typeof payload !== 'object' || payload === null || typeof payload.x !== 'number') {
    return { ok: false, code: 'malformed' }
  }
  if (payload.x * 1000 <= options.now.getTime()) return { ok: false, code: 'expired' }
  return { ok: true, payload }
}

// ─── One-time handoff codes ──────────────────────────────────────────────────

/** A fresh one-time code (32 random bytes) and the SHA-256 that is all the database keeps. */
export function newHandoffCode(): { code: string; hash: string } {
  const code = b64url(randomBytes(32))
  return { code, hash: hashHandoffCode(code)! }
}

/** SHA-256 hex of a handoff code, or null for something that isn't one. */
export function hashHandoffCode(code: string | null | undefined): string | null {
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(code)) return null
  return createHash('sha256').update(code).digest('hex')
}
