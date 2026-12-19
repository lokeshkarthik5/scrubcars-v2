'use client'

import { useT } from '@repo/core/i18n'
import { ScInput } from '@repo/ui/sc/input'
import { approxInvalid, approxMaxProblem } from '@/lib/inspection-price'

/**
 * The price boxes of an On inspection service (0073): the inspection fee,
 * optional (empty is a free inspection), a small approx price, also
 * optional, and one line saying what each means. The garage app draws the
 * same boxes and words (apps/vendors-app/components/services/pricing-block.tsx).
 *
 * With `approxMax` (0090, P-09) the approx price is a range: "From" and
 * "Up to", grouped under "Approx price (optional)", which customers see as
 * "Approx ₹1,500–₹4,000". Without it (onboarding) it is the one box.
 */
export function InspectionPriceFields({
  fee,
  approx,
  onFee,
  onApprox,
  approxMax,
  onApproxMax,
  idPrefix,
}: {
  fee: string
  approx: string
  onFee: (value: string) => void
  onApprox: (value: string) => void
  /** The range's top, "Up to" (0090). Left out: no range boxes. */
  approxMax?: string
  onApproxMax?: (value: string) => void
  /** Keeps the ids unique when two forms are on one page. */
  idPrefix: string
}) {
  const t = useT()
  const invalid = approxInvalid(approx)
  const ranged = approxMax !== undefined && onApproxMax !== undefined
  const topProblem = ranged ? approxMaxProblem(approx, approxMax) : null
  const hintId = `${idPrefix}-approx-hint`
  const error = invalid
    ? t('Enter an approx price above ₹0, or leave it empty.')
    : topProblem === 'invalid'
      ? t('Enter an “Up to” price above ₹0, or leave it empty.')
      : topProblem === 'needs_from'
        ? t('Add the “From” price first.')
        : topProblem === 'below'
          ? t('“Up to” can’t be less than “From”.')
          : null
  return (
    <div className="flex flex-col gap-2">
      <ScInput
        id={`${idPrefix}-inspection-fee`}
        label={t('Inspection fee (optional)')}
        type="number"
        inputMode="decimal"
        min={0}
        className="font-numeric"
        value={fee}
        onChange={(e) => onFee(e.target.value)}
      />
      {ranged ? (
        <fieldset className="flex flex-col gap-1.5" aria-describedby={hintId}>
          <legend className="mb-1.5 text-[11px] font-medium text-text-secondary">{t('Approx price (optional)')}</legend>
          <div className="grid grid-cols-2 gap-2">
            <ScInput
              id={`${idPrefix}-approx-price`}
              label={t('From')}
              type="number"
              inputMode="decimal"
              min={0}
              className="font-numeric"
              value={approx}
              aria-invalid={invalid || undefined}
              aria-describedby={hintId}
              onChange={(e) => onApprox(e.target.value)}
            />
            <ScInput
              id={`${idPrefix}-approx-price-max`}
              label={t('Up to')}
              type="number"
              inputMode="decimal"
              min={0}
              className="font-numeric"
              value={approxMax}
              aria-invalid={topProblem !== null || undefined}
              aria-describedby={hintId}
              onChange={(e) => onApproxMax(e.target.value)}
            />
          </div>
        </fieldset>
      ) : (
        <ScInput
          id={`${idPrefix}-approx-price`}
          label={t('Approx price (optional)')}
          type="number"
          inputMode="decimal"
          min={0}
          className="font-numeric"
          value={approx}
          aria-invalid={invalid || undefined}
          aria-describedby={hintId}
          onChange={(e) => onApprox(e.target.value)}
        />
      )}
      {error ? (
        <p id={hintId} role="alert" className="text-[11px] text-error">
          {error}
        </p>
      ) : (
        <p id={hintId} className="text-[11px] text-text-muted">
          {t('Leave the fee empty for a free inspection. The approx price is only a guide; you send the final bill after seeing the car.')}
        </p>
      )}
    </div>
  )
}
