import { useBookDay } from '@repo/core/api/hooks/use-garage-book';
import { dayLabel, dayStrip, istDateKey, rupees, type BookFilter } from '@repo/core/garage-book';
import { useNow } from '@repo/core/hooks/use-now';
import { fill, msg, useT, useTn } from '@repo/core/i18n';
import type { Booking } from '@repo/core/types';
import { type Href, router, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { type ScrollView, View } from 'react-native';

import { Raised, RedLight } from '@repo/native-ui/finish';
import { IconAlarm, IconCalendarEvent, IconCircleCheck, IconList } from '@repo/native-ui/icons';
import { Tap } from '@repo/native-ui/motion';
import { EmptyState, LoadError, SkeletonList } from '@repo/native-ui/primitives';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';

import { garageScreen } from '@/components/app-shell';
import { BookScreen } from '@/components/book/book-screen';
import { DayList } from '@/components/book/day-list';
import { Overline, RaisedButton, Seg } from '@/components/book/parts';
import { BookingsCalendar } from '@/components/bookings-calendar';
import { JobRow } from '@/components/job-row';
import { NewBookingCard } from '@/components/new-booking-card';
import { useWaitingWalkIns } from '@/lib/book-offline';
import { doneJobs, sortByUrgency, waitingSummary } from '@/lib/jobs';
import { useVendorBookings } from '@/lib/use-vendor-bookings';

type MonthTab = 'calendar' | 'done';
const MONTH_TABS = [
  { value: 'calendar', label: msg('Calendar') },
  { value: 'done', label: msg('Done') },
] as const;

/**
 * Jobs (S2; the web's app/book/jobs/page.tsx), the garage's one jobs screen (1.0.1 P-02,
 * P-06): a day strip, the filter, every job of the day. Under Detlio, the bookings waiting
 * for an answer come first, every one of them whatever its day; Month opens the calendar
 * and the done list (cancelled ones too) that used to be on Bookings. `?filter=detlio&job=`
 * (a push, Home's request card) opens Detlio with that booking lit and scrolled to.
 */
function JobsScreen() {
  const t = useT();
  const tn = useTn();
  const styles = useStyles();
  const colors = useColors();
  const now = useNow(10_000);
  const today = istDateKey(new Date());
  const [date, setDate] = useState(today);
  const params = useLocalSearchParams<{ date?: string; filter?: string; job?: string; view?: string }>();
  // A link to one day (an enquiry's booked job, the web's /book/jobs?date=): this screen stays
  // mounted between visits, so each new link moves it there.
  const asked = params.date;
  useEffect(() => {
    if (asked && /^\d{4}-\d{2}-\d{2}$/.test(asked)) setDate(asked);
  }, [asked]);
  const [filter, setFilter] = useState<BookFilter>('all');
  const askedFilter = params.filter;
  useEffect(() => {
    if (askedFilter === 'detlio' || askedFilter === 'own' || askedFilter === 'all') setFilter(askedFilter);
  }, [askedFilter]);
  const [month, setMonth] = useState<MonthTab | null>(null);
  const askedView = params.view;
  useEffect(() => {
    if (askedView === 'month') setMonth('calendar');
    else if (askedView === 'done') setMonth('done');
  }, [askedView]);
  // A push or Home's request card names a booking: show it whatever filter or view was left on
  // (review fix). The filter above follows ?filter= only when it changes, so after push A
  // (detlio) and a switch to Own, push B kept Own, or Month, and B was never shown.
  const askedJob = params.job;
  useEffect(() => {
    if (!askedJob) return;
    setFilter('detlio');
    setMonth(null);
  }, [askedJob]);

  const day = useBookDay(date === today ? undefined : date);
  const waiting = useWaitingWalkIns(date);
  const data = day.data;

  const detlio = useVendorBookings();
  const pending = useMemo(() => sortByUrgency(detlio.bookings.filter((b) => b.status === 'pending'), now), [detlio.bookings, now]);
  const answer = useMemo(() => waitingSummary(pending, now), [pending, now]);
  const done = useMemo(() => doneJobs(detlio.bookings), [detlio.bookings]);

  // The booking a link named: lit, and scrolled to once its card is laid out; one already
  // answered opens its own page instead. Once per booking named.
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const sectionTop = useRef(0);
  const cardTops = useRef(new Map<string, number>());
  const [laidOut, setLaidOut] = useState(0);
  const handled = useRef<string | null>(null);
  const jobId = params.job ?? null;
  useEffect(() => {
    if (!jobId || handled.current === jobId) return;
    const job = detlio.bookings.find((b) => b.id === jobId);
    if (job && job.status !== 'pending') {
      handled.current = jobId;
      router.push(`/bookings/${jobId}` as Href);
      return;
    }
    const top = cardTops.current.get(jobId);
    if (top === undefined) return;
    handled.current = jobId;
    scroll.current?.scrollTo({ y: sectionTop.current + top - 16, animated: false });
  }, [detlio.bookings, jobId, laidOut, filter]);

  const waitingSection =
    filter === 'detlio' && pending.length > 0 ? (
      <View
        style={styles.waiting}
        onLayout={(event) => {
          sectionTop.current = event.nativeEvent.layout.y;
          setLaidOut((n) => n + 1);
        }}
      >
        <View style={styles.strip}>
          <IconAlarm size={18} stroke={1.6} color={colors.red} />
          <T size={14} lh={20} style={styles.flex}>
            {t('Waiting for your answer')}
            {answer.soonestMs !== null ? (
              <>
                {' · '}
                {fill(answer.count > 1 ? t('{time} left on one') : t('{time} left'), {
                  time: (
                    <T num size={14} weight={500} lh={20} color={colors.warning}>
                      {`${Math.max(1, Math.ceil(answer.soonestMs / 60_000))} min`}
                    </T>
                  ),
                })}
              </>
            ) : null}
          </T>
        </View>
        {pending.map((b: Booking) => (
          <View
            key={b.id}
            style={b.id === jobId ? styles.lit : undefined}
            onLayout={(event) => {
              cardTops.current.set(b.id, event.nativeEvent.layout.y);
              setLaidOut((n) => n + 1);
            }}
          >
            <NewBookingCard booking={b} now={now} onChanged={detlio.reload} />
          </View>
        ))}
      </View>
    ) : null;

  return (
    <BookScreen scrollRef={scroll}>
      <View style={styles.head}>
        <T accessibilityRole="header" variant="title">
          {t('Jobs')}
        </T>
        <RaisedButton
          label={month ? t('Day') : t('Month')}
          height={40}
          radius={12}
          icon={month ? <IconList size={18} /> : <IconCalendarEvent size={18} />}
          onPress={() => setMonth(month ? null : 'calendar')}
        />
      </View>
      {month ? (
        <>
          <Seg<MonthTab> label={msg('Month')} value={month} options={MONTH_TABS} onChange={setMonth} />
          {!detlio.loaded && detlio.bookings.length === 0 ? (
            <SkeletonList count={3} height={112} />
          ) : detlio.failed && detlio.bookings.length === 0 ? (
            <LoadError what={t('your bookings')} onRetry={detlio.reload} retrying={detlio.retrying} />
          ) : month === 'calendar' ? (
            <BookingsCalendar bookings={detlio.bookings} now={now} />
          ) : done.length === 0 ? (
            <EmptyState
              icon={<IconCircleCheck size={28} stroke={1.5} color={colors.textMuted} />}
              title={t('Nothing done yet')}
              subtitle={t('Finished jobs, and bookings that were cancelled, are kept here.')}
            />
          ) : (
            <View style={styles.list}>
              {done.map((b) => (
                <JobRow key={b.id} booking={b} now={now} />
              ))}
            </View>
          )}
        </>
      ) : (
        <>
          <View accessibilityLabel={t('Day')} style={styles.strip7}>
            {dayStrip(today).map((d) => {
              const on = d.key === date;
              return (
                <Tap
                  key={d.key}
                  feel="button"
                  accessibilityRole="button"
                  accessibilityLabel={dayLabel(d.key)}
                  accessibilityState={{ selected: on }}
                  onPress={() => setDate(d.key)}
                  style={styles.flex}
                >
                  <Raised radius={14} innerStyle={styles.day}>
                    <T size={11} weight={500} color={on ? colors.textPrimary : colors.textSecondary}>
                      {d.weekday}
                    </T>
                    <T num size={17} weight={600} color={on ? colors.textPrimary : colors.textSecondary}>
                      {String(d.day)}
                    </T>
                    <RedLight state={on ? 'on' : 'dim'} width={18} style={styles.dayLight} />
                  </Raised>
                </Tap>
              );
            })}
          </View>
          {filter !== 'detlio' && pending.length > 0 ? (
            <Tap feel="card" accessibilityRole="button" onPress={() => setFilter('detlio')} style={styles.strip}>
              <IconAlarm size={18} stroke={1.6} color={colors.red} />
              <T size={14} lh={20} style={styles.flex}>
                {tn(pending.length, '{count} booking to answer', '{count} bookings to answer')}
              </T>
            </Tap>
          ) : null}
          {data ? (
            <DayList
              day={data}
              extra={waiting}
              filter={filter}
              onFilter={setFilter}
              summary={(shown) => {
                const total = shown.reduce<number | null>((sum, job) => {
                  const paise = job.source === 'own' ? job.totalPaise : job.amount !== undefined ? Math.round(Number(job.amount) * 100) : undefined;
                  return paise === undefined || sum === null ? null : sum + paise;
                }, 0);
                return (
                  <>
                    {waitingSection}
                    <View style={styles.summary}>
                      <Overline>{`${dayLabel(date)} · ${tn(shown.length, '{count} job', '{count} jobs')}`}</Overline>
                      {total !== null && shown.length > 0 ? (
                        <T num size={13} weight={600} color={colors.textSecondary}>
                          {rupees(total) ?? ''}
                        </T>
                      ) : null}
                    </View>
                  </>
                );
              }}
            />
          ) : day.isError ? (
            <LoadError what={t('the jobs')} onRetry={() => void day.refetch()} />
          ) : (
            <SkeletonList count={4} height={80} />
          )}
        </>
      )}
    </BookScreen>
  );
}

export default garageScreen(JobsScreen);

const useStyles = createStyles((c) => ({
  flex: { flex: 1, minWidth: 0 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  strip7: { flexDirection: 'row', gap: 6 },
  day: { height: 58, alignItems: 'center', justifyContent: 'center', gap: 1 },
  dayLight: { marginTop: 3 },
  summary: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  waiting: { gap: 12 },
  list: { gap: 12 },
  // The answer strip, red-tinted as Bookings' was (mockup garage-hub 2).
  strip: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: c.redBorder,
    backgroundColor: c.redWash,
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  // The booking a link named.
  lit: { borderRadius: 26, borderWidth: 2, borderColor: c.red, padding: 2 },
}));
