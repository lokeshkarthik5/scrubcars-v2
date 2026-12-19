import { inspectionApproxAmount } from '@repo/core/pricing';
import { View } from 'react-native';

import { useT } from '@repo/core/i18n';
import { ScInput } from '@repo/native-ui/inputs';
import { HubCard } from '@repo/native-ui/primitives';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';
import { approxInvalid, approxMaxProblem, sanitizeDecimal } from '@/lib/service-form';

import { FieldLabel } from './section-title';

/**
 * The price boxes of an On inspection service (0073), as the portal draws them
 * (apps/vendors/components/inspection-price-fields.tsx): the inspection fee, optional
 * (empty is a free inspection), then the likely price after inspection as a range (0090,
 * P-09; mockup "Edit service"): From and Up to, both optional, and a small "Customers will
 * see" card with what the customer apps show. What they pay when booking is unchanged:
 * the fee, or nothing; the final bill comes after the inspection. Without `approxMax`
 * (onboarding, as the portal's) it is the one approx box, and no preview.
 */
export function InspectionPriceFields({
  name,
  fee,
  approx,
  approxMax,
  onFee,
  onApprox,
  onApproxMax,
}: {
  /** The service's name, for the preview. */
  name?: string;
  fee: string;
  approx: string;
  /** The range's top, "Up to" (0090). Left out: the one approx box. */
  approxMax?: string;
  onFee: (value: string) => void;
  onApprox: (value: string) => void;
  onApproxMax?: (value: string) => void;
}) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const invalid = approxInvalid(approx);
  const ranged = approxMax !== undefined && onApproxMax !== undefined;
  const topProblem = ranged ? approxMaxProblem(approx, approxMax) : null;
  const error = invalid
    ? t('Enter an approx price above ₹0, or leave it empty.')
    : topProblem === 'invalid'
      ? t('Enter an “Up to” price above ₹0, or leave it empty.')
      : topProblem === 'too_big'
        ? t('“Up to” can be at most ₹1,00,00,000.')
        : topProblem === 'needs_from'
          ? t('Add the “From” price first.')
          : topProblem === 'below'
            ? t('“Up to” can’t be less than “From”.')
            : null;
  const feeValue = Number(fee) > 0 ? Number(fee) : 0;
  const range = inspectionApproxAmount({
    pricingType: 'on_inspection',
    price: feeValue,
    approxPrice: Number(approx) > 0 ? Number(approx) : null,
    approxPriceMax: ranged && Number(approxMax) > 0 ? Number(approxMax) : null,
  });
  return (
    <View style={styles.group}>
      <ScInput
        label={t('Inspection fee (optional)')}
        keyboardType="decimal-pad"
        numeric
        value={fee}
        onChangeText={(text) => onFee(sanitizeDecimal(text))}
      />
      {ranged ? (
        <>
          <FieldLabel>{t('Likely price after inspection')}</FieldLabel>
          <View style={styles.range}>
            <View style={styles.box}>
              <ScInput
                label={t('From')}
                keyboardType="decimal-pad"
                numeric
                value={approx}
                onChangeText={(text) => onApprox(sanitizeDecimal(text))}
              />
            </View>
            <T size={13} color={colors.textMuted} style={styles.to}>
              {t('to')}
            </T>
            <View style={styles.box}>
              <ScInput
                label={t('Up to')}
                keyboardType="decimal-pad"
                numeric
                value={approxMax}
                onChangeText={(text) => onApproxMax(sanitizeDecimal(text))}
              />
            </View>
          </View>
        </>
      ) : (
        <ScInput
          label={t('Approx price (optional)')}
          keyboardType="decimal-pad"
          numeric
          value={approx}
          onChangeText={(text) => onApprox(sanitizeDecimal(text))}
        />
      )}
      {error ? (
        <T accessibilityRole="alert" size={11} color={colors.error}>
          {error}
        </T>
      ) : (
        <T size={11} color={colors.textMuted}>
          {t('Leave the fee empty for a free inspection. The approx price is only a guide; you send the final bill after seeing the car.')}
        </T>
      )}
      {ranged ? (
        <>
          <FieldLabel>{t('Customers will see')}</FieldLabel>
          <HubCard radius={18} style={styles.preview} accessibilityLabel={t('Customers will see')}>
            <T size={15} weight={600} numberOfLines={1}>
              {name?.trim() || t('Your service')}
            </T>
            <View style={styles.previewLine}>
              <T size={13} color={colors.textSecondary} style={styles.flex}>
                {feeValue > 0 ? t('₹{price} inspection', { price: feeValue }) : t('Free inspection')}
              </T>
              <T num size={15} weight={600}>
                {range ?? t('Price on inspection')}
              </T>
            </View>
            <T size={12} color={colors.textSecondary}>
              {t('Final price after the garage inspects your car')}
            </T>
          </HubCard>
        </>
      ) : null}
    </View>
  );
}

// The web's `flex flex-col gap-2`.
const useStyles = createStyles(() => ({
  group: { gap: 8 },
  range: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  box: { flex: 1, minWidth: 0 },
  to: { paddingBottom: 16 },
  flex: { flex: 1, minWidth: 0 },
  preview: { padding: 14, gap: 4 },
  previewLine: { flexDirection: 'row', alignItems: 'center', gap: 12 },
}));
