'use client'

import { IconCircleX } from '@tabler/icons-react'
import { cn } from '@repo/core/utils'
import { msg, t, useT } from '@repo/core/i18n'
import { ScSheet } from './modal'

export type SortKey =
  | 'distance'
  | 'relevance'
  | 'rating'
  | 'price_asc'
  | 'price_desc'
  | 'soonest'

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'distance', label: msg('Nearest First') },
  // By each garage's first bookable time in the mode on screen (GET /vendors?sort=soonest).
  { value: 'soonest', label: msg('Soonest available') },
  { value: 'relevance', label: msg('Relevance') },
  { value: 'rating', label: msg('Top Rated') },
  { value: 'price_asc', label: msg('Cost: Low to High') },
  { value: 'price_desc', label: msg('Cost: High to Low') },
]

/** The sort's name, in the language in use. */
export function sortLabel(value: SortKey) {
  return t(SORT_OPTIONS.find((o) => o.value === value)?.label ?? 'Relevance')
}

interface SortSheetProps {
  open: boolean
  value: SortKey
  onChange: (value: SortKey) => void
  onClose: () => void
  /**
   * Set when we do not know where the customer is. "Nearest first" is then
   * shown disabled with a reason, rather than hidden — a missing option looks
   * like a missing feature, whereas a disabled one explains itself and points
   * at the fix.
   */
  locationUnavailable?: boolean
  /**
   * Whether "Top Rated" means anything for this list — see canSortByRating.
   * Unlike "Nearest first" it is hidden rather than disabled: there is
   * nothing the customer can do to make reviews exist, so a disabled row
   * would only advertise that the marketplace is empty.
   */
  ratingAvailable: boolean
  /**
   * "Soonest available": the garage list only, where a card shows the time
   * it was ranked by. Search has no mode and no times on its cards, so it
   * leaves it out.
   */
  offerSoonest?: boolean
}

/**
 * Whether sorting by rating can change anything: some garage in the list has
 * been reviewed. Until then every garage is "New", and a "Top Rated" option
 * sorts by a number nobody has.
 *
 * Only pages loaded so far can be checked, so while more remain the answer is
 * unknown and the option stays: a reviewed garage may sit further down a list
 * sorted by distance. It is hidden only once the whole result set is in and
 * nobody in it has a review.
 *
 * A list already sorted by rating keeps the option, so the sheet never shows
 * a selected sort that is missing from its own list.
 */
export function canSortByRating(
  vendors: ReadonlyArray<{ reviewCount: number }>,
  currentSort: SortKey,
  hasMore: boolean
) {
  return (
    currentSort === 'rating' ||
    hasMore ||
    vendors.some((v) => v.reviewCount > 0)
  )
}

export function SortSheet({
  open,
  value,
  onChange,
  onClose,
  locationUnavailable = false,
  ratingAvailable,
  offerSoonest = false,
}: SortSheetProps) {
  const t = useT()
  // ScSheet owns the slide-in/out, the scroll lock and Escape-to-close.
  return (
    <ScSheet open={open} onClose={onClose} aria-label={t('Sort by')}>
      <div>
        <div className="flex items-center justify-between border-b border-border px-5 pb-4 pt-1">
          <h2 className="text-[17px] font-semibold text-text-primary">{t('Sort by')}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close')}
            className="-mr-[11px] flex size-11 items-center justify-center"
          >
            <IconCircleX size={22} aria-hidden="true" className="text-text-secondary" />
          </button>
        </div>

        {SORT_OPTIONS.filter(
          (opt) =>
            (opt.value !== 'rating' || ratingAvailable) &&
            (opt.value !== 'soonest' || offerSoonest || value === 'soonest')
        ).map((opt) => {
          const disabled = opt.value === 'distance' && locationUnavailable

          return (
          <button
            key={opt.value}
            type="button"
            disabled={disabled}
            onClick={() => {
              onChange(opt.value)
              onClose()
            }}
            className="flex w-full items-center justify-between border-b border-border px-5 py-4 text-left last:border-b-0 disabled:opacity-40"
          >
            <span className="text-[15px] text-text-primary">
              {t(opt.label)}
              {disabled && (
                <span className="block text-[11px] text-text-muted">
                  {t('Turn on location to use this')}
                </span>
              )}
            </span>
            {/* White, like every other chosen state: a red radio here read as
                one more thing to press on a screen that already had one. */}
            <span
              className={cn(
                'flex h-[18px] w-[18px] items-center justify-center rounded-full border-2',
                value === opt.value ? 'border-text-primary' : 'border-text-muted'
              )}
            >
              {value === opt.value && <span className="h-2.5 w-2.5 rounded-full bg-text-primary" />}
            </span>
          </button>
          )
        })}
      </div>
    </ScSheet>
  )
}
