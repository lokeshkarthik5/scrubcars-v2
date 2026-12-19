import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';

import { ScButton } from '@repo/native-ui/button';
import { IconArrowUpRight } from '@repo/native-ui/icons';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors, useTheme } from '@repo/native-ui/theme';

// The customer app's default car (packages/core car-images.ts), 898 × 262.
const CAR = require('../../assets/cars/car-default.png');
const HEIGHT = 312;
const TYRE_LINE = 222;

/**
 * Home's hero, "money first" (1.0.1 option A), built as the customer app's CarHero: the
 * graphite stage with its soft light, a quiet label over one large light figure (what was
 * taken today, or today's jobs when the money is not the reader's), the split under it, a
 * customer's car on the stage, and the red pill at the foot.
 */
export function MoneyHero({
  label,
  figure,
  line,
  cta,
  onCta,
  accessibilityLabel,
}: {
  label: string;
  figure: ReactNode;
  line?: string | null;
  cta: string;
  onCta: () => void;
  accessibilityLabel: string;
}) {
  const colors = useColors();
  const styles = useStyles();
  const { width: screen } = useWindowDimensions();
  const width = screen - 32;
  const pictureWidth = Math.min(width * 0.84, 320);
  const pictureHeight = (pictureWidth * 262) / 898;
  return (
    <View style={[styles.hero, { height: HEIGHT }]}>
      <Stage width={width} />
      <View accessible accessibilityLabel={accessibilityLabel} style={styles.head}>
        <T size={13} color={colors.dim}>
          {label}
        </T>
        <View style={styles.figure}>{figure}</View>
        {line ? (
          <T num size={13} lh={18} numberOfLines={1} color={colors.dim}>
            {line}
          </T>
        ) : null}
      </View>
      <Contact top={TYRE_LINE - 8} left={width * 0.14} right={width * 0.14} />
      <Image
        source={CAR}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
        style={{
          position: 'absolute',
          top: TYRE_LINE - pictureHeight * 0.94,
          left: (width - pictureWidth) / 2,
          width: pictureWidth,
          height: pictureHeight,
        }}
      />
      <View style={styles.cta}>
        <ScButton variant="hero" pressGlow onPress={onCta} accessibilityLabel={cta}>
          <T size={15} weight={500} lh={20} color={colors.white}>
            {cta}
          </T>
          <IconArrowUpRight size={17} stroke={1.5} color={colors.white} />
        </ScButton>
      </View>
    </View>
  );
}

/** The large light figure, as the customer hero's title. */
export function HeroFigure({ children }: { children: ReactNode }) {
  return (
    <T num size={40} weight={300} lh={44} tracking={-0.03} numberOfLines={1}>
      {children}
    </T>
  );
}

function Stage({ width }: { width: number }) {
  const colors = useColors();
  const { scheme } = useTheme();
  const light = scheme === 'light';
  const top = 96;
  const height = 180;
  return (
    <>
      <LinearGradient
        colors={[colors.stage[0], colors.stage[1], colors.stage[2]]}
        locations={light ? [0, 0.58, 1] : [0, 0.55, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top, height }}>
        <Svg width={width} height={height}>
          <Defs>
            <RadialGradient id={`garage-stage-${scheme}`} cx="50%" cy={light ? '78%' : '56%'} rx="60%" ry={light ? '40%' : '48%'}>
              <Stop offset="0" stopColor={colors.stageGlow} stopOpacity={light ? 0.1 : 0.15} />
              <Stop offset={light ? '0.6' : '0.55'} stopColor={colors.stageGlow} stopOpacity={light ? 0.03 : 0.04} />
              <Stop offset={light ? '0.78' : '0.75'} stopColor={colors.stageGlow} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Ellipse cx={width / 2} cy={height * (light ? 0.78 : 0.56)} rx={width * 0.6} ry={height * 0.6} fill={`url(#garage-stage-${scheme})`} />
        </Svg>
      </View>
    </>
  );
}

function Contact({ top, left, right }: { top: number; left: number; right: number }) {
  const colors = useColors();
  const { scheme } = useTheme();
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top, left, right, height: 16 }}>
      <Svg width="100%" height={16}>
        <Defs>
          <RadialGradient id={`garage-contact-${scheme}`} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={colors.stageContact} stopOpacity={scheme === 'light' ? 0.28 : 0.65} />
            <Stop offset="1" stopColor={colors.stageContact} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse cx="50%" cy={8} rx="50%" ry={8} fill={`url(#garage-contact-${scheme})`} />
      </Svg>
    </View>
  );
}

const useStyles = createStyles((c) => ({
  hero: { overflow: 'hidden', borderRadius: 28, borderWidth: 1, borderColor: c.line },
  head: { paddingTop: 20, paddingHorizontal: 20, gap: 4 },
  figure: { marginTop: 2, marginBottom: 2 },
  cta: { position: 'absolute', left: 12, right: 12, bottom: 12 },
}));
