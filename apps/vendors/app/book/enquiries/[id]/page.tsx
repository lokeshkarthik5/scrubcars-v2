'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { toast } from 'react-toastify'
import {
  IconBrandWhatsapp,
  IconCheck,
  IconClock,
  IconDots,
  IconLink,
  IconPencil,
  IconPhone,
  IconSparkles,
  IconUserShare,
} from '@tabler/icons-react'
import type {
  EnquiryDetail,
  EnquiryMessage,
  EnquiryPatch,
} from '@repo/core/api/enquiries'
import {
  useAddEnquiryNote,
  useDeleteEnquiry,
  useEnquiry,
  useUpdateEnquiry,
} from '@repo/core/api/hooks/use-enquiries'
import {
  ENQUIRY_LIMITS,
  STATUS_LABELS,
  enquiryWho,
  isOpen,
  phoneLooksRight,
  prefillPhone,
  slotLine,
  spacedTen,
} from '@repo/core/enquiries'
import { istDateKey, rupees } from '@repo/core/garage-book'
import { useIsVendorAdmin } from '@repo/core/hooks/use-vendor-role'
import { useT } from '@repo/core/i18n'
import { cn } from '@repo/core/utils'
import { ScSheet } from '@repo/ui/sc/modal'
import { SkeletonList } from '@repo/ui/sc/skeleton'
import {
  BackHeader,
  Field,
  Footnote,
  LoadFailed,
  errorText,
  raised,
} from '@/components/book/parts'
import {
  EnquiryScreen,
  FollowUpSheet,
  LostSheet,
  PeopleSheet,
  SourceLine,
  useWhen,
} from '@/components/enquiries/parts'
import {
  ChannelLine,
  ReplyBox,
  WindowTag,
  useNow,
} from '@/components/enquiries/channels'
import { useGarageBookOn } from '@/lib/garage-book'

type Sheet = 'give' | 'later' | 'more' | 'lost' | 'edit' | null

/**
 * One enquiry (E3): who and where from, its thread (notes and what was
 * done), the details, a note for the team, and what to do next: Book it,
 * Pay link, Give to, Later, and Call / WhatsApp when there is a phone.
 * The menu marks it booked or lost, opens it again, or deletes it. One
 * from Instagram or WhatsApp (part B) shows the chat with its ticks, how
 * long is left to reply, the details the AI read (marked suggested), and
 * the reply box with "Suggest a reply".
 */
export default function EnquiryPage() {
  const t = useT()
  const params = useParams<{ id: string }>()
  const enquiry = useEnquiry(params.id)

  return (
    <EnquiryScreen className="gap-4 pb-10">
      {enquiry.data ? (
        <EnquiryBody detail={enquiry.data} />
      ) : enquiry.isError ? (
        <>
          <BackHeader title={t('Enquiry')} back="/book/enquiries" />
          <LoadFailed
            what={t('this enquiry')}
            onRetry={() => void enquiry.refetch()}
          />
        </>
      ) : (
        <>
          <BackHeader title={t('Enquiry')} back="/book/enquiries" />
          <SkeletonList count={3} itemClassName="h-24" />
        </>
      )}
    </EnquiryScreen>
  )
}

function EnquiryBody({ detail }: { detail: EnquiryDetail }) {
  const t = useT()
  const router = useRouter()
  const when = useWhen()
  const isOwner = useIsVendorAdmin()
  const bookOn = useGarageBookOn().on
  const { enquiry, messages, job, price } = detail
  const [sheet, setSheet] = useState<Sheet>(null)
  const [note, setNote] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const update = useUpdateEnquiry()
  const addNote = useAddEnquiryNote()
  const remove = useDeleteEnquiry()
  const now = useNow()
  const channel = detail.channel ?? null
  const suggested = new Set(enquiry.aiSuggested ?? [])
  const open = isOpen(enquiry.status)
  const who = enquiryWho(enquiry) ?? t('No name yet')
  const failed = (error: unknown) =>
    toast.error(errorText(error, t("Couldn't save that. Try again.")))

  const patch = (change: EnquiryPatch, done?: string) =>
    update.mutate(
      { id: enquiry.id, patch: change },
      {
        onSuccess: () => {
          setSheet(null)
          if (done) toast.success(done)
        },
        onError: failed,
      }
    )

  // Calling or messaging a new one is its first reply.
  const contacted = () => {
    if (enquiry.status === 'new')
      update.mutate({ id: enquiry.id, patch: { status: 'replied' } })
  }

  const sendNote = () => {
    const body = note.trim()
    if (!body) return
    addNote.mutate(
      { id: enquiry.id, body },
      { onSuccess: () => setNote(''), onError: failed }
    )
  }

  const cells: Array<{
    label: string
    value: string | null
    suggested?: boolean
  }> = [
    {
      label: t('Phone'),
      value: enquiry.phone ? spacedTen(enquiry.phone) : null,
    },
    { label: t('Car'), value: enquiry.car, suggested: suggested.has('car') },
    {
      label: t('Service'),
      value: enquiry.service,
      suggested: suggested.has('service'),
    },
    {
      label: t('When they want it'),
      value: enquiry.wanted,
      suggested: suggested.has('wanted'),
    },
    ...(price && isOwner
      ? [{ label: t('Your price'), value: rupees(price.pricePaise) }]
      : []),
    {
      label: t('Follow up'),
      value: enquiry.followUpAt
        ? `${when(enquiry.followUpAt, now)}${enquiry.assignee?.name ? ` · ${enquiry.assignee.name.split(' ')[0]}` : ''}`
        : null,
    },
  ]

  return (
    <>
      <BackHeader
        title={who}
        back="/book/enquiries"
        sub={
          <span className="flex items-center gap-2">
            <SourceLine source={enquiry.source} />
            <span className="text-[11.5px] text-[#8E8E98]">
              · {t(STATUS_LABELS[enquiry.status])}
            </span>
          </span>
        }
        right={
          <span className="flex shrink-0 items-center gap-2">
            {channel?.canReply && (
              <WindowTag closesAt={channel.closesAt} now={now} />
            )}
            <button
              type="button"
              aria-label={t('More')}
              onClick={() => setSheet('more')}
              className={cn(
                raised,
                'grid size-10 shrink-0 place-items-center rounded-small text-text-primary'
              )}
            >
              <IconDots size={20} aria-hidden />
            </button>
          </span>
        }
      />

      {job && (
        <div
          className="fx-edge flex items-center gap-3 rounded-surface px-3.5 py-3"
          data-testid="enquiry-job"
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#22C55E]/15 text-[#4ADE80]">
            <IconCheck size={18} aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-t3 font-semibold text-text-primary">
              {job.status === 'cancelled'
                ? t('Job cancelled')
                : t('Booked {when}', { when: slotLine(job.scheduledAt) })}
            </span>
            <span className="block text-[12px] text-[#A8A8B2]">
              {job.holdsDetlioSlot
                ? t('The time is blocked for Detlio customers too.')
                : t('A job in your book.')}
              {job.totalPaise !== undefined && ` · ${rupees(job.totalPaise)}`}
            </span>
          </span>
          {bookOn && (
            <Link
              href={`/book/jobs?date=${istDateKey(new Date(job.scheduledAt))}`}
              className={cn(
                raised,
                'flex h-9 shrink-0 items-center rounded-small px-3 text-[13px] font-semibold text-text-primary'
              )}
            >
              {t('Jobs')}
            </Link>
          )}
        </div>
      )}

      <section
        aria-label={t('Notes and history')}
        className="flex flex-col gap-1.5"
      >
        {enquiry.note && (
          <Bubble side="in" body={enquiry.note} meta={t('Note when added')} />
        )}
        {messages.map((message) =>
          channel ? (
            <ChannelLine
              key={message.id}
              message={message}
              at={when(message.createdAt, now)}
              onChannel
              enquiryId={enquiry.id}
              channel={channel.name}
            />
          ) : (
            <Line key={message.id} message={message} now={now} />
          )
        )}
        {!enquiry.note && messages.length === 0 && (
          <p className="text-center text-[12.5px] text-[#8E8E98]">
            {t('No notes yet.')}
          </p>
        )}
      </section>

      <div className="fx-edge flex flex-col gap-2.5 rounded-surface p-3">
        <div className="flex items-center justify-between gap-2">
          {suggested.size > 0 ? (
            <span
              className="flex items-center gap-1.5 text-[12px] font-semibold text-[#D4D4DA]"
              data-testid="ai-read"
            >
              <IconSparkles size={14} className="text-[#FF8A95]" aria-hidden />
              {t('Detlio read it')}
            </span>
          ) : (
            <span className="text-[12px] font-semibold text-[#D4D4DA]">
              {t('Details')}
            </span>
          )}
          <button
            type="button"
            onClick={() => setSheet('edit')}
            className="flex min-h-9 items-center gap-1 px-1 text-[13px] font-semibold text-[#D4D4DA]"
          >
            <IconPencil size={15} aria-hidden />
            {t('Edit')}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {cells.map((cell) => (
            <div
              key={cell.label}
              className="fx-recessed min-w-0 rounded-[14px] px-2.5 py-2"
            >
              <div className="flex items-center gap-1 text-[11px] text-[#8E8E98]">
                {cell.label}
                {cell.suggested && cell.value && (
                  <span className="text-[10px] font-semibold text-[#FF8A95]">
                    · {t('suggested')}
                  </span>
                )}
              </div>
              <div
                className={cn(
                  'mt-0.5 truncate text-[14px] font-semibold',
                  cell.value ? 'text-text-primary' : 'text-[#5C5C66]'
                )}
              >
                {cell.value ?? '–'}
              </div>
            </div>
          ))}
        </div>
      </div>

      {channel && <ReplyBox detail={detail} />}

      <div className="fx-recessed flex items-end gap-2 rounded-[18px] p-2.5">
        <textarea
          aria-label={t('A note for your team')}
          value={note}
          maxLength={ENQUIRY_LIMITS.messageMax}
          onChange={(event) => setNote(event.target.value)}
          placeholder={t(
            'A note for your team: what they said, what you offered'
          )}
          rows={2}
          className="min-h-11 min-w-0 flex-1 resize-none border-0 bg-transparent px-1 py-1.5 text-t3 text-text-primary outline-none placeholder:text-[#8A8A94]"
        />
        <button
          type="button"
          disabled={!note.trim() || addNote.isPending}
          onClick={sendNote}
          className={cn(
            raised,
            'h-10 shrink-0 rounded-small px-3.5 text-t4 font-semibold text-text-primary disabled:text-[#8E8E98]'
          )}
        >
          {addNote.isPending ? t('Saving…') : t('Add note')}
        </button>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {open ? (
          <Action
            href={`/book/enquiries/${enquiry.id}/book`}
            icon={<IconCheck size={17} aria-hidden />}
            label={t('Book it')}
          />
        ) : (
          <Action
            disabled
            icon={<IconCheck size={17} aria-hidden />}
            label={t('Book it')}
          />
        )}
        {open ? (
          <Action
            href={`/book/enquiries/${enquiry.id}/book?pay=link`}
            icon={<IconLink size={17} aria-hidden />}
            label={t('Pay link')}
          />
        ) : (
          <Action
            disabled
            icon={<IconLink size={17} aria-hidden />}
            label={t('Pay link')}
          />
        )}
        <Action
          onClick={() => setSheet('give')}
          icon={<IconUserShare size={17} aria-hidden />}
          label={t('Give to')}
        />
        <Action
          onClick={() => setSheet('later')}
          disabled={!open}
          icon={<IconClock size={17} aria-hidden />}
          label={t('Later')}
        />
      </div>

      {enquiry.phone && (
        <div className="grid grid-cols-2 gap-1.5">
          <a
            href={`tel:+91${enquiry.phone}`}
            onClick={contacted}
            className={cn(
              raised,
              'flex h-11 items-center justify-center gap-2 rounded-control text-t4 font-semibold text-text-primary'
            )}
          >
            <IconPhone size={17} aria-hidden />
            {t('Call')}
          </a>
          <a
            href={`https://wa.me/91${enquiry.phone}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={contacted}
            className={cn(
              raised,
              'flex h-11 items-center justify-center gap-2 rounded-control text-t4 font-semibold text-text-primary'
            )}
          >
            <IconBrandWhatsapp size={17} aria-hidden />
            {t('WhatsApp')}
          </a>
        </div>
      )}

      <Footnote>
        {channel
          ? channel.name === 'instagram'
            ? t(
                'The reply goes from your own Instagram. Customers never see Detlio in the chat.'
              )
            : t(
                'The reply goes from your own WhatsApp number. Customers never see Detlio in the chat.'
              )
          : enquiry.status === 'booked' && !job
            ? t(
                'Marked booked by hand: no job was made, so no time is blocked.'
              )
            : t(
                'Book it makes a job in your book and blocks that time for Detlio customers.'
              )}
      </Footnote>

      {sheet === 'give' && (
        <PeopleSheet
          title={t('Give to')}
          value={enquiry.assignee?.ref ?? null}
          onPick={(ref) =>
            patch({ assignee: ref }, ref ? t('Given') : undefined)
          }
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'later' && (
        <FollowUpSheet
          hasOne={Boolean(enquiry.followUpAt)}
          onPick={(at) =>
            patch({ followUpAt: at }, at ? t('Follow-up set') : undefined)
          }
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'lost' && (
        <LostSheet
          onPick={(reason) =>
            patch({ status: 'lost', lostReason: reason }, t('Marked lost'))
          }
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'edit' && (
        <EditSheet detail={detail} onClose={() => setSheet(null)} />
      )}
      {sheet === 'more' && (
        <ScSheet
          open
          onClose={() => {
            setSheet(null)
            setConfirmDelete(false)
          }}
          aria-label={t('More')}
          className="px-4"
        >
          <div className="flex flex-col gap-2 pb-2">
            {open && (
              <MenuButton
                onClick={() => patch({ status: 'booked' }, t('Marked booked'))}
              >
                {t('Mark booked (booked another way)')}
              </MenuButton>
            )}
            {(open || (enquiry.status === 'booked' && !job)) && (
              <MenuButton onClick={() => setSheet('lost')}>
                {t('Mark lost')}
              </MenuButton>
            )}
            {!open && !job && (
              <MenuButton
                onClick={() =>
                  patch({ status: 'follow_up' }, t('Opened again'))
                }
              >
                {t('Open again')}
              </MenuButton>
            )}
            <button
              type="button"
              disabled={remove.isPending}
              onClick={() =>
                confirmDelete
                  ? remove.mutate(enquiry.id, {
                      onSuccess: () => {
                        toast.success(t('Enquiry deleted'))
                        router.replace('/book/enquiries')
                      },
                      onError: failed,
                    })
                  : setConfirmDelete(true)
              }
              className="min-h-11 text-t4 font-medium text-[#FF8A95]"
            >
              {confirmDelete
                ? t('Tap again to delete it')
                : t('Delete enquiry')}
            </button>
          </div>
        </ScSheet>
      )}
    </>
  )
}

function Action({
  href,
  onClick,
  icon,
  label,
  disabled,
}: {
  href?: string
  onClick?: () => void
  icon: React.ReactNode
  label: string
  disabled?: boolean
}) {
  const className = cn(
    raised,
    'flex h-[50px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-control px-1 text-[11.5px] font-semibold',
    disabled ? 'text-[#5C5C66]' : 'text-text-primary'
  )
  const body = (
    <>
      {icon}
      <span className="max-w-full truncate">{label}</span>
    </>
  )
  if (href && !disabled) {
    return (
      <Link href={href} className={className}>
        {body}
      </Link>
    )
  }
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={className}
    >
      {body}
    </button>
  )
}

function MenuButton({
  children,
  onClick,
}: {
  children: React.ReactNode
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        raised,
        'h-12 rounded-control px-3.5 text-left text-t3 font-semibold text-text-primary'
      )}
    >
      {children}
    </button>
  )
}

function Bubble({
  side,
  body,
  meta,
}: {
  side: 'in' | 'out'
  body: string
  meta: string
}) {
  return (
    <div
      className={cn(
        'flex max-w-[82%] flex-col gap-0.5',
        side === 'out' ? 'self-end items-end' : 'self-start'
      )}
    >
      <div
        className={cn(
          'whitespace-pre-wrap break-words px-3 py-[9px] text-[14px] leading-[19px] text-text-primary',
          side === 'out'
            ? 'rounded-[18px] rounded-br-[6px] bg-[linear-gradient(180deg,#2b2b32,#202027)] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.08)]'
            : 'rounded-[18px] rounded-bl-[6px] bg-[#1c1c22]'
        )}
      >
        {body}
      </div>
      <span className="px-1 text-[11px] text-[#8E8E98]">{meta}</span>
    </div>
  )
}

/** A note is a bubble with who wrote it; what was done is a quiet line in the middle. */
function Line({ message, now }: { message: EnquiryMessage; now: Date }) {
  const when = useWhen()
  const at = when(message.createdAt, now)
  if (message.kind === 'system') {
    return (
      <p className="self-center px-2 py-1 text-center text-[12px] text-[#8E8E98]">
        {message.body} · {at}
      </p>
    )
  }
  return (
    <Bubble
      side={message.direction === 'out' ? 'out' : 'in'}
      body={message.body}
      meta={message.by ? `${message.by.split(' ')[0]} · ${at}` : at}
    />
  )
}

function EditSheet({
  detail,
  onClose,
}: {
  detail: EnquiryDetail
  onClose: () => void
}) {
  const t = useT()
  const { enquiry } = detail
  const [name, setName] = useState(enquiry.name ?? '')
  const [phone, setPhone] = useState(enquiry.phone ?? '')
  const [car, setCar] = useState(enquiry.car ?? '')
  const [service, setService] = useState(enquiry.service ?? '')
  const [wanted, setWanted] = useState(enquiry.wanted ?? '')
  const [note, setNote] = useState(enquiry.note ?? '')
  const update = useUpdateEnquiry()
  const phoneOk = phoneLooksRight(phone)
  const ok =
    phoneOk &&
    (name.trim().length > 0 ||
      prefillPhone(phone).length > 0 ||
      Boolean(enquiry.handle))

  const save = () => {
    const change: EnquiryPatch = {}
    const keep = (next: string, before: string | null) =>
      next.trim() === (before ?? '') ? undefined : next.trim()
    const fields = {
      name: keep(name, enquiry.name),
      phone: keep(prefillPhone(phone), enquiry.phone),
      car: keep(car, enquiry.car),
      service: keep(service, enquiry.service),
      wanted: keep(wanted, enquiry.wanted),
      note: keep(note, enquiry.note),
    }
    for (const [key, value] of Object.entries(fields))
      if (value !== undefined) (change as Record<string, string>)[key] = value
    if (Object.keys(change).length === 0) return onClose()
    update.mutate(
      { id: enquiry.id, patch: change },
      {
        onSuccess: onClose,
        onError: (error) =>
          toast.error(errorText(error, t("Couldn't save that. Try again."))),
      }
    )
  }

  return (
    <ScSheet
      open
      onClose={onClose}
      aria-label={t('Edit details')}
      className="px-4"
    >
      <div className="flex max-h-[80dvh] flex-col gap-3 overflow-y-auto pb-2">
        <h2 className="text-t2 font-semibold text-text-primary">
          {t('Edit details')}
        </h2>
        <Field
          id="edit-name"
          label={t('Name')}
          value={name}
          onChange={setName}
          maxLength={ENQUIRY_LIMITS.nameMax}
        />
        <Field
          id="edit-phone"
          label={t('Phone')}
          value={phone}
          onChange={(next) =>
            setPhone(next.replace(/[^\d +-]/g, '').slice(0, 16))
          }
          inputMode="tel"
        />
        {!phoneOk && (
          <p className="text-[12px] font-semibold text-[#FF8A95]">
            {t('A mobile number has 10 digits.')}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Field
            id="edit-car"
            label={t('Car')}
            value={car}
            onChange={setCar}
            maxLength={ENQUIRY_LIMITS.carMax}
          />
          <Field
            id="edit-service"
            label={t('Service')}
            value={service}
            onChange={setService}
            maxLength={ENQUIRY_LIMITS.serviceMax}
          />
        </div>
        <Field
          id="edit-wanted"
          label={t('When they want it')}
          value={wanted}
          onChange={setWanted}
          maxLength={ENQUIRY_LIMITS.wantedMax}
        />
        <Field
          id="edit-note"
          label={t('Note')}
          value={note}
          onChange={setNote}
          maxLength={ENQUIRY_LIMITS.noteMax}
        />
        <button
          type="button"
          disabled={!ok || update.isPending}
          onClick={save}
          className={cn(
            raised,
            'h-12 rounded-control text-t3 font-semibold text-text-primary disabled:text-[#8E8E98]'
          )}
        >
          {update.isPending ? t('Saving…') : t('Save')}
        </button>
      </div>
    </ScSheet>
  )
}
