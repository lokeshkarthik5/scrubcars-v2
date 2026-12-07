'use client'

import { OwnLinkFeeSection } from '@/components/own-link-fee-section'
import { PayoutAccountSection } from '@/components/payout-account-section'
import { VendorTeamSection } from '../team-section'

/**
 * Team & payout (`?tab=team`): who can sign in to the garage's app, where
 * Detlio pays it, and its online payment fee on pay-link bookings from its
 * own customers (0087). Each saves on its own, never with Save changes.
 * MISSING_TABS sends "Payout details" here.
 */
export function TeamPayoutTab({
  vendorId,
  onSaved,
}: {
  vendorId: string
  /** A payout save landed: the checklist may have changed. */
  onSaved?: () => void
}) {
  return (
    <div className="grid items-start gap-4 @3xl:grid-cols-2">
      <VendorTeamSection vendorId={vendorId} />
      <div className="flex flex-col gap-4">
        <PayoutAccountSection vendorId={vendorId} onSaved={onSaved} />
        <OwnLinkFeeSection vendorId={vendorId} />
      </div>
    </div>
  )
}
