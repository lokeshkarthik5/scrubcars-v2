import { describe, expect, test } from 'bun:test'

import { addressWithCity, withPincode } from './address-line'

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

  test('a city before a trailing pincode is not repeated (B7)', () => {
    expect(addressWithCity('12, Gandhi St, Chennai, 600020', 'Chennai')).toBe('12, Gandhi St, Chennai, 600020')
    expect(addressWithCity('12 Gandhi St, Chennai - 600020', 'Chennai')).toBe('12 Gandhi St, Chennai - 600020')
    expect(addressWithCity('12 Gandhi St, Chennai 600020', 'chennai')).toBe('12 Gandhi St, Chennai 600020')
  })

  test('a saved address with only a pincode still gets its city once', () => {
    expect(addressWithCity('12, Gandhi St, Adyar, 600020', 'Chennai')).toBe('12, Gandhi St, Adyar, 600020, Chennai')
  })

  test('a trailing comma is not doubled', () => {
    expect(addressWithCity('12, Gandhi St,', 'Chennai')).toBe('12, Gandhi St, Chennai')
  })

  test('either part missing', () => {
    expect(addressWithCity(null, 'Chennai')).toBe('Chennai')
    expect(addressWithCity('12, Gandhi St', undefined)).toBe('12, Gandhi St')
    expect(addressWithCity('  ', ' ')).toBe('')
  })
})

describe('withPincode', () => {
  test('adds the pincode when the line has none', () => {
    expect(withPincode('12, Gandhi St, Chennai', '600020')).toBe('12, Gandhi St, Chennai, 600020')
    expect(withPincode('12, Gandhi St, Chennai', '600020', ' · ')).toBe('12, Gandhi St, Chennai · 600020')
  })

  test('does not repeat a pincode already in the line', () => {
    expect(withPincode('12, Gandhi St, 600020, Chennai', '600020')).toBe('12, Gandhi St, 600020, Chennai')
    expect(withPincode('Adyar, Chennai - 600020', '600020')).toBe('Adyar, Chennai - 600020')
  })

  test('a pincode inside a longer number is not a match', () => {
    expect(withPincode('Plot 16000201, Chennai', '600020')).toBe('Plot 16000201, Chennai, 600020')
  })

  test('either part missing', () => {
    expect(withPincode('12, Gandhi St', '')).toBe('12, Gandhi St')
    expect(withPincode('', '600020')).toBe('600020')
    expect(withPincode('12, Gandhi St,', '600020')).toBe('12, Gandhi St, 600020')
  })
})
