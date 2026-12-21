/**
 * The glass's tint on Android. expo-blur draws no blur there (a real one needs every screen
 * wrapped in a BlurTargetView), so the see-through tint alone let words behind a top bar, the
 * tab bar or a docked button read through it. Android closes most of the gap instead: alpha
 * a becomes 1 − (1 − a) × 0.35, so 0.72 → 0.9 and 0.55 → 0.84, near what the blur shows on
 * iOS. Anything but rgba() comes back as it is.
 */
export function androidGlassFill(color: string): string {
  const m = /^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/.exec(color.trim());
  if (!m) return color;
  const alpha = Math.min(1, Math.max(0, Number(m[4])));
  const solid = Math.round((1 - (1 - alpha) * 0.35) * 100) / 100;
  return `rgba(${m[1]},${m[2]},${m[3]},${solid})`;
}
