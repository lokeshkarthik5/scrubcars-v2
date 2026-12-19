import { useBookDay } from '@repo/core/api/hooks/use-garage-book';
import type { BookDay } from '@repo/core/api/garage-book';
import { istDateKey, rupees, rupeesShort, showClosingCard, type BookFilter } from '@repo/core/garage-book';
import { useT } from '@repo/core/i18n';
import type { Booking } from '@repo/core/types';
import { type Href, router, useLocalSearchParams } from 'expo-router';
import { type ReactNode, useState } from 'react';

import { Odometer } from '@repo/native-ui/finish';
import { LoadError, SkeletonList } from '@repo/native-ui/primitives';
import { T } from '@repo/native-ui/text';

import { HeroFigure, MoneyHero } from '@/components/home/money-hero';
import { useWaitingWalkIns } from '@/lib/book-offline';

import { DayList } from './day-list';
import { ClosingCard } from './moments';
import { RequestCard } from './request-card';

/** Today's day with the walk-ins still on the phone, for Home's hero and its bento. */
export function useBookHomeDay(now: number, enabled = true) {
  const day = useBookDay(undefined, enabled);
  const waiting = useWaitingWalkIns(istDateKey(new Date(now)));
  return { day, waiting };
}

/**
 * Home with Garage Book on (B1; the web's components/book/book-home.tsx). The Detlio request
 * waiting for an answer comes first, right under the header (Partner 1.0.1, the owner's
 * ask), then what Home puts in `notices` (the one to-do banner or the agreement, and the
 * garage's own notices), then money (1.0.1 option A: the hero with what was taken today and
 * the walk-in pill), what Home puts in `middle` (the bento, the setup card, Enquiries), the
 * closing card, and today's jobs.
 */
export function BookHome({
  pending,
  now,
  onChanged,
  notices,
  middle,
  home,
}: {
  pending: Booking[];
  now: number;
  onChanged: () => void;
  notices?: ReactNode;
  middle?: ReactNode;
  home: ReturnType<typeof useBookHomeDay>;
}) {
  const t = useT();
  const [filter, setFilter] = useState<BookFilter>('all');
  const { added } = useLocalSearchParams<{ added?: string }>();
  const { day, waiting } = home;
  const data = day.data;
  return (
    <>
      {pending[0] ? <RequestCard booking={pending[0]} now={now} more={pending.length - 1} onChanged={onChanged} /> : null}
      {notices}
      <Hero data={data} extra={waiting.length} />
      {middle}
      {data ? (
        <>
          {showClosingCard(data, new Date(now)) ? <ClosingCard day={data} /> : null}
          <DayList
            day={data}
            extra={waiting}
            filter={filter}
            onFilter={setFilter}
            dropId={added ?? null}
            header={
              <T accessibilityRole="header" size={20} lh={26} tracking={-0.015}>
                {t('Today')}
              </T>
            }
          />
        </>
      ) : day.isError ? (
        <LoadError what={t("today's jobs")} onRetry={() => void day.refetch()} />
      ) : (
        <SkeletonList count={3} height={80} />
      )}
    </>
  );
}

/** "Taken today" for the owner (the API sends money only to them), else today's jobs. */
function Hero({ data, extra }: { data: BookDay | undefined; extra: number }) {
  const t = useT();
  const cta = t('New walk-in job');
  const open = () => router.push('/book/new' as Href);
  if (data?.taken) {
    const total = rupees(data.taken.totalPaise) ?? '₹0';
    const own = rupeesShort(data.taken.ownPaise);
    const detlio = rupeesShort(data.taken.detlioPaise);
    // Monthly plans sold today (0091) are already inside "own": said, never added again.
    const plans = data.taken.plansPaise ?? 0;
    const line =
      plans > 0
        ? t('{own} own (incl. {plans} plans) · {detlio} Detlio', { own, plans: rupeesShort(plans), detlio })
        : t('{own} own · {detlio} Detlio', { own, detlio });
    return (
      <MoneyHero
        label={t('Taken today')}
        figure={<Odometer value={total} numeric={data.taken.totalPaise} size={40} lh={44} weight={300} />}
        line={line}
        cta={cta}
        onCta={open}
        accessibilityLabel={`${t('Taken today')}: ${total}. ${line}`}
      />
    );
  }
  const count = data ? data.counts.all + extra : null;
  const line = data ? t('{detlio} Detlio · {own} your own', { detlio: data.counts.detlio, own: data.counts.own + extra }) : null;
  return (
    <MoneyHero
      label={t("Today's jobs")}
      figure={<HeroFigure>{count === null ? '–' : String(count)}</HeroFigure>}
      line={line}
      cta={cta}
      onCta={open}
      accessibilityLabel={count === null ? t("Today's jobs") : `${t("Today's jobs")}: ${count}. ${line ?? ''}`}
    />
  );
}
