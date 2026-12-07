import { afterEach, describe, expect, test } from 'bun:test'

import { createGeoSessionToken } from './geo'

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('createGeoSessionToken', () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
  afterEach(() => {
    if (real) Object.defineProperty(globalThis, 'crypto', real)
  })

  test('uses crypto.randomUUID where there is one (the web)', () => {
    expect(createGeoSessionToken()).toMatch(UUID_V4)
  })

  test('still makes a token where there is no crypto (the phone apps)', () => {
    Object.defineProperty(globalThis, 'crypto', {
      value: undefined,
      configurable: true,
      writable: true,
    })
    const a = createGeoSessionToken()
    const b = createGeoSessionToken()
    expect(a).toMatch(UUID_V4)
    expect(a).not.toBe(b)
  })
})
