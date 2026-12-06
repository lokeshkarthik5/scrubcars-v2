'use client'

import { useState } from 'react'
import { ScButton } from '@repo/ui/sc/button'
import { ScField } from '@repo/ui/sc/input'
import { ScSection } from '@repo/ui/sc/section'
import { SkeletonList } from '@repo/ui/sc/skeleton'
import { errorMessage } from '@repo/core/api/hooks/use-discounts'
import {
  useAdminOwnLinkFee,
  useSetAdminOwnLinkFee,
} from '@repo/core/api/hooks/use-own-link-fee'
import {
  parseOwnLinkPercent,
  type AdminOwnLinkFee,
} from '@repo/core/api/own-link-fee'
import { istDateTimeLabel } from '@repo/core/ist-input'
import { SavedNote, useSavedNote } from '@/components/save-bar'
import { SignedAs } from '@/components/signed-as'

const TITLE = 'Online payment fee'
const FIELD_LABEL = "Online payment fee for the garage's own customers (%)"

/**
 * The garage's online payment fee (0087): what Detlio takes, instead of
 * commission, when one of the garage's OWN customers books and pays through
 * a Detlio pay link the garage sent. 0–10%; an empty box is Detlio's default.
 * Saves with its own button, never with "Save changes", and every change is
 * audited with the signed-in admin's name. Only new checkouts take a new
 * rate: a booking keeps the rate it was made at.
 */
export function OwnLinkFeeSection({ vendorId }: { vendorId: string }) {
  const { data, isLoading, error } = useAdminOwnLinkFee(vendorId)
  // Here rather than in the form, which remounts once a save lands.
  const note = useSavedNote()
  if (isLoading) {
    return (
      <ScSection title={TITLE}>
        <SkeletonList count={1} itemClassName="h-14 rounded-[10px]" />
      </ScSection>
    )
  }
  if (error || !data) {
    return (
      <ScSection title={TITLE}>
        <p role="alert" className="text-[12px] text-error">
          {errorMessage(error, "Couldn't load the online payment fee.")}
        </p>
      </ScSection>
    )
  }
  return (
    <OwnLinkFeeForm
      key={`${data.percent ?? 'default'}-${data.lastChange?.at ?? ''}`}
      vendorId={vendorId}
      fee={data}
      note={note}
    />
  )
}

function OwnLinkFeeForm({
  vendorId,
  fee,
  note,
}: {
  vendorId: string
  fee: AdminOwnLinkFee
  note: ReturnType<typeof useSavedNote>
}) {
  const save = useSetAdminOwnLinkFee(vendorId)
  const saved = fee.percent === null ? '' : String(fee.percent)
  const [text, setText] = useState(saved)
  const [error, setError] = useState('')
  const parsed = parseOwnLinkPercent(text)
  const changed = text.trim() !== saved
  const invalid = parsed === undefined

  const submit = () => {
    if (invalid) return
    setError('')
    note.saving()
    save.mutate(parsed, {
      onSuccess: () => note.saved(),
      onError: (err) => {
        note.reset()
        setError(errorMessage(err, "Couldn't save the online payment fee"))
      },
    })
  }

  return (
    <ScSection title={TITLE} action={<SavedNote state={note.state} />}>
      <p className="text-[12px] text-text-muted">
        Charged instead of commission when one of this garage’s own customers
        books and pays through a Detlio pay link the garage sent. Customers
        Detlio brings pay the normal commission. Leave it empty for Detlio’s
        default ({fee.defaultPercent}%). New bookings only: a booking keeps the
        rate it was made at.
      </p>
      <ScField
        label={FIELD_LABEL}
        value={text}
        onChange={setText}
        inputMode="decimal"
        placeholder={`${fee.defaultPercent} (default)`}
        autoComplete="off"
        className="font-numeric"
        aria-invalid={changed && invalid ? true : undefined}
      />
      <p className="text-[12px] text-text-secondary">
        Charged now:{' '}
        <span className="font-numeric text-text-primary">
          {fee.effectivePercent}%
        </span>
        {fee.percent === null && ' (Detlio’s default)'}
        {!fee.linksOn && ' · pay links are not switched on yet'}
      </p>
      <SignedAs />
      {changed && invalid && (
        <p className="text-[12px] text-error">
          Enter 0 to 10, with at most two decimals, like 2.5.
        </p>
      )}
      {error && (
        <p role="alert" className="text-[12px] text-error">
          {error}
        </p>
      )}
      {fee.lastChange && (
        <p className="text-[12px] text-text-muted">
          Last changed by {fee.lastChange.by},{' '}
          {istDateTimeLabel(fee.lastChange.at)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <ScButton
          variant="secondary"
          onClick={submit}
          disabled={!changed || invalid || save.isPending}
          className="min-h-11"
          fullWidth={false}
        >
          {save.isPending ? 'Saving…' : 'Save online payment fee'}
        </ScButton>
      </div>
    </ScSection>
  )
}
