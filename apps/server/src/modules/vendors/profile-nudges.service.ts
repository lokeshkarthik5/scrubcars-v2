import { isDevicePushEnabled, isPushEnabled } from '../../lib/env.js'
import { logger } from '../../lib/logger.js'
import { isNudgeQuietHour, nudgeCutoff, pickNudge, profileNudgeMessage, type NudgeKey } from '../../lib/profile-nudge.js'
import { pushService } from '../push/push.service.js'
import { profileNudgesRepository } from './profile-nudges.repository.js'
import { vendorReadinessService } from './vendors-readiness.service.js'

const log = logger.child({ module: 'profile-nudges' })

/** Garages read in one run, at most. A second call carries on: those sent are claimed. */
const NUDGE_BATCH = 300
/** One run stops starting new garages after this long (a function has 60 s). */
const NUDGE_BUDGET_MS = 40_000

/**
 * The weekly "finish your profile" push (Partner 1.0.1, 0092; rules in
 * lib/profile-nudge.ts), run by POST /ops/profile-nudges from an outside
 * weekly timer. For each active garage not nudged in 7 days whose owner has
 * notifications on and that has no booking waiting: its checklist (the same
 * facts as GET /vendors/me/readiness, read one after another), and, if
 * anything is missing, ONE push to the owner's own devices for the most
 * important item. A complete garage gets nothing. Quiet hours (22:00–07:00
 * IST) send nothing. A dry run only counts.
 */
export const profileNudgesService = {
  async sweep(options: { dryRun: boolean }, now = new Date()) {
    const channels = { browsers: isPushEnabled(), phones: isDevicePushEnabled() }
    if (!channels.browsers && !channels.phones) return { enabled: false as const }
    if (isNudgeQuietHour(now)) return { enabled: true as const, quietHours: true as const }

    const started = Date.now()
    const cutoff = nudgeCutoff(now)
    const summary = {
      enabled: true as const,
      checked: 0,
      sent: 0,
      complete: 0,
      skipped: 0,
      failed: 0,
      items: {} as Partial<Record<NudgeKey, number>>,
    }
    const candidates = await profileNudgesRepository.candidates(cutoff, channels, NUDGE_BATCH)
    for (const garage of candidates) {
      if (Date.now() - started > NUDGE_BUDGET_MS) return { ...summary, outOfTime: true as const }
      summary.checked += 1
      try {
        const checklist = await vendorReadinessService.garageChecklist(garage.vendorId)
        const key = pickNudge(checklist)
        if (!key) {
          summary.complete += 1
          if (!options.dryRun) await profileNudgesRepository.markChecked(garage.vendorId, now)
          continue
        }
        if (!options.dryRun) {
          if (!(await profileNudgesRepository.claim(garage.vendorId, now, cutoff))) {
            summary.skipped += 1
            await profileNudgesRepository.markChecked(garage.vendorId, now)
            continue
          }
          await pushService.sendNow(
            { audience: 'garage', vendorId: garage.vendorId, userId: garage.ownerId },
            profileNudgeMessage(key)
          )
        }
        summary.sent += 1
        summary.items[key] = (summary.items[key] ?? 0) + 1
      } catch (err) {
        summary.failed += 1
        log.error({ err, vendorId: garage.vendorId }, 'profile_nudge:failed')
      }
    }
    if (summary.sent + summary.failed > 0) log.info({ ...summary, dryRun: options.dryRun }, 'profile_nudge:run')
    return summary
  },
}
