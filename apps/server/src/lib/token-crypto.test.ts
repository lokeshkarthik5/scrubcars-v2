import { describe, expect, test } from 'bun:test'
import { randomBytes } from 'node:crypto'
import {
  hashHandoffCode,
  keyId,
  newHandoffCode,
  openToken,
  sealToken,
  sealedWithCurrent,
  signCode,
  verifyCode,
} from './token-crypto.js'

const KEY_A = randomBytes(32)
const KEY_B = randomBytes(32)
const GARAGE = 'e2e00000-0000-4000-8000-000000008701'
const OTHER = 'e2e00000-0000-4000-8000-000000008702'
const IG = { vendorId: GARAGE, purpose: 'instagram_token' }

describe('sealed tokens (AES-256-GCM, versioned)', () => {
  test('seal then open gives the token back; the sealed form names the version and key', () => {
    const sealed = sealToken('EAAG-secret-token', [KEY_A], IG)
    expect(sealed).toStartWith(`v1.${keyId(KEY_A)}.`)
    expect(sealed.split('.')).toHaveLength(5)
    expect(sealed).not.toContain('EAAG')
    expect(openToken(sealed, [KEY_A], IG)).toBe('EAAG-secret-token')
  })

  test('a fresh IV each time: the same token seals differently', () => {
    expect(sealToken('same', [KEY_A], IG)).not.toBe(sealToken('same', [KEY_A], IG))
  })

  test('rotation: the old key still opens what it sealed while new ones use the new key', () => {
    const old = sealToken('token', [KEY_A], IG)
    const rotated = [KEY_B, KEY_A]
    expect(openToken(old, rotated, IG)).toBe('token')
    expect(sealedWithCurrent(old, rotated)).toBe(false)
    const fresh = sealToken('token', rotated, IG)
    expect(fresh).toStartWith(`v1.${keyId(KEY_B)}.`)
    expect(sealedWithCurrent(fresh, rotated)).toBe(true)
    // The old key dropped: what it sealed no longer opens (the garage reconnects).
    expect(openToken(old, [KEY_B], IG)).toBeNull()
  })

  test('bound to the garage and purpose: a row copied elsewhere does not open', () => {
    const sealed = sealToken('token', [KEY_A], IG)
    expect(openToken(sealed, [KEY_A], { vendorId: OTHER, purpose: 'instagram_token' })).toBeNull()
    expect(openToken(sealed, [KEY_A], { vendorId: GARAGE, purpose: 'whatsapp_token' })).toBeNull()
  })

  test('tampering, junk and nothing all answer null, never throw', () => {
    const sealed = sealToken('token', [KEY_A], IG)
    const parts = sealed.split('.')
    parts[4] = Buffer.from('xxxx').toString('base64url')
    expect(openToken(parts.join('.'), [KEY_A], IG)).toBeNull()
    expect(openToken('v2.abc.def.ghi.jkl', [KEY_A], IG)).toBeNull()
    expect(openToken('nonsense', [KEY_A], IG)).toBeNull()
    expect(openToken(null, [KEY_A], IG)).toBeNull()
    expect(openToken(sealed, [], IG)).toBeNull()
  })

  test('sealing needs a 32-byte key', () => {
    expect(() => sealToken('t', [], IG)).toThrow()
    expect(() => sealToken('t', [randomBytes(16)], IG)).toThrow()
  })
})

describe('signed codes (the Instagram login state)', () => {
  const now = new Date('2026-12-06T10:00:00Z')
  const later = new Date(now.getTime() + 15 * 60_000)

  test('a code verifies with its payload until it expires', () => {
    const code = signCode({ v: GARAGE, r: 'app' }, { keys: [KEY_A], purpose: 'instagram_login', expiresAt: later })
    expect(verifyCode(code, { keys: [KEY_A], purpose: 'instagram_login', now })).toEqual({
      ok: true,
      payload: expect.objectContaining({ v: GARAGE, r: 'app' }),
    })
    expect(verifyCode(code, { keys: [KEY_A], purpose: 'instagram_login', now: new Date(later.getTime() + 1) })).toEqual({
      ok: false,
      code: 'expired',
    })
  })

  test('another purpose, another key or an edit is a bad signature', () => {
    const code = signCode({ v: GARAGE }, { keys: [KEY_A], purpose: 'instagram_login', expiresAt: later })
    expect(verifyCode(code, { keys: [KEY_A], purpose: 'other', now })).toMatchObject({ ok: false, code: 'bad_signature' })
    expect(verifyCode(code, { keys: [KEY_B], purpose: 'instagram_login', now })).toMatchObject({ ok: false, code: 'bad_signature' })
    const [body, sig] = code.split('.') as [string, string]
    const forged = Buffer.from(JSON.stringify({ v: OTHER, x: 9_999_999_999 })).toString('base64url')
    expect(verifyCode(`${forged}.${sig}`, { keys: [KEY_A], purpose: 'instagram_login', now })).toMatchObject({ ok: false })
    expect(verifyCode(`${body}`, { keys: [KEY_A], purpose: 'instagram_login', now })).toMatchObject({ ok: false, code: 'malformed' })
    expect(verifyCode(undefined, { keys: [KEY_A], purpose: 'instagram_login', now })).toMatchObject({ ok: false, code: 'malformed' })
  })

  test('a code signed before a rotation still verifies with the previous key listed', () => {
    const code = signCode({ v: GARAGE }, { keys: [KEY_A], purpose: 'instagram_login', expiresAt: later })
    expect(verifyCode(code, { keys: [KEY_B, KEY_A], purpose: 'instagram_login', now })).toMatchObject({ ok: true })
  })
})

describe('handoff codes', () => {
  test('43 base64url characters; only the SHA-256 is kept', () => {
    const { code, hash } = newHandoffCode()
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hashHandoffCode(code)).toBe(hash)
    expect(newHandoffCode().code).not.toBe(code)
  })

  test('anything else has no hash', () => {
    expect(hashHandoffCode('short')).toBeNull()
    expect(hashHandoffCode(undefined)).toBeNull()
    expect(hashHandoffCode(`${'a'.repeat(42)}!`)).toBeNull()
  })
})
