import { useNow } from '@repo/core/hooks/use-now';
import { type Href, router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type ScrollView, View } from 'react-native';
import { Tap } from '@repo/native-ui/motion';

import { AppShell, garageScreen } from '@/components/app-shell';
import { BookingsCalendar } from '@/components/bookings-calendar';
import { GarageStatus } from '@/components/garage-status';
import {
  IconAlarm,
  IconCalendarCheck,
  IconCalendarEvent,
  IconChevronRight,
  IconCircleCheck,
  IconInbox,
} from '@repo/native-ui/icons';
import { JobRow } from '@/components/job-row';
import { NewBookingCard } from '@/components/new-booking-card';
import { GraphiteSwitch } from '@repo/native-ui/finish';
import { EmptyState, HubCard, LoadError, SkeletonList } from '@repo/native-ui/primitives';
import { HubTitle } from '@/components/hub/parts';
import { PushBanner } from '@/components/push-banner';
import { T } from '@repo/native-ui/text';
import {
  type BookingsTab,
  bookingsTabFromQuery,
  bookingsTabLines,
  calendarDate,
  doneJobs,
  doneTodayCount,
  laterDays,
  LIST_TABS,
  type ListTab,
  sortByUrgency,
  todayView,
  waitingSummary,
} from '@/lib/jobs';
import { createStyles, useColors } from '@repo/native-ui/theme';
import type { Tokens } from '@repo/native-ui/tokens';
import { useVendorBookings } from '@/lib/use-vendor-bookings';
import { useGarageBookOn } from '@/lib/garage-book';
import { jobsPathFor } from '@/lib/jobs-link';
import { fill, msg, useT, useTn } from '@repo/core/i18n';

const TAB_LABELS: Record<ListTab, string> = {
  today: msg('Today'),
  new: msg('New'),
  later: msg('Later'),
  done: msg('Done'),
};

const emptyStates = (colors: Tokens): Record<ListTab, { icon: ReactNode; title: string; subtitle: string }> => ({
  today: {
    icon: <IconCalendarCheck size={28} stroke={1.5} color={colors.textMuted} />,
    title: msg('Nothing on today'),
    subtitle: msg('Jobs you accept for today show here, in time order.'),
  },
  new: {
    icon: <IconInbox size={28} stroke={1.5} color={colors.textMuted} />,
    title: msg('No new bookings'),
    subtitle: msg('New requests from customers show up here for you to accept.'),
  },
  later: {
    icon: <IconCalendarEvent size={28} stroke={1.5} color={colors.textMuted} />,
    title: msg('Nothing later'),
    subtitle: msg('Jobs you accept for another day wait here.'),
  },
  done: {
    icon: <IconCircleCheck size={28} stroke={1.5} color={colors.textMuted} />,
    title: msg('Nothing done yet'),
    subtitle: msg('Finished jobs, and bookings that were cancelled, are kept here.'),
  },
});

/** apps/vendors/app/bookings/page.tsx, in its order. */
function BookingsScreen() {
  const t = useT();
  const tn = useTn();
  const colors = useColors();
  const styles = useStyles();
  const params = useLocalSearchParams<{ tab?: string; job?: string }>();
  // With Garage Book on, Jobs is the one jobs screen (P-02): an old link or push lands there.
  const bookOn = useGarageBookOn();
  const focused = useIsFocused();
  useEffect(() => {
    if (!bookOn || !focused) return;
    const query = new URLSearchParams();
    if (params.tab) query.set('tab', params.tab);
    if (params.job) query.set('job', params.job);
    const asked = query.toString();
    router.replace(jobsPathFor(`/bookings${asked ? `?${asked}` : ''}`, true) as Href);
  }, [bookOn, focused, params.tab, params.job]);
  // The list follows ?tab= whenever it changes (a link or a notification while
  // it is open), including the server's old names; a tap sets it at once.
  const queryTab = bookingsTabFromQuery(params.tab ?? null) ?? 'today';
  const [tab, setTab] = useState<BookingsTab>(queryTab);
  const [seenQueryTab, setSeenQueryTab] = useState(queryTab);
  if (queryTab !== seenQueryTab) {
    setSeenQueryTab(queryTab);
    setTab(queryTab);
  }
  const { bookings, loaded, failed, retrying, reload } = useVendorBookings();
  const now = useNow(10_000);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const listTop = useRef(0);
  const cardTops = useRef(new Map<string, number>());
  const [laidOut, setLaidOut] = useState(0);

  // A notification for an accepted job opens that job's page; one for a new
  // booking opens New, scrolled to it. Once per job named.
  const handledJob = useRef<string | null>(null);
  const jobId = params.job;
  useEffect(() => {
    if (!jobId || handledJob.current === jobId) return;
    const job = bookings.find((b) => b.id === jobId);
    if (job && job.status !== 'pending') {
      handledJob.current = jobId;
      router.replace(`/bookings/${jobId}` as Href);
      return;
    }
    const top = cardTops.current.get(jobId);
    if (top === undefined) return;
    handledJob.current = jobId;
    scroll.current?.scrollTo({ y: listTop.current + top - 16, animated: false });
  }, [bookings, jobId, tab, laidOut]);

  const pending = useMemo(
    () =>
      sortByUrgency(
        bookings.filter((b) => b.status === 'pending'),
        now
      ),
    [bookings, now]
  );
  const waiting = useMemo(() => waitingSummary(pending, now), [pending, now]);
  const today = useMemo(() => todayView(bookings, now), [bookings, now]);
  const later = useMemo(() => laterDays(bookings, now), [bookings, now]);
  const done = useMemo(() => doneJobs(bookings), [bookings]);

  const unknown = failed && bookings.length === 0;
  const counts: Record<ListTab, number> = {
    today: today.working.length + today.next.length,
    new: waiting.count,
    later: later.reduce((sum, group) => sum + group.jobs.length, 0),
    done: done.length,
  };
  // The second lines wait for the first read: until then "0 jobs" would be a guess.
  const lines =
    unknown || (!loaded && bookings.length === 0) ? null : bookingsTabLines(counts, doneTodayCount(done, now));

  const pickTab = useCallback((next: BookingsTab) => {
    setTab(next);
    router.setParams({ tab: next });
  }, []);

  const isEmpty =
    tab === 'calendar'
      ? false
      : tab === 'today'
      ? counts.today === 0
      : tab === 'new'
        ? pending.length === 0
        : tab === 'later'
          ? counts.later === 0
          : counts.done === 0;

  return (
    <AppShell showBrand brandRight={<GarageStatus />} gap={12} scrollRef={scroll}>
      <PushBanner />

      <HubTitle>{t('Bookings')}</HubTitle>

      <GraphiteSwitch<BookingsTab>
        accessibilityLabel={t('Bookings')}
        value={tab}
        onChange={pickTab}
        options={[
          ...LIST_TABS.map((key) => ({
            value: key as BookingsTab,
            label: t(TAB_LABELS[key]),
            quiet: lines?.[key],
            // What waits on the garage, in red, where the red badge was.
            quietTone: key === 'new' && waiting.count > 0 ? ('red' as const) : undefined,
          })),
          // The calendar: its icon, with the word small under it.
          {
            value: 'calendar' as const,
            label: t('Calendar'),
            icon: (ink: string) => <IconCalendarEvent size={18} stroke={1.9} color={ink} />,
            iconOnly: true,
          },
        ]}
      />

      {tab !== 'new' && waiting.count > 0 ? (
        <Tap feel="card" accessibilityRole="button" onPress={() => pickTab('new')} style={styles.strip}>
          <IconAlarm size={18} stroke={1.6} color={colors.red} />
          <T size={14} lh={20} style={styles.flex}>
            {tn(waiting.count, '{count} booking to answer', '{count} bookings to answer')}
            {waiting.soonestMs !== null ? (
              <>
                {' · '}
                {fill(waiting.count > 1 ? t('{time} left on one') : t('{time} left'), {
                  time: (
                    <T num size={14} weight={500} lh={20} color={colors.warning}>
                      {`${Math.max(1, Math.ceil(waiting.soonestMs / 60_000))} min`}
                    </T>
                  ),
                })}
              </>
            ) : null}
          </T>
          <IconChevronRight size={16} color={colors.textMuted} />
        </Tap>
      ) : null}

      <View
        style={styles.list}
        onLayout={(event) => {
          listTop.current = event.nativeEvent.layout.y;
        }}
      >
        {!loaded && bookings.length === 0 ? (
          <SkeletonList count={3} height={112} />
        ) : unknown ? (
          <LoadError what={t('your bookings')} onRetry={reload} retrying={retrying} />
        ) : tab === 'calendar' ? (
          <BookingsCalendar bookings={bookings} now={now} />
        ) : isEmpty ? (
          <>
            <EmptyState
              icon={emptyStates(colors)[tab].icon}
              title={t(emptyStates(colors)[tab].title)}
              subtitle={t(emptyStates(colors)[tab].subtitle)}
            />
            {tab === 'today' && today.tomorrow > 0 ? (
              <TomorrowRow count={today.tomorrow} onOpen={() => pickTab('later')} />
            ) : null}
          </>
        ) : tab === 'today' ? (
          <>
            {today.working.length > 0 ? (
              <View style={styles.list}>
                <View style={styles.nowHead}>
                  <T accessibilityRole="header" size={16} weight={500}>
                    {t('Now')}
                  </T>
                  <T num size={13} color={colors.dim}>
                    {calendarDate(now)}
                  </T>
                </View>
                {today.working.map((b) => (
                  <JobRow key={b.id} booking={b} now={now} showStep emphasis />
                ))}
              </View>
            ) : null}
            {today.next.length > 0 ? (
              <View style={styles.list}>
                <T accessibilityRole="header" size={16} weight={500} style={styles.head}>
                  {t('Next')}
                </T>
                {today.next.map((b) => (
                  <JobRow key={b.id} booking={b} now={now} showStep />
                ))}
              </View>
            ) : null}
            {today.tomorrow > 0 ? <TomorrowRow count={today.tomorrow} onOpen={() => pickTab('later')} /> : null}
          </>
        ) : tab === 'new' ? (
          pending.map((b) => (
            <NewBookingCard
              key={b.id}
              booking={b}
              now={now}
              onChanged={reload}
              onLayout={(event) => {
                cardTops.current.set(b.id, event.nativeEvent.layout.y);
                setLaidOut((n) => n + 1);
              }}
            />
          ))
        ) : tab === 'later' ? (
          later.map((group) => (
            <View key={group.day} accessibilityLabel={t(group.day)} style={styles.list}>
              <T accessibilityRole="header" size={16} weight={500} style={styles.head}>
                {t(group.day)}
              </T>
              {group.jobs.map((b) => (
                <JobRow key={b.id} booking={b} now={now} />
              ))}
            </View>
          ))
        ) : (
          done.map((b) => <JobRow key={b.id} booking={b} now={now} />)
        )}
      </View>
    </AppShell>
  );
}

/** Tomorrow, folded into one row that opens Later. */
function TomorrowRow({ count, onOpen }: { count: number; onOpen: () => void }) {
  const tn = useTn();
  const colors = useColors();
  const styles = useStyles();
  return (
    <Tap feel="card" accessibilityRole="button" onPress={onOpen}>
      <HubCard style={styles.tomorrow}>
        <T size={15}>
          {fill(tn(count, 'Tomorrow · {num} job', 'Tomorrow · {num} jobs'), {
            num: (
              <T num size={15}>
                {count}
              </T>
            ),
          })}
        </T>
        <IconChevronRight size={16} color={colors.textMuted} />
      </HubCard>
    </Tap>
  );
}

export default garageScreen(BookingsScreen);

const useStyles = createStyles((colors) => ({
  flex: { flex: 1, minWidth: 0 },
  // The answer-needed banner as a red-tinted hub card (mockup garage-hub 2).
  strip: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.redBorder,
    backgroundColor: colors.redWash,
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  list: { gap: 12 },
  head: { paddingHorizontal: 2, paddingTop: 4 },
  nowHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 2, paddingTop: 4 },
  tomorrow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
}));
