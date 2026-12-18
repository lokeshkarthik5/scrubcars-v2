import { describe, expect, test } from 'bun:test'
import { containsPattern, escapeLike, matchedServiceName, nameMatchPatterns, nameMatchRank } from './search.js'

describe('containsPattern', () => {
  test("makes the searcher's own wildcards literal", () => {
    expect(containsPattern('50%_off\\')).toBe('%50\\%\\_off\\\\%')
    expect(containsPattern('Priya')).toBe('%Priya%')
  })

  test('"a_b" and "100%" are text, not patterns', () => {
    expect(containsPattern('a_b')).toBe('%a\\_b%')
    expect(containsPattern('100%')).toBe('%100\\%%')
  })

  test('a lone wildcard no longer matches everything', () => {
    expect(containsPattern('%')).toBe('%\\%%')
    expect(containsPattern('_')).toBe('%\\_%')
    expect(containsPattern('\\')).toBe('%\\\\%')
  })
})

describe('escapeLike', () => {
  test('a Razorpay id is matched as written, underscore included', () => {
    expect(escapeLike('pay_AbC123')).toBe('pay\\_AbC123')
  })

  test('text with no wildcards is unchanged', () => {
    expect(escapeLike('SAVE20')).toBe('SAVE20')
  })
})

describe('matchedServiceName', () => {
  const garage = {
    businessName: 'Marina Auto Care',
    city: 'Chennai',
    services: [{ name: 'Foam Wash' }, { name: 'Ceramic Coating' }, { name: 'Interior Deep Clean' }],
  }

  test('names the service a garage was found by', () => {
    expect(matchedServiceName('ceramic', garage)).toBe('Ceramic Coating')
    expect(matchedServiceName('  INTERIOR ', garage)).toBe('Interior Deep Clean')
  })

  test('says nothing when the garage was found by its name or city', () => {
    expect(matchedServiceName('marina', garage)).toBeNull()
    expect(matchedServiceName('chennai', garage)).toBeNull()
    // "Care" is in the name, so a service with it would explain nothing.
    expect(
      matchedServiceName('care', { ...garage, services: [{ name: 'Paint Care' }] })
    ).toBeNull()
  })

  test('the first service alphabetically when several match', () => {
    const many = { ...garage, services: [{ name: 'Wash Plus' }, { name: 'Foam Wash' }] }
    expect(matchedServiceName('wash', many)).toBe('Foam Wash')
  })

  test('nothing when nothing matches, or nothing was typed', () => {
    expect(matchedServiceName('polish', garage)).toBeNull()
    expect(matchedServiceName('   ', garage)).toBeNull()
  })

  test('wildcards are plain characters here too', () => {
    expect(matchedServiceName('%', garage)).toBeNull()
    expect(
      matchedServiceName('100%', { ...garage, services: [{ name: '100% Hand Wash' }] })
    ).toBe('100% Hand Wash')
  })

  test('a garage with no city still works', () => {
    expect(matchedServiceName('foam', { ...garage, city: null })).toBe('Foam Wash')
  })
})

describe('nameMatchRank', () => {
  test('"Labs" lists Labs44 before AutoLabs', () => {
    const names = ['AutoLabs', 'Labs44', 'Car Labs Studio', 'Shivaz Car Care', 'labs']
    const sorted = [...names].sort((a, b) => nameMatchRank('Labs', a) - nameMatchRank('Labs', b) || a.localeCompare(b))
    expect(sorted).toEqual(['labs', 'Labs44', 'Car Labs Studio', 'AutoLabs', 'Shivaz Car Care'])
  })

  test('the SQL patterns keep the searcher\'s wildcards literal', () => {
    expect(nameMatchPatterns('50%')).toEqual({ whole: '50\\%', start: '50\\%%', word: '% 50\\%%', inside: '%50\\%%' })
  })
})
