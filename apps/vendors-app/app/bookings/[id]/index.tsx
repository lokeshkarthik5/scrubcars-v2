import { bookingReference, BOOKING_TYPE_LABELS } from '@repo/core/booking-types';
import { telHref, whatsAppHref } from '@repo/core/contact-links';
import { contactWindowState } from '@repo/core/contact-window';
import { formatWhen } from '@repo/core/format';
import { useNow } from '@repo/core/hooks/use-now';
import { jobStepTimes } from '@repo/core/job-records';
import { pickupTimeline } from '@repo/core/pickup';
import { bookingStatusTone } from '@repo/core/status-tone';
import type { Booking } from '@repo/core/types';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { AppShell, garageScreen } from '@/components/app-shell';
import { ScreenHeader } from '@/components/nav/screen-header';
import { useGarageBookOn } from '@/lib/garage-book';
import { Tap } from '@repo/native-ui/motion';
import { BeforeAfterCompare } from '@/components/before-after';
import { Label, ScButton } from '@repo/native-ui/button';
import { CancelAcceptedBooking } from '@/components/cancel-accepted-booking';
import { CarCheckSummary, NewMarkWarning, useNewMarkWarning, WasThereButton } from '@/components/car-check';
import { ExtraWorkPanel } from '@/components/extra-work';
import { FinalBillPanel } from '@/components/final-bill';
import {
  IconBrandWhatsapp,
  IconCheck,
  IconChevronDown,
  IconCircle,
  IconLock,
  IconPhone,
} from '@repo/native-ui/icons';
import { JobContact } from '@/components/job-contact';
import { JobPhotos } from '@/components/job-photos';
import { NewBookingCard } from '@/components/new-booking-card';
import { PickupSteps } from '@/components/pickup-steps';
import { EmptyState, LoadError, SkeletonList, Stars, StatusChip } from '@repo/native-ui/primitives';
import { T } from '@repo/native-ui/text';
import { useConditionReader } from '@/lib/condition-reader';
import { changeStatusWithUndo, DEFERRED_WORDS, useDeferredStatus } from '@/lib/deferred-status';
import {
  blockers,
  cancelledLabel,
  photoCount,
  photosOpen,
  photoStage,
  progressIndex,
  PROGRESS_STEPS,
  statusLabel,
} from '@/lib/jobs';
import { JobAddOnLines } from '@/components/job-add-on-lines';
import { serviceOnlyLine } from '@/lib/add-on-lines';
import { openLink } from '@/lib/open-link';
import { createStyles, useColors } from '@repo/native-ui/theme';
import { useVendorBookings } from '@/lib/use-vendor-bookings';
import { fill, msg, useT } from '@repo/core/i18n';

/** apps/vendors/app/bookings/[id]/page.tsx: one job, one screen, one next step. */
function JobScreen() {
  const t = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { bookings, loaded, failed, retrying, reload } = useVendorBookings();
  const now = useNow(10_000);
  const booking = bookings.find((b) => b.id === id);
  // Back: where it came from, else Jobs (Garage Book) or Bookings (P-02).
  const jobsHome = useGarageBookOn() ? '/book/jobs' : '/bookings';

  if (!booking) {
    return (
      <AppShell hasNav={false} gap={16}>
        <ScreenHeader title={t('Job')} parent={jobsHome} />
        {!loaded ? (
          <SkeletonList count={3} height={128} />
        ) : failed ? (
          <LoadError what={t('this job')} onRetry={reload} retrying={retrying} />
        ) : (
          <EmptyState
            title={t("This job isn't on your list")}
            subtitle={t('It may belong to another garage, or the link is old.')}
          />
        )}
      </AppShell>
    );
  }

  return <Job booking={booking} now={now} onChanged={reload} />;
}

function Job({ booking: b, now, onChanged }: { booking: Booking; now: number; onChanged: () => void }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const deferred = useDeferredStatus(b.id);
  const jobsHome = useGarageBookOn() ? '/book/jobs' : '/bookings';
  // The car condition check (0075): Detlio looks at each new walk-round photo.
  useConditionReader(b, onChanged);
  const [beforeOpen, setBeforeOpen] = useState(false);
  const who = b.customerName || t('the customer');
  const ended = b.status === 'cancelled' || b.status === 'rescheduled';
  const contactOpen = !ended && contactWindowState(b.contactWindow, now) === 'open';
  const callHref = contactOpen ? telHref(b.customerPhone) : null;
  const firstName = b.customerName?.trim().split(/\s+/)[0];
  const chatHref = contactOpen
    ? whatsAppHref(
        b.customerPhone,
        `Hi${firstName ? ` ${firstName}` : ''}, this is ${b.vendorName || 'your garage'} about your Detlio booking for ${b.scheduledAt}.`
      )
    : null;
  const working = b.status === 'confirmed' || b.status === 'in_progress';
  const stepTimes = b.status !== 'pending' ? jobStepTimes(b, now) : [];
  const stage = photoStage(b);
  const docked = working && !ended;
  // The web's `empty:hidden`: each panel draws nothing in these cases, and a card
  // with nothing in it must not show as a line.
  const showExtra = b.extraWork.length > 0 || working;
  const showBill =
    (b.status === 'in_progress' || b.status === 'completed' || Boolean(b.finalBill)) &&
    (Boolean(b.finalBill) || b.canRaiseFinalBill);
  const shownStatus: Booking['status'] =
    deferred === 'completed'
      ? 'completed'
      : deferred === 'in_progress'
        ? 'in_progress'
        : deferred === 'confirmed'
          ? 'confirmed'
          : b.status;

  return (
    <AppShell
      hasNav={false}
      footer={docked ? <DockedStep booking={b} deferred={deferred} onChanged={onChanged} /> : undefined}
    >
      <ScreenHeader
        title={who}
        parent={jobsHome}
        sub={
          <T num size={15} color={colors.textSecondary} numberOfLines={1}>
            {`${formatWhen(b.scheduledAtIso, now)} · #${bookingReference(b.id)}`}
          </T>
        }
        right={
          callHref || chatHref ? (
            <View style={styles.contactDiscs}>
              {callHref ? (
                <Tap feel="icon" accessibilityRole="link" accessibilityLabel={t('Call {who}', { who })} onPress={() => openLink(callHref)} style={styles.round}>
                  <IconPhone size={20} />
                </Tap>
              ) : null}
              {chatHref ? (
                <Tap feel="icon" accessibilityRole="link" accessibilityLabel={t('WhatsApp {who}', { who })} onPress={() => openLink(chatHref)} style={styles.round}>
                  <IconBrandWhatsapp size={20} color="#25D366" />
                </Tap>
              ) : null}
            </View>
          ) : undefined
        }
      />

      <View style={styles.vehicle}>
        <View style={styles.vehicleRow}>
          {b.vehicle ? (
            <T size={20} weight={600} style={styles.flex}>
              {`${b.vehicle.make} ${b.vehicle.model} · `}
              <T num size={20} weight={600} tracking={0.025}>
                {b.vehicle.plate}
              </T>
            </T>
          ) : (
            <View style={styles.flex} />
          )}
          <StatusChip tone={bookingStatusTone(shownStatus)} size="md">
            {t(statusLabel({ ...b, status: shownStatus }))}
          </StatusChip>
        </View>
        <T size={16} color={colors.textSecondary}>
          {`${serviceOnlyLine(b)} · ${t(BOOKING_TYPE_LABELS[b.bookingType])}`}
        </T>
        <JobAddOnLines items={b.items} size={14} />
        {stepTimes.length > 0 ? (
          <T num size={14} color={colors.textSecondary}>
            {stepTimes.join(' · ')}
          </T>
        ) : null}
      </View>

      {b.status === 'pending' ? <NewBookingCard booking={b} now={now} onChanged={onChanged} onPage /> : null}

      {working || b.status === 'completed' ? <Progress booking={b} deferred={deferred} /> : null}

      {working ? (
        <View style={styles.card}>
          <JobPhotos booking={b} stage={stage} onChanged={onChanged} readOnly={!photosOpen(b, stage, now)} />
          {/* The car check's state: Check the marks, or sent and answered. */}
          {stage === 'before' || b.conditionCheck?.sentAt ? <CarCheckSummary booking={b} /> : null}
          {b.photoStandard?.required && b.photoStandard.waived ? (
            <T size={13} color={colors.textSecondary} style={styles.waived}>
              {t("Detlio waived the photos for this job: Start and Complete don't wait for them.")}
            </T>
          ) : null}
          {stage === 'after' ? (
            <View style={styles.fold}>
              <Tap
                feel="card"
                accessibilityRole="button"
                accessibilityState={{ expanded: beforeOpen }}
                onPress={() => setBeforeOpen((value) => !value)}
                style={styles.foldHead}
              >
                <T size={15} weight={500}>
                  {fill(t('Before photos · {count}'), {
                    count: (
                      <T num size={15} weight={500}>
                        {photoCount(b, 'before').have}
                      </T>
                    ),
                  })}
                </T>
                <IconChevronDown size={18} color={colors.textSecondary} />
              </Tap>
              {beforeOpen ? (
                <JobPhotos booking={b} stage="before" onChanged={onChanged} readOnly={!photosOpen(b, 'before', now)} />
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {b.status === 'completed' ? (
        <View style={styles.completed}>
          <BeforeAfterCompare photos={b.jobPhotos} />
          {photosOpen(b, 'after', now) ? <JobPhotos booking={b} stage="after" onChanged={onChanged} /> : null}
        </View>
      ) : null}

      {showExtra || showBill ? (
        <View style={styles.rows}>
          {showExtra ? <ExtraWorkPanel booking={b} onChanged={onChanged} /> : null}
          {showBill ? (
            <View style={showExtra ? styles.rowDivider : undefined}>
              <FinalBillPanel booking={b} onChanged={onChanged} />
            </View>
          ) : null}
        </View>
      ) : null}

      {b.status === 'completed' && b.review ? (
        <View style={styles.card}>
          <View style={styles.review}>
            <Stars rating={b.review.rating} size={16} />
            <T num size={15} weight={600}>
              {b.review.rating}
            </T>
          </View>
          {b.review.comment ? (
            <T size={15} color={colors.textSecondary} style={styles.mt}>
              {b.review.comment}
            </T>
          ) : null}
        </View>
      ) : null}

      {ended ? (
        <View style={styles.card}>
          <T size={16} weight={500}>
            {t(cancelledLabel(b))}
          </T>
          {b.cancellationReason && !b.notAcceptedInTime ? (
            <T size={15} color={colors.textSecondary} style={styles.mt}>
              {b.cancellationReason}
            </T>
          ) : null}
        </View>
      ) : null}

      <JobContact booking={b} now={now} />

      {b.status === 'confirmed' && !deferred ? (
        <CancelAcceptedBooking booking={b} now={now} onChanged={onChanged} />
      ) : null}
    </AppShell>
  );
}

const STEP_STATE_WORDS = { done: msg('done'), current: msg('now'), upcoming: msg('to come') } as const;

function Progress({
  booking: b,
  deferred,
}: {
  booking: Booking;
  deferred: ReturnType<typeof useDeferredStatus>;
}) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const pickup = b.bookingType === 'pickup' ? pickupTimeline(b) : null;
  const steps = pickup
    ? pickup.map((step) => ({ label: step.label, state: step.state }))
    : PROGRESS_STEPS.map((label, i) => {
        const current =
          deferred === 'completed' ? PROGRESS_STEPS.length : deferred === 'in_progress' ? 2 : (progressIndex(b) ?? 0);
        return { label: t(label), state: i < current ? 'done' : i === current ? 'current' : 'upcoming' } as const;
      });
  return (
    <View accessibilityLabel={t('Job progress')} style={styles.progress}>
      {steps.map((step, i) => (
        <View
          key={step.label}
          accessible
          accessibilityLabel={`${step.label}: ${t(STEP_STATE_WORDS[step.state])}`}
          // Each step's line runs back under the dot before it, as the web's z-10.
          style={[styles.step, { zIndex: steps.length - i }]}
        >
          {i > 0 ? (
            <View
              style={[
                styles.stepLine,
                { backgroundColor: step.state === 'upcoming' ? colors.border : colors.chosenBg },
              ]}
            />
          ) : null}
          <View
            style={[
              styles.stepDot,
              step.state === 'done'
                ? styles.stepDone
                : step.state === 'current'
                  ? styles.stepCurrent
                  : styles.stepUpcoming,
            ]}
          >
            {step.state === 'done' ? (
              <IconCheck size={16} stroke={3} color={colors.chosenText} />
            ) : step.state === 'current' ? (
              <View style={styles.stepInner} />
            ) : null}
          </View>
          <T
            size={13}
            weight={step.state === 'upcoming' ? 400 : 500}
            lh={16}
            align="center"
            color={step.state === 'upcoming' ? colors.textSecondary : colors.textPrimary}
          >
            {step.label}
          </T>
        </View>
      ))}
    </View>
  );
}

function DockedStep({
  booking: b,
  deferred,
  onChanged,
}: {
  booking: Booking;
  deferred: ReturnType<typeof useDeferredStatus>;
  onChanged: () => void;
}) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const who = b.customerName || t('the customer');
  const action = b.status === 'confirmed' ? 'start' : 'complete';
  const missing = blockers(b, action);
  // A possible new mark after the job (0075): it warns, never blocks.
  const warning = useNewMarkWarning(b, onChanged);

  if (deferred) {
    return (
      <View accessibilityLiveRegion="polite" style={styles.waiting}>
        <T size={16} weight={500}>
          {t(DEFERRED_WORDS[deferred])}
        </T>
      </View>
    );
  }
  if (b.bookingType === 'pickup') {
    return (
      <View style={styles.dock}>
        {warning ? <NewMarkWarning booking={b} state={warning} button /> : null}
        <PickupSteps booking={b} onStartWork={() => changeStatusWithUndo(b.id, 'in_progress')} onChanged={onChanged} />
      </View>
    );
  }
  const blocked = missing.length > 0;
  const completeButton = (
    <ScButton
      variant="main"
      size="lg"
      disabled={blocked}
      accessibilityLabel={action === 'start' ? t('Start job for {who}', { who }) : t('Complete job for {who}', { who })}
      onPress={() => changeStatusWithUndo(b.id, action === 'start' ? 'in_progress' : 'completed')}
    >
      {blocked ? <IconLock size={20} color={colors.textSecondary} /> : null}
      <Label color={blocked ? colors.textSecondary : colors.white}>{action === 'start' ? t('Start job') : t('Complete job')}</Label>
    </ScButton>
  );
  return (
    <View style={styles.dock}>
      {warning && action === 'complete' ? <NewMarkWarning booking={b} state={warning} /> : null}
      {blocked ? (
        <View accessibilityLabel={t('Still to do')} style={styles.missing}>
          {missing.map((line) => (
            <View key={line} style={styles.missingRow}>
              <IconCircle size={22} stroke={2.2} color={colors.warning} />
              <T size={16} style={styles.flex}>
                {t(line)}
              </T>
            </View>
          ))}
        </View>
      ) : null}
      {warning && action === 'complete' ? (
        // "It was there" beside Complete job, as the web's flex-1 and flex-[1.4].
        <View style={styles.answerRow}>
          <View style={styles.wasThere}>
            <WasThereButton state={warning} />
          </View>
          <View style={styles.complete}>{completeButton}</View>
        </View>
      ) : (
        completeButton
      )}
    </View>
  );
}

export default garageScreen(JobScreen);

const useStyles = createStyles((colors) => ({
  flex: { flex: 1, minWidth: 0 },
  contactDiscs: { flexDirection: 'row', gap: 8 },
  round: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.outlineSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  vehicle: { gap: 4 },
  vehicleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 16,
  },
  waived: { marginTop: 12 },
  fold: { marginTop: 16, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12 },
  foldHead: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  completed: { gap: 16 },
  rows: {
    overflow: 'hidden',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  review: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mt: { marginTop: 4 },
  progress: { flexDirection: 'row', alignItems: 'flex-start' },
  step: { flex: 1, alignItems: 'center', gap: 6 },
  stepLine: { position: 'absolute', top: 15, right: '50%', width: '100%', height: 2 },
  stepDot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  stepDone: { backgroundColor: colors.chosenBg },
  stepCurrent: { borderWidth: 2, borderColor: colors.tones.progress.dot, backgroundColor: colors.canvas },
  stepUpcoming: { borderWidth: 2, borderColor: colors.border, backgroundColor: colors.canvas },
  stepInner: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.tones.progress.dot },
  dock: { gap: 12 },
  waiting: { minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  missing: { gap: 8 },
  missingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  answerRow: { flexDirection: 'row', gap: 8 },
  wasThere: { flex: 1, minWidth: 0 },
  complete: { flex: 1.4, minWidth: 0 },
}));
