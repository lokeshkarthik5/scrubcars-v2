'use client'

import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  IconBrandInstagram,
  IconBrandWhatsapp,
  IconFileSpreadsheet,
  IconMessageCircle,
  IconPhone,
  IconShare,
  IconUsers,
  IconWalk,
} from '@tabler/icons-react'
import type { Enquiry, EnquiryPerson } from '@repo/core/api/enquiries'
import { useEnquiryPeople } from '@repo/core/api/hooks/use-enquiries'
import {
  ENQUIRY_LIMITS,
  LOST_REASON_LABELS,
  LOST_REASONS,
  enquiryWho,
  followUpAt,
  sinceWords,
  sourceGroup,
  sourceLabel,
  whenWords,
  type EnquirySource,
  type FollowUpChoice,
  type LostReason,
  type SourceGroup,
} from '@repo/core/enquiries'
import { istDateKey } from '@repo/core/garage-book'
import { useT } from '@repo/core/i18n'
import { cn } from '@repo/core/utils'
import { RedLight } from '@repo/ui/finish/red-light'
import { AppShell } from '@repo/ui/sc/app-shell'
import { ScSheet } from '@repo/ui/sc/modal'
import { raised } from '@/components/book/parts'
import { useEnquiriesOn } from '@/lib/enquiries'

/**
 * The parts of the Enquiries screens (0088, part A), drawn with Garage
 * Book's finish as the mockup draws them (reference/mockups/enquiries).
 * The native app's components/enquiries/parts.tsx draws the same parts.
 */

/**
 * An Enquiries screen: the portal's shell with the finish on for this page.
 * With Enquiries off (the server's ENQUIRIES or GARAGE_BOOK) it is never
 * shown: Home instead.
 */
export function EnquiryScreen({
  children,
  className,
  nav = false,
}: {
  children: ReactNode
  className?: string
  nav?: boolean
}) {
  const { on, known } = useEnquiriesOn()
  const router = useRouter()
  useEffect(() => {
    if (known && !on) router.replace('/home')
  }, [known, on, router])
  if (!on) return null
  return (
    <AppShell
      showNav={nav}
      navType="vendor"
      className={cn('finish gap-4 pt-5', className)}
    >
      {children}
    </AppShell>
  )
}

type Icon = ComponentType<{
  size?: number
  className?: string
  stroke?: number
  'aria-hidden'?: boolean
}>

export const SOURCE_ICONS: Record<SourceGroup, Icon> = {
  instagram: IconBrandInstagram,
  whatsapp: IconBrandWhatsapp,
  call: IconPhone,
  walk_in: IconWalk,
  referral: IconUsers,
  other: IconMessageCircle,
  import: IconFileSpreadsheet,
  shared: IconShare,
}

/** "📞 Call": where it came from, small and grey, as on the card. */
export function SourceLine({
  source,
  className,
}: {
  source: EnquirySource
  className?: string
}) {
  const t = useT()
  const Glyph = SOURCE_ICONS[sourceGroup(source)]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-[5px] text-[11.5px] font-medium text-[#A8A8B2]',
        className
      )}
    >
      <Glyph size={14} stroke={1.8} aria-hidden />
      {t(sourceLabel(source))}
    </span>
  )
}

/** The red dot of an enquiry nobody has opened yet. */
export function NewDot({ label }: { label?: string }) {
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className="size-[7px] shrink-0 rounded-full bg-[#ff2d4a] shadow-[0_0_6px_rgb(255_45_74/0.9)]"
    />
  )
}

export function Pill({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-[22px] max-w-full items-center truncate rounded-[8px] bg-white/[0.06] px-2 text-[11.5px] text-[#D4D4DA]">
      {children}
    </span>
  )
}

/** "2 min", "1 h", "Yesterday", "Sat 13 Dec": when a card came in. */
export function useSince() {
  const t = useT()
  return (iso: string, now: Date) => {
    const since = sinceWords(iso, now)
    if (since.kind === 'now') return t('just now')
    if (since.kind === 'min') return t('{count} min', { count: since.n ?? 0 })
    if (since.kind === 'hour') return t('{count} h', { count: since.n ?? 0 })
    if (since.kind === 'yesterday') return t('Yesterday')
    return since.day ?? ''
  }
}

/** "Today, 6 PM", "Tomorrow, 10 AM", "Sat 13 Dec, 10 AM". */
export function useWhen() {
  const t = useT()
  return (iso: string, now: Date) =>
    whenWords(iso, now, { today: t('Today'), tomorrow: t('Tomorrow') })
}

/** The card's last line: the follow-up (amber once due), booked, or lost and why. */
function statusNote(
  enquiry: Enquiry,
  now: Date,
  t: ReturnType<typeof useT>,
  when: ReturnType<typeof useWhen>
): { text: string; tone: string } | null {
  if (enquiry.status === 'booked')
    return { text: t('Booked'), tone: 'text-[#4ADE80]' }
  if (enquiry.status === 'lost')
    return {
      text: enquiry.lostReason
        ? t('Lost: {reason}', {
            reason: t(LOST_REASON_LABELS[enquiry.lostReason]),
          })
        : t('Lost'),
      tone: 'text-[#8E8E98]',
    }
  if (!enquiry.followUpAt) return null
  const at = when(enquiry.followUpAt, now)
  const who = enquiry.assignee?.name?.split(' ')[0]
  const text = who
    ? t('Follow up {when} · {name}', { when: at, name: who })
    : t('Follow up {when}', { when: at })
  return { text, tone: enquiry.dueToday ? 'text-[#F5A524]' : 'text-[#8E8E98]' }
}

/** One enquiry in the list, as the mockup's card: where from, who, what they said, its pills. */
export function EnquiryCard({ enquiry, now }: { enquiry: Enquiry; now: Date }) {
  const t = useT()
  const since = useSince()
  const when = useWhen()
  const who = enquiryWho(enquiry) ?? t('No name yet')
  const said = enquiry.lastLine ?? enquiry.note
  const note = statusNote(enquiry, now, t, when)
  const pills = [enquiry.car, enquiry.service, enquiry.wanted].filter(
    (value): value is string => Boolean(value)
  )
  return (
    <Link
      href={`/book/enquiries/${enquiry.id}`}
      data-testid="enquiry-card"
      className={cn(
        'fx-edge fx-press flex flex-col gap-[7px] rounded-surface px-3.5 py-3',
        enquiry.status === 'lost' && 'opacity-70'
      )}
    >
      <span className="flex items-center gap-2">
        <SourceLine source={enquiry.source} />
        {!enquiry.seen && <NewDot label={t('Not opened yet')} />}
        <span className="ml-auto text-[12px] text-[#8E8E98]">
          {since(enquiry.lastMessageAt, now)}
        </span>
      </span>
      <span className="truncate text-[15px] font-semibold text-text-primary">
        {who}
      </span>
      {said && (
        <span className="line-clamp-2 text-[13.5px] leading-[18px] text-[#A8A8B2]">
          {said}
        </span>
      )}
      {pills.length > 0 && (
        <span className="flex flex-wrap gap-1.5">
          {pills.map((pill) => (
            <Pill key={pill}>{pill}</Pill>
          ))}
        </span>
      )}
      {note && (
        <span className={cn('text-[12px]', note.tone)}>{note.text}</span>
      )}
    </Link>
  )
}

/** A person's name with "(you)" for this seat. */
export function personName(
  person: EnquiryPerson,
  t: ReturnType<typeof useT>
): string {
  return person.you ? t('{name} (you)', { name: person.name }) : person.name
}

/**
 * Give to / Who follows up / Give the job to: the garage's seats and team,
 * and Nobody. `value` is the chosen ref ("seat:<id>", "member:<id>") or null.
 */
export function PeopleSheet({
  title,
  value,
  onPick,
  onClose,
  seatsOnly = false,
}: {
  title: string
  value: string | null
  onPick: (ref: string | null) => void
  onClose: () => void
  /** "Who follows up": a reminder goes to a seat, so the team without one isn't offered. */
  seatsOnly?: boolean
}) {
  const t = useT()
  const people = useEnquiryPeople()
  const list = (people.data?.people ?? []).filter(
    (person) => !seatsOnly || person.kind === 'seat'
  )
  const row = (ref: string | null, name: string, sub: string) => (
    <button
      key={ref ?? 'nobody'}
      type="button"
      aria-pressed={value === ref}
      onClick={() => onPick(ref)}
      className={cn(
        raised,
        'flex min-h-12 items-center gap-3 rounded-control px-3.5 py-2 text-left'
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-t3 font-semibold text-text-primary">
          {name}
        </span>
        <span className="block text-[12px] text-[#A8A8B2]">{sub}</span>
      </span>
      <RedLight state={value === ref ? 'on' : 'dim'} className="w-[18px]" />
    </button>
  )
  return (
    <ScSheet open onClose={onClose} aria-label={title} className="px-4">
      <div className="flex flex-col gap-2 pb-2">
        <h2 className="mb-1 text-t2 font-semibold text-text-primary">
          {title}
        </h2>
        {people.isError && (
          <p className="text-t4 text-[#A8A8B2]">
            {t("Couldn't load your team. Try again.")}
          </p>
        )}
        {list.map((person) =>
          row(
            person.ref,
            personName(person, t),
            person.kind === 'seat'
              ? t('Gets it in the garage app')
              : t('In your team')
          )
        )}
        {row(null, t('Nobody'), t('Anyone in the garage can pick it up'))}
      </div>
    </ScSheet>
  )
}

/** The chosen person's name, for the raised picker button. */
export function usePersonName(ref: string | null): string {
  const t = useT()
  const people = useEnquiryPeople()
  if (!ref) return t('Nobody')
  const person = people.data?.people.find((p) => p.ref === ref)
  return person ? personName(person, t) : '…'
}

/** The raised "Ravi ⌄" button that opens the people sheet. */
export function PickerButton({
  label,
  onClick,
  ariaLabel,
}: {
  label: string
  onClick: () => void
  ariaLabel: string
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      className={cn(
        raised,
        'inline-flex h-[34px] max-w-[45%] shrink-0 items-center gap-1.5 rounded-small px-3 text-[13px] font-semibold text-text-primary'
      )}
    >
      <span className="truncate">{label}</span>
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        aria-hidden
      >
        <path d="M6 9l6 6l6 -6" />
      </svg>
    </button>
  )
}

/** The last day a follow-up may be put on (the server's year ahead). */
export function lastFollowUpDay(now: Date): string {
  return istDateKey(
    new Date(now.getTime() + (ENQUIRY_LIMITS.followUpMaxDays - 1) * 86_400_000)
  )
}

/** Later: this evening, tomorrow, a day picked, or no follow-up. */
export function FollowUpSheet({
  hasOne,
  onPick,
  onClose,
}: {
  hasOne: boolean
  onPick: (at: string | null) => void
  onClose: () => void
}) {
  const t = useT()
  const now = new Date()
  const [day, setDay] = useState('')
  const pick = (choice: FollowUpChoice) => {
    const at = followUpAt(choice, new Date(), choice === 'pick' ? day : null)
    if (at) onPick(at)
  }
  return (
    <ScSheet
      open
      onClose={onClose}
      aria-label={t('Follow up')}
      className="px-4"
    >
      <div className="flex flex-col gap-2 pb-2">
        <h2 className="text-t2 font-semibold text-text-primary">
          {t('Follow up')}
        </h2>
        <p className="mb-1 text-t4 text-[#A8A8B2]">
          {t('You get a reminder on your phone then.')}
        </p>
        <button
          type="button"
          onClick={() => pick('evening')}
          className={cn(
            raised,
            'h-12 rounded-control text-t3 font-semibold text-text-primary'
          )}
        >
          {t('This evening')}
        </button>
        <button
          type="button"
          onClick={() => pick('tomorrow')}
          className={cn(
            raised,
            'h-12 rounded-control text-t3 font-semibold text-text-primary'
          )}
        >
          {t('Tomorrow morning')}
        </button>
        <div className="flex gap-2">
          <input
            type="date"
            aria-label={t('Pick a day')}
            value={day}
            min={istDateKey(now)}
            max={lastFollowUpDay(now)}
            onChange={(event) => setDay(event.target.value)}
            className="fx-recessed h-12 min-w-0 flex-1 rounded-control px-3 font-numeric text-t3 text-text-primary outline-none"
          />
          <button
            type="button"
            disabled={!day}
            onClick={() => pick('pick')}
            className={cn(
              raised,
              'h-12 shrink-0 rounded-control px-4 text-t3 font-semibold text-text-primary disabled:text-[#8E8E98]'
            )}
          >
            {t('Set')}
          </button>
        </div>
        {hasOne && (
          <button
            type="button"
            onClick={() => onPick(null)}
            className="min-h-11 text-t4 font-medium text-[#FF8A95]"
          >
            {t('No follow-up')}
          </button>
        )}
      </div>
    </ScSheet>
  )
}

/** Mark lost: why they didn't book. */
export function LostSheet({
  onPick,
  onClose,
}: {
  onPick: (reason: LostReason) => void
  onClose: () => void
}) {
  const t = useT()
  return (
    <ScSheet
      open
      onClose={onClose}
      aria-label={t('Why didn’t they book?')}
      className="px-4"
    >
      <div className="flex flex-col gap-2 pb-2">
        <h2 className="mb-1 text-t2 font-semibold text-text-primary">
          {t('Why didn’t they book?')}
        </h2>
        {LOST_REASONS.map((reason) => (
          <button
            key={reason}
            type="button"
            onClick={() => onPick(reason)}
            className={cn(
              raised,
              'h-12 rounded-control px-3.5 text-left text-t3 font-semibold text-text-primary'
            )}
          >
            {t(LOST_REASON_LABELS[reason])}
          </button>
        ))}
      </div>
    </ScSheet>
  )
}

/** The glass bar at the foot of Add, Book it and Bring in a list, with its one red button. */
export function BottomBar({ children }: { children: ReactNode }) {
  return (
    <div className="fx-glass fixed bottom-0 left-1/2 z-40 flex w-full max-w-[428px] -translate-x-1/2 items-center gap-3 rounded-none border-x-0 border-b-0 px-4 pt-3 pb-[calc(16px+env(safe-area-inset-bottom))]">
      {children}
    </div>
  )
}
