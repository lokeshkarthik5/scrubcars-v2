import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { adminAuditLog, services, vendors } from '../../db/schema.js'

/** The audit action every change of a garage's online payment fee is logged as. */
export const OWN_LINK_FEE_AUDIT_ACTION = 'own_link_fee_changed'

export interface OwnLinkGarageRow {
  id: string
  businessName: string
  ownLinkFeeBps: number | null
  deletedAt: Date | null
  purgedAt: Date | null
}

const GARAGE_COLUMNS = {
  id: vendors.id,
  businessName: vendors.businessName,
  ownLinkFeeBps: vendors.ownLinkFeeBps,
  deletedAt: vendors.deletedAt,
  purgedAt: vendors.purgedAt,
}

export const ownLinkRepository = {
  async findGarage(vendorId: string): Promise<OwnLinkGarageRow | null> {
    const [row] = await db.select(GARAGE_COLUMNS).from(vendors).where(eq(vendors.id, vendorId)).limit(1)
    return row ?? null
  },

  /**
   * Saves the garage's rate (null: the default) under its row lock, with an
   * admin_audit_log row of before and after in the same transaction. Returns
   * the rate it had before, or undefined when the garage is gone.
   */
  async setFee(input: {
    vendorId: string
    bps: number | null
    defaultBps: number
    actor: { sub: string; name: string }
  }): Promise<{ before: number | null } | undefined> {
    return db.transaction(async (tx) => {
      const [row] = await tx
        .select({ ownLinkFeeBps: vendors.ownLinkFeeBps, businessName: vendors.businessName })
        .from(vendors)
        .where(eq(vendors.id, input.vendorId))
        .for('update')
      if (!row) return undefined
      await tx.update(vendors).set({ ownLinkFeeBps: input.bps }).where(eq(vendors.id, input.vendorId))
      await tx.insert(adminAuditLog).values({
        action: OWN_LINK_FEE_AUDIT_ACTION,
        actorSub: input.actor.sub.slice(0, 200),
        actorName: input.actor.name.slice(0, 100),
        summary: { vendorId: input.vendorId, garage: row.businessName },
        detail: { beforeBps: row.ownLinkFeeBps, afterBps: input.bps, defaultBps: input.defaultBps },
      })
      return { before: row.ownLinkFeeBps }
    })
  },

  /** The latest change of this garage's rate: who and when, for the card's footnote. */
  async lastChange(vendorId: string) {
    const [row] = await db
      .select({ actorName: adminAuditLog.actorName, createdAt: adminAuditLog.createdAt })
      .from(adminAuditLog)
      .where(and(eq(adminAuditLog.action, OWN_LINK_FEE_AUDIT_ACTION), sql`${adminAuditLog.summary}->>'vendorId' = ${vendorId}`))
      .orderBy(desc(adminAuditLog.createdAt))
      .limit(1)
    return row ?? null
  },

  /** Which of these services are this garage's own, live ones. */
  async activeServiceIds(vendorId: string, serviceIds: string[]): Promise<string[]> {
    if (serviceIds.length === 0) return []
    const rows = await db
      .select({ id: services.id })
      .from(services)
      .where(and(eq(services.vendorId, vendorId), inArray(services.id, serviceIds), eq(services.isActive, true), isNull(services.deletedAt)))
    return rows.map((row) => row.id)
  },
}
