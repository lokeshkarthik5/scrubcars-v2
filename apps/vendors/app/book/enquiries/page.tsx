'use client'

import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  IconChartBar,
  IconDots,
  IconFileImport,
  IconMessageBolt,
  IconPlugConnected,
  IconSearch,
} from '@tabler/icons-react'
import { useEnquiries } from '@repo/core/api/hooks/use-enquiries'
import { useEnquiryChannels } from '@repo/core/api/hooks/use-enquiry-channels'
import {
  ENQUIRY_TABS,
  SOURCE_CHIP_LABELS,
  SOURCE_GROUPS,
  TAB_LABELS,
  type EnquiryTab,
  type SourceGroup,
} from '@repo/core/enquiries'
import { useIsVendorAdmin } from '@repo/core/hooks/use-vendor-role'
import { msg, useT, useTn } from '@repo/core/i18n'
import { cn } from '@repo/core/utils'
import { ScSheet } from '@repo/ui/sc/modal'
import { SkeletonList } from '@repo/ui/sc/skeleton'
import {
  BackHeader,
  Footnote,
  LoadFailed,
  Seg,
  raised,
} from '@/components/book/parts'
import { ReconnectBanner } from '@/components/enquiries/channels'
import {
  EnquiryCard,
  EnquiryScreen,
  SOURCE_ICONS,
} from '@/components/enquiries/parts'

const EMPTY: Record<EnquiryTab, string> = {
  new: msg('No new enquiries.'),
  follow_up: msg('Nothing to follow up.'),
  booked: msg('None booked yet.'),
  all: msg('No enquiries yet.'),
}

/**
 * Enquiries (E2): every enquiry in one list. New / Follow up / Booked / All
 * with their counts, chips for where they came from (only the ones there
 * are), a search by name, phone or car, and Add. The menu has Connect
 * accounts, Automatic replies and Bring in a list (the owner's), and Stats.
 * A banner says when Instagram or WhatsApp needs connecting again.
 */
export default function EnquiriesPage() {
  return (
    <Suspense fallback={null}>
      <Inbox />
    </Suspense>
  )
}

function Inbox() {
  const t = useT()
  const tn = useTn()
  const router = useRouter()
  const params = useSearchParams()
  const isOwner = useIsVendorAdmin()
  const tabParam = params.get('tab')
  const tab: EnquiryTab = (ENQUIRY_TABS as readonly string[]).includes(
    tabParam ?? ''
  )
    ? (tabParam as EnquiryTab)
    : 'new'
  const [source, setSource] = useState<SourceGroup | undefined>(undefined)
  const [typed, setTyped] = useState('')
  const [q, setQ] = useState('')
  const [menu, setMenu] = useState(false)
  const [now, setNow] = useState(() => new Date())

  // The search asks once typing stops; the times on the cards move on each minute.
  useEffect(() => {
    const timer = setTimeout(() => setQ(typed.trim()), 300)
    return () => clearTimeout(timer)
  }, [typed])
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  const list = useEnquiries({ tab, source, q: q || undefined })
  const channels = useEnquiryChannels()
  const connected =
    channels.data?.instagram.status === 'connected' ||
    channels.data?.whatsapp.status === 'connected'
  const first = list.data?.pages[0]
  const items = list.data?.pages.flatMap((page) => page.items) ?? []
  const counts = first?.counts
  const chips = SOURCE_GROUPS.filter(
    (group) => group === source || (first?.bySource[group] ?? 0) > 0
  )

  const setTab = (next: EnquiryTab) => {
    setSource(undefined)
    router.replace(
      next === 'new' ? '/book/enquiries' : `/book/enquiries?tab=${next}`
    )
  }

  return (
    <EnquiryScreen nav className="gap-4">
      <BackHeader
        title={t('Enquiries')}
        back="/home"
        sub={
          counts
            ? [
                tn(counts.new, '{count} new', '{count} new'),
                first && first.dueToday > 0
                  ? tn(
                      first.dueToday,
                      '{count} to follow up today',
                      '{count} to follow up today'
                    )
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
        right={
          <span className="flex shrink-0 items-center gap-2">
            <Link
              href="/book/enquiries/new"
              className={cn(
                raised,
                'flex h-10 items-center gap-1.5 rounded-small px-3.5 text-t4 font-semibold text-text-primary'
              )}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
              {t('Add')}
            </Link>
            <button
              type="button"
              aria-label={t('More')}
              onClick={() => setMenu(true)}
              className={cn(
                raised,
                'grid size-10 place-items-center rounded-small text-text-primary'
              )}
            >
              <IconDots size={20} aria-hidden />
            </button>
          </span>
        }
      />

      <ReconnectBanner channels={channels.data} />

      <Seg<EnquiryTab>
        compact
        label={msg('Show enquiries')}
        value={tab}
        options={ENQUIRY_TABS.map((value) => ({
          value,
          label: TAB_LABELS[value],
          count:
            !counts || value === 'all'
              ? undefined
              : value === 'new'
                ? counts.new
                : value === 'follow_up'
                  ? counts.followUp
                  : counts.booked,
        }))}
        onChange={setTab}
      />

      <div className="fx-recessed flex h-12 items-center gap-2.5 rounded-control px-3">
        <IconSearch size={18} className="shrink-0 text-[#8A8A94]" aria-hidden />
        <input
          type="search"
          aria-label={t('Search enquiries')}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          placeholder={t('Name, phone or car')}
          className="min-w-0 flex-1 border-0 bg-transparent text-t3 text-text-primary outline-none placeholder:text-[#8A8A94]"
        />
      </div>

      {chips.length > 0 && (
        <div
          role="group"
          aria-label={t('Where they came from')}
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none]"
        >
          <Chip
            on={source === undefined}
            onClick={() => setSource(undefined)}
            label={t('All')}
          />
          {chips.map((group) => {
            const Glyph = SOURCE_ICONS[group]
            return (
              <Chip
                key={group}
                on={source === group}
                onClick={() => setSource(source === group ? undefined : group)}
                label={t(SOURCE_CHIP_LABELS[group])}
                icon={<Glyph size={15} stroke={1.8} aria-hidden />}
              />
            )
          })}
        </div>
      )}

      {list.isError && !list.data ? (
        <LoadFailed
          what={t('your enquiries')}
          onRetry={() => void list.refetch()}
        />
      ) : !list.data ? (
        <SkeletonList count={3} itemClassName="h-28" />
      ) : items.length === 0 ? (
        <div className="fx-edge flex flex-col gap-1 rounded-surface px-4 py-5 text-center">
          <span className="text-t3 font-semibold text-text-primary">
            {q ? t('No enquiry matches that.') : t(EMPTY[tab])}
          </span>
          {!q && (
            <span className="text-[12.5px] text-[#A8A8B2]">
              {t(
                'Add one when someone calls or walks in, so nobody is forgotten.'
              )}
            </span>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {items.map((enquiry) => (
            <EnquiryCard key={enquiry.id} enquiry={enquiry} now={now} />
          ))}
          {list.hasNextPage && (
            <button
              type="button"
              disabled={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
              className={cn(
                raised,
                'h-12 rounded-control text-t4 font-semibold text-text-primary'
              )}
            >
              {list.isFetchingNextPage ? t('Loading…') : t('Show more')}
            </button>
          )}
        </div>
      )}

      <Footnote>
        {connected
          ? t('New Instagram and WhatsApp messages come here by themselves.')
          : t(
              'Instagram and WhatsApp messages come here too, once you connect them.'
            )}
      </Footnote>

      {menu && (
        <ScSheet
          open
          onClose={() => setMenu(false)}
          aria-label={t('More')}
          className="px-4"
        >
          <div className="flex flex-col gap-2 pb-2">
            <MenuLink
              href="/book/enquiries/connect"
              icon={
                <IconPlugConnected
                  size={20}
                  className="text-[#D4D4DA]"
                  aria-hidden
                />
              }
              title={t('Connect accounts')}
              sub={t('Instagram and WhatsApp Business')}
            />
            {isOwner && (
              <MenuLink
                href="/book/enquiries/automations"
                icon={
                  <IconMessageBolt
                    size={20}
                    className="text-[#D4D4DA]"
                    aria-hidden
                  />
                }
                title={t('Automatic replies')}
                sub={t('When you’re closed, price comments, reminders')}
              />
            )}
            {isOwner && (
              <Link
                href="/book/enquiries/import"
                className={cn(
                  raised,
                  'flex min-h-12 items-center gap-3 rounded-control px-3.5 py-2.5'
                )}
              >
                <IconFileImport
                  size={20}
                  className="text-[#D4D4DA]"
                  aria-hidden
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-t3 font-semibold text-text-primary">
                    {t('Bring in a list')}
                  </span>
                  <span className="block text-[12px] text-[#A8A8B2]">
                    {t('Enquiries from Excel or CSV')}
                  </span>
                </span>
              </Link>
            )}
            <Link
              href="/book/enquiries/stats"
              className={cn(
                raised,
                'flex min-h-12 items-center gap-3 rounded-control px-3.5 py-2.5'
              )}
            >
              <IconChartBar size={20} className="text-[#D4D4DA]" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-t3 font-semibold text-text-primary">
                  {t('Stats')}
                </span>
                <span className="block text-[12px] text-[#A8A8B2]">
                  {t('What enquiries brought in')}
                </span>
              </span>
            </Link>
          </div>
        </ScSheet>
      )}
    </EnquiryScreen>
  )
}

function MenuLink({
  href,
  icon,
  title,
  sub,
}: {
  href: string
  icon: React.ReactNode
  title: string
  sub: string
}) {
  return (
    <Link
      href={href}
      className={cn(
        raised,
        'flex min-h-12 items-center gap-3 rounded-control px-3.5 py-2.5'
      )}
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block text-t3 font-semibold text-text-primary">
          {title}
        </span>
        <span className="block text-[12px] text-[#A8A8B2]">{sub}</span>
      </span>
    </Link>
  )
}

function Chip({
  on,
  onClick,
  label,
  icon,
}: {
  on: boolean
  onClick: () => void
  label: string
  icon?: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px]',
        on
          ? 'bg-[#F5F5F6] font-semibold text-[#0A0A0B]'
          : cn(raised, 'font-medium text-[#C8C8D0]')
      )}
    >
      {icon}
      {label}
    </button>
  )
}
