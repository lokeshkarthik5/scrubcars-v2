import { prefetchGarage } from '@repo/core/api/hooks/use-vendors';
import { bookingTypeParam } from '@repo/core/booking-types';
import { anywhereInCityLine } from '@repo/core/reach';
import { branchesLine } from '@repo/core/branches';
import { distanceLabel, driveTimeLabel } from '@repo/core/drive-time';
import { useT, useTn } from '@repo/core/i18n';
import { hoursLeftShare, openStatus } from '@repo/core/opening-hours';
import { googleRatingSpoken, hasStarScore, mainGoogleRating, NEW_GARAGE_LABEL } from '@repo/core/ratings';
import { DetlioMark, GoogleMapsText, GoogleMark } from '@repo/native-ui/rating-marks';
import type { BookingType, Vendor } from '@repo/core/types';
import { Edge, Glass, HoursRing, Pearl, Raised, usePearlInk } from '@repo/native-ui/finish';
import { IconArrowUpRight, IconHierarchy2, IconHome } from '@repo/native-ui/icons';
import { useReduceMotion, useSeenOnce, type ViewRef } from '@repo/native-ui/motion';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors, useFinish } from '@repo/native-ui/theme';
import { useQueryClient } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { type Href, router } from 'expo-router';
import { Image } from 'expo-image';
import { memo, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  Animated,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';

import { RoadLine } from '@/components/moments/road';
import { buzz } from '@/lib/motion';
import { isApproximate, useLocationStore } from '@/lib/location';
import { useGarageTownTag } from '@/lib/customer-place';

import { GarageCover, GarageMonogram } from './cover';
import { LuxuryCardChip } from './luxury';
import { NextFreeRow } from './next-free-row';
import { SaveGarageButton } from './save-button';
import { OutsideCityChip, TierMark } from './tier';

/** How long a press must be held for the quick look (the web's HOLD_MS). */
const HOLD_MS = 450;
const PHOTO_HEIGHT = 196;

/** The minute it is now, so a card left on screen turns "Closed" at closing time. */
function useMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** How long a finger must rest on a card before its garage page is fetched ahead. */
const PREFETCH_AFTER_MS = 120;

/**
 * The Showroom garage card (§3; apps/users/components/garages/showroom-card.tsx), the
 * list's default card: swipeable photos with the name, tier medal and a NEW tag on a
 * shade; "{area} · Known for …"; open or closed on glass with the opening-hours ring; the
 * heart; one row of how good, how far, how much (rating | km and drive | starting price)
 * that counts up once as the card comes into view, and a pearl ↗; the road on the line
 * between photo and facts, along which a small car drives to the garage; the chips; and
 * the Next free row.
 *
 * The photos swipe sideways (their own strip, beside the card's press, so the press can't
 * take the swipe; D-10), are cached on the phone, and the next one is fetched ahead (D-05,
 * D-11). A press held for 450ms opens the quick look (`onQuickLook`) with a tap of the
 * phone's haptics instead of the garage. The figures are plain: counting them up on every
 * card kept the list busy (D-01). Screen readers read one plain line. The heart, the photo
 * dots and the times are controls of their own beside the card's press, never inside it.
 */
export const ShowroomCard = memo(function ShowroomCard({
  vendor,
  mode,
  chips,
  approxDistance,
  onQuickLook,
  width,
}: {
  vendor: Vendor;
  mode: BookingType;
  chips?: ReactNode;
  approxDistance?: boolean;
  onQuickLook?: (vendor: Vendor) => void;
  /** The card's width when it is not the list's full width (the specialists' sideways row). */
  width?: number;
}) {
  const tn = useTn();
  const t = useT();
  const styles = useStyles();
  const colors = useColors();
  const { fx } = useFinish();
  const ink = usePearlInk();
  const queryClient = useQueryClient();
  // A garage in another town than the customer's city (0070); null in it.
  const townTag = useGarageTownTag(vendor);
  const reduce = useReduceMotion();
  const { width: screen } = useWindowDimensions();
  const ref = useRef<ViewRef>(null);
  const seen = useSeenOnce(ref);
  const location = useLocationStore((s) => s.location);
  const [photo, setPhoto] = useState(0);
  const photosRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const held = useRef(false);
  const prefetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (prefetchTimer.current) clearTimeout(prefetchTimer.current);
  }, []);

  const modeParam = bookingTypeParam(mode);
  const anywhere = anywhereInCityLine(vendor, mode);
  const branchLine = branchesLine(vendor.branchGroup);
  const href = modeParam ? `/garage/${vendor.id}?mode=${modeParam}` : `/garage/${vendor.id}`;
  const photos = vendor.photos;
  const stars = hasStarScore(vendor);
  // Google's rating while it is the main one (21 Nov 2026), as the web card:
  // the G, and "Google Maps" under the figures; the NEW tag stays.
  const google = mainGoogleRating(vendor);
  const km = vendor.distanceKm;
  const approx = approxDistance ?? isApproximate(location);
  const now = useMinute();
  const status = openStatus(vendor.openingHours, now, vendor.closures);
  const hoursLeft = hoursLeftShare(vendor.openingHours, now, vendor.closures);
  const knownFor = vendor.knownFor?.label;
  const what = knownFor ? t('Known for {what}', { what: knownFor.toLowerCase() }) : vendor.serviceTags.slice(0, 2).join(', ');
  const subline = [vendor.area, what].filter(Boolean).join(' · ');

  const rating = vendor.rating.toFixed(1);
  const distance = km === null ? '' : km < 1 ? String(Math.round(km * 1000)) : km.toFixed(1);
  const price = String(vendor.startingPrice);
  // A garage that prices after seeing the car (0073) says so, never a blank (D-14).
  const onInspection = vendor.startingPrice <= 0 && vendor.priceOnInspection === true;

  const cardWidth = width ?? screen - 32;

  // Mid-swipe, so the next photo is already asked for before the finger lifts.
  const onPhotos = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const index = Math.max(0, Math.min(photos.length - 1, Math.round(event.nativeEvent.contentOffset.x / cardWidth)));
    if (index !== photo) setPhoto(index);
  };
  // The one after the next, fetched ahead into the phone's cache.
  useEffect(() => {
    const ahead = photos[photo + 2];
    if (ahead) void Image.prefetch(ahead, 'memory-disk');
  }, [photo, photos]);

  // The card dips while a finger rests on it (photo or facts).
  const dip = useRef(new Animated.Value(1)).current;
  const dipTo = (value: number) => {
    if (reduce) return;
    Animated.spring(dip, { toValue: value, useNativeDriver: true, speed: 40, bounciness: value === 1 ? 6 : 0 }).start();
  };
  const press = {
    // The garage page starts loading once a finger rests on the card. Not the instant
    // it lands: a flick that starts on a card cancels the press within a few frames,
    // and used to send three garage requests per flick into the list's own loading.
    onPressIn: () => {
      held.current = false;
      dipTo(0.98);
      if (prefetchTimer.current) clearTimeout(prefetchTimer.current);
      prefetchTimer.current = setTimeout(() => void prefetchGarage(queryClient, vendor.id), PREFETCH_AFTER_MS);
    },
    onPressOut: () => {
      dipTo(1);
      if (prefetchTimer.current) clearTimeout(prefetchTimer.current);
      prefetchTimer.current = null;
    },
    delayLongPress: HOLD_MS,
    onLongPress: onQuickLook
      ? () => {
          held.current = true;
          buzz();
          onQuickLook(vendor);
        }
      : undefined,
    onPress: () => {
      if (held.current) return;
      // A quick tap ends before the timer: load it now, alongside the push.
      void prefetchGarage(queryClient, vendor.id);
      router.push(href as Href);
    },
  };

  // One plain line for screen readers, in place of the figures that count.
  const spoken = [
    google
      ? googleRatingSpoken(google)
      : stars
        ? t('{rating} stars, {count} reviews.', { rating: vendor.rating.toFixed(1), count: vendor.reviewCount })
        : `${t(NEW_GARAGE_LABEL)}.`,
    km !== null ? `${distanceLabel(km, approx)} · ${driveTimeLabel(km)}.` : null,
    vendor.startingPrice > 0 ? t('From ₹{price}.', { price: vendor.startingPrice }) : onInspection ? `${t('Price on inspection')}.` : null,
  ]
    .filter(Boolean)
    .join(' ');
  const statusWords = status
    ? `${status.isOpen ? t('Open') : status.closedToday ? t('Closed today') : t('Closed')}${status.detail ? ` · ${status.detail}` : ''}`
    : null;

  return (
    <Animated.View style={{ transform: [{ scale: dip }] }}>
    <Edge ref={ref} radius={22} innerStyle={styles.clip}>
      <View style={styles.photo}>
        {photos.length > 0 ? (
          <ScrollView
            ref={photosRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onScroll={onPhotos}
            scrollEventThrottle={64}
            scrollEnabled={photos.length > 1}
          >
            {photos.map((src, i) => (
              <Pressable key={src} accessible={false} {...press} style={[styles.slide, { width: cardWidth }]}>
                {/* Only the photo showing and the next one are drawn; the one after is fetched ahead. */}
                {i <= photo + 1 ? (
                  <Image
                    source={{ uri: src }}
                    recyclingKey={src}
                    cachePolicy="memory-disk"
                    contentFit="cover"
                    transition={120}
                    accessibilityIgnoresInvertColors
                    accessibilityLabel={i === 0 ? vendor.name : undefined}
                    style={[styles.photoImage, { width: cardWidth }]}
                  />
                ) : null}
              </Pressable>
            ))}
          </ScrollView>
        ) : (
          // No photo on file: the garage's own designed cover, never stock imagery.
          <Pressable accessible={false} {...press} style={StyleSheet.absoluteFill}>
            <GarageCover vendor={vendor} showMeta={false} />
          </Pressable>
        )}
        <LinearGradient
          pointerEvents="none"
          colors={[fx.photoShade[0], fx.photoShade[1], fx.photoShade[1], 'rgba(10,10,12,0.55)', fx.photoShade[2]]}
          locations={[0, 0.3, 0.46, 0.7, 1]}
          style={StyleSheet.absoluteFill}
        />

        {status ? (
          <Glass pointerEvents="none" radius={999} base="rgba(18,18,22,0.55)" style={styles.status}>
            <HoursRing share={status.isOpen ? hoursLeft : null} play={seen} />
            <T variant="t4" numberOfLines={1} color="#FFFFFF" style={styles.shrink}>
              {status.isOpen ? t('Open') : status.closedToday ? t('Closed today') : t('Closed')}
              {status.detail ? <T variant="t4" color="rgba(255,255,255,0.75)">{` · ${status.detail}`}</T> : null}
            </T>
          </Glass>
        ) : null}

        <View pointerEvents="none" style={styles.nameBlock}>
          {vendor.logoUrl ? (
            <View style={styles.logo}>
              <Image source={{ uri: vendor.logoUrl }} cachePolicy="memory-disk" contentFit="cover" style={styles.fill} />
            </View>
          ) : (
            <GarageMonogram vendor={vendor} size={42} radius={12} fontSize={14} />
          )}
          <View style={styles.flex}>
            <View style={styles.nameRow}>
              <T variant="t2" numberOfLines={1} color="#FFFFFF" style={styles.shrink}>
                {vendor.name}
              </T>
              {/* The marks keep their size; a long name is cut short instead (D-27). */}
              {vendor.tier ? (
                <View style={styles.keep}>
                  <TierMark tier={vendor.tier} />
                </View>
              ) : null}
              {!stars ? (
                <Pearl radius={6} style={styles.newTag}>
                  {/* Capitals written out, not `uppercase`: iOS sized the box for "New" and cut "NEW" (D-27). */}
                  <T size={9.5} weight={600} lh={12} tracking={0.08} color={ink}>
                    {t('New').toLocaleUpperCase()}
                  </T>
                </Pearl>
              ) : null}
            </View>
            {subline ? (
              <T variant="t4" numberOfLines={1} color="rgba(255,255,255,0.72)">
                {subline}
              </T>
            ) : null}
          </View>
        </View>
      </View>

      <Pressable
        accessibilityRole="link"
        accessibilityLabel={[vendor.name, subline, statusWords, spoken].filter(Boolean).join('. ')}
        accessibilityHint={onQuickLook ? t('Press and hold for a quick look') : undefined}
        {...press}
      >
        <View style={styles.facts}>
          {km !== null ? <RoadLine play={seen} delay={0} style={styles.road} /> : null}
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.factRow}>
            {google ? (
              <Fact first>
                <View style={styles.figureRow}>
                  <GoogleMark size={14} />
                  <T num size={16} weight={600} lh={20}>
                    {google.rating.toFixed(1)}
                  </T>
                </View>
                <T variant="t5" numberOfLines={1} color={fx.quiet}>
                  {tn(google.reviewCount, '{count} review', '{count} reviews')}
                </T>
              </Fact>
            ) : stars ? (
              <Fact first>
                <View style={styles.figureRow}>
                  <DetlioMark size={15} rating={vendor.rating} />
                  <T num size={16} weight={600} lh={20}>
                    {rating}
                  </T>
                </View>
                <T variant="t5" numberOfLines={1} color={fx.quiet}>
                  {tn(vendor.reviewCount, '{count} review', '{count} reviews')}
                </T>
              </Fact>
            ) : null}
            {km !== null ? (
              <Fact first={!stars && !google}>
                <T num size={16} weight={600} lh={20} numberOfLines={1}>
                  {`${approx ? '~' : ''}${distance} ${km < 1 ? 'm' : 'km'}`}
                </T>
                <T variant="t5" numberOfLines={1} color={fx.quiet}>
                  {t('{driveTimeLabel} drive', { driveTimeLabel: driveTimeLabel(km) })}
                </T>
              </Fact>
            ) : null}
            {vendor.startingPrice > 0 ? (
              <Fact first={!stars && !google && km === null}>
                <T num size={16} weight={600} lh={20} numberOfLines={1}>
                  ₹{price}
                </T>
                <T variant="t5" numberOfLines={1} color={fx.quiet}>
                  {t('starting price')}
                </T>
              </Fact>
            ) : onInspection ? (
              <Fact first={!stars && !google && km === null}>
                <T size={15} weight={600} lh={20} numberOfLines={1}>
                  {t('Price on inspection')}
                </T>
                <T variant="t5" numberOfLines={1} color={fx.quiet}>
                  {t('The garage quotes after seeing your car')}
                </T>
              </Fact>
            ) : null}
          </View>
          <Pearl size={42}>
            <IconArrowUpRight size={18} color={ink} />
          </Pearl>
        </View>

        {/* Google's attribution, in the same card as its rating (Google's rule). */}
        {google ? (
          <View style={styles.googleMaps}>
            <GoogleMapsText />
          </View>
        ) : null}

        {chips || anywhere || townTag || vendor.luxury || (mode === 'dropin' && vendor.doorstepEnabled) ? (
          <View style={styles.chips}>
            {/* Luxury car specialists (0083): one quiet grey chip, never instead of the medal. */}
            {vendor.luxury ? <LuxuryCardChip /> : null}
            {mode === 'dropin' && vendor.doorstepEnabled ? (
              <Raised radius={999} style={styles.chip} innerStyle={styles.chipInner}>
                <IconHome size={13} color={fx.quietBright} />
                <T variant="t4" color={fx.soft}>
                  {t('Comes to you too')}
                </T>
              </Raised>
            ) : null}
            {/* "Comes anywhere in Chennai" (0069), as the web card. */}
            {anywhere ? (
              <Raised radius={999} style={styles.chip} innerStyle={styles.chipInner}>
                <IconHome size={13} color={fx.quietBright} />
                <T variant="t4" color={fx.soft}>
                  {anywhere}
                </T>
              </Raised>
            ) : null}
            {chips}
            {/* A garage in another town than the customer's city says so on its card ("Vellore · 125 km"), so
                nobody books it thinking it is round the corner; one in their city says nothing (0070). */}
            {townTag ? <OutsideCityChip text={townTag} /> : null}
          </View>
        ) : null}

        {/* "1 of 3 Shine Auto Spa branches" (0081): two similar cards are branches of one business, not a
            mistake. Live branches only, as the web card. */}
        {branchLine ? (
          <View style={styles.branchLine}>
            <IconHierarchy2 size={13} color={fx.quietBright} />
            <T variant="t5" numberOfLines={1} color={fx.quietBright} style={styles.branchText}>
              {branchLine}
            </T>
          </View>
        ) : null}
      </Pressable>

      {photos.length > 1 ? (
        <View style={styles.dots}>
          {photos.map((src, i) => (
            <Pressable
              key={src}
              accessibilityRole="button"
              accessibilityLabel={t('Photo {number} of {total}', { number: i + 1, total: photos.length })}
              accessibilityState={{ selected: i === photo }}
              hitSlop={10}
              onPress={() => {
                setPhoto(i);
                photosRef.current?.scrollTo({ x: i * cardWidth, animated: !reduce });
              }}
              style={styles.dotTouch}
            >
              <View style={[styles.dot, i === photo && styles.dotOn]} />
            </Pressable>
          ))}
        </View>
      ) : null}

      <View style={styles.save}>
        <SaveGarageButton vendor={vendor} glass />
      </View>

      <NextFreeRow vendor={vendor} mode={mode} visible={seen} known={vendor.nextFree} />
    </Edge>
    </Animated.View>
  );
},
// The list builds its chips element afresh on every render; whether there is one is
// what changes the card (its words follow the vendor and mode, compared here).
(prev, next) =>
  prev.vendor === next.vendor &&
  prev.mode === next.mode &&
  prev.approxDistance === next.approxDistance &&
  prev.onQuickLook === next.onQuickLook &&
  prev.width === next.width &&
  !!prev.chips === !!next.chips
);

/** One of the facts: a figure over its caption, the next divided by a fading line. */
function Fact({ first = false, children }: { first?: boolean; children: ReactNode }) {
  const styles = useStyles();
  const colors = useColors();
  const mid = colors.scheme === 'light' ? colors.stroke : 'rgba(255,255,255,0.14)';
  return (
    <View style={[styles.fact, first && styles.factFirst]}>
      {!first ? (
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(255,255,255,0)', mid, 'rgba(255,255,255,0)']}
          style={styles.factLine}
        />
      ) : null}
      {children}
    </View>
  );
}

const useStyles = createStyles((c) => ({
  clip: { overflow: 'hidden', borderRadius: 21 },
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  fill: { width: '100%', height: '100%' },
  photo: { height: PHOTO_HEIGHT, overflow: 'hidden', backgroundColor: c.surfaceElevated },
  slide: { height: PHOTO_HEIGHT, overflow: 'hidden' },
  photoImage: { height: PHOTO_HEIGHT },
  status: {
    position: 'absolute',
    left: 12,
    top: 12,
    maxWidth: '72%',
    height: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  nameBlock: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  logo: {
    width: 42,
    height: 42,
    overflow: 'hidden',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.75)',
    backgroundColor: c.surface,
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  newTag: { flexShrink: 0, paddingHorizontal: 6, paddingVertical: 3 },
  keep: { flexShrink: 0 },
  facts: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12 },
  road: { position: 'absolute', left: 14, right: 14, top: 0 },
  factRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'stretch' },
  fact: { flex: 1, minWidth: 0, justifyContent: 'center', gap: 3, paddingHorizontal: 10 },
  factFirst: { paddingLeft: 0 },
  factLine: { position: 'absolute', left: 0, top: 3, bottom: 3, width: 1 },
  figureRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  googleMaps: { flexDirection: 'row', paddingHorizontal: 14, paddingBottom: 10, marginTop: -6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 14, paddingBottom: 12, marginTop: -2 },
  chip: { height: 26 },
  chipInner: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10 },
  branchLine: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingBottom: 12, marginTop: -2 },
  branchText: { flexShrink: 1 },
  dots: { position: 'absolute', top: 130, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 2 },
  dotTouch: { height: 24, paddingHorizontal: 2, justifyContent: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.45)' },
  dotOn: { width: 16, backgroundColor: '#FFFFFF' },
  save: { position: 'absolute', right: 12, top: 12 },
}));
