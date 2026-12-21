import { describe, expect, test } from 'bun:test'
import {
  approxBoxFrom,
  approxInvalid,
  approxMaxBoxFrom,
  approxMaxProblem,
  approxMaxToSend,
  approxToSend,
  feeBoxFrom,
  inspectionFeeValid,
  inspectionPricingValid,
} from './inspection-price'

describe('on inspection: optional fee and approx price (0073)', () => {
  test('an empty fee is a free inspection, and so is 0', () => {
    expect(inspectionFeeValid('')).toBe(true)
    expect(inspectionFeeValid('0')).toBe(true)
    expect(inspectionFeeValid('299')).toBe(true)
    expect(inspectionFeeValid('-5')).toBe(false)
  })

  test('the approx price is empty or above ₹0', () => {
    expect(approxInvalid('')).toBe(false)
    expect(approxInvalid('1500')).toBe(false)
    expect(approxInvalid('0')).toBe(true)
    expect(approxInvalid('-1')).toBe(true)
    expect(inspectionPricingValid('', '')).toBe(true)
    expect(inspectionPricingValid('', '1500')).toBe(true)
    expect(inspectionPricingValid('299', '0')).toBe(false)
  })

  test('what is sent: the approx as a number, or null to clear it', () => {
    expect(approxToSend('1500')).toBe(1500)
    expect(approxToSend('')).toBeNull()
    expect(approxToSend('0')).toBeNull()
  })

  test('edit fills the boxes: no "0" fee, the stored approx only on inspection', () => {
    expect(feeBoxFrom({ price: 0 })).toBe('')
    expect(feeBoxFrom({ price: 299 })).toBe('299')
    expect(approxBoxFrom({ pricingType: 'on_inspection', approxPrice: 1500 })).toBe('1500')
    expect(approxBoxFrom({ pricingType: 'on_inspection', approxPrice: null })).toBe('')
    expect(approxBoxFrom({ pricingType: 'flat', approxPrice: 1500 })).toBe('')
  })
})

describe('on inspection: the approx price range (0090, P-09)', () => {
  test('"Up to" is empty, or above ₹0 with a From and at least it', () => {
    expect(approxMaxProblem('1500', '')).toBeNull()
    expect(approxMaxProblem('1500', '4000')).toBeNull()
    expect(approxMaxProblem('1500', '1500')).toBeNull()
    expect(approxMaxProblem('1500', '1000')).toBe('below')
    expect(approxMaxProblem('', '4000')).toBe('needs_from')
    expect(approxMaxProblem('1500', '0')).toBe('invalid')
    expect(inspectionPricingValid('', '1500', '4000')).toBe(true)
    expect(inspectionPricingValid('', '1500', '1000')).toBe(false)
  })

  test('what is sent: a top above the From, else null', () => {
    expect(approxMaxToSend('1500', '4000')).toBe(4000)
    expect(approxMaxToSend('1500', '1500')).toBeNull()
    expect(approxMaxToSend('', '4000')).toBeNull()
    expect(approxMaxToSend('1500', '')).toBeNull()
  })

  test('the box when editing: the stored top, only with an approx price', () => {
    expect(approxMaxBoxFrom({ pricingType: 'on_inspection', approxPrice: 1500, approxPriceMax: 4000 })).toBe('4000')
    expect(approxMaxBoxFrom({ pricingType: 'on_inspection', approxPrice: null, approxPriceMax: 4000 })).toBe('')
    expect(approxMaxBoxFrom({ pricingType: 'flat', approxPrice: 1500, approxPriceMax: 4000 })).toBe('')
  })
})
