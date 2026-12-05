// "Soonest available" (Dec 2026): the garage list ordered by each garage's
// first time the customer could book, soonest first.
//
// No slot rule of its own: a garage's first time is "Next free"'s
// (lib/next-free.ts), the picker's own slotsForDay day by day, stopping at
// the first day with a time. What this file adds is the order, the bound on
// how many garages are ranked, and a minute's memory of a ranking so the
// pages of one list agree with each other.

import type { NextFree } from './next-free.js'

/** How far ahead a garage's first time is looked for, today included. */
export const SOONEST_DAYS = 14

/**
 * How many garages one ranking covers: the nearest (or, with no location,
 * the first by name) that pass the list's filters. Past these the list goes
 * on in its usual order, unranked. Five pages of cards, far more than any
 * city has today; it keeps the reads bounded as the garage count grows.
 */
export const SOONEST_CANDIDATES = 100

/** A garage's first time for the sort, and the service it is for (null: its first service). */
export interface SoonestFree extends NextFree {
  serviceId: string | null
}

export interface SoonestCandidate {
  id: string
  distanceM: number | null
}

/**
 * The candidates in "Soonest available" order: the earliest first time
 * first; on the same time, the nearer garage (no distance after one); then
 * the order they came in (by distance, or by name with no location). A
 * garage with no time in SOONEST_DAYS goes last, in that same order.
 */
export function rankBySoonest<T extends SoonestCandidate>(
  candidates: readonly T[],
  free: ReadonlyMap<string, NextFree | null>
): T[] {
  const first = (id: string): number => {
    const time = free.get(id)?.times[0]
    return time === undefined ? Number.POSITIVE_INFINITY : Date.parse(time)
  }
  return candidates
    .map((candidate, index) => ({ candidate, index, at: first(candidate.id) }))
    .sort((a, b) => {
      if (a.at !== b.at) return a.at < b.at ? -1 : 1
      const da = a.candidate.distanceM ?? Number.POSITIVE_INFINITY
      const db = b.candidate.distanceM ?? Number.POSITIVE_INFINITY
      if (da !== db) return da < db ? -1 : 1
      return a.index - b.index
    })
    .map((entry) => entry.candidate)
}

/** How long a ranking is kept: the same minute "Next free" answers are kept for. */
export const SOONEST_CACHE_MS = 60_000

/** How many rankings are kept at once, per server instance. */
export const SOONEST_CACHE_MAX = 200

/**
 * A minute's memory of rankings, by the list's question (everything but the
 * page). The first page always ranks afresh and keeps its ranking here; its
 * job is that page 2 continues page 1's order rather than a fresh one, and
 * that a later page costs no slot reads. Per server instance and best
 * effort: a cold instance simply ranks again.
 */
export function createSoonestCache<V>(ttlMs: number = SOONEST_CACHE_MS, max: number = SOONEST_CACHE_MAX) {
  const entries = new Map<string, { at: number; value: V }>()
  return {
    get(key: string, now: number = Date.now()): V | undefined {
      const entry = entries.get(key)
      if (!entry) return undefined
      if (now - entry.at >= ttlMs) {
        entries.delete(key)
        return undefined
      }
      return entry.value
    },
    set(key: string, value: V, now: number = Date.now()) {
      entries.delete(key)
      entries.set(key, { at: now, value })
      // A Map keeps insertion order: the first key is the oldest.
      while (entries.size > max) {
        const oldest = entries.keys().next().value
        if (oldest === undefined) break
        entries.delete(oldest)
      }
    },
    clear() {
      entries.clear()
    },
    get size() {
      return entries.size
    },
  }
}
