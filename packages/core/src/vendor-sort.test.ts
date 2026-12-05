import { describe, expect, it } from 'bun:test'
import { parseVendorSort, VENDOR_SORTS } from './vendor-sort'

describe('parseVendorSort', () => {
  it('reads every sort the list takes, Soonest available included', () => {
    for (const sort of VENDOR_SORTS) expect(parseVendorSort(sort)).toBe(sort)
    expect(parseVendorSort('soonest')).toBe('soonest')
  })

  it('none, or one it does not know, is null', () => {
    expect(parseVendorSort(undefined)).toBeNull()
    expect(parseVendorSort(null)).toBeNull()
    expect(parseVendorSort('')).toBeNull()
    expect(parseVendorSort('fastest')).toBeNull()
    expect(parseVendorSort('Soonest')).toBeNull()
  })

  it('a route param given twice: the first', () => {
    expect(parseVendorSort(['soonest', 'rating'])).toBe('soonest')
  })
})
