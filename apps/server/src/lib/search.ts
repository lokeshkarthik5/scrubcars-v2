/**
 * Text search: turning what someone typed into a LIKE pattern, and saying
 * which service a garage was found by.
 *
 * Pure, so both rules are unit-tested without a database.
 */

/**
 * A LIKE pattern that matches `text` anywhere, with its own wildcards made
 * literal.
 *
 * Without this, "100%" would be "100 followed by anything" and "a_b" would
 * match "axb" — and a lone "%" or "_" would match every row. Postgres reads a
 * backslash as LIKE's escape character by default, so a backslash in the text
 * is escaped too.
 */
export function containsPattern(text: string): string {
  return `%${escapeLike(text)}%`
}

/**
 * How well a garage's name matches a search, for sorting: 0 the whole name,
 * 1 the name starts with it, 2 a later word starts with it, 3 it is inside a
 * word, 4 the garage was found by its city or a service. "Labs" puts Labs44
 * (1) ahead of AutoLabs (3). SQL patterns for vendorsRepository's ORDER BY,
 * kept here beside the rule they encode.
 */
export function nameMatchPatterns(text: string) {
  const literal = escapeLike(text)
  return { whole: literal, start: `${literal}%`, word: `% ${literal}%`, inside: `%${literal}%` }
}

/** The same ranking in JavaScript, for tests and any in-memory list. */
export function nameMatchRank(q: string, name: string): number {
  const needle = q.trim().toLowerCase()
  const hay = name.toLowerCase()
  if (hay === needle) return 0
  if (hay.startsWith(needle)) return 1
  if (hay.includes(` ${needle}`)) return 2
  if (hay.includes(needle)) return 3
  return 4
}

/** `text` with LIKE's wildcards and escape character made literal. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (ch) => `\\${ch}`)
}

/** What a public garage search needs to know about one garage. */
export interface SearchableGarage {
  businessName: string
  city: string | null
  /** Its services on sale. Packages count: they book like any other service. */
  services: Array<{ name: string }>
}

/**
 * The service a garage turned up for, when its name and city did not match.
 *
 * Mirrors the `q` clause of vendorsRepository.listPublicVendorPage (name, city,
 * or any active service): a garage found by its name needs no explanation, and
 * one found by a service is easier to trust when the card says which. Null
 * when the name or city matched, or when nothing here does — the SQL decides
 * what is listed, this only labels it, so a case where the two disagree (a
 * letter Postgres and JavaScript lowercase differently) shows no label rather
 * than a wrong one.
 *
 * Alphabetical when several services match, so the same search labels the
 * same garage the same way every time.
 */
export function matchedServiceName(q: string, garage: SearchableGarage): string | null {
  const needle = q.trim().toLowerCase()
  if (!needle) return null

  const has = (text: string | null) => (text ?? '').toLowerCase().includes(needle)
  if (has(garage.businessName) || has(garage.city)) return null

  const names = garage.services
    .map((service) => service.name)
    .filter((name) => has(name))
    .sort((a, b) => a.localeCompare(b))
  return names[0] ?? null
}
