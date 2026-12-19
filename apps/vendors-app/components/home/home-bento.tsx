import { useBookOwed, useBookReminders, useBookStats } from '@repo/core/api/hooks/use-garage-book';
import type { BookJob } from '@repo/core/api/garage-book';
import { formatClock } from '@repo/core/format';
import { rupees } from '@repo/core/garage-book';
import { useT, useTn } from '@repo/core/i18n';
import { NEW_GARAGE_LABEL } from '@repo/core/ratings';
import { formatRating, reviewCountLabel } from '@repo/core/vendor-stats';
import { View } from 'react-native';

import { IconBell, IconCalendar, IconChartBar, IconStar, IconWallet } from '@repo/native-ui/icons';
import { Stars } from '@repo/native-ui/primitives';
import { T } from '@repo/native-ui/text';
import { createStyles } from '@repo/native-ui/theme';

import { BigFigure, HubTile, TileRow } from '@/components/hub/parts';
import { go } from '@/lib/nav';

/** The rating as Home has read it: null while it is on its way. */
export interface HomeRating {
  count: number;
  average: number;
  newGarage: boolean;
  failed: boolean;
  loaded: boolean;
}

const isDone = (job: BookJob) => (job.source === 'own' ? job.status === 'done' : job.status === 'completed');
const isOff = (job: BookJob) => (job.source === 'own' ? job.status === 'cancelled' : job.status === 'cancelled');

/**
 * Home's bento (1.0.1 option A), two by two in the customer app's tile: Jobs today, Money
 * owed, Rating and This month for the owner; an operator, whose screens show no money, gets
 * Reminders in place of the two money tiles. Only figures the app really has: a tile with
 * nothing to say shows a dash, never a made-up 0.
 */
export function HomeBento({
  jobs,
  now,
  isOwner,
  rating,
}: {
  /** Today's jobs (Detlio and walk-ins), or null while they load. */
  jobs: BookJob[] | null;
  now: number;
  isOwner: boolean;
  rating: HomeRating;
}) {
  const t = useT();
  const tn = useTn();
  const styles = useStyles();
  const owed = useBookOwed(isOwner);
  const stats = useBookStats(undefined, 'all', isOwner);
  const reminders = useBookReminders(!isOwner);

  const live = jobs?.filter((job) => !isOff(job)) ?? null;
  const done = live?.filter(isDone).length ?? 0;
  const next = live?.find((job) => !isDone(job) && new Date(job.scheduledAt).getTime() >= now - 15 * 60_000) ?? null;
  const jobsLine = live
    ? next
      ? t('{done} done · next {time}', { done, time: formatClock(next.scheduledAt) })
      : t('{done} done', { done })
    : undefined;
  const jobsTile = (
    <HubTile
      label={t('Jobs today')}
      icon={IconCalendar}
      value={live ? String(live.length) : '–'}
      line={jobsLine}
      accessibilityLabel={live ? `${t('Jobs today')}: ${live.length}. ${jobsLine ?? ''}` : t('Jobs today')}
      onPress={() => go('/book/jobs')}
    />
  );

  const ratingTile = (
    <HubTile
      label={t('Rating')}
      icon={IconStar}
      value={
        !rating.loaded ? (
          '–'
        ) : rating.count > 0 && rating.newGarage ? (
          <T size={20} weight={400} lh={26}>
            {t(NEW_GARAGE_LABEL)}
          </T>
        ) : (
          <RatingFigure value={rating.count > 0 ? formatRating(rating.average) : '–'} average={rating.count > 0 ? rating.average : null} />
        )
      }
      line={rating.failed ? t("Couldn't load") : rating.loaded ? reviewCountLabel(rating.count) : undefined}
      accessibilityLabel={
        rating.loaded && rating.count > 0
          ? t('Average rating {rating} from {reviews}. See reviews', { rating: formatRating(rating.average), reviews: reviewCountLabel(rating.count) })
          : t('Rating. See reviews')
      }
      onPress={() => go('/reviews')}
    />
  );

  if (!isOwner) {
    const due = reminders.data?.due.length;
    return (
      <View style={styles.grid}>
        <TileRow>
          {jobsTile}
          {ratingTile}
        </TileRow>
        <TileRow>
          <HubTile
            label={t('Reminders')}
            icon={IconBell}
            value={due === undefined ? '–' : String(due)}
            line={due === undefined ? undefined : t('due today')}
            accessibilityLabel={due === undefined ? t('Reminders') : `${t('Reminders')}: ${tn(due, '{count} due', '{count} due')}`}
            onPress={() => go('/book/reminders')}
          />
        </TileRow>
      </View>
    );
  }

  const owedData = owed.data;
  const month = stats.data;
  const change = month?.changePercent ?? null;
  return (
    <View style={styles.grid}>
      <TileRow>
        {jobsTile}
        <HubTile
          label={t('Money owed')}
          icon={IconWallet}
          value={owedData ? (rupees(owedData.totalPaise) ?? '₹0') : '–'}
          line={owedData ? tn(owedData.customers.length, '{count} customer', '{count} customers') : undefined}
          accessibilityLabel={
            owedData ? `${t('Money owed')}: ${rupees(owedData.totalPaise) ?? '₹0'}, ${tn(owedData.customers.length, '{count} customer', '{count} customers')}` : t('Money owed')
          }
          onPress={() => go('/book/owed')}
        />
      </TileRow>
      <TileRow>
        {ratingTile}
        <HubTile
          label={t('This month')}
          icon={IconChartBar}
          value={month ? (rupees(month.takenPaise) ?? '₹0') : '–'}
          line={change === null ? (month ? t('Takings') : undefined) : t('{change}% vs last month', { change: change > 0 ? `+${change}` : String(change) })}
          accessibilityLabel={month ? `${t('This month')}: ${rupees(month.takenPaise) ?? '₹0'}` : t('This month')}
          onPress={() => go('/book/stats')}
        />
      </TileRow>
    </View>
  );
}

function RatingFigure({ value, average }: { value: string; average: number | null }) {
  const styles = useStyles();
  return (
    <View style={styles.rating}>
      <BigFigure>{value}</BigFigure>
      {average !== null ? <Stars rating={average} size={11} /> : null}
    </View>
  );
}

const useStyles = createStyles(() => ({
  grid: { gap: 12 },
  rating: { flexDirection: 'row', alignItems: 'center', gap: 8 },
}));
