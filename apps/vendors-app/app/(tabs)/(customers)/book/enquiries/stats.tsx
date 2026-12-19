import { useEnquiryStats } from '@repo/core/api/hooks/use-enquiries';
import { LOST_REASON_LABELS, SOURCE_CHIP_LABELS, compareWords } from '@repo/core/enquiries';
import { monthName, recentMonths, rupees } from '@repo/core/garage-book';
import { useT, useTn } from '@repo/core/i18n';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { View } from 'react-native';

import { Edge } from '@repo/native-ui/finish';
import { IconChevronDown } from '@repo/native-ui/icons';
import { LoadError, SkeletonList } from '@repo/native-ui/primitives';
import { ScSheet } from '@repo/native-ui/sheet';
import { T } from '@repo/native-ui/text';
import { createStyles } from '@repo/native-ui/theme';

import { garageScreen } from '@/components/app-shell';
import { Overline, RaisedButton, Tile } from '@/components/book/parts';
import { ScreenHeader } from '@/components/nav/screen-header';
import { EnquiryScreen } from '@/components/enquiries/parts';
import { useIsVendorAdmin } from '@/lib/auth';

/**
 * What enquiries brought in (E9; the web's app/book/enquiries/stats/page.tsx): a month's
 * enquiries and how many booked, the booked value (the owner's only), the first reply's average,
 * where they came from with the booked ones of each, and why the rest didn't book.
 */
function EnquiryStatsScreen() {
  const t = useT();
  const tn = useTn();
  const styles = useStyles();
  const isOwner = useIsVendorAdmin();
  const now = new Date();
  const months = recentMonths(now);
  const [month, setMonth] = useState(months[0]!);
  const [picking, setPicking] = useState(false);
  const stats = useEnquiryStats(month === months[0] ? undefined : month);
  const data = stats.data;
  const top = data ? Math.max(1, ...data.bySource.map((row) => row.total)) : 1;
  const before = data ? monthName(data.previous.month, now) : '';
  const change = data ? compareWords(data.total, data.previous.total) : null;

  return (
    <EnquiryScreen>
      <ScreenHeader
        // Just "Enquiries": the month is on the picker beside it, and the longer title was cut off on a phone.
        title={t('Enquiries')}
        parent="/book/enquiries"
        right={<RaisedButton label={monthName(month, now)} height={40} radius={12} icon={<IconChevronDown size={16} />} onPress={() => setPicking(true)} />}
      />

      {data ? (
        <>
          <View style={styles.tiles}>
            <Tile
              label={t('Enquiries')}
              value={data.total}
              sub={
                change?.kind === 'same'
                  ? t('Same as {month}', { month: before })
                  : change?.kind === 'more'
                    ? t('+{count} vs {month}', { count: change.n, month: before })
                    : t('−{count} vs {month}', { count: change?.n ?? 0, month: before })
              }
              style={styles.tile}
            />
            <Tile label={t('Booked')} value={data.booked} sub={t('{percent}% of enquiries', { percent: data.conversionPct })} style={styles.tile} />
            {isOwner && data.bookedValuePaise !== undefined ? (
              <Tile label={t('Booked value')} value={rupees(data.bookedValuePaise) ?? '₹0'} sub={t('from enquiries')} style={styles.tile} />
            ) : null}
            <Tile
              label={t('First reply')}
              value={
                data.avgFirstReplyMins === null
                  ? '–'
                  : data.avgFirstReplyMins < 60
                    ? t('{count} min', { count: data.avgFirstReplyMins })
                    : t('{count} h', { count: Math.round(data.avgFirstReplyMins / 60) })
              }
              sub={t('on average')}
              style={styles.tile}
            />
            {!isOwner ? <Tile label={t('Still open')} value={data.open} sub={t('to follow up')} style={styles.tile} /> : null}
          </View>

          <Edge radius={22} innerStyle={styles.card}>
            <Overline>{t('Where they came from')}</Overline>
            {data.bySource.length === 0 ? (
              <T size={13} color="#8E8E98">
                {t('No enquiries this month yet.')}
              </T>
            ) : (
              data.bySource.map((row) => (
                <View key={row.group} style={styles.source}>
                  <View style={styles.sourceHead}>
                    <T size={13}>{t(SOURCE_CHIP_LABELS[row.group])}</T>
                    <T size={13} color="#A8A8B2">
                      <T num size={13} weight={600}>
                        {String(row.total)}
                      </T>
                      {` · ${tn(row.booked, '{count} booked', '{count} booked')}`}
                    </T>
                  </View>
                  <View style={styles.track}>
                    <LinearGradient colors={['#C10025', '#FF3550']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.bar, { width: `${Math.round((row.total / top) * 100)}%` }]} />
                  </View>
                </View>
              ))
            )}
          </Edge>

          <Edge radius={22} innerStyle={styles.card}>
            <Overline>{t('Why they didn’t book')}</Overline>
            <T size={13.5} lh={20} color="#C8C8D0">
              {data.lost.length === 0
                ? t('None marked lost.')
                : data.lost.map((row, index) => (
                    <T key={row.reason} size={13.5} lh={20} color="#C8C8D0">
                      {`${index > 0 ? ' · ' : ''}${t(LOST_REASON_LABELS[row.reason])} `}
                      <T num size={13.5} weight={600} color="#C8C8D0">
                        {String(row.count)}
                      </T>
                    </T>
                  ))}
            </T>
          </Edge>
        </>
      ) : stats.isError ? (
        <LoadError what={t('the stats')} onRetry={() => void stats.refetch()} />
      ) : (
        <SkeletonList count={3} height={96} />
      )}

      <ScSheet open={picking} onClose={() => setPicking(false)} accessibilityLabel={t('Month')} horizontalPadding={16}>
        <View style={styles.sheet}>
          {months.map((m) => (
            <RaisedButton
              key={m}
              label={`${monthName(m, now)}${m === month ? ' ✓' : ''}`}
              onPress={() => {
                setMonth(m);
                setPicking(false);
              }}
            />
          ))}
        </View>
      </ScSheet>
    </EnquiryScreen>
  );
}

export default garageScreen(EnquiryStatsScreen);

const useStyles = createStyles(() => ({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { width: '48.8%', flexGrow: 1, flexBasis: '45%' },
  card: { gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  source: { gap: 6 },
  sourceHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  track: { height: 8, overflow: 'hidden', borderRadius: 4, backgroundColor: '#141416' },
  bar: { height: '100%', borderRadius: 4 },
  sheet: { gap: 8, paddingBottom: 8 },
}));
