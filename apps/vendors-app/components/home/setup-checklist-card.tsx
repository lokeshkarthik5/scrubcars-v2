import { useT } from '@repo/core/i18n';
import { View } from 'react-native';

import { IconChevronRight } from '@repo/native-ui/icons';
import { Tap } from '@repo/native-ui/motion';
import { HubCard } from '@repo/native-ui/primitives';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';

import { SetupRing } from './setup-ring';

/**
 * "Finish your garage" on Home (1.0.1 P-08, P-10): the ring with how many of the counted
 * steps are done, why it matters, and the next step not done. The whole card opens the
 * full list (Finish your garage), where each step opens the screen that does it. Home
 * gives it the owner's readiness, after the bento, and none once every step is done.
 */
export function SetupChecklistCard({ done, total, next, onPress }: { done: number; total: number; next: string | null; onPress: () => void }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  if (total <= 0 || done >= total) return null;
  return (
    <Tap
      feel="card"
      accessibilityRole="link"
      accessibilityLabel={`${t('Finish your garage')}. ${t('{done} of {total} done', { done, total })}${next ? `. ${t('Next: {step}', { step: next })}` : ''}`}
      onPress={onPress}
    >
      <HubCard style={styles.card}>
        <View style={styles.top}>
          <SetupRing done={done} total={total} />
          <View style={styles.flex}>
            <T size={17} lh={22} tracking={-0.01}>
              {t('Finish your garage')}
            </T>
            <T size={13} lh={18} color={colors.dim}>
              {t('Complete garages get more bookings')}
            </T>
          </View>
          <IconChevronRight size={18} stroke={1.6} color={colors.dim} />
        </View>
        {next ? (
          <View style={styles.next}>
            <View style={styles.dot} />
            <T size={15} lh={20} numberOfLines={2} style={styles.flex}>
              {next}
            </T>
          </View>
        ) : null}
      </HubCard>
    </Tap>
  );
}

const useStyles = createStyles((c) => ({
  card: { padding: 18, gap: 14 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  flex: { flex: 1, minWidth: 0 },
  next: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.disc,
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.red },
}));
