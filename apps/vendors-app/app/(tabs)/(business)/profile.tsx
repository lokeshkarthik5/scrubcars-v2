import { addressWithCity } from '@repo/core/address-line';
import type { ApiVendorProfile } from '@repo/core/api/types';
import { DEFAULT_DOORSTEP_RADIUS_KM } from '@repo/core/doorstep';
import { initials } from '@repo/core/garage-book';
import { useT, useTn } from '@repo/core/i18n';
import { useQuery } from '@tanstack/react-query';
import { Image, StyleSheet, View } from 'react-native';

import { IconClock, IconMapPin, IconPhoto, IconSun, IconTool, IconUser } from '@repo/native-ui/icons';
import { HubCard, LoadError, Skeleton } from '@repo/native-ui/primitives';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';

import { AppShell, garageScreen } from '@/components/app-shell';
import { HubList, HubRow, HubTag } from '@/components/hub/parts';
import { ScreenHeader } from '@/components/nav/screen-header';
import { useAuth, useIsVendorAdmin } from '@/lib/auth';
import { getMyVendor, getWorkingHours } from '@/lib/garage-api';
import { useGarageBookOn } from '@/lib/garage-book';
import { go } from '@/lib/nav';
import { getMyPackages, getMyServices } from '@/lib/services-api';
import { hoursSummary } from '@/lib/settings-logic';
import { useRefreshOnFocus } from '@/lib/use-refresh-on-focus';
import { getMyClosures, getMyPhotos } from '@/lib/vendor-api';

/**
 * Garage profile (1.0.1 P-07, P-10), in the customer app's Profile look: the garage on a
 * hero card (logo or initials in the red ring, its name, where it is, and whether customers
 * can see it), then what customers see of it as one list: Profile, Garage photos, Location,
 * Hours and Time off (each its Settings section, coming back here) and My services. Opened
 * from Home's avatar and the top of Business; Settings has one row for it.
 */
function GarageProfileScreen() {
  const t = useT();
  const tn = useTn();
  const colors = useColors();
  const styles = useStyles();
  const vendorId = useAuth((s) => s.activeVendorId) ?? undefined;
  const isOwner = useIsVendorAdmin();
  const book = useGarageBookOn();

  const vendor = useQuery({ queryKey: ['garage-profile', vendorId], queryFn: () => getMyVendor(), enabled: Boolean(vendorId) });
  const hours = useQuery({ queryKey: ['garage-profile', 'hours', vendorId], queryFn: () => getWorkingHours(), enabled: Boolean(vendorId) && isOwner, retry: false });
  const closures = useQuery({ queryKey: ['garage-profile', 'closures', vendorId], queryFn: () => getMyClosures(), enabled: Boolean(vendorId) && isOwner, retry: false });
  const photos = useQuery({ queryKey: ['photos', 'garage', vendorId], queryFn: () => getMyPhotos(), enabled: Boolean(vendorId), retry: false });
  const services = useQuery({ queryKey: ['garage-profile', 'services', vendorId], queryFn: () => getMyServices(), enabled: Boolean(vendorId) && isOwner, retry: false });
  const packages = useQuery({ queryKey: ['garage-profile', 'packages', vendorId], queryFn: () => getMyPackages(), enabled: Boolean(vendorId) && isOwner, retry: false });
  // Back from a section or another page, what was changed there shows here.
  useRefreshOnFocus(['garage-profile']);
  useRefreshOnFocus(['photos', 'garage', vendorId]);

  const v = vendor.data;
  const servicesLine =
    services.data && packages.data
      ? `${tn(services.data.filter((s) => s.category !== 'package').length, '{count} service', '{count} services')} · ${tn(packages.data.length, '{count} package', '{count} packages')}`
      : undefined;

  return (
    <AppShell gap={16} hasNav={book}>
      <ScreenHeader title={t('Garage profile')} parent={book ? '/book/business' : '/home'} />
      {v ? (
        <Hero vendor={v} />
      ) : vendor.isError ? (
        <LoadError what={t('your garage')} onRetry={() => void vendor.refetch()} />
      ) : (
        <Skeleton height={248} radius={28} />
      )}
      {isOwner ? (
        <HubList>
          <HubRow first icon={IconUser} label={t('Profile')} value={t('Name, phone, address')} onPress={() => go('/settings?section=profile')} />
          <HubRow icon={IconPhoto} label={t('Garage photos')} value={photos.data ? String(photos.data.length) : undefined} onPress={() => go('/photos')} />
          <HubRow icon={IconMapPin} label={t('Location')} value={v ? locationLine(v, t) : undefined} onPress={() => go('/settings?section=location')} />
          <HubRow
            icon={IconClock}
            label={t('Hours')}
            value={hours.data && hours.data.length > 0 ? hoursSummary(hours.data) : undefined}
            onPress={() => go('/settings?section=hours')}
          />
          <HubRow
            icon={IconSun}
            label={t('Time off')}
            value={
              v?.bookingsPausedAt
                ? t('Paused')
                : closures.data
                  ? closures.data.length > 0
                    ? tn(closures.data.length, '{count} holiday', '{count} holidays')
                    : t('None')
                  : undefined
            }
            onPress={() => go('/settings?section=time-off')}
          />
          <HubRow icon={IconTool} label={t('My services')} value={servicesLine} onPress={() => go('/services')} />
        </HubList>
      ) : (
        <T size={13} lh={18} color={colors.dim} style={styles.note}>
          {t('Only the owner can change the garage profile.')}
        </T>
      )}
    </AppShell>
  );
}

function locationLine(v: ApiVendorProfile, t: ReturnType<typeof useT>): string {
  if (v.lat === null) return t('Not set');
  if (!v.doorstepEnabled) return t('Pinned');
  if (v.doorstepWholeCity === true && v.garageCity?.name) return t('All over {city}', { city: v.garageCity.name });
  return t('Pinned · {km} km doorstep', { km: v.doorstepRadiusKm ?? DEFAULT_DOORSTEP_RADIUS_KM });
}

/** The customer Profile's head card, for the garage. */
function Hero({ vendor: v }: { vendor: ApiVendorProfile }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const where = addressWithCity(v.address, v.city);
  const paused = v.bookingsPausedAt != null;
  return (
    <HubCard accessibilityLabel={v.businessName} style={styles.head}>
      <View style={styles.ring}>
        <View style={styles.avatar}>
          <T size={30} weight={300}>
            {initials(v.businessName)}
          </T>
          {v.logoUrl ? <Image source={{ uri: v.logoUrl }} resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors /> : null}
        </View>
      </View>
      <T size={30} weight={300} lh={34} tracking={-0.025} align="center" style={styles.name}>
        {v.businessName}
      </T>
      {where ? (
        <T size={13} lh={18} color={colors.dim} align="center" numberOfLines={2}>
          {where}
        </T>
      ) : null}
      <View style={styles.tags}>
        {paused ? (
          <HubTag tone="amber" dot>
            {t('New bookings are paused')}
          </HubTag>
        ) : (
          <HubTag tone={v.isVerified ? 'green' : 'amber'} dot>
            {v.isVerified ? t('Shown to customers') : t('Not shown to customers yet')}
          </HubTag>
        )}
      </View>
    </HubCard>
  );
}

export default garageScreen(GarageProfileScreen);

const useStyles = createStyles((c) => ({
  head: { alignItems: 'center', paddingTop: 28, paddingBottom: 22, paddingHorizontal: 20 },
  ring: { width: 96, height: 96, borderRadius: 48, borderWidth: 2, borderColor: 'rgba(228,0,43,0.75)', alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 86, height: 86, borderRadius: 43, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: c.disc },
  name: { marginTop: 16 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 14 },
  note: { paddingHorizontal: 4 },
}));
