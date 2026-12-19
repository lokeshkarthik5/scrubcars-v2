import { useT } from '@repo/core/i18n';
import { parseServiceDescription } from '@repo/core/service-points';
import { View } from 'react-native';

import { IconCheck } from '@repo/native-ui/icons';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';

/**
 * "Customers will see" (1.0.1 P-13): the description as the customer app lays it out, read by
 * the same parser (core's service-points): the intro, a tick per point, then the note. Nothing
 * while the box is empty.
 */
export function DescriptionPreview({ text }: { text: string }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  if (!text.trim()) return null;
  const { intro, points, note } = parseServiceDescription(text);
  return (
    <View accessibilityLabel={t('Customers will see')} style={styles.box}>
      <T size={12} lh={16} weight={500} color={colors.dim}>
        {t('Customers will see')}
      </T>
      {intro ? (
        <T size={14} lh={20} color={colors.textSoft}>
          {intro}
        </T>
      ) : null}
      {points.length > 0 ? (
        <View style={styles.points}>
          {points.map((point, i) => (
            <View key={`${i}-${point}`} style={styles.point}>
              <IconCheck size={15} stroke={1.8} color={colors.success} />
              <T size={14} lh={20} style={styles.flex}>
                {point}
              </T>
            </View>
          ))}
        </View>
      ) : null}
      {note ? (
        <T size={13} lh={18} color={colors.dim}>
          {note}
        </T>
      ) : null}
    </View>
  );
}

const useStyles = createStyles((c) => ({
  box: { gap: 8, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.disc },
  points: { gap: 6 },
  point: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  flex: { flex: 1, minWidth: 0 },
}));
