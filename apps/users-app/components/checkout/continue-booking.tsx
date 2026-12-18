import { useGarage } from '@repo/core/api/hooks/use-vendors';
import { formatClock, formatDay } from '@repo/core/format';
import { useT } from '@repo/core/i18n';
import { ScButton } from '@repo/native-ui/button';
import { IconX } from '@repo/native-ui/icons';
import { HubCard } from '@repo/native-ui/primitives';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';
import { Image } from 'expo-image';
import { type Href, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';

import { GarageMonogram } from '@/components/garage/cover';
import { type BookingDraft, clearBookingDraft, draftResumePath, draftSlotStillAhead, readBookingDraft } from '@/lib/booking-draft';

/**
 * ContinueBookingCard (apps/users/components/checkout/continue-booking.tsx): a booking left
 * half way, with the garage's photo, what was picked and when, and one Continue. The garage
 * is read through the same query its page uses, so the names come from the cache once seen.
 */
export function ContinueBookingCard() {
  const [draft, setDraft] = useState<BookingDraft | null>(() => readBookingDraft());
  // Read again on return: the garage page or checkout may just have written or cleared it.
  useFocusEffect(useCallback(() => setDraft(readBookingDraft()), []));
  if (!draft) return null;
  return (
    <DraftCard
      draft={draft}
      onForget={() => {
        clearBookingDraft();
        setDraft(null);
      }}
    />
  );
}

function DraftCard({ draft, onForget }: { draft: BookingDraft; onForget: () => void }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const garage = useGarage(draft.vendorId);
  const vendor = garage.data?.vendor ?? null;
  const catalogue = [...(garage.data?.services ?? []), ...(garage.data?.packages ?? [])];
  const names = draft.serviceIds
    .map((id) => catalogue.find((s) => s.id === id)?.name)
    .filter((name): name is string => Boolean(name));
  const what =
    names.length === 0
      ? null
      : names.length === 1
        ? names[0]
        : t('{first} + {count} more', { first: names[0], count: names.length - 1 });
  const slot = draftSlotStillAhead(draft.slot, Date.now());
  const when = slot ? `${t(formatDay(slot))} ${formatClock(slot)}` : null;
  const detail = [what, when].filter(Boolean).join(' · ');
  const photo = vendor?.photos[0] ?? vendor?.logoUrl ?? null;
  const resume = () => router.push(draftResumePath(draft) as Href);

  return (
    <HubCard style={styles.card} accessibilityLabel={t('Continue your booking')}>
      <Pressable accessibilityRole="link" accessibilityLabel={t('Continue your booking at {name}', { name: draft.vendorName })} onPress={resume} style={styles.link}>
        {photo ? (
          <Image source={{ uri: photo }} cachePolicy="memory-disk" contentFit="cover" style={styles.thumb} />
        ) : vendor ? (
          <GarageMonogram vendor={vendor} size={48} radius={14} fontSize={15} />
        ) : (
          <View style={[styles.thumb, { backgroundColor: colors.surfaceElevated }]} />
        )}
        <View style={styles.grow}>
          <T size={12} lh={16} color={colors.textMuted}>
            {t('You started a booking')}
          </T>
          <T size={15} lh={20} weight={600} numberOfLines={1}>
            {draft.vendorName}
          </T>
          {detail ? (
            <T size={12} lh={16} numberOfLines={1} color={colors.textSecondary}>
              {detail}
            </T>
          ) : null}
        </View>
      </Pressable>
      <ScButton variant="main" size="md" fullWidth={false} height={38} paddingX={16} onPress={resume}>
        {t('Continue')}
      </ScButton>
      <Pressable accessibilityRole="button" accessibilityLabel={t('Forget this booking')} hitSlop={6} onPress={onForget} style={styles.forget}>
        <IconX size={15} color={colors.textMuted} />
      </Pressable>
    </HubCard>
  );
}

const useStyles = createStyles(() => ({
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingLeft: 12, paddingRight: 6 },
  link: { flex: 1, minWidth: 0, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
  thumb: { width: 48, height: 48, borderRadius: 14 },
  grow: { flex: 1, minWidth: 0 },
  forget: { height: 36, width: 32, alignItems: 'center', justifyContent: 'center' },
}));
