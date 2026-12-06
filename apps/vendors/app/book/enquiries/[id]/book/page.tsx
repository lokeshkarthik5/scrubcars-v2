'use client'

import { Suspense, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'react-toastify'
import { IconBrandWhatsapp, IconCopy } from '@tabler/icons-react'
import { ApiError } from '@repo/core/api/client'
import type { EnquiryDetail } from '@repo/core/api/enquiries'
import {
  useBookEnquiry,
  useEnquiry,
  useEnquiryPayLink,
  useEnquirySlots,
} from '@repo/core/api/hooks/use-enquiries'
import { useBookServices } from '@repo/core/api/hooks/use-garage-book'
import {
  DEFAULT_JOB_MINS,
  ENQUIRY_LIMITS,
  bookDays,
  enquiryWho,
  isOpen,
  newEnquiryClientId,
  slotLine,
  sourceLabel,
  timeLabel,
} from '@repo/core/enquiries'
import { rupees } from '@repo/core/garage-book'
import { useIsVendorAdmin } from '@repo/core/hooks/use-vendor-role'
import { msg, useT } from '@repo/core/i18n'
import { cn } from '@repo/core/utils'
import { RedLight } from '@repo/ui/finish/red-light'
import { ScSheet } from '@repo/ui/sc/modal'
import { SkeletonList } from '@repo/ui/sc/skeleton'
import {
  BackHeader,
  Footnote,
  LoadFailed,
  PickTile,
  Seg,
  errorText,
  raised,
  redButton,
} from '@/components/book/parts'
import {
  BottomBar,
  EnquiryScreen,
  PeopleSheet,
  PickerButton,
  usePersonName,
} from '@/components/enquiries/parts'

type Payment = 'garage' | 'link'

const PAYMENTS: ReadonlyArray<{ value: Payment; label: string }> = [
  { value: 'garage', label: msg('Pay at the garage') },
  { value: 'link', label: msg('Online link') },
]

/** How long a typed-in job takes, for the times it can fit. */
const LENGTHS = [30, 60, 90, 120, 180, 240, 360, 480] as const

/**
 * Book it (E4): a service from the price list (or a job typed in), a day of
 * the next seven, a time from the day's free ones (the booked-up ones
 * crossed out), and how they pay. At the garage makes a job in the book
 * that blocks the time for Detlio customers; Online link makes the Detlio
 * checkout link for WhatsApp. `?pay=link` (Pay link) opens on Online link.
 */
export default function BookEnquiryPage() {
  return (
    <Suspense fallback={null}>
      <BookEnquiry />
    </Suspense>
  )
}

function BookEnquiry() {
  const t = useT()
  const params = useParams<{ id: string }>()
  const enquiry = useEnquiry(params.id)
  const back = `/book/enquiries/${params.id}`
  // Once Confirm is tapped the form stays up: the refetch after booking turns
  // the enquiry booked, and swapping to "booked already" would unmount the
  // form before its toast and the way back run.
  const [booking, setBooking] = useState(false)
  return (
    <EnquiryScreen className="gap-[18px] pb-32">
      {enquiry.data ? (
        booking || isOpen(enquiry.data.enquiry.status) ? (
          <BookBody detail={enquiry.data} onBooking={setBooking} />
        ) : (
          <>
            <BackHeader title={t('Book it')} back={back} />
            <p className="fx-edge rounded-control px-4 py-4 text-t4 text-[#A8A8B2]">
              {enquiry.data.enquiry.status === 'booked'
                ? t('This enquiry is booked already.')
                : t('This enquiry is marked lost. Open it again to book it.')}
            </p>
          </>
        )
      ) : enquiry.isError ? (
        <>
          <BackHeader title={t('Book it')} back={back} />
          <LoadFailed
            what={t('this enquiry')}
            onRetry={() => void enquiry.refetch()}
          />
        </>
      ) : (
        <>
          <BackHeader title={t('Book it')} back={back} />
          <SkeletonList count={3} itemClassName="h-16" />
        </>
      )}
    </EnquiryScreen>
  )
}

function BookBody({
  detail,
  onBooking,
}: {
  detail: EnquiryDetail
  onBooking: (on: boolean) => void
}) {
  const t = useT()
  const router = useRouter()
  const search = useSearchParams()
  const isOwner = useIsVendorAdmin()
  const { enquiry, price } = detail
  const back = `/book/enquiries/${enquiry.id}`
  const services = useBookServices()
  const days = useMemo(() => bookDays(new Date()), [])
  const [clientId] = useState(() => newEnquiryClientId('enqbk'))
  const [picked, setPicked] = useState<string[]>(price ? [price.serviceId] : [])
  const [other, setOther] = useState<{
    label: string
    rupees: string
    mins: number
  } | null>(null)
  const [date, setDate] = useState(days[0]!.key)
  const [pickedSlot, setSlot] = useState<string | null>(null)
  const [payment, setPayment] = useState<Payment>(
    search.get('pay') === 'link' ? 'link' : 'garage'
  )
  const [assignee, setAssignee] = useState<string | null>(
    enquiry.assignee?.ref ?? null
  )
  const [picking, setPicking] = useState(false)
  const [link, setLink] = useState<{
    url: string
    message: string
    whatsAppUrl: string | null
  } | null>(null)
  const book = useBookEnquiry()
  const payLink = useEnquiryPayLink()
  const assigneeName = usePersonName(assignee)

  const otherPaise =
    other && other.label.trim()
      ? Math.round(Number(other.rupees || '0') * 100)
      : null
  const customOn = payment === 'garage' && other !== null && otherPaise !== null
  const slots = useEnquirySlots(
    enquiry.id,
    {
      date,
      serviceIds: picked,
      // The custom line's length counts whenever it is on, as Book it
      // counts it (services + the line), so the times match what is booked.
      durationMins:
        other && (customOn || picked.length === 0) ? other.mins : undefined,
    },
    picked.length > 0 || other !== null
  )

  // A time picked on another day, or for a longer job, may not be there now.
  const slot =
    pickedSlot && slots.data?.slots.includes(pickedSlot) ? pickedSlot : null

  const list = services.data ?? []
  const pickedServices = list.filter((service) => picked.includes(service.id))
  const totalPaise =
    pickedServices.reduce((sum, service) => sum + service.pricePaise, 0) +
    (customOn ? (otherPaise ?? 0) : 0)
  const times = slots.data
    ? [
        ...slots.data.slots.map((at) => ({ at, free: true })),
        ...slots.data.taken.map((at) => ({ at, free: false })),
      ].sort((a, b) => a.at.localeCompare(b.at))
    : []
  const what = picked.length > 0 || customOn
  const ready = payment === 'garage' ? what && slot !== null : picked.length > 0
  const who = enquiryWho(enquiry) ?? t('No name yet')
  const firstName = enquiry.name?.trim().split(/\s+/)[0] ?? who

  const refused = (error: unknown) => {
    if (error instanceof ApiError && error.code === 'ENQUIRY_USE_DETLIO') {
      setPayment('link')
      toast.info(error.message)
      return
    }
    if (error instanceof ApiError && error.code === 'ENQUIRY_SLOT_TAKEN') {
      setSlot(null)
      void slots.refetch()
    }
    toast.error(errorText(error, t("Couldn't book it. Try again.")))
  }

  const confirm = () => {
    if (payment === 'link') {
      payLink.mutate(
        {
          id: enquiry.id,
          input: { serviceIds: picked, date, ...(slot ? { slot } : {}) },
        },
        {
          onSuccess: (answer) =>
            setLink({
              url: answer.url,
              message: answer.message,
              whatsAppUrl: answer.whatsAppUrl,
            }),
          onError: refused,
        }
      )
      return
    }
    if (!slot) return
    onBooking(true)
    book.mutate(
      {
        id: enquiry.id,
        input: {
          clientId,
          serviceIds: picked,
          ...(customOn && other
            ? {
                custom: {
                  label: other.label.trim(),
                  pricePaise: otherPaise ?? 0,
                  durationMins: other.mins,
                },
              }
            : {}),
          date,
          slot,
          payment: 'garage',
          assignee,
        },
      },
      {
        onSuccess: () => {
          toast.success(t('Booked {when}', { when: slotLine(slot) }))
          router.replace(back)
        },
        onError: (error) => {
          onBooking(false)
          refused(error)
        },
      }
    )
  }

  const copy = async () => {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link.url)
      toast.success(t('Link copied'))
    } catch {
      toast.error(t("Couldn't copy. Press and hold the link to copy it."))
    }
  }

  return (
    <>
      <BackHeader
        title={t('Book it')}
        back={back}
        sub={[
          who,
          enquiry.car,
          t('from {source}', { source: t(sourceLabel(enquiry.source)) }),
        ]
          .filter(Boolean)
          .join(' · ')}
      />

      <div className="flex flex-col gap-2">
        <span className="text-t4 font-semibold text-[#D4D4DA]">
          {t('Service')}
        </span>
        {services.isError ? (
          <LoadFailed
            what={t('your price list')}
            onRetry={() => void services.refetch()}
          />
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {list.map((service) => (
              <PickTile
                key={service.id}
                title={service.name}
                sub={
                  [
                    isOwner ? rupees(service.pricePaise) : null,
                    service.durationMins
                      ? t('{mins} min', { mins: service.durationMins })
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || ' '
                }
                on={picked.includes(service.id)}
                onClick={() =>
                  setPicked((current) =>
                    current.includes(service.id)
                      ? current.filter((id) => id !== service.id)
                      : [...current, service.id]
                  )
                }
              />
            ))}
            {payment === 'garage' && (
              <PickTile
                title={t('+ Other')}
                sub={t('Type a job and price')}
                on={other !== null}
                onClick={() =>
                  setOther((value) =>
                    value
                      ? null
                      : {
                          label: enquiry.service ?? '',
                          rupees: '',
                          mins: DEFAULT_JOB_MINS,
                        }
                  )
                }
              />
            )}
          </div>
        )}
        {payment === 'garage' && other && (
          <div className="grid grid-cols-[1fr_96px_96px] gap-2">
            <input
              aria-label={t('The job')}
              value={other.label}
              maxLength={ENQUIRY_LIMITS.serviceMax}
              onChange={(event) =>
                setOther({ ...other, label: event.target.value })
              }
              placeholder={t('Headlight polish')}
              className="fx-recessed h-12 min-w-0 rounded-control px-3 text-t3 text-text-primary outline-none placeholder:text-[#8A8A94]"
            />
            <input
              aria-label={t('Price in rupees')}
              inputMode="numeric"
              value={other.rupees}
              onChange={(event) =>
                setOther({
                  ...other,
                  rupees: event.target.value.replace(/[^\d.]/g, '').slice(0, 8),
                })
              }
              placeholder={t('₹ price')}
              className="fx-recessed h-12 min-w-0 rounded-control px-3 font-numeric text-t3 text-text-primary outline-none placeholder:text-[#8A8A94]"
            />
            <select
              aria-label={t('How long it takes')}
              value={other.mins}
              onChange={(event) =>
                setOther({ ...other, mins: Number(event.target.value) })
              }
              className="fx-recessed h-12 min-w-0 rounded-control bg-transparent px-2 text-t4 text-text-primary outline-none"
            >
              {LENGTHS.map((mins) => (
                <option key={mins} value={mins} className="bg-[#141416]">
                  {mins < 60
                    ? t('{mins} min', { mins })
                    : t('{hours} h', { hours: mins / 60 })}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-t4 font-semibold text-[#D4D4DA]">{t('Day')}</span>
        <div role="group" aria-label={t('Day')} className="flex gap-1.5">
          {days.map((day) => {
            const on = day.key === date
            const [weekday, n] = day.label.split(' ')
            return (
              <button
                key={day.key}
                type="button"
                aria-pressed={on}
                aria-label={day.label}
                onClick={() => setDate(day.key)}
                className={cn(
                  raised,
                  'flex h-[58px] min-w-0 flex-1 flex-col items-center justify-center gap-px rounded-inner',
                  on ? 'text-text-primary' : 'text-[#A8A8B2]'
                )}
              >
                <span className="text-t5 font-medium">{weekday}</span>
                <span className="font-numeric text-[17px] font-semibold">
                  {n}
                </span>
                <RedLight
                  state={on ? 'on' : 'dim'}
                  className="mt-[3px] w-[18px]"
                />
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-t4 font-semibold text-[#D4D4DA]">
          {t('Time')}{' '}
          <span className="font-normal text-[#8E8E98]">
            · {t('crossed out = already booked')}
          </span>
        </span>
        {!what ? (
          <p className="text-[12.5px] text-[#8E8E98]">
            {t('Pick a service to see the times it fits.')}
          </p>
        ) : slots.isError ? (
          <LoadFailed
            what={t('the times')}
            onRetry={() => void slots.refetch()}
          />
        ) : !slots.data ? (
          <SkeletonList count={2} itemClassName="h-10" />
        ) : slots.data.paused ? (
          <p className="text-[12.5px] text-[#F5A524]">
            {t(
              'New bookings are paused. Resume them in Settings to book a time.'
            )}
          </p>
        ) : slots.data.isClosed ? (
          <p className="text-[12.5px] text-[#8E8E98]">
            {t('You’re closed that day. Pick another.')}
          </p>
        ) : times.length === 0 ? (
          <p className="text-[12.5px] text-[#8E8E98]">
            {t('No times left that day. Pick another.')}
          </p>
        ) : (
          <div
            role="group"
            aria-label={t('Time')}
            className="grid grid-cols-3 gap-2"
          >
            {times.map(({ at, free }) =>
              free ? (
                <button
                  key={at}
                  type="button"
                  aria-pressed={slot === at}
                  onClick={() => setSlot(slot === at ? null : at)}
                  className={cn(
                    raised,
                    'grid h-10 place-items-center rounded-[14px] font-numeric text-[13px] font-semibold text-text-primary',
                    slot === at &&
                      'shadow-[inset_0_0_0_1.5px_rgb(250_250_250/0.6)]'
                  )}
                >
                  {timeLabel(new Date(at))}
                </button>
              ) : (
                <span
                  key={at}
                  aria-label={t('{time}, booked', {
                    time: timeLabel(new Date(at)),
                  })}
                  className="grid h-10 place-items-center rounded-[14px] border border-[#17171c] bg-[#0d0d10] font-numeric text-[13px] font-semibold text-[#5c5c66] line-through"
                >
                  {timeLabel(new Date(at))}
                </span>
              )
            )}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-t4 font-semibold text-[#D4D4DA]">
          {t('How they pay')}
        </span>
        <Seg<Payment>
          label={msg('Payment')}
          value={payment}
          options={PAYMENTS}
          onChange={setPayment}
        />
      </div>

      {payment === 'garage' ? (
        <div className="fx-edge flex items-center gap-3 rounded-control px-3.5 py-3">
          <span className="min-w-0 flex-1">
            <span className="block text-t3 font-semibold text-text-primary">
              {t('Give the job to')}
            </span>
            <span className="block text-[12px] text-[#A8A8B2]">
              {assignee
                ? t('They see it in their jobs')
                : t('Anyone can pick it up')}
            </span>
          </span>
          <PickerButton
            label={assigneeName}
            ariaLabel={t('Give the job to')}
            onClick={() => setPicking(true)}
          />
        </div>
      ) : null}

      <Footnote>
        {payment === 'garage'
          ? slot
            ? t(
                '{when} is blocked for Detlio customers too, so nobody else can book it. {name} goes into your Customers.',
                { when: slotLine(slot), name: firstName }
              )
            : t(
                'The time you pick is blocked for Detlio customers too. They go into your Customers.'
              )
          : t(
              'They book and pay on Detlio with the link: a normal Detlio booking. The time is theirs only once they pay.'
            )}
      </Footnote>

      <BottomBar>
        <span className="min-w-0 flex-1">
          <span className="block text-over font-semibold uppercase text-[#8E8E98]">
            {slot
              ? slotLine(slot)
              : payment === 'link'
                ? t('Any time that day')
                : t('Pick a time')}
          </span>
          {isOwner && (
            <span className="font-numeric text-[22px] font-semibold text-text-primary">
              {rupees(totalPaise)}
            </span>
          )}
        </span>
        <button
          type="button"
          onClick={confirm}
          disabled={!ready || book.isPending || payLink.isPending}
          className={cn(
            redButton,
            'h-[52px] shrink-0 rounded-control px-6 text-t3 font-semibold'
          )}
        >
          {book.isPending || payLink.isPending
            ? t('Saving…')
            : payment === 'garage'
              ? t('Confirm booking')
              : t('Make the link')}
        </button>
      </BottomBar>

      {picking && (
        <PeopleSheet
          title={t('Give the job to')}
          value={assignee}
          onPick={(ref) => {
            setAssignee(ref)
            setPicking(false)
          }}
          onClose={() => setPicking(false)}
        />
      )}

      {link && (
        <ScSheet
          open
          onClose={() => router.replace(back)}
          aria-label={t('Send the link')}
          className="px-4"
        >
          <div className="flex flex-col gap-3 pb-2">
            <h2 className="text-t2 font-semibold text-text-primary">
              {t('Send the link')}
            </h2>
            <p
              className="fx-recessed whitespace-pre-wrap break-words rounded-control px-3.5 py-3 text-t4 text-text-primary"
              data-testid="pay-link-message"
            >
              {link.message}
            </p>
            {link.whatsAppUrl && (
              <a
                href={link.whatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  redButton,
                  'flex h-12 items-center justify-center gap-2 rounded-control text-t3 font-semibold'
                )}
              >
                <IconBrandWhatsapp size={18} aria-hidden />
                {t('Send on WhatsApp')}
              </a>
            )}
            <button
              type="button"
              onClick={() => void copy()}
              className={cn(
                raised,
                'flex h-12 items-center justify-center gap-2 rounded-control text-t3 font-semibold text-text-primary'
              )}
            >
              <IconCopy size={18} aria-hidden />
              {t('Copy link')}
            </button>
            <Link
              href={back}
              replace
              className="flex min-h-11 items-center justify-center text-t4 font-medium text-[#A8A8B2]"
            >
              {t('Done')}
            </Link>
          </div>
        </ScSheet>
      )}
    </>
  )
}
