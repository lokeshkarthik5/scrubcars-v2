import { ADD_ON_CATEGORY } from '../../lib/add-ons.js'
import { and, asc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, ne, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import {
  adminAuditLog,
  bookingIntentItems,
  bookingIntents,
  bookingItems,
  bookings,
  leads,
  reviews,
  serviceImages,
  servicePackageItems,
  services,
  users,
  vendorClosures,
  vendorDocuments,
  vendorPhotos,
  vendors,
  vendorServiceAreas,
  vendorWorkingHours,
} from '../../db/schema.js'
import { containsPattern, nameMatchPatterns } from '../../lib/search.js'
import { NEW_GARAGE_SORT_RATING, RATING_RULES } from '../../lib/ratings.js'
import { COUNTED_REVIEW } from '../reviews/reviews.predicates.js'
import type { BookingType } from '../../lib/booking-types.js'
import type { PhotoOrderProblem } from '../../lib/photo-order.js'
import {
  doorstepCovers,
  LISTED_TO_CUSTOMERS,
  PICKUP_OFFERED,
  pickupCovers,
  silverAndAboveCondition,
  LUXURY_SPECIALIST,
  luxuryCondition,
  vendorOpenForItsBookings,
  vendorPageOpen,
  vendorPagesOpen,
  withinFarLimit,
} from './vendors.predicates.js'
import type {
  serviceCategoryEnum,
  servicePricingTypeEnum,
} from '../../db/schema.js'

type ServiceCategory = (typeof serviceCategoryEnum.enumValues)[number]
type VendorSort = 'distance' | 'rating' | 'price_asc' | 'price_desc' | 'relevance'
type ServicePricingType = (typeof servicePricingTypeEnum.enumValues)[number]

export type VendorRecord = typeof vendors.$inferSelect
export type VendorInsert = typeof vendors.$inferInsert
export type VendorUpdate = Partial<Omit<VendorInsert, 'id' | 'ownerId' | 'createdAt'>>
export type WorkingHoursRecord = typeof vendorWorkingHours.$inferSelect
export type ServiceAreaRecord = typeof vendorServiceAreas.$inferSelect
export type PhotoRecord = typeof vendorPhotos.$inferSelect
export type ServiceRecord = typeof services.$inferSelect
export type ServiceImageRecord = typeof serviceImages.$inferSelect
export type ServiceWithImages = ServiceRecord & { images: ServiceImageRecord[] }
export type BookingRecord = typeof bookings.$inferSelect
export type ClosureRecord = typeof vendorClosures.$inferSelect

function normalizeTime(time: string): string {
  return time.length === 5 ? `${time}:00` : time
}

// Images ride along with every service read, so the garage page never needs a
// second round trip to fill the details popup.
const withImages = {
  images: {
    orderBy: [asc(serviceImages.sortOrder), asc(serviceImages.createdAt)],
  },
}

export const vendorsRepository = {
  /**
   * The brands of each of these garages that shows the Luxury specialist
   * badge now (0083, LUXURY_SPECIALIST), by id; a garage without it is
   * absent. One read for a page of cards or one garage page.
   */
  async listLuxuryBadges(ids: string[]): Promise<Map<string, string[]>> {
    if (ids.length === 0) return new Map()
    const rows = await db.execute<{ id: string; brands: string[] | null }>(sql`
      SELECT v.id, v.luxury_brands AS brands FROM vendors v
       WHERE v.id IN (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)}) AND ${LUXURY_SPECIALIST}
    `)
    return new Map(rows.map((row) => [row.id, row.brands ?? []]))
  },

  findVendorById(id: string) {
    return db.query.vendors.findFirst({
      where: eq(vendors.id, id),
    })
  },

  findVendorByOwnerId(ownerId: string) {
    return db.query.vendors.findFirst({
      where: eq(vendors.ownerId, ownerId),
    })
  },

  /**
   * A garage whose page customers may open: Active, verified and not in the
   * Bin (vendorPageOpen). Pause is not checked, so a paused garage's page
   * still loads and says why it can't be booked.
   */
  findPublicVendorById(id: string) {
    return db.query.vendors.findFirst({
      where: vendorPageOpen(id),
    })
  },

  /**
   * The garage as its existing bookings need it (vendorOpenForItsBookings):
   * the page rule without the city's switch, so a customer can still move a
   * booking made before its city was switched off.
   */
  findVendorForItsBookings(id: string) {
    return db.query.vendors.findFirst({
      where: vendorOpenForItsBookings(id),
    })
  },

  /**
   * The garages a "Next free" ask names whose page is open, paused ones
   * included: the rule itself answers null for those (lib/next-free.ts).
   */
  findPublicVendorsByIds(ids: string[]) {
    if (ids.length === 0) return Promise.resolve([])
    return db.query.vendors.findMany({
      where: and(inArray(vendors.id, ids), vendorPagesOpen()),
    })
  },

  /**
   * The bookable services of several garages, in listServices' order (by
   * name): the first one per garage is what checkout books from a link that
   * names none, so it is the job "Next free" finds times for ("Soonest
   * available" with a service filter: the first in that category).
   */
  listServicesForVendors(vendorIds: string[]) {
    if (vendorIds.length === 0) return Promise.resolve([])
    return db.query.services.findMany({
      columns: { id: true, vendorId: true, durationMins: true, isAddon: true, category: true },
      where: and(
        inArray(services.vendorId, vendorIds),
        ne(services.category, 'package'),
        eq(services.isAddon, false),
        isNull(services.deletedAt),
        eq(services.isActive, true)
      ),
      orderBy: [asc(services.name)],
    })
  },

  /** Every weekday's hours of several garages, in one read. */
  listWorkingHoursForVendors(vendorIds: string[]) {
    if (vendorIds.length === 0) return Promise.resolve([])
    return db.query.vendorWorkingHours.findMany({
      where: inArray(vendorWorkingHours.vendorId, vendorIds),
    })
  },

  /**
   * How many garages a customer could drive to near them, and the nearest
   * one's distance, for the Nearby card on Home. The same public filters as
   * the drop-in list (listPublicVendorPage with bookingType 'dropin'): live,
   * verified, pinned, not paused, taking drop-ins.
   */
  async nearbySummary(origin: { lat: number; lng: number }, radiusM: number) {
    const point = sql`gis.ST_SetSRID(gis.ST_MakePoint(${origin.lng}, ${origin.lat}), 4326)::gis.geography`
    const [row] = await db.execute<{ count: number | string; closest_m: number | string | null }>(sql`
      SELECT count(*) AS count, min(gis.ST_Distance(v.geo, ${point})) AS closest_m
        FROM vendors v
       WHERE ${LISTED_TO_CUSTOMERS}
         AND v.geo IS NOT NULL
         AND v.dropin_enabled = true
         AND gis.ST_DWithin(v.geo, ${point}, ${radiusM}, false)
    `)
    return {
      count: Number(row?.count ?? 0),
      closestM: row?.closest_m === null || row?.closest_m === undefined ? null : Number(row.closest_m),
    }
  },

  /**
   * Whether the At garage list (every service) has a garage to show for the
   * point: one listed to customers within `limitM` by the list's own
   * far-garage rule (withinFarLimit, so an unpinned garage counts by its
   * city's centre, and one in no city always). Home's "See all garages"
   * (0070) is offered only when it does.
   */
  async anyListedWithin(origin: { lat: number; lng: number }, limitM: number): Promise<boolean> {
    const point = sql`gis.ST_SetSRID(gis.ST_MakePoint(${origin.lng}, ${origin.lat}), 4326)::gis.geography`
    const [row] = await db.execute<{ found: boolean }>(sql`
      SELECT EXISTS (
        SELECT 1
          FROM vendors v
         WHERE ${LISTED_TO_CUSTOMERS}
           AND v.dropin_enabled = true
           AND ${withinFarLimit(point, limitM)}
      ) AS found
    `)
    return row?.found === true
  },

  /**
   * One page of public vendor ids, already filtered, sorted and bounded.
   *
   * Filtering and sorting are in SQL rather than in JS over the whole table,
   * because neither survives pagination: you cannot sort page 2 of a list the
   * caller can only partly see. That is also why this returns ids rather than
   * rows — the page is chosen here, and the payload for those ids is loaded
   * with Drizzle's relational queries afterwards.
   *
   * All PostGIS calls are schema-qualified (`gis.`), since the extension lives
   * outside `public` and Supabase's pooler does not reliably carry a
   * session-level search_path in transaction mode.
   */
  async listPublicVendorPage(params: {
    origin?: { lat: number; lng: number }
    radiusM?: number
    /**
     * The far-garage limit (0070, FAR_LIMIT_KM in lib/discovery.ts): leave
     * out garages more than `limitM` from `from` (the customer's location,
     * or their city's centre). A pinned garage by its pin; one with no pin
     * by its city's centre when it is in a city, and kept when it is in
     * none, since where it is is not known.
     */
    far?: { from: { lat: number; lng: number }; limitM: number }
    bbox?: { minLng: number; minLat: number; maxLng: number; maxLat: number }
    bookingType?: BookingType
    category?: ServiceCategory
    /**
     * Garages that offer at least one of these categories (0042's "Book
     * another garage": any of a booking's services' categories).
     */
    anyCategory?: ServiceCategory[]
    /** Garages left out by id (the one that did not accept in time). */
    excludeIds?: string[]
    /**
     * "Silver & above" (0063): only garages showing one of these tiers to
     * customers (Silver and/or Gold, as admin switched them on). Gold is
     * CERTIFIED_GARAGE; a garage holding Silver (SILVER_GARAGE) or Gold shows
     * Silver while Silver is on. Hidden medals are left out.
     */
    tiers?: Array<'silver' | 'gold'>
    /** "Luxury specialists" (0083): only garages showing the badge (LUXURY_SPECIALIST). */
    luxury?: boolean
    /** "Specialists for your <Make>" (0083): only specialists approved for this make (luxurySpecialistFor). */
    luxuryMake?: string
    q?: string
    sort: VendorSort
    /**
     * Which half of the result set to read.
     *
     * 'located'   — garages with coordinates. Geo-filtered and KNN-ordered.
     * 'unlocated' — garages with no pin yet. Every geo filter is skipped, since
     *               none of them can be evaluated without coordinates.
     *
     * They are read as separate queries rather than one query with
     * `ORDER BY (geo IS NULL), geo <-> point`, because a leading non-geo sort
     * key defeats the KNN index scan — Postgres would fall back to sorting the
     * whole candidate set, which is exactly the property this design exists to
     * preserve.
     */
    segment: 'located' | 'unlocated'
    limit: number
    offset: number
  }): Promise<Array<{ id: string; distanceM: number | null }>> {
    const { origin, bbox, bookingType, category, q, sort, segment, limit, offset } =
      params

    const unlocated = segment === 'unlocated'

    const point =
      origin && !unlocated
        ? sql`gis.ST_SetSRID(gis.ST_MakePoint(${origin.lng}, ${origin.lat}), 4326)::gis.geography`
        : null

    const conditions = [
      // Active, verified and not paused: the one definition the admin
      // panel's "Live" reads too (vendors.predicates.ts), so the two can
      // never disagree about which garages customers can find.
      LISTED_TO_CUSTOMERS,
      unlocated ? sql`v.geo IS NULL` : sql`v.geo IS NOT NULL`,
    ]

    if (q) {
      // A garage is found by its name, its city, or the name of any service it
      // has on sale — the same active services its page lists, packages
      // included, since a package books like any other service. One clause for
      // every caller, so the list, the map and both segments agree on what a
      // search matches. The searcher's own % and _ are literal: "100%" is
      // text, and a lone "%" must not match every garage.
      const term = containsPattern(q)
      conditions.push(sql`(
        v.business_name ILIKE ${term}
        OR v.city ILIKE ${term}
        OR EXISTS (
          SELECT 1 FROM services s
           WHERE s.vendor_id = v.id AND s.is_active = true AND s.is_addon = false AND s.name ILIKE ${term}
        )
      )`)
    }

    if (category) {
      conditions.push(sql`EXISTS (
        SELECT 1 FROM services s
         WHERE s.vendor_id = v.id AND s.is_active = true AND s.is_addon = false AND s.category = ${category}
      )`)
    }

    if (params.anyCategory && params.anyCategory.length > 0) {
      conditions.push(sql`EXISTS (
        SELECT 1 FROM services s
         WHERE s.vendor_id = v.id AND s.is_active = true AND s.is_addon = false
           AND s.category IN (${sql.join(params.anyCategory.map((c) => sql`${c}`), sql`, `)})
      )`)
    }

    if (params.excludeIds && params.excludeIds.length > 0) {
      conditions.push(sql`v.id NOT IN (${sql.join(params.excludeIds.map((id) => sql`${id}::uuid`), sql`, `)})`)
    }

    if (params.tiers && params.tiers.length > 0) conditions.push(silverAndAboveCondition(params.tiers))

    const luxury = luxuryCondition(params)
    if (luxury) conditions.push(luxury)

    if (bookingType === 'dropin') conditions.push(sql`v.dropin_enabled = true`)

    if (bookingType === 'doorstep') {
      conditions.push(sql`v.doorstep_enabled = true`)
      // Doorstep asks "who will come to me", so the bound is the garage's own
      // willingness to travel — not a radius the customer picked: all over
      // its city when it said so (0069), else a drawn polygon when there is
      // one, since real coverage is rarely circular, else the radius, and a
      // garage that left it empty covers the default (lib/doorstep.ts). The
      // booking-time check (bookingsRepository.isWithinDoorstepRadius) reads
      // the same rule (doorstepCovers), so a garage listed here for an
      // address can be booked to it.
      if (point) conditions.push(doorstepCovers(point))
    } else if (bookingType === 'pickup') {
      conditions.push(PICKUP_OFFERED)
      // Pickup asks "who will collect my car", so, as for doorstep, the bound
      // is the garage's own: all over its city (0069), or its pickup radius
      // from its pin (an empty radius is the default, lib/pickup.ts), never a
      // radius the customer picked.
      if (point) conditions.push(pickupCovers(point))
    } else if (point && params.radiusM) {
      // `false` selects sphere maths over spheroid: measurably faster, and
      // under 0.5% off at city scale. The spheroid stays for the distance we
      // actually show the customer, below.
      conditions.push(sql`gis.ST_DWithin(v.geo, ${point}, ${params.radiusM}, false)`)
    }

    if (params.far) {
      const from = sql`gis.ST_SetSRID(gis.ST_MakePoint(${params.far.from.lng}, ${params.far.from.lat}), 4326)::gis.geography`
      // The one rule (vendors.predicates.ts), which the reach figures read
      // too, so "N garages" and the list agree.
      conditions.push(withinFarLimit(from, params.far.limitM))
    }

    if (bbox && !unlocated) {
      // OPERATOR(gis.&&), not a bare `&&`. PostGIS lives in the `gis` schema and
      // nothing here relies on search_path, but an infix operator cannot take a
      // `gis.` prefix the way a function can — it needs this form or it fails at
      // runtime with "operator does not exist".
      conditions.push(
        sql`v.geo OPERATOR(gis.&&) gis.ST_MakeEnvelope(${bbox.minLng}, ${bbox.minLat}, ${bbox.maxLng}, ${bbox.maxLat}, 4326)::gis.geography`
      )
    }

    const distance = point
      ? sql`gis.ST_Distance(v.geo, ${point})`
      : sql`NULL::double precision`

    // Aggregates needed only for their sorts. Scalar subqueries rather than
    // joins so the rating average cannot fan out the row count. The rating
    // is the counted reviews' (0065: no Test booking's, no hidden one), and
    // a new garage (fewer than 3) sorts at a neutral NEW_GARAGE_SORT_RATING,
    // never at its one 5.0 (lib/ratings.ts).
    const rating = sql`(SELECT CASE WHEN count(*) >= ${RATING_RULES.minCountedReviews} THEN avg(r.rating) ELSE ${NEW_GARAGE_SORT_RATING} END FROM reviews r WHERE r.vendor_id = v.id AND ${COUNTED_REVIEW})`
    const startingPrice = sql`(
      SELECT min(s.price) FROM services s
       WHERE s.vendor_id = v.id AND s.is_active = true AND s.is_addon = false AND s.price > 0
    )`

    const orderBy = (() => {
      // Validation rejects sort=distance without an origin, and the service
      // never picks it without one. Belt-and-braces because the alternative is
      // interpolating a null into the KNN operator, which is a SQL error rather
      // than a wrong answer.
      // Distance is meaningless without an origin, and impossible for a garage
      // with no pin — the unlocated tail falls back to alphabetical.
      const effectiveSort =
        sort === 'distance' && (!point || unlocated) ? 'relevance' : sort

      switch (effectiveSort) {
        // The KNN operator: PostgreSQL walks the GiST index in distance order
        // and stops at LIMIT, rather than scanning the candidate set and
        // sorting it. This is the piece that stays flat as the garage count
        // grows.
        //
        // Spelled OPERATOR(gis.<->) because PostGIS is in the `gis` schema and
        // nothing here relies on search_path. An infix operator cannot take a
        // `gis.` prefix the way a function can, so a bare `<->` fails at
        // runtime with "operator does not exist".
        case 'distance':
          return sql`v.geo OPERATOR(gis.<->) ${point}`
        case 'rating':
          return sql`${rating} DESC NULLS LAST, v.business_name ASC`
        case 'price_asc':
          return sql`${startingPrice} ASC NULLS LAST, v.business_name ASC`
        case 'price_desc':
          return sql`${startingPrice} DESC NULLS LAST, v.business_name ASC`
        // Relevance. With a search, the best name match first (lib/search.ts
        // nameMatchRank): "Labs" lists Labs44 before AutoLabs. Ties, and the
        // list without a search, stay alphabetical.
        default: {
          if (!q) return sql`v.business_name ASC`
          const match = nameMatchPatterns(q)
          return sql`CASE
              WHEN v.business_name ILIKE ${match.whole} THEN 0
              WHEN v.business_name ILIKE ${match.start} THEN 1
              WHEN v.business_name ILIKE ${match.word} THEN 2
              WHEN v.business_name ILIKE ${match.inside} THEN 3
              ELSE 4
            END, v.business_name ASC`
        }
      }
    })()

    const rows = await db.execute<{ id: string; distance_m: number | null }>(sql`
      SELECT v.id, ${distance} AS distance_m
        FROM vendors v
       WHERE ${sql.join(conditions, sql` AND `)}
       ORDER BY ${orderBy}
       LIMIT ${limit} OFFSET ${offset}
    `)

    return Array.from(rows).map((row) => ({
      id: row.id,
      distanceM: row.distance_m === null ? null : Number(row.distance_m),
    }))
  },

  /**
   * Full payload for one page of vendor ids, in the order given. The page is
   * already chosen by `listPublicVendorPage`; this only hydrates it.
   */
  async listPublicVendorsByIds(ids: string[]) {
    if (ids.length === 0) return []

    const rows = await db.query.vendors.findMany({
      where: inArray(vendors.id, ids),
      with: {
        photos: {
          // The same order as the garage page and every editor: the first is
          // the cover (lib/photo-order.ts).
          orderBy: [asc(vendorPhotos.sortOrder), asc(vendorPhotos.createdAt)],
        },
        // What a garage's card reads ("from" price, category tags): never add-ons.
        services: {
          where: and(eq(services.isActive, true), eq(services.isAddon, false)),
        },
        serviceAreas: true,
        workingHours: {
          orderBy: [asc(vendorWorkingHours.dayOfWeek)],
        },
      },
    })

    // `inArray` does not preserve the ordering the page was chosen in, and that
    // ordering is the whole product of the query above.
    const byId = new Map(rows.map((row) => [row.id, row]))
    return ids.map((id) => byId.get(id)).filter((row) => row !== undefined)
  },

  /**
   * The vendor's drawn doorstep polygon as a GeoJSON ring, or null.
   *
   * Read through an explicit ST_AsGeoJSON rather than by selecting the column:
   * the driver would otherwise hand back EWKB hex, and the browser wants
   * GeoJSON to draw with. Same reason the `geo` columns are not declared in the
   * Drizzle schema at all — see the note at the top of db/schema.ts.
   */
  async getDoorstepArea(
    vendorId: string
  ): Promise<Array<[number, number]> | null> {
    const rows = await db.execute<{ ring: string | null }>(sql`
      SELECT gis.ST_AsGeoJSON(v.doorstep_area) AS ring
        FROM vendors v
       WHERE v.id = ${vendorId}
    `)

    const raw = Array.from(rows)[0]?.ring
    if (!raw) return null

    const parsed = JSON.parse(raw) as { coordinates?: number[][][] }
    // GeoJSON polygons are an array of rings; we only ever store the outer one.
    return (parsed.coordinates?.[0] as Array<[number, number]>) ?? null
  },

  /**
   * Replaces the drawn coverage area. `null` clears it, which falls the vendor
   * back to `doorstep_radius_km`.
   *
   * ST_MakeValid guards the one thing a drag-to-draw UI reliably produces: a
   * self-intersecting ring. An invalid polygon would make every ST_Covers
   * against it throw at *booking* time, which is the worst place to find out.
   */
  async setDoorstepArea(
    vendorId: string,
    ring: Array<[number, number]> | null
  ) {
    // Raw SQL both ways: `doorstep_area` is deliberately not declared in the
    // Drizzle schema, for the same reason the `geo` columns are not — see the
    // note at the top of db/schema.ts.
    if (ring === null) {
      return db.execute(sql`
        UPDATE vendors SET doorstep_area = NULL WHERE id = ${vendorId}
      `)
    }

    const geojson = JSON.stringify({ type: 'Polygon', coordinates: [ring] })

    return db.execute(sql`
      UPDATE vendors
         SET doorstep_area = gis.ST_MakeValid(
               gis.ST_SetSRID(gis.ST_GeomFromGeoJSON(${geojson}), 4326)
             )::gis.geography
       WHERE id = ${vendorId}
    `)
  },

  createVendor(data: VendorInsert) {
    return db.insert(vendors).values(data).returning()
  },

  /**
   * Whether any garage still shows this stored file as its logo or a photo.
   * A branch (0069) reuses its first garage's objects rather than uploading
   * them again, so removing a photo or logo from one garage must leave the
   * object in storage while another still points at it.
   */
  async garageFileInUse(key: string): Promise<boolean> {
    // By key, or by a URL ending in it: older photo rows kept no key.
    const tail = `/${key}`
    const rows = await db.execute<{ used: number }>(sql`
      SELECT 1 AS used FROM vendor_photos p
       WHERE p.storage_key = ${key} OR right(p.url, ${tail.length}) = ${tail}
      UNION ALL
      SELECT 1 AS used FROM vendors v
       WHERE v.logo_storage_key = ${key} OR right(v.logo_url, ${tail.length}) = ${tail}
      LIMIT 1
    `)
    return Array.from(rows).length > 0
  },

  updateVendor(vendorId: string, data: VendorUpdate) {
    return db
      .update(vendors)
      .set(data)
      .where(eq(vendors.id, vendorId))
      .returning()
  },

  /** A person's name and phone, for the record of who accepted pickup terms. */
  findUserContact(userId: string) {
    return db.query.users.findFirst({
      where: eq(users.id, userId),
      columns: { name: true, phone: true },
    })
  },

  setUserAsVendorOwner(userId: string) {
    return db
      .update(users)
      .set({ isVendorOwner: true })
      .where(eq(users.id, userId))
      .returning()
  },

  listWorkingHours(vendorId: string) {
    return db.query.vendorWorkingHours.findMany({
      where: eq(vendorWorkingHours.vendorId, vendorId),
      orderBy: [asc(vendorWorkingHours.dayOfWeek)],
    })
  },


  /**
   * The approved documents of these garages, as type only: what decides the
   * "Documents verified" badge (lib/vendor-documents.ts documentsVerified).
   * One grouped read for the whole page. Never a file, a key or a reviewer.
   */
  listApprovedDocumentTypes(vendorIds: string[]) {
    if (vendorIds.length === 0) return Promise.resolve([])
    return db
      .select({ vendorId: vendorDocuments.vendorId, type: vendorDocuments.type, status: vendorDocuments.status })
      .from(vendorDocuments)
      .where(and(inArray(vendorDocuments.vendorId, vendorIds), eq(vendorDocuments.status, 'approved')))
  },

  findWorkingHoursForDay(vendorId: string, dayOfWeek: number) {
    return db.query.vendorWorkingHours.findFirst({
      where: and(
        eq(vendorWorkingHours.vendorId, vendorId),
        eq(vendorWorkingHours.dayOfWeek, dayOfWeek)
      ),
    })
  },

  upsertWorkingHours(
    vendorId: string,
    days: Array<{
      dayOfWeek: number
      openTime: string
      closeTime: string
      isClosed: boolean
    }>
  ) {
    return db.transaction(async (tx) => {
      const results: WorkingHoursRecord[] = []

      for (const day of days) {
        const [row] = await tx
          .insert(vendorWorkingHours)
          .values({
            vendorId,
            dayOfWeek: day.dayOfWeek,
            openTime: normalizeTime(day.openTime),
            closeTime: normalizeTime(day.closeTime),
            isClosed: day.isClosed,
          })
          .onConflictDoUpdate({
            target: [vendorWorkingHours.vendorId, vendorWorkingHours.dayOfWeek],
            set: {
              openTime: normalizeTime(day.openTime),
              closeTime: normalizeTime(day.closeTime),
              isClosed: day.isClosed,
            },
          })
          .returning()

        results.push(row)
      }

      return results.sort((a, b) => a.dayOfWeek - b.dayOfWeek)
    })
  },

  // ─── Holidays ──────────────────────────────────────────────────────────────

  /** The garage's holidays from `from` through `to` (inclusive), soonest first. */
  listClosures(vendorId: string, from: string, to?: string) {
    return db.query.vendorClosures.findMany({
      where: and(
        eq(vendorClosures.vendorId, vendorId),
        gte(vendorClosures.date, from),
        ...(to ? [lte(vendorClosures.date, to)] : [])
      ),
      orderBy: [asc(vendorClosures.date)],
    })
  },

  /**
   * The Google rating each garage's lead holds (Google rating for new
   * garages, 21 Nov 2026), in one read for a page of cards: only a lead
   * linked to the garage (`vendor_id`, unique) with a Google listing, read
   * from Google after `heldSince` (Google's 30 days). Which of them shows is
   * lib/ratings.ts's.
   */
  listGoogleRatings(vendorIds: string[], heldSince: Date) {
    if (vendorIds.length === 0) return Promise.resolve([])
    return db
      .select({
        vendorId: sql<string>`${leads.vendorId}`,
        googleRating: leads.googleRating,
        googleReviewCount: leads.googleReviewCount,
        googleFetchedAt: leads.googleFetchedAt,
      })
      .from(leads)
      .where(
        and(
          inArray(leads.vendorId, vendorIds),
          isNotNull(leads.googlePlaceId),
          gt(leads.googleFetchedAt, heldSince)
        )
      )
  },

  /** The same for a page of garages at once, for the listing cards. */
  listClosuresForVendors(vendorIds: string[], from: string, to: string) {
    if (vendorIds.length === 0) return Promise.resolve([])

    return db.query.vendorClosures.findMany({
      columns: { vendorId: true, date: true },
      where: and(
        inArray(vendorClosures.vendorId, vendorIds),
        gte(vendorClosures.date, from),
        lte(vendorClosures.date, to)
      ),
      orderBy: [asc(vendorClosures.date)],
    })
  },

  findClosureById(vendorId: string, closureId: string) {
    return db.query.vendorClosures.findFirst({
      where: and(
        eq(vendorClosures.id, closureId),
        eq(vendorClosures.vendorId, vendorId)
      ),
    })
  },

  /** Empty when the day is already a holiday — the unique key decides. */
  createClosure(vendorId: string, data: { date: string; reason: string | null }) {
    return db
      .insert(vendorClosures)
      .values({ vendorId, date: data.date, reason: data.reason })
      .onConflictDoNothing({
        target: [vendorClosures.vendorId, vendorClosures.date],
      })
      .returning()
  },

  deleteClosure(vendorId: string, closureId: string) {
    return db
      .delete(vendorClosures)
      .where(
        and(
          eq(vendorClosures.id, closureId),
          eq(vendorClosures.vendorId, vendorId)
        )
      )
      .returning()
  },

  listServiceAreas(vendorId: string) {
    return db.query.vendorServiceAreas.findMany({
      where: eq(vendorServiceAreas.vendorId, vendorId),
      orderBy: [asc(vendorServiceAreas.areaName)],
    })
  },

  createServiceArea(
    vendorId: string,
    data: { areaName: string; pincode: string; radiusKm?: number | null }
  ) {
    return db
      .insert(vendorServiceAreas)
      .values({
        vendorId,
        areaName: data.areaName,
        pincode: data.pincode,
        radiusKm: data.radiusKm ?? null,
      })
      .returning()
  },

  findServiceAreaById(vendorId: string, areaId: string) {
    return db.query.vendorServiceAreas.findFirst({
      where: and(
        eq(vendorServiceAreas.id, areaId),
        eq(vendorServiceAreas.vendorId, vendorId)
      ),
    })
  },

  deleteServiceArea(vendorId: string, areaId: string) {
    return db
      .delete(vendorServiceAreas)
      .where(
        and(
          eq(vendorServiceAreas.id, areaId),
          eq(vendorServiceAreas.vendorId, vendorId)
        )
      )
      .returning()
  },

  listPhotos(vendorId: string) {
    return db.query.vendorPhotos.findMany({
      where: eq(vendorPhotos.vendorId, vendorId),
      orderBy: [asc(vendorPhotos.sortOrder), asc(vendorPhotos.createdAt)],
    })
  },

  getNextPhotoSortOrder(vendorId: string) {
    return db
      .select({
        maxOrder: sql<number>`coalesce(max(${vendorPhotos.sortOrder}), -1)`,
      })
      .from(vendorPhotos)
      .where(eq(vendorPhotos.vendorId, vendorId))
  },

  createPhoto(
    vendorId: string,
    data: { url: string; sortOrder: number; storageKey?: string | null }
  ) {
    return db
      .insert(vendorPhotos)
      .values({
        vendorId,
        url: data.url,
        storageKey: data.storageKey ?? null,
        sortOrder: data.sortOrder,
      })
      .returning()
  },

  countPhotos(vendorId: string) {
    return db
      .select({ count: sql<number>`count(*)::int` })
      .from(vendorPhotos)
      .where(eq(vendorPhotos.vendorId, vendorId))
  },

  findPhotoById(vendorId: string, photoId: string) {
    return db.query.vendorPhotos.findFirst({
      where: and(
        eq(vendorPhotos.id, photoId),
        eq(vendorPhotos.vendorId, vendorId)
      ),
    })
  },

  deletePhoto(vendorId: string, photoId: string) {
    return db
      .delete(vendorPhotos)
      .where(
        and(eq(vendorPhotos.id, photoId), eq(vendorPhotos.vendorId, vendorId))
      )
      .returning()
  },

  /**
   * Writes a garage's gallery order (lib/photo-order.ts): its photo rows are
   * locked first (FOR UPDATE, in id order, so two reorders, or a reorder and
   * a delete, take turns), `check` decides on the ids it has now, and only
   * then is `sort_order` written 0..n-1 in the order given, with the admin's
   * audit row when there is one, all in one transaction. Answers the problem
   * (nothing written), or the photos in their new order.
   */
  setPhotoOrder(
    vendorId: string,
    photoIds: readonly string[],
    check: (currentIds: string[]) => PhotoOrderProblem | null,
    audit?: { sub: string; name: string }
  ) {
    return db.transaction(
      async (tx): Promise<{ problem: PhotoOrderProblem } | { problem: null; photos: PhotoRecord[] }> => {
        await tx
          .select({ id: vendorPhotos.id })
          .from(vendorPhotos)
          .where(eq(vendorPhotos.vendorId, vendorId))
          .orderBy(asc(vendorPhotos.id))
          .for('update')
        const before = await tx
          .select({ id: vendorPhotos.id })
          .from(vendorPhotos)
          .where(eq(vendorPhotos.vendorId, vendorId))
          .orderBy(asc(vendorPhotos.sortOrder), asc(vendorPhotos.createdAt))
        const beforeIds = before.map((row) => row.id)

        const problem = check(beforeIds)
        if (problem) return { problem }

        // One at a time, never Promise.all: one connection, one transaction.
        for (const [sortOrder, id] of photoIds.entries()) {
          await tx
            .update(vendorPhotos)
            .set({ sortOrder })
            .where(and(eq(vendorPhotos.id, id), eq(vendorPhotos.vendorId, vendorId)))
        }

        if (audit) {
          await tx.insert(adminAuditLog).values({
            action: 'garage_photos_reordered',
            actorSub: audit.sub,
            actorName: audit.name,
            summary: { vendorId },
            detail: { before: beforeIds, after: [...photoIds] },
          })
        }

        const photos = await tx
          .select()
          .from(vendorPhotos)
          .where(eq(vendorPhotos.vendorId, vendorId))
          .orderBy(asc(vendorPhotos.sortOrder), asc(vendorPhotos.createdAt))
        return { problem: null, photos }
      }
    )
  },

  updatePhotoSortOrders(
    vendorId: string,
    updates: Array<{ id: string; sortOrder: number }>
  ) {
    return db.transaction(async (tx) => {
      const results: PhotoRecord[] = []

      for (const update of updates) {
        const [row] = await tx
          .update(vendorPhotos)
          .set({ sortOrder: update.sortOrder })
          .where(
            and(
              eq(vendorPhotos.id, update.id),
              eq(vendorPhotos.vendorId, vendorId)
            )
          )
          .returning()

        if (row) {
          results.push(row)
        }
      }

      return results.sort((a, b) => a.sortOrder - b.sortOrder)
    })
  },

  // Plain services only. Packages live in the same table but are listed via
  // listPackages — a caller that means "the vendor's services" must never get
  // packages mixed in, or the garage page renders a bundle as a line item and
  // the admin service count double-counts.
  listServices(vendorId: string, activeOnly = false) {
    return db.query.services.findMany({
      where: and(
        eq(services.vendorId, vendorId),
        ne(services.category, 'package'),
        eq(services.isAddon, false),
        isNull(services.deletedAt),
        ...(activeOnly ? [eq(services.isActive, true)] : [])
      ),
      orderBy: [asc(services.name)],
      with: withImages,
    })
  },

  // Add-ons only (0068): every list that means "services" leaves them out.
  listAddOns(vendorId: string, activeOnly = false) {
    return db.query.services.findMany({
      where: and(
        eq(services.vendorId, vendorId),
        eq(services.isAddon, true),
        isNull(services.deletedAt),
        ...(activeOnly ? [eq(services.isActive, true)] : [])
      ),
      orderBy: [asc(services.name)],
    })
  },

  findAddOnById(vendorId: string, addOnId: string) {
    return db.query.services.findFirst({
      where: and(
        eq(services.id, addOnId),
        eq(services.vendorId, vendorId),
        eq(services.isAddon, true),
        isNull(services.deletedAt)
      ),
    })
  },

  createAddOn(
    vendorId: string,
    data: {
      name: string
      pricingType: ServicePricingType
      price: string
      priceHatchback?: string | null
      priceSedan?: string | null
      priceSuv?: string | null
      approxPrice?: string | null
      durationMins: number
      isActive: boolean
    }
  ) {
    return db
      .insert(services)
      .values({ ...data, vendorId, category: ADD_ON_CATEGORY, isAddon: true })
      .returning()
  },

  listPackages(vendorId: string, activeOnly = false) {
    return db.query.services.findMany({
      where: and(
        eq(services.vendorId, vendorId),
        eq(services.category, 'package'),
        isNull(services.deletedAt),
        ...(activeOnly ? [eq(services.isActive, true)] : [])
      ),
      orderBy: [asc(services.name)],
      with: {
        ...withImages,
        packageItems: {
          orderBy: [asc(servicePackageItems.sortOrder)],
          with: { service: true },
        },
      },
    })
  },

  findPackageById(vendorId: string, packageId: string) {
    return db.query.services.findFirst({
      where: and(
        eq(services.id, packageId),
        eq(services.vendorId, vendorId),
        eq(services.category, 'package'),
        isNull(services.deletedAt)
      ),
      with: {
        ...withImages,
        packageItems: {
          orderBy: [asc(servicePackageItems.sortOrder)],
          with: { service: true },
        },
      },
    })
  },

  // Members a vendor is allowed to bundle: their own, active, non-package
  // services. Used to validate serviceIds before writing the composition.
  findEligiblePackageMembers(vendorId: string, serviceIds: string[]) {
    if (serviceIds.length === 0) return Promise.resolve([])

    return db.query.services.findMany({
      where: and(
        eq(services.vendorId, vendorId),
        inArray(services.id, serviceIds),
        ne(services.category, 'package'),
        eq(services.isAddon, false),
        eq(services.isActive, true)
      ),
    })
  },

  // Packages that contain this service — non-empty means deactivating or
  // deleting the service would leave those packages misrepresenting contents.
  findPackagesContaining(vendorId: string, serviceId: string) {
    return db
      .select({ id: services.id, name: services.name })
      .from(servicePackageItems)
      .innerJoin(services, eq(servicePackageItems.packageId, services.id))
      .where(
        and(
          eq(servicePackageItems.serviceId, serviceId),
          eq(services.vendorId, vendorId)
        )
      )
  },

  // Create the package row and its composition atomically, so a failure part
  // way through can never leave a package with no contents.
  createPackage(
    vendorId: string,
    data: {
      name: string
      description?: string | null
      pricingType: ServicePricingType
      price: string
      priceHatchback?: string | null
      priceSedan?: string | null
      priceSuv?: string | null
      approxPrice?: string | null
      durationMins: number
    },
    serviceIds: string[]
  ) {
    return db.transaction(async (tx) => {
      const [pkg] = await tx
        .insert(services)
        .values({
          vendorId,
          name: data.name,
          description: data.description ?? null,
          category: 'package',
          pricingType: data.pricingType,
          price: data.price,
          priceHatchback: data.priceHatchback ?? null,
          priceSedan: data.priceSedan ?? null,
          priceSuv: data.priceSuv ?? null,
          approxPrice: data.approxPrice ?? null,
          durationMins: data.durationMins,
        })
        .returning()

      await tx.insert(servicePackageItems).values(
        serviceIds.map((serviceId, index) => ({
          packageId: pkg.id,
          serviceId,
          sortOrder: index,
        }))
      )

      return pkg
    })
  },

  replacePackageItems(packageId: string, serviceIds: string[]) {
    return db.transaction(async (tx) => {
      await tx
        .delete(servicePackageItems)
        .where(eq(servicePackageItems.packageId, packageId))

      await tx.insert(servicePackageItems).values(
        serviceIds.map((serviceId, index) => ({
          packageId,
          serviceId,
          sortOrder: index,
        }))
      )
    })
  },

  // Plain services only — the package endpoints use findPackageById, so a
  // package can't be reshaped through the generic service update/delete path
  // (which has no way to keep its composition coherent).
  findServiceById(vendorId: string, serviceId: string) {
    return db.query.services.findFirst({
      where: and(
        eq(services.id, serviceId),
        eq(services.vendorId, vendorId),
        ne(services.category, 'package'),
        eq(services.isAddon, false),
        isNull(services.deletedAt)
      ),
      with: withImages,
    })
  },

  // Either kind. Used by the shared active-toggle and the image endpoints,
  // which are valid for both. An add-on is neither: it has its own routes.
  findAnyServiceById(vendorId: string, serviceId: string) {
    return db.query.services.findFirst({
      where: and(
        eq(services.id, serviceId),
        eq(services.vendorId, vendorId),
        eq(services.isAddon, false),
        isNull(services.deletedAt)
      ),
      with: withImages,
    })
  },

  findPublicServices(vendorId: string, serviceIds: string[]) {
    return db.query.services.findMany({
      where: and(
        inArray(services.id, serviceIds),
        eq(services.vendorId, vendorId),
        eq(services.isActive, true)
      ),
    })
  },

  createService(
    vendorId: string,
    data: {
      name: string
      description?: string | null
      category: ServiceCategory
      pricingType: ServicePricingType
      price: string
      priceHatchback?: string | null
      priceSedan?: string | null
      priceSuv?: string | null
      approxPrice?: string | null
      approxPriceMax?: string | null
      durationMins: number
    }
  ) {
    return db
      .insert(services)
      .values({
        vendorId,
        name: data.name,
        description: data.description ?? null,
        category: data.category,
        pricingType: data.pricingType,
        price: data.price,
        priceHatchback: data.priceHatchback ?? null,
        priceSedan: data.priceSedan ?? null,
        priceSuv: data.priceSuv ?? null,
        approxPrice: data.approxPrice ?? null,
        approxPriceMax: data.approxPriceMax ?? null,
        durationMins: data.durationMins,
      })
      .returning()
  },

  updateService(
    vendorId: string,
    serviceId: string,
    data: Partial<{
      name: string
      description: string | null
      category: ServiceCategory
      pricingType: ServicePricingType
      price: string
      priceHatchback: string | null
      priceSedan: string | null
      priceSuv: string | null
      approxPrice: string | null
      approxPriceMax: string | null
      durationMins: number
      isActive: boolean
    }>
  ) {
    return db
      .update(services)
      .set(data)
      .where(and(eq(services.id, serviceId), eq(services.vendorId, vendorId)))
      .returning()
  },

  /**
   * Whether anything a customer paid for, or started paying for, names this
   * service. All four columns hold a restrict FK, so deleting a service that
   * any of them points at fails in the database — this is the check that
   * turns that into a message instead of a 500.
   */
  async isServiceReferenced(serviceId: string): Promise<boolean> {
    const rows = await db.execute<{ used: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM ${bookingItems} WHERE ${bookingItems.serviceId} = ${serviceId})
          OR EXISTS (SELECT 1 FROM ${bookings} WHERE ${bookings.serviceId} = ${serviceId})
          OR EXISTS (SELECT 1 FROM ${bookingIntentItems} WHERE ${bookingIntentItems.serviceId} = ${serviceId})
          OR EXISTS (SELECT 1 FROM ${bookingIntents} WHERE ${bookingIntents.serviceId} = ${serviceId})
          AS used
    `)

    return Array.from(rows)[0]?.used === true
  },

  deleteService(vendorId: string, serviceId: string) {
    return db
      .delete(services)
      .where(and(eq(services.id, serviceId), eq(services.vendorId, vendorId)))
      .returning()
  },

  // For a service bookings name: switched off and listed nowhere again, but
  // kept for those bookings to read (see 0060).
  markServiceDeleted(vendorId: string, serviceId: string) {
    return db
      .update(services)
      .set({ isActive: false, deletedAt: new Date() })
      .where(and(eq(services.id, serviceId), eq(services.vendorId, vendorId)))
      .returning()
  },

  // A service's photos and video are written by modules/service-media,
  // which holds their limits and the lock that keeps them.
}
