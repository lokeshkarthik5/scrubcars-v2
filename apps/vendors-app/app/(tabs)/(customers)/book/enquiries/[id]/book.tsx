import { ApiError } from '@repo/core/api/client';
import type { EnquiryDetail } from '@repo/core/api/enquiries';
import { useBookEnquiry, useEnquiry, useEnquiryPayLink, useEnquirySlots } from '@repo/core/api/hooks/use-enquiries';
import { useBookServices } from '@repo/core/api/hooks/use-garage-book';
import { DEFAULT_JOB_MINS, ENQUIRY_LIMITS, bookDays, enquiryWho, isOpen, newEnquiryClientId, slotLine, sourceLabel, timeLabel } from '@repo/core/enquiries';
import { rupees } from '@repo/core/garage-book';
import { msg, useT } from '@repo/core/i18n';
import * as Clipboard from 'expo-clipboard';
import { type Href, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Tap } from '@repo/native-ui/motion';

import { Raised, Recessed, RedButton, RedLight } from '@repo/native-ui/finish';
import { IconBrandWhatsapp, IconChevronDown, IconCopy } from '@repo/native-ui/icons';
import { LoadError, SkeletonList } from '@repo/native-ui/primitives';
import { AFTER_SHEET_MS, ScSheet } from '@repo/native-ui/sheet';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';
import { toast } from '@repo/native-ui/toast';

import { garageScreen } from '@/components/app-shell';
import { BookInput, Empty, FieldLabel, Footnote, PickTile, RaisedButton, Seg } from '@/components/book/parts';
import { ScreenHeader } from '@/components/nav/screen-header';
import { BarRow, EnquiryScreen, PeopleSheet, PickerCard, usePersonName } from '@/components/enquiries/parts';
import { useIsVendorAdmin } from '@/lib/auth';
import { bookTimes, firstName } from '@/lib/enquiries-view';
import { errorText } from '@/lib/error-text';
import { openLink } from '@/lib/open-link';

type Payment = 'garage' | 'link';

const PAYMENTS: ReadonlyArray<{ value: Payment; label: string }> = [
  { value: 'garage', label: msg('Pay at the garage') },
  { value: 'link', label: msg('Online link') },
];

/** How long a typed-in job takes, for the times it can fit. */
const LENGTHS = [30, 60, 90, 120, 180, 240, 360, 480] as const;

const QUIET = '#A8A8B2';
const QUIETER = '#8E8E98';

/**
 * Book it (E4; the web's app/book/enquiries/[id]/book/page.tsx): a service from the price list
 * (or a job typed in), a day of the next seven, a time from the day's free ones (the booked-up
 * ones crossed out), and how they pay. At the garage makes a job in the book that blocks the
 * time for Detlio customers; Online link makes the Detlio checkout link for WhatsApp. The route's
 * `pay=link` (Pay link) opens on Online link.
 */
function BookScreenBody({ id, pay }: { id: string; pay: string | undefined }) {
  const t = useT();
  const enquiry = useEnquiry(id || null);
  const data = enquiry.data;
  // Once Confirm is tapped the form stays up: the refetch after booking turns the enquiry booked,
  // and swapping to "booked already" would unmount the form before its toast and the way back run.
  const [booking, setBooking] = useState(false);
  if (data && (booking || isOpen(data.enquiry.status))) return <BookBody detail={data} payLink={pay === 'link'} onBooking={setBooking} />;
  return (
    <EnquiryScreen gap={18}>
      <ScreenHeader title={t('Book it')} parent={`/book/enquiries/${id}`} />
      {data ? (
        <Empty>{data.enquiry.status === 'booked' ? t('This enquiry is booked already.') : t('This enquiry is marked lost. Open it again to book it.')}</Empty>
      ) : enquiry.isError ? (
        <LoadError what={t('this enquiry')} onRetry={() => void enquiry.refetch()} />
      ) : (
        <SkeletonList count={3} height={64} />
      )}
    </EnquiryScreen>
  );
}

function BookBody({ detail, payLink: startOnLink, onBooking }: { detail: EnquiryDetail; payLink: boolean; onBooking: (on: boolean) => void }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const isOwner = useIsVendorAdmin();
  const { enquiry, price } = detail;
  const backPath = `/book/enquiries/${enquiry.id}`;
  const services = useBookServices();
  const days = useMemo(() => bookDays(new Date()), []);
  const [clientId] = useState(() => newEnquiryClientId('enqbk'));
  const [picked, setPicked] = useState<string[]>(price ? [price.serviceId] : []);
  const [other, setOther] = useState<{ label: string; rupees: string; mins: number } | null>(null);
  const [date, setDate] = useState(days[0]!.key);
  const [pickedSlot, setSlot] = useState<string | null>(null);
  const [payment, setPayment] = useState<Payment>(startOnLink ? 'link' : 'garage');
  const [assignee, setAssignee] = useState<string | null>(enquiry.assignee?.ref ?? null);
  const [picking, setPicking] = useState(false);
  const [choosingLength, setChoosingLength] = useState(false);
  const [link, setLink] = useState<{ url: string; message: string; whatsAppUrl: string | null } | null>(null);
  const book = useBookEnquiry();
  const payLink = useEnquiryPayLink();
  const assigneeName = usePersonName(assignee);

  const otherPaise = other && other.label.trim() ? Math.round(Number(other.rupees || '0') * 100) : null;
  const customOn = payment === 'garage' && other !== null && otherPaise !== null;
  const slots = useEnquirySlots(enquiry.id, { date, serviceIds: picked, durationMins: other && (customOn || picked.length === 0) ? other.mins : undefined }, picked.length > 0 || other !== null);

  // A time picked on another day, or for a longer job, may not be there now.
  const slot = pickedSlot && slots.data?.slots.includes(pickedSlot) ? pickedSlot : null;

  const list = services.data ?? [];
  const pickedServices = list.filter((service) => picked.includes(service.id));
  const totalPaise = pickedServices.reduce((sum, service) => sum + service.pricePaise, 0) + (customOn ? (otherPaise ?? 0) : 0);
  const times = bookTimes(slots.data);
  const what = picked.length > 0 || customOn;
  const ready = payment === 'garage' ? what && slot !== null : picked.length > 0;
  const who = enquiryWho(enquiry) ?? t('No name yet');
  const first = firstName(enquiry.name) ?? who;
  const lengthLabel = (mins: number) => (mins < 60 ? t('{mins} min', { mins }) : t('{hours} h', { hours: mins / 60 }));

  const refused = (error: unknown) => {
    if (error instanceof ApiError && error.code === 'ENQUIRY_USE_DETLIO') {
      setPayment('link');
      toast.info(error.message);
      return;
    }
    if (error instanceof ApiError && error.code === 'ENQUIRY_SLOT_TAKEN') {
      setSlot(null);
      void slots.refetch();
    }
    toast.error(errorText(error, t("Couldn't book it. Try again.")));
  };

  const confirm = () => {
    if (payment === 'link') {
      payLink.mutate(
        { id: enquiry.id, input: { serviceIds: picked, date, ...(slot ? { slot } : {}) } },
        { onSuccess: (answer) => setLink({ url: answer.url, message: answer.message, whatsAppUrl: answer.whatsAppUrl }), onError: refused }
      );
      return;
    }
    if (!slot) return;
    onBooking(true);
    book.mutate(
      {
        id: enquiry.id,
        input: {
          clientId,
          serviceIds: picked,
          ...(customOn && other ? { custom: { label: other.label.trim(), pricePaise: otherPaise ?? 0, durationMins: other.mins } } : {}),
          date,
          slot,
          payment: 'garage',
          assignee,
        },
      },
      {
        onSuccess: () => {
          toast.success(t('Booked {when}', { when: slotLine(slot) }));
          router.replace(backPath as Href);
        },
        onError: (error) => {
          onBooking(false);
          refused(error);
        },
      }
    );
  };

  const copy = async () => {
    if (!link) return;
    try {
      await Clipboard.setStringAsync(link.url);
      toast.success(t('Link copied'));
    } catch {
      toast.error(t("Couldn't copy. Press and hold the link to copy it."));
    }
  };
  const done = () => {
    setLink(null);
    setTimeout(() => router.replace(backPath as Href), AFTER_SHEET_MS);
  };

  return (
    <EnquiryScreen
      gap={18}
      hasNav={false}
      footer={
        <BarRow>
          <View style={styles.flex}>
            <T variant="over" color={QUIETER} numberOfLines={1}>
              {slot ? slotLine(slot) : payment === 'link' ? t('Any time that day') : t('Pick a time')}
            </T>
            {isOwner ? (
              <T num size={22} weight={600}>
                {rupees(totalPaise) ?? '₹0'}
              </T>
            ) : null}
          </View>
          <RedButton onPress={confirm} disabled={!ready || book.isPending || payLink.isPending} height={52} radius={18} style={styles.confirm}>
            {book.isPending || payLink.isPending ? t('Saving…') : payment === 'garage' ? t('Confirm booking') : t('Make the link')}
          </RedButton>
        </BarRow>
      }
    >
      <ScreenHeader
        title={t('Book it')}
        parent={backPath}
        sub={[who, enquiry.car, t('from {source}', { source: t(sourceLabel(enquiry.source)) })].filter(Boolean).join(' · ')}
      />

      <View style={styles.group}>
        <FieldLabel>{t('Service')}</FieldLabel>
        {services.isError ? (
          <LoadError what={t('your price list')} onRetry={() => void services.refetch()} />
        ) : (
          <View style={styles.grid}>
            {list.map((service) => (
              <PickTile
                key={service.id}
                title={service.name}
                sub={[isOwner ? rupees(service.pricePaise) : null, service.durationMins ? t('{mins} min', { mins: service.durationMins }) : null].filter(Boolean).join(' · ') || ' '}
                on={picked.includes(service.id)}
                onPress={() => setPicked((current) => (current.includes(service.id) ? current.filter((one) => one !== service.id) : [...current, service.id]))}
              />
            ))}
            {payment === 'garage' ? (
              <PickTile
                title={t('+ Other')}
                sub={t('Type a job and price')}
                on={other !== null}
                onPress={() => setOther((value) => (value ? null : { label: enquiry.service ?? '', rupees: '', mins: DEFAULT_JOB_MINS }))}
              />
            ) : null}
          </View>
        )}
        {payment === 'garage' && other ? (
          <View style={styles.otherRow}>
            <BookInput
              value={other.label}
              maxLength={ENQUIRY_LIMITS.serviceMax}
              onChangeText={(label) => setOther({ ...other, label })}
              placeholder={t('Headlight polish')}
              accessibilityLabel={t('The job')}
              style={styles.flex}
            />
            <BookInput
              value={other.rupees}
              onChangeText={(text) => setOther({ ...other, rupees: text.replace(/[^\d.]/g, '').slice(0, 8) })}
              placeholder={t('₹ price')}
              keyboardType="numeric"
              accessibilityLabel={t('Price in rupees')}
              style={styles.small}
            />
            <Tap feel="card" accessibilityRole="button" accessibilityLabel={t('How long it takes')} accessibilityValue={{ text: lengthLabel(other.mins) }} onPress={() => setChoosingLength(true)} style={styles.small}>
              <Recessed radius={18} style={styles.lengthBox} innerStyle={styles.length}>
                <T size={14} numberOfLines={1} style={styles.flex}>
                  {lengthLabel(other.mins)}
                </T>
                <IconChevronDown size={14} color={QUIET} />
              </Recessed>
            </Tap>
          </View>
        ) : null}
      </View>

      <View style={styles.group}>
        <FieldLabel>{t('Day')}</FieldLabel>
        <View accessibilityLabel={t('Day')} style={styles.days}>
          {days.map((day) => {
            const on = day.key === date;
            const [weekday, n] = day.label.split(' ');
            return (
              <Tap feel="card" key={day.key} accessibilityRole="button" accessibilityLabel={day.label} accessibilityState={{ selected: on }} onPress={() => setDate(day.key)} style={styles.flex}>
                <Raised radius={14} innerStyle={styles.day}>
                  <T size={11} weight={500} color={on ? colors.textPrimary : QUIET}>
                    {weekday}
                  </T>
                  <T num size={17} weight={600} color={on ? colors.textPrimary : QUIET}>
                    {n ?? ''}
                  </T>
                  <RedLight state={on ? 'on' : 'dim'} width={18} style={styles.dayLight} />
                </Raised>
              </Tap>
            );
          })}
        </View>
      </View>

      <View style={styles.group}>
        <T variant="t4" weight={600} color="#D4D4DA">
          {t('Time')}
          <T variant="t4" weight={400} color={QUIETER}>
            {` · ${t('crossed out = already booked')}`}
          </T>
        </T>
        {!what ? (
          <T size={12.5} color={QUIETER}>
            {t('Pick a service to see the times it fits.')}
          </T>
        ) : slots.isError ? (
          <LoadError what={t('the times')} onRetry={() => void slots.refetch()} />
        ) : !slots.data ? (
          <SkeletonList count={2} height={40} />
        ) : slots.data.paused ? (
          <T size={12.5} color="#F5A524">
            {t('New bookings are paused. Resume them in Settings to book a time.')}
          </T>
        ) : slots.data.isClosed ? (
          <T size={12.5} color={QUIETER}>
            {t('You’re closed that day. Pick another.')}
          </T>
        ) : times.length === 0 ? (
          <T size={12.5} color={QUIETER}>
            {t('No times left that day. Pick another.')}
          </T>
        ) : (
          <View accessibilityLabel={t('Time')} style={styles.times}>
            {times.map(({ at, free }) =>
              free ? (
                <Tap feel="card" key={at} accessibilityRole="button" accessibilityState={{ selected: slot === at }} onPress={() => setSlot(slot === at ? null : at)} style={styles.timeCell}>
                  <Raised radius={14} style={[styles.time, slot === at && styles.timeOn]} innerStyle={styles.timeInner}>
                    <T num size={13} weight={600}>
                      {timeLabel(new Date(at))}
                    </T>
                  </Raised>
                </Tap>
              ) : (
                <View key={at} accessible accessibilityLabel={t('{time}, booked', { time: timeLabel(new Date(at)) })} style={[styles.timeCell, styles.time, styles.taken]}>
                  <T num size={13} weight={600} color="#5C5C66" style={styles.struck}>
                    {timeLabel(new Date(at))}
                  </T>
                </View>
              )
            )}
          </View>
        )}
      </View>

      <View style={styles.group}>
        <FieldLabel>{t('How they pay')}</FieldLabel>
        <Seg<Payment> label={msg('Payment')} value={payment} options={PAYMENTS} onChange={setPayment} />
      </View>

      {payment === 'garage' ? (
        <PickerCard title={t('Give the job to')} sub={assignee ? t('They see it in their jobs') : t('Anyone can pick it up')} label={assigneeName} onPress={() => setPicking(true)} />
      ) : null}

      <Footnote>
        {payment === 'garage'
          ? slot
            ? t('{when} is blocked for Detlio customers too, so nobody else can book it. {name} goes into your Customers.', { when: slotLine(slot), name: first })
            : t('The time you pick is blocked for Detlio customers too. They go into your Customers.')
          : t('They book and pay on Detlio with the link: a normal Detlio booking. The time is theirs only once they pay.')}
      </Footnote>

      {picking ? (
        <PeopleSheet
          title={t('Give the job to')}
          value={assignee}
          onPick={(ref) => {
            setAssignee(ref);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}

      <ScSheet open={choosingLength && other !== null} onClose={() => setChoosingLength(false)} accessibilityLabel={t('How long it takes')} horizontalPadding={16}>
        <View style={styles.sheet}>
          {LENGTHS.map((mins) => (
            <RaisedButton
              key={mins}
              label={`${lengthLabel(mins)}${other?.mins === mins ? ' ✓' : ''}`}
              onPress={() => {
                if (other) setOther({ ...other, mins });
                setChoosingLength(false);
              }}
            />
          ))}
        </View>
      </ScSheet>

      <ScSheet open={link !== null} onClose={done} accessibilityLabel={t('Send the link')} horizontalPadding={16}>
        {link ? (
          <View style={styles.sheet}>
            <T variant="t2">{t('Send the link')}</T>
            <Recessed radius={18} innerStyle={styles.message} testID="pay-link-message">
              <T variant="t4" weight={400} selectable>
                {link.message}
              </T>
            </Recessed>
            {link.whatsAppUrl ? (
              <RedButton onPress={() => openLink(link.whatsAppUrl!)} height={48} radius={18}>
                <View style={styles.redInner}>
                  <IconBrandWhatsapp size={18} color="#FFFFFF" />
                  <T variant="t3" weight={600} color="#FFFFFF">
                    {t('Send on WhatsApp')}
                  </T>
                </View>
              </RedButton>
            ) : null}
            <RaisedButton label={t('Copy link')} icon={<IconCopy size={18} />} onPress={() => void copy()} />
            <T variant="t4" weight={500} color={QUIET} align="center" accessibilityRole="button" onPress={done} style={styles.done}>
              {t('Done')}
            </T>
          </View>
        ) : null}
      </ScSheet>
    </EnquiryScreen>
  );
}

/**
 * A tab screen stays mounted between visits, so each visit starts afresh (a new client id, the
 * route's `pay` read again, no link sheet left open from last time).
 */
function BookRoute() {
  const { id: raw, pay } = useLocalSearchParams<{ id: string; pay?: string }>();
  const id = decodeURIComponent(raw ?? '');
  const [visit, setVisit] = useState(0);
  useFocusEffect(
    useCallback(() => {
      setVisit((n) => n + 1);
    }, [])
  );
  return <BookScreenBody key={`${visit}:${id}:${pay ?? ''}`} id={id} pay={pay} />;
}

export default garageScreen(BookRoute);

const useStyles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0 },
  group: { gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  otherRow: { flexDirection: 'row', gap: 8 },
  small: { width: 96 },
  lengthBox: { height: 48 },
  length: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10 },
  days: { flexDirection: 'row', gap: 6 },
  day: { height: 58, alignItems: 'center', justifyContent: 'center', gap: 1 },
  dayLight: { marginTop: 3 },
  times: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  timeCell: { width: '31%', flexGrow: 1, flexBasis: '30%' },
  time: { height: 40, borderRadius: 14 },
  timeInner: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  timeOn: { borderWidth: 1.5, borderColor: 'rgba(250,250,250,0.6)' },
  taken: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#17171C', backgroundColor: '#0D0D10' },
  struck: { textDecorationLine: 'line-through' },
  confirm: { paddingHorizontal: 24 },
  sheet: { gap: 12, paddingBottom: 8 },
  message: { paddingHorizontal: 14, paddingVertical: 12 },
  redInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  done: { minHeight: 44, paddingTop: 12 },
}));
