import { useEnquirySummary } from '@repo/core/api/hooks/use-enquiries';
import { enquiryWho } from '@repo/core/enquiries';
import { useT, useTn } from '@repo/core/i18n';
import { View } from 'react-native';

import { Edge } from '@repo/native-ui/finish';
import { IconChevronRight, IconInbox } from '@repo/native-ui/icons';
import { PressScale } from '@repo/native-ui/motion';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';

import { go, IconWell, Overline } from '@/components/book/parts';
import { useEnquiriesOn } from '@/lib/enquiries';

import { NewDot, useSince } from './parts';

/** "3 new · 2 to follow up", or what to do when there are none. */
function useCountsLine() {
  const t = useT();
  const tn = useTn();
  return (counts: { new: number; followUp: number }) =>
    counts.new + counts.followUp === 0
      ? t('Nothing waiting')
      : [counts.new > 0 ? tn(counts.new, '{count} new', '{count} new') : null, counts.followUp > 0 ? tn(counts.followUp, '{count} to follow up', '{count} to follow up') : null]
          .filter(Boolean)
          .join(' · ');
}

/**
 * Home's Enquiries card (E1, the web's components/enquiries/home-card.tsx), with Garage Book on:
 * the counts and the newest two. Before the first enquiry, one line that says what it's for.
 */
export function EnquiriesHomeCard() {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const since = useSince();
  const on = useEnquiriesOn().on;
  const summary = useEnquirySummary(on);
  const line = useCountsLine();
  const data = summary.data;
  if (!on || !data) return null;
  const now = new Date();

  if (data.counts.all === 0) {
    return (
      <PressScale accessibilityRole="link" accessibilityLabel={t('Enquiries')} onPress={() => go('/book/enquiries')}>
        <Edge radius={22} innerStyle={styles.row}>
          <IconWell>
            <IconInbox size={19} />
          </IconWell>
          <View style={styles.flex}>
            <T variant="t3" weight={600}>
              {t('Enquiries')}
            </T>
            <T size={12} color="#A8A8B2">
              {t('Note every call and walk-in that hasn’t booked yet, and follow up')}
            </T>
          </View>
          <IconChevronRight size={20} color={colors.textMuted} />
        </Edge>
      </PressScale>
    );
  }

  return (
    <PressScale accessibilityRole="link" accessibilityLabel={`${t('Enquiries')}, ${line(data.counts)}`} testID="enquiries-home-card" onPress={() => go('/book/enquiries')}>
      <Edge radius={22} innerStyle={styles.card}>
        <View style={styles.head}>
          <IconWell>
            <IconInbox size={19} />
          </IconWell>
          <View style={styles.flex}>
            <Overline red>{t('Enquiries')}</Overline>
            <T variant="t2" weight={600} style={styles.countLine}>
              {line(data.counts)}
            </T>
          </View>
          <IconChevronRight size={20} color={colors.textMuted} />
        </View>
        {data.items.length > 0 ? (
          <View style={styles.items}>
            {data.items.map((enquiry) => (
              <View key={enquiry.id} style={styles.item}>
                {!enquiry.seen ? <NewDot /> : null}
                <T size={13} weight={600} numberOfLines={1} style={styles.who}>
                  {enquiryWho(enquiry) ?? t('No name yet')}
                </T>
                <T size={13} color="#A8A8B2" numberOfLines={1} style={styles.flex}>
                  {enquiry.lastLine ?? enquiry.note ?? enquiry.service ?? ''}
                </T>
                <T size={12} color="#8E8E98">
                  {since(enquiry.lastMessageAt, now)}
                </T>
              </View>
            ))}
          </View>
        ) : null}
      </Edge>
    </PressScale>
  );
}

const useStyles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  card: { gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  countLine: { marginTop: 2 },
  items: { gap: 8 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  who: { maxWidth: '40%', flexShrink: 0 },
}));
