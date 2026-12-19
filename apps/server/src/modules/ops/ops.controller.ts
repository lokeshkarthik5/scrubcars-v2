import type { Context } from 'hono'
import { profileNudgesService } from '../vendors/profile-nudges.service.js'
import { opsService } from './ops.service.js'
import type { PendingDigestQuery } from './ops.validation.js'

export async function pendingDigest(c: Context, query: PendingDigestQuery) {
  const data = await opsService.pendingDigest({ dryRun: query.dryRun === '1' })
  return c.json({ success: true, data })
}

export async function bookingRing(c: Context, query: PendingDigestQuery) {
  const data = await opsService.bookingRing({ dryRun: query.dryRun === '1' })
  return c.json({ success: true, data })
}

export async function profileNudges(c: Context, query: PendingDigestQuery) {
  const data = await profileNudgesService.sweep({ dryRun: query.dryRun === '1' })
  return c.json({ success: true, data })
}
