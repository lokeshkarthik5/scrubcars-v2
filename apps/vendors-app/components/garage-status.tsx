import { useNow } from '@repo/core/hooks/use-now';
import { go } from '@/lib/nav';
import { openStatus } from '@repo/core/opening-hours';
import { useQuery } from '@tanstack/react-query';
import { View } from 'react-native';

import { useAuth } from '@/lib/auth';
import { getVendorClosures, getVendorWorkingHours, getWorkingHours } from '@/lib/garage-api';
import { usePushDevice } from '@/lib/push-device';
import { createStyles, useColors } from '@repo/native-ui/theme';

import { IconBellOff } from '@repo/native-ui/icons';
import { Tap } from '@repo/native-ui/motion';
import { T } from '@repo/native-ui/text';
import { useT } from '@repo/core/i18n';

/** Whether the garage is open now, from its own hours and holidays; null while unknown. */
function useShopOpen(): boolean | null {
  const vendorId = useAuth((s) => s.vendor?.id);
  const now = useNow(60_000);
  const hours = useQuery({
    queryKey: ['garage-hours', vendorId],
    enabled: Boolean(vendorId),
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const [weekly, closures] = await Promise.all([
        // The owner's own hours; an operator reads the public copy instead.
        getWorkingHours().catch(() => getVendorWorkingHours(vendorId!)),
        getVendorClosures(vendorId!).catch(() => [] as string[]),
      ]);
      return { weekly, closures };
    },
  });
  if (!hours.data) return null;
  return openStatus(hours.data.weekly, new Date(now), hours.data.closures)?.isOpen ?? null;
}

/**
 * GarageStatus: beside the wordmark, which garage, open or not, and "Alerts: Off". As a
 * `pill` (Home's header, 1.0.1), only Open, Closed or Paused (new bookings paused), the name
 * being beside it already.
 */
export function GarageStatus({ pill = false, paused = false }: { pill?: boolean; paused?: boolean } = {}) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const vendor = useAuth((s) => s.vendor);
  const vendorCount = useAuth((s) => s.vendors.length);
  const device = usePushDevice();
  const open = useShopOpen();

  if (!vendor) return null;
  const alertsOff = device.loaded && device.enabled === true && !device.subscribed;

  const alertsLink = alertsOff ? (
    <Tap
      feel="row"
      accessibilityRole="link"
      hitSlop={{ top: 12, bottom: 12 }}
      onPress={() => go('/settings/notifications')}
      style={styles.alerts}
    >
      <IconBellOff size={14} color={colors.warning} />
      <T size={13} weight={500} color={colors.warning}>
        {t('Alerts: Off')}
      </T>
    </Tap>
  ) : null;

  if (pill) {
    const word = paused ? t('Paused') : open === null ? null : open ? t('Open') : t('Closed');
    return (
      <View style={styles.column}>
        {word ? (
          <View style={styles.pill}>
            <View style={[styles.dot, { backgroundColor: paused ? colors.warning : open ? colors.success : colors.textMuted }]} />
            <T size={13} weight={500} lh={18}>
              {word}
            </T>
          </View>
        ) : null}
        {alertsLink}
      </View>
    );
  }

  return (
    <View style={styles.column}>
      <View style={styles.row}>
        {open !== null ? (
          <View style={[styles.dot, { backgroundColor: open ? colors.success : colors.textMuted }]} />
        ) : null}
        <T size={14} weight={500} color={colors.textSecondary} numberOfLines={1} style={styles.name}>
          {vendorCount > 1 ? '' : vendor.businessName}
          {open !== null ? `${vendorCount > 1 ? '' : ' · '}${open ? t('Open') : t('Closed')}` : ''}
        </T>
      </View>
      {alertsLink}
    </View>
  );
}

const useStyles = createStyles((c) => ({
  pill: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.disc,
  },
  column: { alignItems: 'flex-end', gap: 2, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  name: { flexShrink: 1 },
  alerts: { flexDirection: 'row', alignItems: 'center', gap: 4 },
}));
