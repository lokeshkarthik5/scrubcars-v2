import { formatClock, formatWhen } from '@repo/core/format';
import { useT } from '@repo/core/i18n';
import { answerByRing } from '@repo/core/moments';
import type { Booking } from '@repo/core/types';
import { useState } from 'react';
import { View } from 'react-native';

import { ScButton } from '@repo/native-ui/button';
import { Tap } from '@repo/native-ui/motion';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';

import { RejectBookingSheet } from '@/components/reject-booking';
import { serviceOnlyLine } from '@/lib/add-on-lines';
import { useIsVendorAdmin } from '@/lib/auth';
import { changeStatusWithUndo, useDeferredStatus } from '@/lib/deferred-status';
import { tick } from '@/lib/haptics';
import { jobPriceText } from '@/lib/jobs';
import { detlioRequestsPath } from '@/lib/nav';

import { AnswerRing } from './moments';
import { go, Overline } from './parts';

/**
 * A new Detlio request pinned on top of Home (B1; the web's components/book/request-card.tsx)
 * on a red-tinted card (1.0.1): the answer-by ring (moment 1), a quiet Decline and the red
 * Accept (with a light tick), through the same Undo queue
 * and decline sheet as Bookings › New. Money is the owner's.
 */
export function RequestCard({ booking: b, now, more, onChanged }: { booking: Booking; now: number; more: number; onChanged: () => void }) {
  const t = useT();
  const styles = useStyles();
  const colors = useColors();
  const [declining, setDeclining] = useState(false);
  const accepting = useDeferredStatus(b.id) === 'confirmed';
  const isOwner = useIsVendorAdmin();
  const ring = b.responseDeadline ? answerByRing(b.responseDeadline, now) : { fraction: 1, minutesLeft: null };
  const what = [serviceOnlyLine(b), b.customerName, b.vehicle?.model].filter(Boolean).join(' · ');
  const price = jobPriceText(b);
  const label =
    ring.minutesLeft !== null
      ? t('{minutes} minutes left to answer', { minutes: ring.minutesLeft })
      : b.responseDeadline
        ? t('Answer by {time}', { time: formatClock(b.responseDeadline.respondBy) })
        : t('New request');
  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <AnswerRing fraction={ring.fraction} label={ring.minutesLeft !== null ? t('{minutes}m', { minutes: ring.minutesLeft }) : t('New')} accessibilityLabel={label} />
        <Tap feel="row" accessibilityRole="link" onPress={() => go(`/bookings/${b.id}`)} style={styles.flex}>
          <Overline red>{t('New Detlio request')}</Overline>
          <T size={17} lh={22} tracking={-0.01} numberOfLines={1} style={styles.when}>
            {formatWhen(b.scheduledAtIso, now)}
          </T>
          <T size={13} lh={18} color={colors.dim} numberOfLines={1}>
            {what}
          </T>
        </Tap>
        {isOwner ? (
          price.words ? (
            // A no-fee inspection's words (0073), as the web.
            <T size={13} weight={500} lh={18} align="right" style={{ flexShrink: 1, maxWidth: '40%' }}>
              {price.text}
            </T>
          ) : (
            <T num size={22} weight={300} lh={26} tracking={-0.02}>
              {price.text}
            </T>
          )
        ) : null}
      </View>
      <View style={styles.buttons}>
        <ScButton variant="quiet" height={48} onPress={() => setDeclining(true)} disabled={accepting} style={styles.flex}>
          {t('Decline')}
        </ScButton>
        <ScButton
          variant="main"
          height={48}
          pressGlow
          onPress={() => {
            tick();
            changeStatusWithUndo(b.id, 'confirmed');
          }}
          disabled={accepting}
          style={styles.flex}
        >
          {accepting ? t('Accepting…') : t('Accept')}
        </ScButton>
      </View>
      {more > 0 ? (
        <Tap feel="row" accessibilityRole="link" onPress={() => go(detlioRequestsPath())} style={styles.more}>
          <T size={13} lh={18} color={colors.dim} align="center">
            {t('See all {count} new requests', { count: more + 1 })}
          </T>
        </Tap>
      ) : null}
      <RejectBookingSheet booking={b} open={declining} onClose={() => setDeclining(false)} onDone={onChanged} />
    </View>
  );
}

const useStyles = createStyles((c) => ({
  flex: { flex: 1, minWidth: 0 },
  // Red-tinted, as Bookings' answer strip: the one card on Home that is waiting on you.
  card: {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: c.redBorder,
    backgroundColor: c.redWash,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 16,
    gap: 14,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  when: { marginTop: 4 },
  buttons: { flexDirection: 'row', gap: 8 },
  more: { minHeight: 32, alignItems: 'center', justifyContent: 'center' },
}));
