/**
 * Getting a typed or pasted address onto the right building.
 *
 * Two things the location pickers lean on, pure so both apps and the
 * websites share them:
 *
 * - Google Plus Codes ("7JC5+X2 Chennai", "7JC57CX2+X2"): the code Google
 *   Maps shows under every dropped pin and for addresses without a number.
 *   It names a spot about 14 m across, so a pasted one needs no geocoder at
 *   all. A short code (the first four characters left off) is completed from
 *   a place within ~50 km: the locality after it, or wherever the map is.
 *
 * - Ranking suggestions against what was typed. Our geocoder (Ola) answers a
 *   full address like "15, 4th Main Road, Gandhi Nagar" with the nearest
 *   look-alikes ("15, 1st Main Rd", "15, 3rd Main Rd") before the real one,
 *   and the customer taps the first row: a pin two streets away. A row whose
 *   numbers (house, road, pincode) match the typed ones goes first, and one
 *   naming a different numbered road goes down.
 */

const OLC_ALPHABET = '23456789CFGHJMPQRVWX'
const OLC_SEPARATOR_POSITION = 8
/** Degrees each pair of digits resolves: 20°, 1°, 0.05°, 0.0025°, 0.000125°. */
const PAIR_RESOLUTIONS = [20, 1, 0.05, 0.0025, 0.000125]
const GRID_ROWS = 5
const GRID_COLUMNS = 4

const PLUS_CODE = /(?:^|[\s,(])([23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{0,7})(?=$|[\s,)])/i

export interface PlusCodeMatch {
  /** The code, upper case, as written: full ("7JC57CX2+X2") or short ("7CX2+X2"). */
  code: string
  /** Whatever followed or preceded it ("Adyar, Chennai, Tamil Nadu"), trimmed of commas. */
  locality: string
  /** A full code locates on its own; a short one needs a nearby reference. */
  full: boolean
}

/** A Plus Code in the text, if there is one. */
export function findPlusCode(input: string): PlusCodeMatch | null {
  const match = input.match(PLUS_CODE)
  if (!match?.[1]) return null
  const code = match[1].toUpperCase()
  const before = code.indexOf('+')
  // Valid shapes: 8 before the "+" (full), or an even 2–6 (short); 0 or 2+ after.
  if (before > OLC_SEPARATOR_POSITION || before % 2 !== 0) return null
  const after = code.length - before - 1
  if (after === 1) return null
  if (before < OLC_SEPARATOR_POSITION && before < 4) return null
  const locality = input
    .replace(match[1], ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,]+|[\s,]+$/g, '')
  return { code, locality, full: before === OLC_SEPARATOR_POSITION }
}

/** The centre of a full Plus Code's cell, or null for a code that is not one. */
export function decodePlusCode(code: string): { lat: number; lng: number } | null {
  const clean = code.toUpperCase().replace('+', '').replace(/0+$/, '')
  if (code.indexOf('+') !== OLC_SEPARATOR_POSITION) return null
  if (clean.length < 2 || [...clean].some((c) => !OLC_ALPHABET.includes(c))) return null

  let lat = -90
  let lng = -180
  let latSize = 0
  let lngSize = 0
  const pairDigits = Math.min(clean.length, 10)
  for (let i = 0; i < pairDigits; i += 2) {
    const resolution = PAIR_RESOLUTIONS[i / 2]!
    lat += OLC_ALPHABET.indexOf(clean[i]!) * resolution
    lng += OLC_ALPHABET.indexOf(clean[i + 1] ?? '2') * resolution
    latSize = resolution
    lngSize = resolution
  }
  for (let i = 10; i < clean.length; i++) {
    const index = OLC_ALPHABET.indexOf(clean[i]!)
    latSize /= GRID_ROWS
    lngSize /= GRID_COLUMNS
    lat += Math.floor(index / GRID_COLUMNS) * latSize
    lng += (index % GRID_COLUMNS) * lngSize
  }
  return {
    lat: Math.min(90, lat + latSize / 2),
    lng: lng + lngSize / 2,
  }
}

/** The first `digits` characters (an even number, at most 10) of the Plus Code at a point. */
export function encodePlusCodePrefix(lat: number, lng: number, digits: number): string {
  let latDeg = Math.min(Math.max(lat, -90), 90) + 90
  if (latDeg >= 180) latDeg = 180 - 1e-10
  let lngDeg = ((((lng + 180) % 360) + 360) % 360)
  let out = ''
  for (let i = 0; i < digits / 2; i++) {
    const resolution = PAIR_RESOLUTIONS[i]!
    const latIndex = Math.min(19, Math.floor(latDeg / resolution + 1e-9))
    const lngIndex = Math.min(19, Math.floor(lngDeg / resolution + 1e-9))
    out += OLC_ALPHABET[latIndex]! + OLC_ALPHABET[lngIndex]!
    latDeg -= latIndex * resolution
    lngDeg -= lngIndex * resolution
  }
  return out
}

/**
 * Completes a short code with the characters of the reference point (the
 * Open Location Code "recover nearest" rule), then shifts by one cell if the
 * reference sat across a cell edge. A full code comes back as it is.
 */
export function recoverPlusCode(
  code: string,
  reference: { lat: number; lng: number }
): { lat: number; lng: number } | null {
  const upper = code.toUpperCase()
  const separator = upper.indexOf('+')
  if (separator === OLC_SEPARATOR_POSITION) return decodePlusCode(upper)
  if (separator < 2 || separator > OLC_SEPARATOR_POSITION) return null

  const padding = OLC_SEPARATOR_POSITION - separator
  // The area the left-off characters span.
  const resolution = Math.pow(20, 2 - padding / 2)
  const half = resolution / 2
  const centre = decodePlusCode(
    encodePlusCodePrefix(reference.lat, reference.lng, padding) + upper
  )
  if (!centre) return null

  let { lat, lng } = centre
  if (reference.lat + half < lat && lat - resolution >= -90) lat -= resolution
  else if (reference.lat - half > lat && lat + resolution <= 90) lat += resolution
  if (reference.lng + half < lng) lng -= resolution
  else if (reference.lng - half > lng) lng += resolution
  return { lat, lng }
}

/**
 * Text in a search box that names an exact spot by itself — a Google Maps
 * link, a Plus Code, or coordinates with decimals ("13.0043, 80.2554") —
 * rather than words to search for. Bare numbers ("12, 14th Cross") are an
 * address being typed, never coordinates.
 */
export function isExactLocationText(text: string): boolean {
  const value = text.trim()
  return (
    /^https?:\/\//i.test(value) ||
    /^(maps\.app\.goo\.gl|goo\.gl\/maps|(www\.)?google\.[a-z.]+\/maps)/i.test(value) ||
    /^-?\d{1,2}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}$/.test(value) ||
    findPlusCode(value) !== null
  )
}

// ── Ranking ────────────────────────────────────────────────────────────────

const ORDINAL_WORDS: Record<string, string> = {
  first: '1st',
  second: '2nd',
  third: '3rd',
  fourth: '4th',
  fifth: '5th',
  sixth: '6th',
  seventh: '7th',
  eighth: '8th',
  ninth: '9th',
  tenth: '10th',
  eleventh: '11th',
  twelfth: '12th',
}

const ORDINAL = /^\d{1,3}(st|nd|rd|th)$/

/** Lower-case words and numbers, "Fourth" read as "4th". */
function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((word) => ORDINAL_WORDS[word] ?? word)
}

/** The parts of an address that tell one building from its neighbours. */
function addressKeys(text: string) {
  const all = tokens(text)
  return {
    // House and door numbers, plot numbers, pincodes.
    numbers: new Set(all.filter((t) => /^\d+[a-z]?$/.test(t))),
    // Numbered roads and streets: "4th", "2nd".
    ordinals: new Set(all.filter((t) => ORDINAL.test(t))),
    words: new Set(all.filter((t) => t.length >= 4 && !/^\d/.test(t))),
  }
}

/**
 * Whether the text reads as a whole address (a number and several parts)
 * rather than a place name being typed: worth asking the geocoder for the
 * exact building as well as the suggestions.
 */
export function looksLikeFullAddress(query: string): boolean {
  const text = query.trim()
  if (text.length < 12 || !/\d/.test(text)) return false
  return text.split(',').length >= 3 || text.split(/\s+/).length >= 4
}

interface RankablePlace {
  label: string
  formatted: string | null
  lat: number | null
  lng: number | null
  providerPlaceId: string | null
}

/** How well a place matches what was typed; higher first. */
export function addressMatchScore(query: string, place: RankablePlace): number {
  const want = addressKeys(query)
  const have = addressKeys(`${place.label} ${place.formatted ?? ''}`)
  let score = 0
  for (const n of want.numbers) if (have.numbers.has(n)) score += 2
  for (const o of want.ordinals) if (have.ordinals.has(o)) score += 3
  // A numbered road the customer did not type is the wrong street.
  if (want.ordinals.size > 0) {
    for (const o of have.ordinals) if (!want.ordinals.has(o)) score -= 3
  }
  for (const w of want.words) if (have.words.has(w)) score += 0.25
  return score
}

/**
 * Suggestions merged from more than one lookup, the same place once, best
 * match to what was typed first. Ties keep their order, so the geocoder's own
 * ranking still decides between equally good rows.
 */
export function rankPlaces<P extends RankablePlace>(query: string, places: P[], limit = 6): P[] {
  const seen = new Set<string>()
  const unique: P[] = []
  for (const place of places) {
    const key =
      place.lat !== null && place.lng !== null
        ? `${place.lat.toFixed(4)},${place.lng.toFixed(4)}|${place.label.toLowerCase()}`
        : (place.providerPlaceId ?? place.label.toLowerCase())
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(place)
  }
  return unique
    .map((place, index) => ({ place, index, score: addressMatchScore(query, place) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.place)
}
