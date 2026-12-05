import { describe, expect, test } from 'bun:test'
import { parseOwnLinkPercent } from './own-link-fee'

describe('parseOwnLinkPercent', () => {
  test('0–10 with at most two decimals', () => {
    expect(parseOwnLinkPercent('3')).toBe(3)
    expect(parseOwnLinkPercent(' 2.5 ')).toBe(2.5)
    expect(parseOwnLinkPercent('2.75')).toBe(2.75)
    expect(parseOwnLinkPercent('0')).toBe(0)
    expect(parseOwnLinkPercent('10')).toBe(10)
  })

  test('an empty box is the default', () => {
    expect(parseOwnLinkPercent('')).toBeNull()
    expect(parseOwnLinkPercent('   ')).toBeNull()
  })

  test('anything else cannot be saved', () => {
    for (const text of ['10.5', '11', '-1', '2.555', 'abc', '3%', '1e1', '.5']) {
      expect(parseOwnLinkPercent(text)).toBeUndefined()
    }
  })
})
