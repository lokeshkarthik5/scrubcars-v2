'use client'

import Link from 'next/link'
import { IconChevronRight, IconInbox } from '@tabler/icons-react'
import { useEnquirySummary } from '@repo/core/api/hooks/use-enquiries'
import { enquiryWho } from '@repo/core/enquiries'
import { useT, useTn } from '@repo/core/i18n'
import { HubRow } from '@/components/hub/parts'
import { IconWell, Overline } from '@/components/book/parts'
import { useEnquiriesOn } from '@/lib/enquiries'
import { NewDot, useSince } from './parts'

/** "3 new · 2 to follow up", or what to do when there are none. */
function useCountsLine() {
  const t = useT()
  const tn = useTn()
  return (counts: { new: number; followUp: number }) =>
    counts.new + counts.followUp === 0
      ? t('Nothing waiting')
      : [
          counts.new > 0 ? tn(counts.new, '{count} new', '{count} new') : null,
          counts.followUp > 0
            ? tn(
                counts.followUp,
                '{count} to follow up',
                '{count} to follow up'
              )
            : null,
        ]
          .filter(Boolean)
          .join(' · ')
}

/**
 * Home's Enquiries card (E1), with Garage Book on: the counts and the
 * newest two. Before the first enquiry, one line that says what it's for.
 */
export function EnquiriesHomeCard() {
  const t = useT()
  const since = useSince()
  const on = useEnquiriesOn().on
  const summary = useEnquirySummary(on)
  const line = useCountsLine()
  const data = summary.data
  if (!on || !data) return null
  const now = new Date()

  if (data.counts.all === 0) {
    return (
      <Link
        href="/book/enquiries"
        className="fx-edge fx-press flex items-center gap-3 rounded-surface px-4 py-3"
      >
        <IconWell>
          <IconInbox size={19} aria-hidden />
        </IconWell>
        <span className="min-w-0 flex-1">
          <span className="block text-t3 font-semibold text-text-primary">
            {t('Enquiries')}
          </span>
          <span className="block text-[12px] text-[#A8A8B2]">
            {t(
              'Note every call and walk-in that hasn’t booked yet, and follow up'
            )}
          </span>
        </span>
        <IconChevronRight
          size={20}
          className="shrink-0 text-[#8E8E98]"
          aria-hidden
        />
      </Link>
    )
  }

  return (
    <Link
      href="/book/enquiries"
      className="fx-edge fx-press flex flex-col gap-3 rounded-surface px-4 py-3.5"
      data-testid="enquiries-home-card"
    >
      <span className="flex items-center gap-3">
        <IconWell>
          <IconInbox size={19} aria-hidden />
        </IconWell>
        <span className="min-w-0 flex-1">
          <Overline tone="red">{t('Enquiries')}</Overline>
          <span className="mt-0.5 block text-t2 font-semibold text-text-primary">
            {line(data.counts)}
          </span>
        </span>
        <IconChevronRight
          size={20}
          className="shrink-0 text-[#8E8E98]"
          aria-hidden
        />
      </span>
      {data.items.length > 0 && (
        <span className="flex flex-col gap-2">
          {data.items.map((enquiry) => (
            <span
              key={enquiry.id}
              className="flex items-center gap-2 text-[13px]"
            >
              {!enquiry.seen && <NewDot />}
              <b className="max-w-[40%] shrink-0 truncate font-semibold text-text-primary">
                {enquiryWho(enquiry) ?? t('No name yet')}
              </b>
              <span className="min-w-0 flex-1 truncate text-[#A8A8B2]">
                {enquiry.lastLine ?? enquiry.note ?? enquiry.service ?? ''}
              </span>
              <span className="shrink-0 text-[12px] text-[#8E8E98]">
                {since(enquiry.lastMessageAt, now)}
              </span>
            </span>
          ))}
        </span>
      )}
    </Link>
  )
}

/** The same, as a row of Home's list card on today's screens (Garage Book's new screens off). */
export function EnquiriesHomeRow() {
  const t = useT()
  const on = useEnquiriesOn().on
  const summary = useEnquirySummary(on)
  const line = useCountsLine()
  if (!on) return null
  const counts = summary.data?.counts
  return (
    <HubRow
      href="/book/enquiries"
      icon={IconInbox}
      label={
        <span className="flex items-center gap-2">
          {t('Enquiries')}
          {counts && counts.new > 0 && (
            <span className="inline-flex min-w-[22px] items-center justify-center rounded-full bg-brand-red-fill px-1.5 font-numeric text-[12px] font-semibold leading-[22px] text-brand-white">
              {counts.new}
            </span>
          )}
        </span>
      }
      sub={
        counts && counts.all > 0
          ? line(counts)
          : t('Calls and walk-ins to follow up')
      }
    />
  )
}
