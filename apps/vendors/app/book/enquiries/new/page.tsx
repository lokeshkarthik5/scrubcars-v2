'use client'

import { Suspense, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'react-toastify'
import type { NewEnquiry } from '@repo/core/api/enquiries'
import {
  useAddEnquiry,
  useEnquiryPeople,
} from '@repo/core/api/hooks/use-enquiries'
import {
  ENQUIRY_LIMITS,
  MANUAL_SOURCE_PICKS,
  SOURCE_LABELS,
  enquiryPrefill,
  followUpAt,
  newEnquiryClientId,
  phoneLooksRight,
  prefillPhone,
  type ManualSource,
} from '@repo/core/enquiries'
import { istDateKey } from '@repo/core/garage-book'
import { msg, useT } from '@repo/core/i18n'
import { cn } from '@repo/core/utils'
import {
  BackHeader,
  Field,
  PickTile,
  Seg,
  errorText,
  redButton,
} from '@/components/book/parts'
import {
  BottomBar,
  EnquiryScreen,
  PeopleSheet,
  PickerButton,
  lastFollowUpDay,
  usePersonName,
} from '@/components/enquiries/parts'

type Later = 'none' | 'evening' | 'tomorrow' | 'pick'

const LATER: ReadonlyArray<{ value: Later; label: string }> = [
  { value: 'none', label: msg('Not now') },
  { value: 'evening', label: msg('This evening') },
  { value: 'tomorrow', label: msg('Tomorrow') },
  { value: 'pick', label: msg('Pick a day') },
]

/**
 * Add an enquiry (E5): a call, a walk-in, a WhatsApp chat on the garage's
 * phone, a referral, anything else, or one shared from another app. Opens
 * with what the link carries (`?name=&phone=&note=&source=`), so part B's
 * "Share to Detlio" lands here filled in: the garage checks it and saves.
 * Saving twice (a double tap, a resend) adds it once: its clientId.
 */
export default function NewEnquiryPage() {
  return (
    <Suspense fallback={null}>
      <NewEnquiry />
    </Suspense>
  )
}

function NewEnquiry() {
  const t = useT()
  const router = useRouter()
  const params = useSearchParams()
  const prefill = useMemo(
    () =>
      enquiryPrefill({
        name: params.get('name'),
        phone: params.get('phone'),
        note: params.get('note'),
        source: params.get('source'),
      }),
    [params]
  )
  const [clientId] = useState(() => newEnquiryClientId('enq'))
  const [source, setSource] = useState<ManualSource>(prefill.source)
  const [name, setName] = useState(prefill.name)
  const [phone, setPhone] = useState(prefill.phone)
  const [car, setCar] = useState('')
  const [service, setService] = useState('')
  const [wanted, setWanted] = useState('')
  const [note, setNote] = useState(prefill.note)
  const [later, setLater] = useState<Later>('none')
  const [day, setDay] = useState('')
  const [assignee, setAssignee] = useState<string | null | undefined>(undefined)
  const [picking, setPicking] = useState(false)
  const people = useEnquiryPeople()
  const add = useAddEnquiry()

  // Who follows up starts as you, once the team is known.
  const you = people.data?.people.find((person) => person.you)?.ref ?? null
  const chosen = assignee === undefined ? you : assignee
  const chosenName = usePersonName(chosen)

  const phoneOk = phoneLooksRight(phone)
  const at =
    later === 'none'
      ? null
      : followUpAt(later, new Date(), later === 'pick' ? day : null)
  const ready =
    (name.trim().length > 0 || prefillPhone(phone).length > 0) &&
    phoneOk &&
    (later !== 'pick' || at !== null)

  const save = () => {
    const digits = prefillPhone(phone)
    const input: NewEnquiry = {
      clientId,
      source,
      ...(name.trim() ? { name: name.trim() } : {}),
      ...(digits ? { phone: digits } : {}),
      ...(car.trim() ? { car: car.trim() } : {}),
      ...(service.trim() ? { service: service.trim() } : {}),
      ...(wanted.trim() ? { wanted: wanted.trim() } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      followUpAt: at,
      assignee: chosen,
    }
    add.mutate(input, {
      onSuccess: (answer) => {
        toast.success(t('Enquiry added'))
        router.replace(`/book/enquiries/${answer.enquiry.id}`)
      },
      onError: (error) =>
        toast.error(
          errorText(error, t("Couldn't save the enquiry. Try again."))
        ),
    })
  }

  return (
    <EnquiryScreen className="gap-[18px] pb-32">
      <BackHeader title={t('Add an enquiry')} back="/book/enquiries" close />

      <div
        role="group"
        aria-label={t('Where it came from')}
        className="grid grid-cols-2 gap-2"
      >
        {MANUAL_SOURCE_PICKS.map((pick) => (
          <PickTile
            key={pick.value}
            title={t(pick.title)}
            sub={t(pick.sub)}
            on={source === pick.value}
            onClick={() => setSource(pick.value)}
          />
        ))}
      </div>

      <div className="flex flex-col gap-3">
        <Field
          id="enquiry-name"
          label={t('Name')}
          value={name}
          onChange={setName}
          maxLength={ENQUIRY_LIMITS.nameMax}
          placeholder={t('Mr. Rajan')}
        />
        <div className="flex flex-col gap-2">
          <label
            htmlFor="enquiry-phone"
            className="text-t4 font-semibold text-[#D4D4DA]"
          >
            {t('Phone')}
          </label>
          <div className="fx-recessed flex h-12 items-center gap-2 rounded-control px-3.5">
            <span className="text-t3 text-[#8A8A94]">+91</span>
            <input
              id="enquiry-phone"
              inputMode="tel"
              autoComplete="off"
              value={phone}
              onChange={(event) =>
                setPhone(
                  event.target.value.replace(/[^\d +-]/g, '').slice(0, 16)
                )
              }
              placeholder="98410 22334"
              className="min-w-0 flex-1 border-0 bg-transparent font-numeric text-t3 text-text-primary outline-none placeholder:text-[#8A8A94]"
            />
          </div>
          {!phoneOk && (
            <p className="text-[12px] font-semibold text-[#FF8A95]">
              {t('A mobile number has 10 digits.')}
            </p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field
            id="enquiry-car"
            label={t('Car')}
            value={car}
            onChange={setCar}
            maxLength={ENQUIRY_LIMITS.carMax}
            placeholder={t('Innova Crysta')}
          />
          <Field
            id="enquiry-service"
            label={t('Service')}
            value={service}
            onChange={setService}
            maxLength={ENQUIRY_LIMITS.serviceMax}
            placeholder={t('Full detailing')}
          />
        </div>
        <Field
          id="enquiry-wanted"
          label={t('When they want it')}
          value={wanted}
          onChange={setWanted}
          maxLength={ENQUIRY_LIMITS.wantedMax}
          placeholder={t('Sat morning')}
        />
        <div className="flex flex-col gap-2">
          <label
            htmlFor="enquiry-note"
            className="text-t4 font-semibold text-[#D4D4DA]"
          >
            {t('Note')}
          </label>
          <textarea
            id="enquiry-note"
            value={note}
            maxLength={ENQUIRY_LIMITS.noteMax}
            onChange={(event) => setNote(event.target.value)}
            placeholder={t('Wants it done before Pongal. Asked about pickup.')}
            rows={3}
            className="fx-recessed min-h-[72px] resize-none rounded-control px-3.5 py-3 text-t3 text-text-primary outline-none placeholder:text-[#8A8A94]"
          />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-t4 font-semibold text-[#D4D4DA]">
          {t('Follow up')}
        </span>
        <Seg<Later>
          label={msg('Follow up')}
          value={later}
          options={LATER}
          onChange={setLater}
        />
        {later === 'pick' && (
          <input
            type="date"
            aria-label={t('Pick a day')}
            value={day}
            min={istDateKey(new Date())}
            max={lastFollowUpDay(new Date())}
            onChange={(event) => setDay(event.target.value)}
            className="fx-recessed h-12 rounded-control px-3 font-numeric text-t3 text-text-primary outline-none"
          />
        )}
      </div>

      <div className="fx-edge flex items-center gap-3 rounded-control px-3.5 py-3">
        <span className="min-w-0 flex-1">
          <span className="block text-t3 font-semibold text-text-primary">
            {t('Who follows up')}
          </span>
          <span className="block text-[12px] text-[#A8A8B2]">
            {chosen
              ? t('They get the reminder')
              : t('The whole garage gets the reminder')}
          </span>
        </span>
        <PickerButton
          label={chosenName}
          ariaLabel={t('Who follows up')}
          onClick={() => setPicking(true)}
        />
      </div>

      <BottomBar>
        <span className="min-w-0 flex-1 text-[12px] leading-4 text-[#A8A8B2]">
          {prefillPhone(phone)
            ? t(
                'Shows in Enquiries as {source}, with Call and WhatsApp buttons.',
                { source: t(SOURCE_LABELS[source]) }
              )
            : t('Shows in Enquiries as {source}.', {
                source: t(SOURCE_LABELS[source]),
              })}
        </span>
        <button
          type="button"
          onClick={save}
          disabled={!ready || add.isPending}
          className={cn(
            redButton,
            'h-[52px] shrink-0 rounded-control px-7 text-t3 font-semibold'
          )}
        >
          {add.isPending ? t('Saving…') : t('Save')}
        </button>
      </BottomBar>

      {picking && (
        <PeopleSheet
          title={t('Who follows up')}
          value={chosen}
          seatsOnly
          onPick={(ref) => {
            setAssignee(ref)
            setPicking(false)
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </EnquiryScreen>
  )
}
