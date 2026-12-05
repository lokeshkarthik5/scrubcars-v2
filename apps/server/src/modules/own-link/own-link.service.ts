import { AppError } from '../../lib/errors.js'
import { env } from '../../lib/env.js'
import { logger } from '../../lib/logger.js'
import {
  bpsFromPercent,
  garageOwnLinkBps,
  percentFromBps,
  signOwnLink,
  type OwnLinkInput,
  type SignedOwnLink,
} from '../../lib/own-link.js'
import { vendorInBin } from '../../lib/vendor-bin.js'
import { ownLinkRepository, type OwnLinkGarageRow } from './own-link.repository.js'
import type { GarageOwnLinkInput } from './own-link.validation.js'

const log = logger.child({ module: 'own-link' })

function garageNotFound() {
  return new AppError(404, 'Garage not found', 'VENDOR_NOT_FOUND')
}

function linksOff() {
  return new AppError(
    503,
    'Pay links aren’t switched on yet. Ask Detlio to turn them on.',
    'OWN_LINK_OFF'
  )
}

/** What admin's card shows: the garage's own rate (or none), the default, and what applies. */
function adminView(garage: OwnLinkGarageRow, last: { actorName: string; createdAt: Date } | null) {
  const defaultBps = env.ownLinkFeeDefaultBps
  return {
    /** The garage's own percent, or null when it takes Detlio's default. */
    percent: garage.ownLinkFeeBps === null ? null : percentFromBps(garage.ownLinkFeeBps),
    defaultPercent: percentFromBps(defaultBps),
    /** What a pay-link booking at this garage is charged now. */
    effectivePercent: percentFromBps(garageOwnLinkBps(garage.ownLinkFeeBps, defaultBps)),
    /** Whether pay links can be made at all (OWN_LINK_SECRET set). */
    linksOn: env.ownLinkSecret !== null,
    lastChange: last ? { by: last.actorName, at: last.createdAt.toISOString() } : null,
  }
}

export const ownLinkService = {
  /**
   * A signed pay link for one of a garage's own customers (0087): the
   * garage's checkout on the customer site with `?own=<token>`, valid 14
   * days, for one booking. The Enquiries pay-link endpoint calls this with
   * the enquiry's id; the caller has already checked the garage is the
   * tenant's and the services are its own. 503 OWN_LINK_OFF without
   * OWN_LINK_SECRET.
   */
  sign(input: OwnLinkInput, now = new Date()): SignedOwnLink {
    if (!env.ownLinkSecret) throw linksOff()
    return signOwnLink(input, now, { secret: env.ownLinkSecret, siteUrl: env.garageBookSiteUrl })
  },

  /**
   * POST /vendors/me/own-links: the garage (owner seat) makes a pay link for
   * services of its own that are live. Returns the link, when it stops
   * working and the fee its bookings will carry today.
   */
  async makeForGarage(vendorId: string, input: GarageOwnLinkInput, now = new Date()) {
    if (!env.ownLinkSecret) throw linksOff()
    const garage = await ownLinkRepository.findGarage(vendorId)
    if (!garage || garage.purgedAt) throw garageNotFound()
    if (garage.deletedAt) throw vendorInBin()
    const wanted = [...new Set(input.serviceIds)]
    const live = new Set(await ownLinkRepository.activeServiceIds(vendorId, wanted))
    if (wanted.some((id) => !live.has(id))) {
      throw new AppError(400, 'Pick services from your own price list.', 'OWN_LINK_SERVICE_NOT_FOUND')
    }
    const link = ownLinkService.sign(
      {
        vendorId,
        enquiryId: input.enquiryId ?? null,
        serviceIds: wanted,
        date: input.date ?? null,
        slot: input.slot ?? null,
        mode: input.mode ?? null,
      },
      now
    )
    // The link's id only: never the token, never a customer.
    log.info({ vendorId, linkId: link.linkId, enquiryId: input.enquiryId ?? null }, 'own_link:made')
    return {
      url: link.url,
      expiresAt: link.expiresAt.toISOString(),
      feePercent: percentFromBps(garageOwnLinkBps(garage.ownLinkFeeBps, env.ownLinkFeeDefaultBps)),
    }
  },

  /** GET /admin/vendors/:vendorId/own-link-fee */
  async getForAdmin(vendorId: string) {
    const garage = await ownLinkRepository.findGarage(vendorId)
    if (!garage || garage.purgedAt) throw garageNotFound()
    return adminView(garage, await ownLinkRepository.lastChange(vendorId))
  },

  /**
   * PUT /admin/vendors/:vendorId/own-link-fee: the garage's own rate, 0–10%
   * (null: Detlio's default), audited with who and before → after. Only new
   * checkouts take it: a booking keeps the rate it was made at. A garage in
   * the Bin is read-only, as for every other admin write on it.
   */
  async setByAdmin(vendorId: string, percent: number | null, actor: { sub: string; name: string }) {
    const bps = percent === null ? null : bpsFromPercent(percent)
    if (percent !== null && bps === null) {
      throw new AppError(400, 'Enter a fee from 0% to 10%, with at most two decimals.', 'OWN_LINK_FEE_INVALID')
    }
    const garage = await ownLinkRepository.findGarage(vendorId)
    if (!garage || garage.purgedAt) throw garageNotFound()
    if (garage.deletedAt) throw vendorInBin()
    const saved = await ownLinkRepository.setFee({ vendorId, bps, defaultBps: env.ownLinkFeeDefaultBps, actor })
    if (!saved) throw garageNotFound()
    log.info({ vendorId, beforeBps: saved.before, afterBps: bps, by: actor.name }, 'own_link:fee_changed')
    return ownLinkService.getForAdmin(vendorId)
  },
}
