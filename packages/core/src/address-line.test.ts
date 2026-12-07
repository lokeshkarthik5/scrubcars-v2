import { describe, expect, test } from 'bun:test'

import { addressWithCity } from './address-line'

describe('addressWithCity', () => {
  test('adds the city when the address has none', () => {
    expect(addressWithCity('12, Gandhi St, Adyar', 'Chennai')).toBe('12, Gandhi St, Adyar, Chennai')
  })

  test('does not repeat a city already at the end of the address', () => {
    expect(addressWithCity('880, Reply Road, Shillong', 'Shillong')).toBe('880, Reply Road, Shillong')
    expect(addressWithCity('12 Gandhi St, Adyar, chennai.', 'Chennai')).toBe('12 Gandhi St, Adyar, chennai.')
    expect(addressWithCity('12 Gandhi St Chennai', 'Chennai')).toBe('12 Gandhi St Chennai')
  })

  test('only the city as a whole word at the very end counts', () => {
    expect(addressWithCity('4, New Chennai Road', 'Chennai')).toBe('4, New Chennai Road, Chennai')
    expect(addressWithCity('9, Pondicherry', 'Cherry')).toBe('9, Pondicherry, Cherry')
  })

  test('either part missing', () => {
    expect(addressWithCity(null, 'Chennai')).toBe('Chennai')
    expect(addressWithCity('12, Gandhi St', undefined)).toBe('12, Gandhi St')
    expect(addressWithCity('  ', ' ')).toBe('')
  })
})
