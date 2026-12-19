import { useT } from '@repo/core/i18n';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';

/**
 * "4/6" in a red ring (Partner 1.0.1 P-08): how much of the garage is set up, on Home's
 * checklist card and at the top of Finish your garage. The ring fills with the share done.
 */
export function SetupRing({ done, total, size = 52, stroke = 4 }: { done: number; total: number; size?: number; stroke?: number }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const radius = (size - stroke) / 2;
  const around = 2 * Math.PI * radius;
  const share = total > 0 ? Math.max(0, Math.min(1, done / total)) : 0;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t('{done} of {total} done', { done, total })}
      accessibilityValue={{ min: 0, max: total, now: done }}
      style={[styles.ring, { width: size, height: size }]}
    >
      <Svg width={size} height={size} style={styles.art}>
        <Circle cx={size / 2} cy={size / 2} r={radius} stroke={colors.discStrong} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={colors.red}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${around * share} ${around}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <T num size={size >= 64 ? 16 : 13} weight={500}>{`${done}/${total}`}</T>
    </View>
  );
}

const useStyles = createStyles(() => ({
  ring: { alignItems: 'center', justifyContent: 'center' },
  art: { position: 'absolute', top: 0, left: 0 },
}));
