import { useGiftsConfig, giftsEnabled, useMyCredit } from '@repo/core/api/hooks/use-gifts';
import { invalidateHome } from '@repo/core/api/hooks/use-home';
import { useMyCoupons } from '@repo/core/api/hooks/use-coupons';
import { rewardsEnabled, useRewardsConfig, useRewardsSummary } from '@repo/core/api/hooks/use-rewards';
import { useSlotAlerts } from '@repo/core/api/hooks/use-slot-alerts';
import { getPushConfig } from '@repo/core/api/push';
import { createAddress, createVehicle, deleteAddress, deleteVehicle, setDefaultAddress, setDefaultVehicle } from '@repo/core/api/users';
import { withPincode } from '@repo/core/address-line';
import { firstNameOf, initialOf } from '@repo/core/home-display';
import { CUSTOMER_TAMIL, LANGUAGE_NAMES, LANGUAGE_OPTIONS, msg, useLang, useT, useTn } from '@repo/core/i18n';
import { formatRupees } from '@repo/core/job-records';
import { stampsToGoLine } from '@repo/core/rewards';
import { SUPPORT_PHONE_DISPLAY, SUPPORT_TEL_HREF, SUPPORT_WHATSAPP_HREF } from '@repo/core/support';
import { useUserStore } from '@repo/core/stores/user-store';
import type { VehicleType } from '@repo/core/types';
import { VEHICLE_TIERS } from '@repo/core/vehicles';
import { ScButton, Label } from '@repo/native-ui/button';
import { Chip } from '@repo/native-ui/chip';
import { IconBell, IconCamera, IconFileText, IconGift, IconHelpCircle, IconLanguage, IconLogout, IconPencil, IconPlus, IconStar, IconTrash } from '@repo/native-ui/icons';
import { ScInput } from '@repo/native-ui/inputs';
import { LanguageSheet } from '@repo/native-ui/language-sheet';
import { HubCard, ScSegmented } from '@repo/native-ui/primitives';
import { Figures, T } from '@repo/native-ui/text';
import { createStyles, useColors, useTheme } from '@repo/native-ui/theme';
import { toast } from '@repo/native-ui/toast';
import type { Appearance } from '@repo/native-ui/tokens';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { type Href, router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { type ComponentRef, useEffect, useRef, useState, type ReactNode } from 'react';
import { Image } from 'expo-image';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppLockCard } from '@/components/profile/app-lock-card';
import { LevelBadge } from '@/components/rewards/level-badge';
import { ContactButtons } from '@/components/booking/help-sheet';
import { MyComplaints } from '@/components/complaints/my-complaints';
import { LocationPicker, type PickedLocation } from '@/components/location-picker';
import { DeleteAccountSheet } from '@/components/profile/delete-account-sheet';
import { EditAddressSheet, EditProfileSheet, EditVehicleSheet } from '@/components/profile/edit-sheets';
import { CustomerShell } from '@/components/screen';
import { useAuth } from '@/lib/auth';
import { couponsForCheckout } from '@/lib/checkout-maths';
import { errorText } from '@/lib/error-text';
import { uploadAvatarPhoto } from '@/lib/photo-upload';
import { NO_PIN_TEXT, type PinText, refillFromPin } from '@/lib/pin-autofill';
import { RecommendSheet, useCustomerZone } from '@/components/reach/free-wash';
import { AddressMapBand, BringGarageHubCard, CarCards, HubList, HubPill, HubRow, HubSectionHead, ProfileHeadCard, ProfileStats, ProfileTiles } from '@/components/profile/profile-hub';
import { useSavedGarages } from '@repo/core/api/hooks/use-favourites';
import { bookingFigures } from '@repo/core/profile-figures';
import { useBookingsStore } from '@repo/core/stores/bookings-store';

const OPTIONS: { value: Appearance; label: string }[] = [
  { value: 'system', label: msg('System') },
  { value: 'light', label: msg('Light') },
  { value: 'dark', label: msg('Dark') },
];

const LEGAL_LINKS = [
  { label: msg('Terms of Use'), path: '/terms' },
  { label: msg('Privacy Policy'), path: '/privacy' },
  { label: msg('Cancellation & Refunds'), path: '/refund-policy' },
  { label: msg('Service delivery'), path: '/service-delivery' },
  { label: msg('Contact & grievances'), path: '/contact' },
];

const emptyVehicleForm = { make: '', model: '', licensePlate: '', vehicleType: 'sedan' as VehicleType };
// Starts as Home, picked from chips, so Save works once the address is in (D-07): an empty
// label used to keep Save grey with nothing on screen saying why.
const emptyAddressForm = { label: 'Home', address: '', city: '', pincode: '', pin: null as PickedLocation | null };
const ADDRESS_LABELS = [msg('Home'), msg('Work')] as const;

/** Approved addition: how the app looks on this phone. */
function AppearanceCard() {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const { appearance, setAppearance } = useTheme();
  return (
    <HubCard radius={22} style={styles.appearance}>
      <T size={15} weight={500}>
        {t('Appearance')}
      </T>
      <T size={13} lh={18} color={colors.textSecondary} style={styles.appearanceNote}>
        {t("How the app looks on this phone. System follows your phone's setting.")}
      </T>
      <ScSegmented options={OPTIONS.map((option) => ({ ...option, label: t(option.label) }))} value={appearance} onChange={setAppearance} />
    </HubCard>
  );
}

/**
 * The web's Language row (apps/users/components/profile/language-row.tsx): English or
 * தமிழ் (Tamil), on this phone, signed in or not; the choice on the right in its own
 * language. It applies at once, everywhere. Hidden while customer Tamil is off (CUSTOMER_TAMIL).
 */
function LanguageRow({ first }: { first?: boolean }) {
  if (!CUSTOMER_TAMIL) return null;
  return <LanguageRowShown first={first} />;
}

/** In Profile's Settings & help card (22 Nov 2026), with its icon. */
function LanguageRowShown({ first }: { first?: boolean }) {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const setLang = useLang((s) => s.setLang);
  const [open, setOpen] = useState(false);
  return (
    <>
      <HubRow first={first} icon={IconLanguage} label={t('Language')} value={LANGUAGE_NAMES[lang]} onPress={() => setOpen(true)} />
      <LanguageSheet open={open} onClose={() => setOpen(false)} options={LANGUAGE_OPTIONS} value={lang} onChange={setLang} />
    </>
  );
}

/** apps/users/app/profile/page.tsx. */
export default function ProfileScreen() {
  const tn = useTn();
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const params = useLocalSearchParams<{ section?: string }>();
  const queryClient = useQueryClient();
  const user = useAuth((s) => s.user);
  const signOut = useAuth((s) => s.signOut);
  const profile = useUserStore((s) => s.profile);
  const vehicles = useUserStore((s) => s.vehicles);
  const addresses = useUserStore((s) => s.addresses);
  const removeAvatar = useUserStore((s) => s.removeAvatar);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [showVehicleForm, setShowVehicleForm] = useState(false);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [vehicleForm, setVehicleForm] = useState(emptyVehicleForm);
  const [addressForm, setAddressForm] = useState(emptyAddressForm);
  const addressPinText = useRef<PinText>(NO_PIN_TEXT);
  const [saving, setSaving] = useState<'vehicle' | 'address' | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [promoting, setPromoting] = useState<string | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [bringOpen, setBringOpen] = useState(false);
  const customerZone = useCustomerZone();
  const [editingVehicle, setEditingVehicle] = useState<string | null>(null);
  const [editingAddress, setEditingAddress] = useState<string | null>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const sections = useRef<Record<string, number>>({});

  // Only once the API has them set up, as the web's.
  const notifications = useQuery({ queryKey: ['push', 'customer', 'config'], queryFn: () => getPushConfig('customer'), enabled: !!user, retry: false, staleTime: 5 * 60_000 }).data?.enabled;
  const giftsConfig = useGiftsConfig();
  const giftsOn = giftsEnabled(giftsConfig.data);
  const credit = useMyCredit(giftsOn && !!user);
  const rewardsConfig = useRewardsConfig();
  const rewardsOn = rewardsEnabled(rewardsConfig.data) && !!user;
  const rewardsSummary = useRewardsSummary(rewardsOn);
  const slotAlertCount = useSlotAlerts({ enabled: !!user }).data?.items.length ?? 0;
  const readyCoupons = couponsForCheckout(useMyCoupons(!!user).data).length;
  // The top card's figures and the bookings tile (22 Nov 2026), as the website's: null
  // until the bookings arrive, so never a "0" that is not true.
  const customerBookings = useBookingsStore((s) => s.customerBookings);
  const [bookingsRead, setBookingsRead] = useState(false);
  useEffect(() => {
    if (!user) return;
    void useBookingsStore
      .getState()
      .fetchCustomerBookings()
      .then(() => setBookingsRead(true))
      .catch(() => undefined);
  }, [user]);
  const figures = bookingsRead ? bookingFigures(customerBookings) : null;
  const savedGarages = useSavedGarages({ enabled: !!user });

  useEffect(() => {
    if (!user) return;
    const store = useUserStore.getState();
    void store.fetchProfile().catch(() => undefined);
    void store.fetchVehicles().catch(() => undefined);
    void store.fetchAddresses().catch(() => undefined);
  }, [user]);

  // /profile#vehicles and #my-complaints on the web.
  useEffect(() => {
    if (!params.section) return;
    const timer = setTimeout(() => {
      const y = sections.current[params.section!];
      if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
    }, 400);
    return () => clearTimeout(timer);
  }, [params.section]);

  const title = (
    <T accessibilityRole="header" variant="title">
      {t('Profile')}
    </T>
  );

  if (!user) {
    return (
      <CustomerShell>
        {title}
        <View style={styles.guest}>
          <T size={15} weight={600} align="center">
            {t('Login to view your profile')}
          </T>
          <T size={13} align="center" color={colors.textSecondary}>
            {t('Sign in to manage your vehicles and addresses')}
          </T>
          <ScButton variant="main" fullWidth={false} paddingX={32} onPress={() => router.push('/login?next=%2Fprofile' as Href)} style={styles.login}>
            {t('Login')}
          </ScButton>
        </View>
        {CUSTOMER_TAMIL ? (
          <HubList>
            <LanguageRow first />
          </HubList>
        ) : null}
        <AppearanceCard />
      </CustomerShell>
    );
  }

  const shown = profile ?? user;
  const areaLine = profile?.area ? withPincode(profile.area, profile.pincode, ' – ') : null;
  const phone = user.phone.length === 10 ? `+91 ${user.phone.slice(0, 5)} ${user.phone.slice(5)}` : `+91 ${user.phone}`;

  const pickAvatar = async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, exif: false });
    const uri = picked.canceled ? null : picked.assets?.[0]?.uri;
    if (!uri) return;
    setAvatarBusy(true);
    try {
      const updated = await uploadAvatarPhoto(uri);
      useUserStore.setState((s) => ({ profile: s.profile ? { ...s.profile, avatarUrl: updated.avatarUrl } : updated }));
      void invalidateHome(queryClient);
      toast.success(t('Photo updated'));
    } catch (err) {
      toast.error(errorText(err, t('Upload failed')));
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleAvatarRemove = async () => {
    setAvatarBusy(true);
    try {
      await removeAvatar();
      void invalidateHome(queryClient);
      toast.success(t('Photo removed'));
    } catch (err) {
      toast.error(errorText(err, t('Failed to remove photo')));
    } finally {
      setAvatarBusy(false);
    }
  };

  const submitVehicle = async () => {
    if (!vehicleForm.make || !vehicleForm.model) return;
    setSaving('vehicle');
    try {
      const created = await createVehicle({
        make: vehicleForm.make,
        model: vehicleForm.model,
        licensePlate: vehicleForm.licensePlate || undefined,
        vehicleType: vehicleForm.vehicleType,
        isDefault: vehicles.length === 0,
      });
      useUserStore.setState((s) => ({ vehicles: [...s.vehicles, created] }));
      void invalidateHome(queryClient);
      setVehicleForm(emptyVehicleForm);
      setShowVehicleForm(false);
      toast.success(t('Vehicle added'));
    } catch (err) {
      toast.error(errorText(err, t('Failed to add vehicle')));
    } finally {
      setSaving(null);
    }
  };

  const submitAddress = async () => {
    if (!addressForm.label || !addressForm.address || !addressForm.city || !addressForm.pincode) return;
    if (!/^\d{6}$/.test(addressForm.pincode)) {
      toast.error(t('Enter a valid 6-digit pincode'));
      return;
    }
    setSaving('address');
    try {
      const created = await createAddress({
        label: addressForm.label,
        // The pincode once: a picked pin may have put it in the street already (B7).
        address: withPincode(addressForm.address, addressForm.pincode),
        city: addressForm.city,
        lat: addressForm.pin?.lat,
        lng: addressForm.pin?.lng,
        geoSource: addressForm.pin?.source,
        isDefault: addresses.length === 0,
      });
      useUserStore.setState((s) => ({ addresses: [...s.addresses, created] }));
      setAddressForm(emptyAddressForm);
      addressPinText.current = NO_PIN_TEXT;
      setShowAddressForm(false);
      toast.success(t('Address added'));
    } catch (err) {
      toast.error(errorText(err, t('Failed to add address')));
    } finally {
      setSaving(null);
    }
  };

  const makeVehicleDefault = async (id: string) => {
    setPromoting(id);
    try {
      await setDefaultVehicle(id);
      useUserStore.setState((s) => ({ vehicles: s.vehicles.map((v) => ({ ...v, isDefault: v.id === id })) }));
      void invalidateHome(queryClient);
      toast.success(t('Default vehicle updated'));
    } catch (err) {
      toast.error(errorText(err, t('Failed to set default vehicle')));
    } finally {
      setPromoting(null);
    }
  };

  const makeAddressDefault = async (id: string) => {
    setPromoting(id);
    try {
      await setDefaultAddress(id);
      useUserStore.setState((s) => ({ addresses: s.addresses.map((a) => ({ ...a, isDefault: a.id === id })) }));
      toast.success(t('Default address updated'));
    } catch (err) {
      toast.error(errorText(err, t('Failed to set default address')));
    } finally {
      setPromoting(null);
    }
  };

  const removeVehicle = async (id: string) => {
    setDeleting(id);
    try {
      await deleteVehicle(id);
      useUserStore.setState((s) => ({ vehicles: s.vehicles.filter((v) => v.id !== id) }));
      // The server may have made another car the default.
      void useUserStore.getState().fetchVehicles().catch(() => undefined);
      void invalidateHome(queryClient);
      toast.success(t('Vehicle removed'));
    } catch (err) {
      toast.error(errorText(err, t('Failed to remove vehicle')));
    } finally {
      setDeleting(null);
    }
  };

  const removeAddress = async (id: string) => {
    setDeleting(id);
    try {
      await deleteAddress(id);
      useUserStore.setState((s) => ({ addresses: s.addresses.filter((a) => a.id !== id) }));
      void useUserStore.getState().fetchAddresses().catch(() => undefined);
      toast.success(t('Address removed'));
    } catch (err) {
      toast.error(errorText(err, t('Failed to remove address')));
    } finally {
      setDeleting(null);
    }
  };

  const finishDeletion = async () => {
    setDeletingAccount(false);
    await useAuth.getState().forgetDeleted();
    router.replace('/garages' as Href);
  };

  const defaultBadge = (
    <View style={styles.defaultBadge}>
      <T size={12} lh={16} color="#4ADE80">
        {t('Default')}
      </T>
    </View>
  );
  return (
    <CustomerShell gap={12} scrollRef={scrollRef}>
      {title}
      {/* You (22 Nov 2026, the Home look): the photo with its thin red ring, the name large,
          then three quiet figures. The website's Profile. */}
      <ProfileHeadCard style={styles.head}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Edit name and email')} onPress={() => setEditingProfile(true)} style={styles.editDisc}>
          <IconPencil size={16} color={colors.textPrimary} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Change profile photo')} disabled={avatarBusy} onPress={() => void pickAvatar()} style={styles.avatar}>
          <View style={styles.avatarRing}>
            <LinearGradient colors={[colors.avatarFrom, colors.avatarTo]} style={styles.avatarFill}>
              {/* The initial at once, the cached photo over it as it lands (D-17). */}
              <T size={32} weight={300}>
                {initialOf(firstNameOf(shown.name))}
              </T>
              {profile?.avatarUrl ? (
                <Image
                  source={{ uri: profile.avatarUrl }}
                  cachePolicy="memory-disk"
                  contentFit="cover"
                  transition={120}
                  style={[StyleSheet.absoluteFill, styles.avatarImage]}
                />
              ) : null}
            </LinearGradient>
          </View>
          <View style={styles.cameraDot}>
            <IconCamera size={14} color="#111111" />
          </View>
        </Pressable>
        <T size={30} weight={300} lh={34} tracking={-0.025} numberOfLines={1} align="center" style={styles.name}>
          {shown.name}
        </T>
        <T num size={13} lh={18} color={colors.dim} align="center" numberOfLines={1}>
          {areaLine ? `${phone} · ${areaLine}` : phone}
        </T>
        {profile?.avatarUrl ? (
          <Pressable accessibilityRole="button" disabled={avatarBusy} onPress={() => void handleAvatarRemove()} hitSlop={10} style={styles.removePhoto}>
            <T size={12} lh={16} color={colors.textSecondary} style={styles.underline}>
              {t('Remove photo')}
            </T>
          </Pressable>
        ) : null}
        {figures ? (
          <ProfileStats
            items={[
              { value: figures.count, label: tn(figures.count, 'Booking', 'Bookings') },
              { value: figures.garagesTried, label: t('Garages') },
              { value: vehicles.length, label: tn(vehicles.length, 'Car', 'Cars') },
            ]}
          />
        ) : null}
      </ProfileHeadCard>

      <View onLayout={(e) => (sections.current.vehicles = e.nativeEvent.layout.y)} style={styles.section}>
        {vehicles.length === 0 && !showVehicleForm ? (
          <HubCard style={styles.emptyCard}>
            <T size={13} lh={18} color={colors.dim}>
              {t('Your car')}
            </T>
            <T size={15} lh={20} color={colors.textSecondary}>
              {t('No vehicles added yet.')}
            </T>
          </HubCard>
        ) : (
          <CarCards
            vehicles={vehicles}
            promoting={promoting}
            deleting={deleting}
            onEdit={setEditingVehicle}
            onRemove={(id) => void removeVehicle(id)}
            onMakeDefault={(id) => void makeVehicleDefault(id)}
          />
        )}
        {showVehicleForm ? (
          <HubCard style={styles.form}>
            <View style={styles.pair}>
              <View style={styles.flex}>
                <ScInput label={t('Make')} placeholder={t('e.g. Maruti')} autoCorrect={false} value={vehicleForm.make} onChangeText={(make) => setVehicleForm((f) => ({ ...f, make }))} />
              </View>
              <View style={styles.flex}>
                <ScInput label={t('Model')} placeholder={t('e.g. Swift')} autoCorrect={false} value={vehicleForm.model} onChangeText={(model) => setVehicleForm((f) => ({ ...f, model }))} />
              </View>
            </View>
            <ScInput
              label={t('License plate (optional)')}
              placeholder={t('e.g. TN 01 AB 1234')}
              autoCapitalize="characters"
              autoCorrect={false}
              value={vehicleForm.licensePlate}
              onChangeText={(text) => setVehicleForm((f) => ({ ...f, licensePlate: text.toUpperCase() }))}
            />
            <View style={styles.typeBlock}>
              <T size={11} weight={500} lh={15} color={colors.textSecondary}>
                {t('Type')}
              </T>
              <View style={styles.chips}>
                {VEHICLE_TIERS.map((tier) => (
                  <Chip key={tier.value} label={t(tier.label)} selected={vehicleForm.vehicleType === tier.value} onPress={() => setVehicleForm((f) => ({ ...f, vehicleType: tier.value as VehicleType }))} />
                ))}
              </View>
            </View>
            <View style={styles.pair}>
              <View style={styles.flex}>
                <ScButton variant="main" disabled={!vehicleForm.make || !vehicleForm.model || saving === 'vehicle'} onPress={() => void submitVehicle()}>
                  {saving === 'vehicle' ? t('Saving...') : t('Save vehicle')}
                </ScButton>
              </View>
              <View style={styles.flex}>
                <ScButton variant="outline" onPress={() => setShowVehicleForm(false)}>
                  {t('Cancel')}
                </ScButton>
              </View>
            </View>
          </HubCard>
        ) : (
          <View style={styles.pair}>
            <HubPill onPress={() => setShowVehicleForm(true)} accessibilityLabel={t('Add vehicle')}>
              <IconPlus size={15} color={colors.textPrimary} />
              <T size={13} lh={18}>
                {t('Add a car')}
              </T>
            </HubPill>
          </View>
        )}
      </View>

      <ProfileTiles
        bookings={{ count: figures?.count ?? null, next: figures?.next ?? null }}
        saved={{
          count: savedGarages.data?.vendors.length ?? null,
          photos: (savedGarages.data?.vendors ?? []).map((v) => v.photos?.[0]).filter((uri): uri is string => !!uri),
        }}
        credit={giftsOn ? { label: credit.data ? formatRupees(Number(credit.data.balance)) : null } : null}
        coupons={readyCoupons}
      />

      {/* Bring your garage (21 Nov 2026): the one red card on Profile; the same Recommend sheet. */}
      <BringGarageHubCard onPress={() => setBringOpen(true)} />
      <RecommendSheet open={bringOpen} onClose={() => setBringOpen(false)} zoneSlug={customerZone?.slug ?? null} />

      {giftsOn || slotAlertCount > 0 || rewardsOn ? (
        <HubList>
          {giftsOn ? <HubRow first icon={IconGift} label={t('Gift a wash')} onPress={() => router.push('/profile/gifts' as Href)} accessibilityRole="link" /> : null}
          {slotAlertCount > 0 ? (
            <HubRow first={!giftsOn} icon={IconBell} label={t('Slot alerts')} value={String(slotAlertCount)} onPress={() => router.push('/profile/slot-alerts' as Href)} accessibilityRole="link" />
          ) : null}
          {rewardsOn ? (
            <HubRow
              first={!giftsOn && slotAlertCount === 0}
              icon={IconStar}
              label="Detlio Rewards"
              sub={
                rewardsSummary.data ? (
                  <Figures
                    size={12}
                    color={colors.dim}
                    text={`${stampsToGoLine(rewardsSummary.data.card.toGo)}${rewardsSummary.data.extras && rewardsSummary.data.extras.badgesEarned > 0 ? ` · ${tn(rewardsSummary.data.extras.badgesEarned, '{count} badge', '{count} badges')}` : ''}`}
                  />
                ) : undefined
              }
              value={rewardsSummary.data ? <LevelBadge level={rewardsSummary.data.level.level} label={rewardsSummary.data.level.label} /> : null}
              onPress={() => router.push('/profile/rewards' as Href)}
              accessibilityRole="link"
            />
          ) : null}
        </HubList>
      ) : null}

      <View style={styles.section}>
        <HubSectionHead title={t('Addresses')} />
        {addresses.length === 0 && !showAddressForm ? (
          <HubCard style={styles.emptyCard}>
            <T size={15} lh={20} color={colors.textSecondary}>
              {t('No addresses added yet.')}
            </T>
          </HubCard>
        ) : addresses.length > 0 ? (
          <HubCard style={styles.addressCard}>
            <AddressMapBand />
            {addresses.map((a, index) => (
              <View key={a.id} style={[styles.addressRow, index > 0 && styles.addressLine]}>
                <View style={styles.flex}>
                  <T size={15} lh={20} numberOfLines={1}>
                    {a.label}
                  </T>
                  {/* "street, city" once, the pincode only if the line lacks it; two lines before it cuts off (B7). */}
                  <T size={12} lh={16} color={colors.dim} numberOfLines={2}>
                    {withPincode(a.address, a.pincode, ' · ')}
                  </T>
                </View>
                {a.isDefault ? (
                  defaultBadge
                ) : (
                  <Pressable accessibilityRole="button" accessibilityLabel={t('Make {label} the default address', { label: a.label })} disabled={promoting === a.id} onPress={() => void makeAddressDefault(a.id)} style={styles.setDefault}>
                    <T size={12} lh={16} color={colors.dim}>
                      {promoting === a.id ? t('Setting...') : t('Set default')}
                    </T>
                  </Pressable>
                )}
                <Pressable accessibilityRole="button" accessibilityLabel={t('Edit {label} address', { label: a.label })} onPress={() => setEditingAddress(a.id)} style={styles.icon}>
                  <IconPencil size={16} color={colors.textMuted} />
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={t('Remove {label} address', { label: a.label })} disabled={deleting === a.id} onPress={() => void removeAddress(a.id)} style={styles.icon}>
                  <IconTrash size={16} color={colors.textMuted} />
                </Pressable>
              </View>
            ))}
          </HubCard>
        ) : null}
        {showAddressForm ? (
          <HubCard style={styles.form}>
            <View style={styles.typeBlock}>
              <T size={11} weight={500} lh={15} color={colors.textSecondary}>
                {t('Label')}
              </T>
              <View style={styles.labelChips}>
                {ADDRESS_LABELS.map((label) => (
                  <Chip key={label} label={t(label)} selected={addressForm.label === label} onPress={() => setAddressForm((f) => ({ ...f, label }))} />
                ))}
                <Chip
                  label={t('Other')}
                  selected={!(ADDRESS_LABELS as readonly string[]).includes(addressForm.label)}
                  onPress={() => setAddressForm((f) => ((ADDRESS_LABELS as readonly string[]).includes(f.label) ? { ...f, label: '' } : f))}
                />
              </View>
              {!(ADDRESS_LABELS as readonly string[]).includes(addressForm.label) ? (
                <ScInput placeholder={t('Name this address, e.g. Mum’s place')} value={addressForm.label} onChangeText={(label) => setAddressForm((f) => ({ ...f, label }))} />
              ) : null}
            </View>
            <View style={styles.typeBlock}>
              <T size={11} weight={500} lh={15} color={colors.textSecondary}>
                {t('Pin the exact spot (optional)')}
              </T>
              <T size={11} lh={15} color={colors.textMuted}>
                {t("Needed only for doorstep and pickup & drop — we'll ask before your first one if you skip it.")}
              </T>
              <LocationPicker
                showSearch
                value={addressForm.pin ? { lat: addressForm.pin.lat, lng: addressForm.pin.lng } : null}
                onChange={(picked) => {
                  const previous = addressPinText.current;
                  addressPinText.current = { address: picked.address, city: picked.city };
                  setAddressForm((form) => refillFromPin({ ...form, pin: picked, pincode: picked.pincode || form.pincode }, picked, previous));
                }}
              />
            </View>
            <ScInput label={t('Address')} placeholder={t('Street, area')} value={addressForm.address} onChangeText={(address) => setAddressForm((f) => ({ ...f, address }))} />
            <View style={styles.pair}>
              <View style={styles.flex}>
                <ScInput label={t('City')} placeholder={t('e.g. Chennai')} value={addressForm.city} onChangeText={(city) => setAddressForm((f) => ({ ...f, city }))} />
              </View>
              <View style={styles.flex}>
                <ScInput
                  label={t('Pincode')}
                  keyboardType="number-pad"
                  maxLength={6}
                  placeholder="600001"
                  value={addressForm.pincode}
                  onChangeText={(text) => setAddressForm((f) => ({ ...f, pincode: text.replace(/\D/g, '').slice(0, 6) }))}
                />
              </View>
            </View>
            <View style={styles.pair}>
              <View style={styles.flex}>
                <ScButton
                  variant="main"
                  disabled={!addressForm.label || !addressForm.address || !addressForm.city || !addressForm.pincode || saving === 'address'}
                  onPress={() => void submitAddress()}
                >
                  {saving === 'address' ? t('Saving...') : t('Save address')}
                </ScButton>
              </View>
              <View style={styles.flex}>
                <ScButton variant="outline" onPress={() => setShowAddressForm(false)}>
                  {t('Cancel')}
                </ScButton>
              </View>
            </View>
          </HubCard>
        ) : (
          <View style={styles.pair}>
            <HubPill onPress={() => setShowAddressForm(true)} accessibilityLabel={t('Add address')}>
              <IconPlus size={15} color={colors.textPrimary} />
              <T size={13} lh={18}>
                {t('Add address')}
              </T>
            </HubPill>
          </View>
        )}
      </View>

      <View style={styles.section}>
        <HubSectionHead title={t('Settings & help')} />
        <HubList>
          {notifications ? <HubRow first icon={IconBell} label={t('Notifications')} onPress={() => router.push('/profile/notifications' as Href)} accessibilityRole="link" /> : null}
          <LanguageRow first={!notifications} />
          <HubRow first={!notifications && !CUSTOMER_TAMIL} icon={IconHelpCircle} label={t('Help centre')} onPress={() => router.push('/help' as Href)} accessibilityRole="link" />
        </HubList>
        <AppearanceCard />
        <AppLockCard />
        <HubCard radius={22} style={styles.support}>
          <View>
            <T size={13} weight={500} lh={18}>
              {t('Need help?')}
            </T>
            <T size={12} lh={16} color={colors.textSecondary}>
              {t('Reach our team at {phone}', { phone: SUPPORT_PHONE_DISPLAY })}
            </T>
          </View>
          <ContactButtons who={t('Detlio support')} callHref={SUPPORT_TEL_HREF} whatsApp={SUPPORT_WHATSAPP_HREF} />
        </HubCard>
      </View>

      <View onLayout={(e) => (sections.current.complaints = e.nativeEvent.layout.y)}>
        <MyComplaints />
      </View>

      <View style={styles.section}>
        <HubSectionHead title={t('Legal')} />
        <HubList>
          {LEGAL_LINKS.map((link, index) => (
            <HubRow
              key={link.path}
              first={index === 0}
              icon={IconFileText}
              label={t(link.label)}
              onPress={() => void WebBrowser.openBrowserAsync(`https://detlio.com${link.path}`)}
              accessibilityRole="link"
            />
          ))}
        </HubList>
      </View>

      <Pressable accessibilityRole="button" onPress={() => void signOut().then(() => router.push('/login' as Href))} style={styles.logout}>
        <IconLogout size={18} color={colors.textPrimary} />
        <T size={15} lh={20}>
          {t('Log out')}
        </T>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => setDeletingAccount(true)} style={styles.delete}>
        <T size={13} lh={18} color={colors.textMuted} align="center" style={styles.underline}>
          {t('Delete account')}
        </T>
      </Pressable>

      {editingProfile ? <EditProfileSheet user={shown as never} open onClose={() => setEditingProfile(false)} /> : null}
      {vehicles
        .filter((v) => v.id === editingVehicle)
        .map((v) => (
          <EditVehicleSheet key={v.id} vehicle={v} open onClose={() => setEditingVehicle(null)} onSaved={() => void invalidateHome(queryClient)} />
        ))}
      {addresses
        .filter((a) => a.id === editingAddress)
        .map((a) => (
          <EditAddressSheet key={a.id} address={a} open onClose={() => setEditingAddress(null)} />
        ))}
      <DeleteAccountSheet open={deletingAccount} onClose={() => setDeletingAccount(false)} onDeleted={() => void finishDeletion()} />
    </CustomerShell>
  );
}

const useStyles = createStyles((c) => ({
  guest: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  login: { marginTop: 8 },
  appearance: { padding: 16 },
  appearanceNote: { marginTop: 4, marginBottom: 12 },
  flex: { flex: 1, minWidth: 0 },
  head: { alignItems: 'center', paddingTop: 28, paddingBottom: 22, paddingHorizontal: 20 },
  editDisc: { position: 'absolute', top: 12, right: 12, height: 44, width: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  avatar: { height: 88, width: 88 },
  avatarRing: { height: 88, width: 88, borderRadius: 44, padding: 4, borderWidth: 1.5, borderColor: 'rgba(228,0,43,0.75)', shadowColor: '#E4002B', shadowOpacity: 0.3, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, ...(c.scheme === 'light' ? { backgroundColor: '#FFE3E7', borderColor: '#F08A9C', shadowOpacity: 0.18 } : null) },
  avatarFill: { flex: 1, borderRadius: 40, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { height: '100%', width: '100%' },
  cameraDot: { position: 'absolute', right: -2, bottom: -2, height: 28, width: 28, borderRadius: 14, borderWidth: 2, borderColor: c.cardBottom, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  name: { marginTop: 16, marginBottom: 4, alignSelf: 'stretch' },
  removePhoto: { marginTop: 8 },
  underline: { textDecorationLine: 'underline' },
  icon: { height: 44, width: 36, alignItems: 'center', justifyContent: 'center' },
  section: { gap: 12 },
  emptyCard: { padding: 20, gap: 4 },
  form: { gap: 12, padding: 20 },
  pair: { flexDirection: 'row', gap: 8 },
  typeBlock: { gap: 8 },
  labelChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  addressCard: { padding: 20 },
  addressRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 8 },
  addressLine: { borderTopWidth: 1, borderTopColor: c.line },
  defaultBadge: { borderRadius: 999, borderWidth: 1, borderColor: 'rgba(74,222,128,0.3)', paddingHorizontal: 8, paddingVertical: 2 },
  setDefault: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  support: { gap: 12, padding: 16 },
  logout: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 999, borderWidth: 1, borderColor: c.line, backgroundColor: c.disc, marginTop: 4 },
  delete: { minHeight: 44, justifyContent: 'center' },
}));
