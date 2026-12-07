/**
 * The online payment fee (0087): what Detlio charges a garage, instead of
 * commission, on a booking from one of the garage's OWN customers who paid
 * through a Detlio pay link the garage sent. A per-garage rate set by admin,
 * 0–10%; null means Detlio's default (OWN_LINK_FEE_DEFAULT_BPS, 3%).
 */
import { apiClient } from './client'
import { signedBody } from './admin-signer'

/** GET / PUT /admin/vendors/:vendorId/own-link-fee */
export interface AdminOwnLinkFee {
  /** The garage's own percent (2.5 for 2.5%), or null when it takes the default. */
  percent: number | null
  defaultPercent: number
  /** What a pay-link booking at this garage is charged now. */
  effectivePercent: number
  /** Whether pay links can be made at all (OWN_LINK_SECRET is set on the API). */
  linksOn: boolean
  lastChange: { by: string; at: string } | null
}

/** The biggest fee admin can set, in percent. */
export const OWN_LINK_FEE_MAX_PERCENT = 10

/**
 * A typed percent ("2.5", "0", "") to what the API takes: a number 0–10 with
 * at most two decimals, null for an empty box (the default), or undefined
 * when it can't be saved.
 */
export function parseOwnLinkPercent(text: string): number | null | undefined {
  const trimmed = text.trim()
  if (trimmed === '') return null
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(trimmed)) return undefined
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value < 0 || value > OWN_LINK_FEE_MAX_PERCENT) return undefined
  return value
}

export async function getAdminOwnLinkFee(vendorId: string): Promise<AdminOwnLinkFee> {
  return apiClient<AdminOwnLinkFee>(`/admin/vendors/${vendorId}/own-link-fee`)
}

export async function setAdminOwnLinkFee(vendorId: string, percent: number | null): Promise<AdminOwnLinkFee> {
  return apiClient<AdminOwnLinkFee>(`/admin/vendors/${vendorId}/own-link-fee`, {
    method: 'PUT',
    body: signedBody({ percent }),
  })
}
