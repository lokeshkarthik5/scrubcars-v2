import { and, asc, desc, eq, ne, or } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { accountExitRequests, adminAuditLog, userMemberMapping, users, vendors } from '../../db/schema.js'
import { hasPgCode } from '../../lib/errors.js'
import type { ExitKind } from './account-exit.validation.js'

export type ExitRequestRecord = typeof accountExitRequests.$inferSelect

/** Where a request is: a leave is about one garage, a delete about the whole login. */
function openOfKind(userId: string, vendorId: string, kind: ExitKind) {
  return and(
    eq(accountExitRequests.userId, userId),
    eq(accountExitRequests.kind, kind),
    eq(accountExitRequests.status, 'open'),
    kind === 'leave' ? eq(accountExitRequests.vendorId, vendorId) : undefined
  )
}

const adminColumns = {
  request: accountExitRequests,
  garageName: vendors.businessName,
  personName: users.name,
  personPhone: users.phone,
}

export const accountExitRepository = {
  async findGarage(vendorId: string) {
    const [row] = await db
      .select({ id: vendors.id, businessName: vendors.businessName, ownerId: vendors.ownerId })
      .from(vendors)
      .where(eq(vendors.id, vendorId))
      .limit(1)
    return row ?? null
  },

  async userName(userId: string): Promise<string | null> {
    const [row] = await db.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1)
    return row?.name ?? null
  },

  /**
   * The person's requests the garage app shows, newest first: their leave
   * requests at this garage and their delete requests from any garage (the
   * login is the same whichever garage they asked from).
   */
  listMine(userId: string, vendorId: string): Promise<ExitRequestRecord[]> {
    return db
      .select()
      .from(accountExitRequests)
      .where(
        and(
          eq(accountExitRequests.userId, userId),
          or(eq(accountExitRequests.vendorId, vendorId), eq(accountExitRequests.kind, 'delete'))
        )
      )
      .orderBy(desc(accountExitRequests.createdAt))
      .limit(20)
  },

  /** Null when one is open already (the partial unique indexes). */
  async insert(values: { userId: string; vendorId: string; kind: ExitKind; reason: string }) {
    try {
      const [row] = await db.insert(accountExitRequests).values(values).returning()
      return row ?? null
    } catch (error) {
      if (hasPgCode(error, '23505')) return null
      throw error
    }
  },

  /** The person takes it back: conditional on still open. */
  async cancelOpen(userId: string, vendorId: string, kind: ExitKind, at: Date): Promise<ExitRequestRecord | null> {
    const [row] = await db
      .update(accountExitRequests)
      .set({ status: 'cancelled', cancelledAt: at, updatedAt: at })
      .where(openOfKind(userId, vendorId, kind))
      .returning()
    return row ?? null
  },

  async findById(id: string): Promise<ExitRequestRecord | null> {
    const [row] = await db.select().from(accountExitRequests).where(eq(accountExitRequests.id, id)).limit(1)
    return row ?? null
  },

  /**
   * Approve, before the leave or delete runs: open → approved, so the person
   * can no longer cancel it underneath. Null when it is no longer open.
   */
  async claim(id: string, decidedBy: string, at: Date): Promise<ExitRequestRecord | null> {
    const [row] = await db
      .update(accountExitRequests)
      .set({ status: 'approved', decidedBy, decidedAt: at, updatedAt: at })
      .where(and(eq(accountExitRequests.id, id), eq(accountExitRequests.status, 'open')))
      .returning()
    return row ?? null
  },

  /** The leave or delete was refused (an open booking, say): the request is open again. */
  async unclaim(id: string, at: Date): Promise<void> {
    await db
      .update(accountExitRequests)
      .set({ status: 'open', decidedBy: null, decidedAt: null, updatedAt: at })
      .where(and(eq(accountExitRequests.id, id), eq(accountExitRequests.status, 'approved')))
  },

  /**
   * After an approved delete: the person's other open requests (a leave
   * somewhere) are done by it too. They close as approved, by the same admin.
   */
  async approveOthersOpen(userId: string, exceptId: string, decidedBy: string, at: Date): Promise<number> {
    const rows = await db
      .update(accountExitRequests)
      .set({ status: 'approved', decidedBy, decidedAt: at, updatedAt: at })
      .where(
        and(
          eq(accountExitRequests.userId, userId),
          eq(accountExitRequests.status, 'open'),
          ne(accountExitRequests.id, exceptId)
        )
      )
      .returning({ id: accountExitRequests.id })
    return rows.length
  },

  /** Decline, with the note the person reads: conditional on still open. */
  async decline(id: string, note: string, decidedBy: string, at: Date): Promise<ExitRequestRecord | null> {
    const [row] = await db
      .update(accountExitRequests)
      .set({ status: 'declined', teamNote: note, decidedBy, decidedAt: at, updatedAt: at })
      .where(and(eq(accountExitRequests.id, id), eq(accountExitRequests.status, 'open')))
      .returning()
    return row ?? null
  },

  async audit(
    action: 'staff_exit_approved' | 'staff_exit_declined',
    actor: { sub: string; name: string },
    request: ExitRequestRecord,
    garageName: string | null,
    detail: Record<string, unknown>
  ): Promise<void> {
    await db.insert(adminAuditLog).values({
      action,
      actorSub: actor.sub,
      actorName: actor.name,
      // Ids and the garage only: a deleted person's name and phone are blanked.
      summary: { vendorId: request.vendorId, garage: garageName, userId: request.userId, requestId: request.id, kind: request.kind },
      detail,
    })
  },

  /** Admin: every open request, oldest first, with the garage and the person. */
  listOpen() {
    return db
      .select(adminColumns)
      .from(accountExitRequests)
      .innerJoin(vendors, eq(vendors.id, accountExitRequests.vendorId))
      .innerJoin(users, eq(users.id, accountExitRequests.userId))
      .where(eq(accountExitRequests.status, 'open'))
      .orderBy(asc(accountExitRequests.createdAt))
      .limit(200)
  },

  /**
   * Admin: one garage's open requests, oldest first, and whether the person
   * still has a seat there (the owner may have removed them from Team since).
   */
  listOpenForGarage(vendorId: string) {
    return db
      .select({ ...adminColumns, seatStatus: userMemberMapping.status })
      .from(accountExitRequests)
      .innerJoin(vendors, eq(vendors.id, accountExitRequests.vendorId))
      .innerJoin(users, eq(users.id, accountExitRequests.userId))
      .leftJoin(
        userMemberMapping,
        and(
          eq(userMemberMapping.userId, accountExitRequests.userId),
          eq(userMemberMapping.vendorId, accountExitRequests.vendorId)
        )
      )
      .where(and(eq(accountExitRequests.vendorId, vendorId), eq(accountExitRequests.status, 'open')))
      .orderBy(asc(accountExitRequests.createdAt))
      .limit(50)
  },
}
