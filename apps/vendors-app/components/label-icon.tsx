import type { ComponentType } from 'react';
import { useColors } from '@repo/native-ui/theme';

/** An icon in the form-label colour: soft white on dark, near-black on light, so it shows on either disc. */
export function LabelIcon({ icon: Icon, size }: { icon: ComponentType<{ size?: number; color?: string }>; size: number }) {
  const colors = useColors();
  return <Icon size={size} color={colors.label} />;
}
