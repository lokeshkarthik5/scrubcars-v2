'use client'

import { useState } from 'react'
import { useEnquiryStats } from '@repo/core/api/hooks/use-enquiries'
import {
  LOST_REASON_LABELS,
  SOURCE_CHIP_LABELS,
  compareWords,
} from '@repo/core/enquiries'
import { monthName, recentMonths, rupees } from '@repo/core/garage-book'
import { useIsVendorAdmin } from '@repo/core/hooks/use-vendor-role'
import { useT, useTn } from '@repo/core/i18n'
import { cn } from '@repo/core/utils'
import { SkeletonList } from '@repo/ui/sc/skeleton'
import {
  BackHeader,
  LoadFailed,
  Overline,
  Tile,
  raised,
} from '@/components/book/parts'
import { EnquiryScreen } from '@/components/enquiries/parts'

/**
 * What enquiries brought in (E9): a month's enquiries and how many booked,
 * the booked value (the owner's only), the first reply's average, where
 * they came from with the booked ones of each, and why the rest didn't
 * book. "First reply" is the first thing done to a new one (a call, a
 * note, a follow-up); part B adds the real reply in the chat.
 */
export default function EnquiryStatsPage() {
  const t = useT()
  const tn = useTn()
  const isOwner = useIsVendorAdmin()
  const now = new Date()
  const months = recentMonths(now)
  const [month, setMonth] = useState(months[0]!)
  const stats = useEnquiryStats(month === months[0] ? undefined : month)
  const data = stats.data
  const top = data ? Math.max(1, ...data.bySource.map((row) => row.total)) : 1
  const before = data ? monthName(data.previous.month, now) : ''
  const change = data ? compareWords(data.total, data.previous.total) : null

  return (
    <EnquiryScreen className="gap-4 pb-10">
      <BackHeader
        title={
          month === months[0]
            ? t('Enquiries this month')
            : t('Enquiries in {month}', { month: monthName(month, now) })
        }
        back="/book/enquiries"
        right={
          <label
            className={cn(
              raised,
              'relative flex h-10 items-center rounded-small pr-2 pl-3.5 text-t4 font-semibold text-text-primary'
            )}
          >
            <span className="sr-only">{t('Month')}</span>
            <select
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              className="appearance-none bg-transparent pr-5 outline-none"
            >
              {months.map((m) => (
                <option key={m} value={m} className="bg-[#17171b]">
                  {monthName(m, now)}
                </option>
              ))}
            </select>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              className="pointer-events-none absolute right-2"
              aria-hidden
            >
              <path d="M6 9l6 6l6 -6" />
            </svg>
          </label>
        }
      />

      {data ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Tile
              label={t('Enquiries')}
              value={data.total}
              sub={
                change?.kind === 'same'
                  ? t('Same as {month}', { month: before })
                  : change?.kind === 'more'
                    ? t('+{count} vs {month}', {
                        count: change.n,
                        month: before,
                      })
                    : t('−{count} vs {month}', {
                        count: change?.n ?? 0,
                        month: before,
                      })
              }
            />
            <Tile
              label={t('Booked')}
              value={data.booked}
              sub={t('{percent}% of enquiries', {
                percent: data.conversionPct,
              })}
            />
            {isOwner && data.bookedValuePaise !== undefined && (
              <Tile
                label={t('Booked value')}
                value={rupees(data.bookedValuePaise) ?? '₹0'}
                sub={t('from enquiries')}
              />
            )}
            <Tile
              label={t('First reply')}
              value={
                data.avgFirstReplyMins === null
                  ? '–'
                  : data.avgFirstReplyMins < 60
                    ? t('{count} min', { count: data.avgFirstReplyMins })
                    : t('{count} h', {
                        count: Math.round(data.avgFirstReplyMins / 60),
                      })
              }
              sub={t('on average')}
            />
            {!isOwner && (
              <Tile
                label={t('Still open')}
                value={data.open}
                sub={t('to follow up')}
              />
            )}
          </div>

          <div className="fx-edge flex flex-col gap-3 rounded-surface px-4 py-3.5">
            <Overline>{t('Where they came from')}</Overline>
            {data.bySource.length === 0 ? (
              <p className="text-[13px] text-[#8E8E98]">
                {t('No enquiries this month yet.')}
              </p>
            ) : (
              data.bySource.map((row) => (
                <div key={row.group} className="flex flex-col gap-1.5">
                  <div className="flex justify-between gap-2 text-[13px]">
                    <span className="text-text-primary">
                      {t(SOURCE_CHIP_LABELS[row.group])}
                    </span>
                    <span className="text-[#A8A8B2]">
                      <b className="font-numeric font-semibold text-text-primary">
                        {row.total}
                      </b>{' '}
                      · {tn(row.booked, '{count} booked', '{count} booked')}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-[4px] bg-[#141416]">
                    <i
                      className="block h-full rounded-[4px] bg-[linear-gradient(90deg,#c10025,#ff3550)]"
                      style={{
                        width: `${Math.round((row.total / top) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="fx-edge flex flex-col gap-2 rounded-surface px-4 py-3.5">
            <Overline>{t('Why they didn’t book')}</Overline>
            <p className="text-[13.5px] leading-5 text-[#C8C8D0]">
              {data.lost.length === 0
                ? t('None marked lost.')
                : data.lost.map((row, index) => (
                    <span key={row.reason}>
                      {index > 0 && ' · '}
                      {t(LOST_REASON_LABELS[row.reason])}{' '}
                      <b className="font-numeric">{row.count}</b>
                    </span>
                  ))}
            </p>
          </div>
        </>
      ) : stats.isError ? (
        <LoadFailed
          what={t('the stats')}
          onRetry={() => void stats.refetch()}
        />
      ) : (
        <SkeletonList count={3} itemClassName="h-24" />
      )}
    </EnquiryScreen>
  )
}
