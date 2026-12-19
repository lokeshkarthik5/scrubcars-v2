import { useT } from '@repo/core/i18n';
import { initials } from '@repo/core/garage-book';
import { greetingFor } from '@repo/core/vendor-stats';
import { LinearGradient } from 'expo-linear-gradient';
import { Image, StyleSheet, View } from 'react-native';

import { Tap } from '@repo/native-ui/motion';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';

import { GarageStatus } from '@/components/garage-status';
import { go } from '@/lib/nav';

/**
 * Home's top row in the customer app's look (its HomeHeader): the garage's logo or initials
 * in the 40 pt gradient disc, opening the Garage profile; "Good morning" over the garage's
 * name; and on the right whether it is open, or paused, as a pill. No bell: the garage app has
 * no inbox for it to open (when push is off, "Alerts: Off" under the pill opens its setting).
 */
export function HomeHeader({
  name,
  logoUrl,
  paused,
  now,
}: {
  name: string;
  logoUrl: string | null;
  paused: boolean;
  now: number;
}) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.header}>
      <Tap
        feel="row"
        accessibilityRole="link"
        accessibilityLabel={t('{name}, open Garage profile', { name })}
        onPress={() => go('/profile')}
        style={styles.left}
      >
        <View style={styles.avatar}>
          <LinearGradient colors={[colors.avatarFrom, colors.avatarTo]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.avatarFill}>
            <T size={15} weight={500}>
              {initials(name)}
            </T>
            {logoUrl ? <Image source={{ uri: logoUrl }} resizeMode="cover" style={StyleSheet.absoluteFill} /> : null}
          </LinearGradient>
        </View>
        <View style={styles.shrink}>
          <T size={13} lh={18} color={colors.dim}>
            {greetingFor(new Date(now))}
          </T>
          <T size={17} lh={22} tracking={-0.01} numberOfLines={1}>
            {name}
          </T>
        </View>
      </Tap>
      <GarageStatus pill paused={paused} />
    </View>
  );
}

const useStyles = createStyles(() => ({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: 6, paddingBottom: 2 },
  left: { flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1, minWidth: 0 },
  avatar: { width: 40, height: 40, borderRadius: 20, overflow: 'hidden' },
  avatarFill: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  shrink: { flexShrink: 1, minWidth: 0 },
}));
