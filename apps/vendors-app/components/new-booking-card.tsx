import { BOOKING_TYPE_LABELS } from '@repo/core/booking-types';
import { formatWhen } from '@repo/core/format';
import type { Booking } from '@repo/core/types';
import { type Href, router } from 'expo-router';
import { useState } from 'react';
import { type LayoutChangeEvent, View } from 'react-native';

import { useIsVendorAdmin } from '@/lib/auth';
import { changeStatusWithUndo, DEFERRED_WORDS, useDeferredStatus } from '@/lib/deferred-status';
import {
  customerNumberLine,
  distanceKm,
  jobPriceText,
  proposalOpen,
  responseRunOut,
  slotPassed,
} from '@/lib/jobs';
import { createStyles, useColors } from '@repo/native-ui/theme';

import { AnswerDeadline } from './answer-deadline';
import { Label, ScButton } from '@repo/native-ui/button';
import { IconCar, IconCheck, IconHome, IconMapPin, IconPhoneOff, IconRefresh } from '@repo/native-ui/icons';
import { HubCard } from '@repo/native-ui/primitives';
import { CarLine } from './hub/parts';
import { JobAddOnLines } from './job-add-on-lines';
import { serviceOnlyLine } from '@/lib/add-on-lines';
import { RejectBookingSheet } from './reject-booking';
import { SuggestTimes } from './suggest-times';
import { Tap } from '@repo/native-ui/motion';
import { T } from '@repo/native-ui/text';
import { useT } from '@repo/core/i18n';

/**
 * NewBookingCard (apps/vendors/components/new-booking-card.tsx): a new booking,
 * answered in one look and one tap. The same card on Home, Bookings › New and the
 * job page (`onPage`).
 */
export function NewBookingCard({
  booking: b,
  now,
  onChanged,
  onPage = false,
  detailsLink = true,
  onLayout,
}: {
  booking: Booking;
  now: number;
  onChanged: () => void;
  onPage?: boolean;
  /** False on the ring screen, which covers the app: the details are read there, not opened. */
  detailsLink?: boolean;
  /** Where the card sits, for a notification that scrolls to it. */
  onLayout?: (event: LayoutChangeEvent) => void;
}) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const [rejecting, setRejecting] = useState(false);
  const deferred = useDeferredStatus(b.id);
  const accepting = deferred === 'confirmed';
  const who = b.customerName || t('the customer');
  const passed = slotPassed(b, now);
  const lost = responseRunOut(b, now);
  const waitingOnCustomer = proposalOpen(b);
  const numberLine = customerNumberLine(b, now);
  const km = distanceKm(b);
  const price = jobPriceText(b);
  const isVendorAdmin = useIsVendorAdmin();

  const accept = () => changeStatusWithUndo(b.id, 'confirmed');
  const TypeIcon = b.bookingType === 'doorstep' ? IconHome : b.bookingType === 'pickup' ? IconCar : IconMapPin;

  const cantDo = (
    <ScButton
      variant="outline"
      accessibilityLabel={t("Can't do: reject booking for {who}", { who })}
      onPress={() => setRejecting(true)}
    >
      {t("Can't do")}
    </ScButton>
  );
  const secondRow = (
    <View style={styles.two}>
      {b.canSuggestTimes ? (
        <View style={styles.half}>
          <SuggestTimes booking={b} onChanged={onChanged} />
        </View>
      ) : null}
      <View style={styles.half}>{cantDo}</View>
    </View>
  );

  return (
    <HubCard accessibilityLabel={t('New booking from {who}', { who })} onLayout={onLayout} style={styles.card}>
      {b.responseDeadline && !waitingOnCustomer && (!passed || lost) ? (
        <AnswerDeadline deadline={b.responseDeadline} />
      ) : null}

      <View style={styles.inner}>
        {!onPage ? (
          detailsLink ? (
            <Tap feel="card" accessibilityRole="button"
              accessibilityLabel={t('Details of the booking for {who}', { who })}
              onPress={() => router.push(`/bookings/${b.id}` as Href)}
              style={styles.details}
            >
              <BookingDetails booking={b} now={now} who={who} />
            </Tap>
          ) : (
            <View style={styles.details}>
              <BookingDetails booking={b} now={now} who={who} />
            </View>
          )
        ) : null}

        {b.guaranteeRedo ? (
          <View style={styles.redo}>
            <IconRefresh size={14} />
            <T size={13} weight={500}>
              {t('Free redo · nothing to collect')}
            </T>
          </View>
        ) : null}

        <View style={[styles.where, !onPage && styles.whereRule]}>
          <View style={styles.whereText}>
            <View style={styles.whereIcon}>
              <TypeIcon size={16} stroke={1.5} color={colors.dim} />
            </View>
            <T size={13} lh={19} color={colors.dim} style={styles.shrink}>
              {t(BOOKING_TYPE_LABELS[b.bookingType])}
              {b.jobLocation && !onPage ? ` · ${b.jobLocation.address}` : ''}
              {km !== null ? (
                <T num size={13} lh={19} color={colors.dim}>
                  {` · ${km} km`}
                </T>
              ) : null}
            </T>
          </View>
          {isVendorAdmin ? (
            price.words ? (
              // A no-fee inspection's words (0073) sit smaller than a figure (as the web).
              <T size={15} weight={600} lh={20} align="right" style={{ flexShrink: 1, maxWidth: '45%' }}>
                {price.text}
              </T>
            ) : (
              <T num size={26} weight={300} lh={28} tracking={-0.02}>
                {price.text}
              </T>
            )
          ) : null}
        </View>

        {b.rescheduledFromId && !passed ? (
          <T size={15} color={colors.textSecondary}>
            {t('The customer moved this booking to a new time. Accept it if you can do it.')}
          </T>
        ) : null}

        {accepting ? (
          <View accessibilityLiveRegion="polite" style={styles.accepting}>
            <T size={16} weight={500}>
              {t(DEFERRED_WORDS.confirmed)}
            </T>
          </View>
        ) : waitingOnCustomer ? (
          <SuggestTimes booking={b} onChanged={onChanged} />
        ) : lost ? null : passed ? (
          <View style={styles.passed}>
            <T size={15} color={colors.textSecondary}>
              {t("This slot's time has passed without being accepted. Reject it so the customer can be refunded.")}
            </T>
            {secondRow}
          </View>
        ) : (
          <View style={styles.actions}>
            <ScButton variant="main" size="lg" accessibilityLabel={t('Accept booking for {who}', { who })} onPress={accept}>
              <IconCheck size={22} stroke={2.4} color={colors.white} />
              <Label color={colors.white}>{t('Accept')}</Label>
            </ScButton>
            {secondRow}
          </View>
        )}

        {numberLine && !onPage ? (
          <View style={styles.numberLine}>
            <IconPhoneOff size={15} color={colors.textSecondary} />
            <T size={13} color={colors.textSecondary} align="center" style={styles.shrink}>
              {numberLine}
            </T>
          </View>
        ) : null}
      </View>

      <RejectBookingSheet booking={b} open={rejecting} onClose={() => setRejecting(false)} onDone={onChanged} />
    </HubCard>
  );
}

/** When, what, which car and who: the top of the card. */
function BookingDetails({ booking: b, now, who }: { booking: Booking; now: number; who: string }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <>
      <T num size={20} weight={400} lh={26} tracking={-0.01}>
        {formatWhen(b.scheduledAtIso, now)}
      </T>
      <T size={15} lh={21}>
        {serviceOnlyLine(b)}
      </T>
      <JobAddOnLines items={b.items} size={14} />
      {b.vehicle ? <CarLine vehicle={b.vehicle} /> : null}
      <View style={styles.nameRow}>
        <T size={13} lh={18} color={colors.textSecondary} numberOfLines={1} style={styles.shrink}>
          {who}
        </T>
        {b.customerBadge ? (
          <View style={styles.badge}>
            <T size={12} weight={500} lh={16} tracking={0.025} uppercase color={colors.textSecondary}>
              {b.customerBadge}
            </T>
          </View>
        ) : null}
      </View>
    </>
  );
}

const useStyles = createStyles((colors) => ({
  shrink: { flexShrink: 1, minWidth: 0 },
  card: { overflow: 'hidden' },
  inner: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 20, gap: 14 },
  details: { margin: -8, padding: 8, borderRadius: 14, gap: 4 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  badge: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    flexShrink: 0,
  },
  redo: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  where: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 },
  whereRule: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 14 },
  whereText: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  whereIcon: { marginTop: 1 },
  accepting: { minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  passed: { gap: 12 },
  actions: { gap: 8 },
  two: { flexDirection: 'row', gap: 8 },
  half: { flex: 1, minWidth: 0 },
  numberLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
}));
