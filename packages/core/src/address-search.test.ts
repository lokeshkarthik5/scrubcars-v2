import { describe, expect, test } from 'bun:test'
import {
  addressMatchScore,
  decodePlusCode,
  encodePlusCodePrefix,
  findPlusCode,
  isExactLocationText,
  looksLikeFullAddress,
  rankPlaces,
  recoverPlusCode,
} from './address-search'

const near = (a: number, b: number, within = 1e-6) => Math.abs(a - b) < within

describe('Plus Codes', () => {
  test('finds a short code and its locality in a Google Maps paste', () => {
    expect(findPlusCode('7CX2+X2 Adyar, Chennai, Tamil Nadu')).toEqual({
      code: '7CX2+X2',
      locality: 'Adyar, Chennai, Tamil Nadu',
      full: false,
    })
    expect(findPlusCode('Near the temple, 7cx2+x2, Chennai')?.code).toBe('7CX2+X2')
  })

  test('finds a full code', () => {
    expect(findPlusCode('7JC57CX2+X2')).toEqual({ code: '7JC57CX2+X2', locality: '', full: true })
  })

  test('leaves ordinary addresses alone', () => {
    expect(findPlusCode('15, 4th Main Road, Gandhi Nagar, Adyar')).toBeNull()
    expect(findPlusCode('Flat 2+1, Besant Nagar')).toBeNull()
    expect(findPlusCode('C+C Motors, Anna Nagar')).toBeNull()
  })

  test('decodes the Open Location Code reference vectors', () => {
    const a = decodePlusCode('7FG49QCJ+2V')!
    expect(near(a.lat, 20.3700625)).toBe(true)
    expect(near(a.lng, 2.7821875)).toBe(true)
    const b = decodePlusCode('7FG49Q00+')!
    expect(near(b.lat, 20.375)).toBe(true)
    expect(near(b.lng, 2.775)).toBe(true)
  })

  test('refuses what is not a full code', () => {
    expect(decodePlusCode('CX2+X2')).toBeNull()
    expect(decodePlusCode('7FG49QCA+2V')).toBeNull()
  })

  test('recovers a short code from a nearby reference (reference vector)', () => {
    const full = decodePlusCode('9C3W9QCJ+2VX')!
    const recovered = recoverPlusCode('CJ+2VX', { lat: 51.3708675, lng: -1.217765625 })!
    expect(near(recovered.lat, full.lat)).toBe(true)
    expect(near(recovered.lng, full.lng)).toBe(true)
  })

  test('a short code round-trips anywhere within its area, edges included', () => {
    for (const [lat, lng] of [
      [13.0067, 80.2569], // Adyar
      [11.0168, 76.9558], // Coimbatore
      [13.0001, 80.0001], // a cell corner
    ] as const) {
      const full = encodePlusCodePrefix(lat, lng, 10)
      const code = `${full.slice(0, 8)}+${full.slice(8)}`
      const centre = decodePlusCode(code)!
      expect(Math.abs(centre.lat - lat)).toBeLessThan(0.0002)
      expect(Math.abs(centre.lng - lng)).toBeLessThan(0.0002)
      // From a reference ~20 km off, across the 1° edge where there is one.
      const short = code.slice(4)
      const back = recoverPlusCode(short, { lat: lat + 0.18, lng: lng - 0.18 })!
      expect(near(back.lat, centre.lat)).toBe(true)
      expect(near(back.lng, centre.lng)).toBe(true)
    }
  })
})

describe('text that names an exact spot', () => {
  test('links, Plus Codes and decimal coordinates; never a typed address', () => {
    expect(isExactLocationText('https://maps.app.goo.gl/abc123')).toBe(true)
    expect(isExactLocationText('maps.app.goo.gl/abc123')).toBe(true)
    expect(isExactLocationText('13.0043, 80.2554')).toBe(true)
    expect(isExactLocationText('7CX2+X2 Adyar, Chennai')).toBe(true)
    expect(isExactLocationText('12, 14')).toBe(false)
    expect(isExactLocationText('12, 14th Cross Road')).toBe(false)
    expect(isExactLocationText('13.0043, 80')).toBe(false)
    expect(isExactLocationText('7CX2+X')).toBe(false)
  })
})

describe('ranking suggestions', () => {
  const place = (label: string, lat = 13, lng = 80) => ({
    label,
    formatted: label,
    lat,
    lng,
    providerPlaceId: label,
  })

  test('the typed road beats its numbered neighbours (the live Ola answer)', () => {
    const query = '15, 4th Main Road, Gandhi Nagar, Adyar, Chennai 600020'
    const ranked = rankPlaces(query, [
      place('No. 89, 15, 1st Main Rd, Gandhi Nagar, Adyar, Chennai, Tamil Nadu, 600020', 13.0069, 80.2576),
      place('Aashiyana, 15, 3rd Main Rd, Gandhi Nagar, Adyar, Chennai, Tamil Nadu, 600020', 13.0084, 80.2562),
      place('Mare Ingenii, 15 (new #35) Fourth Main Road, Gandhi Nagar, Adyar, Chennai, 600020', 13.0092, 80.2554),
    ])
    expect(ranked[0]!.label).toStartWith('Mare Ingenii')
  })

  test('a different numbered road scores below one with none', () => {
    const query = '4th Main Road Adyar'
    expect(addressMatchScore(query, place('Adyar, Chennai'))).toBeGreaterThan(
      addressMatchScore(query, place('1st Main Rd, Adyar'))
    )
  })

  test('ties keep the geocoder order, and the same place appears once', () => {
    const a = place('Besant Nagar, Chennai', 13.0003, 80.2667)
    const b = place('Besant Nagar Beach', 13.0, 80.27)
    expect(rankPlaces('Besant Nagar', [a, b, { ...a, providerPlaceId: 'other' }])).toEqual([a, b])
  })

  test('full addresses are told from place names', () => {
    expect(looksLikeFullAddress('15, 4th Main Road, Gandhi Nagar, Adyar')).toBe(true)
    expect(looksLikeFullAddress('No 12 2nd Cross Street Kotturpuram')).toBe(true)
    expect(looksLikeFullAddress('Adyar')).toBe(false)
    expect(looksLikeFullAddress('Phoenix Mall, Velachery, Chennai')).toBe(false)
  })
})
