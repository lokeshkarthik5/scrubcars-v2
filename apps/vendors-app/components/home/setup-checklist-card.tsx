import { useT } from '@repo/core/i18n';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { IconChevronRight } from '@repo/native-ui/icons';
import { Tap } from '@repo/native-ui/motion';
import { HubCard } from '@repo/native-ui/primitives';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';

import { go } from '@/lib/nav';

export interface SetupItem {
  label: string;
  route: string;
  done: boolean;
}

const RING = 52;
const STROKE = 4;

/**
 * "Finish your garage" (1.0.1 P-10, part 2 fills it): a ring with how many of the steps
 * are done, why it matters, and the next step not done as a row that opens it. Nothing
 * once every step is done. Home shows it only when it is given the steps.
 */
export function SetupChecklistCard({ done, total, items }: { done: number; total: number; items: SetupItem[] }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const next = items.find((item) => !item.done);
  if (total <= 0 || done >= total || !next) return null;
  const radius = (RING - STROKE) / 2;
  const around = 2 * Math.PI * radius;
  const share = Math.max(0, Math.min(1, done / total));
  return (
    <HubCard style={styles.card}>
      <View style={styles.top}>
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={t('{done} of {total} done', { done, total })}
          accessibilityValue={{ min: 0, max: total, now: done }}
          style={styles.ring}
        >
          <Svg width={RING} height={RING} style={styles.ringArt}>
            <Circle cx={RING / 2} cy={RING / 2} r={radius} stroke={colors.discStrong} strokeWidth={STROKE} fill="none" />
            <Circle
              cx={RING / 2}
              cy={RING / 2}
              r={radius}
              stroke={colors.red}
              strokeWidth={STROKE}
              strokeLinecap="round"
              fill="none"
              strokeDasharray={`${around * share} ${around}`}
              transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
            />
          </Svg>
          <T num size={13} weight={500}>{`${done}/${total}`}</T>
        </View>
        <View style={styles.flex}>
          <T size={17} lh={22} tracking={-0.01}>
            {t('Finish your garage')}
          </T>
          <T size={13} lh={18} color={colors.dim}>
            {t('Complete garages get more bookings')}
          </T>
        </View>
      </View>
      <Tap feel="row" accessibilityRole="link" accessibilityLabel={next.label} onPress={() => go(next.route)} style={styles.next}>
        <View style={styles.dot} />
        <T size={15} lh={20} numberOfLines={2} style={styles.flex}>
          {next.label}
        </T>
        <IconChevronRight size={18} stroke={1.6} color={colors.dim} />
      </Tap>
    </HubCard>
  );
}

const useStyles = createStyles((c) => ({
  card: { padding: 18, gap: 14 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  ring: { width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
  ringArt: { position: 'absolute', top: 0, left: 0 },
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
