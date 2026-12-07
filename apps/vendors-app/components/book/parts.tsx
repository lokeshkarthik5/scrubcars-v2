import type { BookJob } from '@repo/core/api/garage-book';
import { carName, detlioJobStatus, initials, jobTime, ownJobStatus, type StatusTone } from '@repo/core/garage-book';
import { t as translateNow, useT } from '@repo/core/i18n';
import { formatIndianPlate, washGaugeAngle, washGaugeShare } from '@repo/core/moments';
import { type Href, router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, type StyleProp, TextInput, type TextInputProps, View, type ViewStyle } from 'react-native';

import { Edge, Pearl, Raised, Recessed, RedLight } from '@repo/native-ui/finish';
import { IconChevronLeft, IconMinus, IconPlus, IconX } from '@repo/native-ui/icons';
import { PressScale } from '@repo/native-ui/motion';
import { PlateDrawing } from '@repo/native-ui/number-plate';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';
import { WashGaugeDial } from '@repo/native-ui/wash-gauge';

import { compactCount } from '@/lib/enquiry-channels-view';

/**
 * The parts every Garage Book screen of the app is built from: the native twins of the web
 * portal's components/book/parts.tsx, drawn as the approved mockup draws them (SPEC.md; the
 * finish of PR #120). Read the web file first when changing one.
 */

export const go = (path: string) => router.push(path as Href);

/** The tone colours of a job's status line, as the web's. */
export const TONE: Record<StatusTone, string> = {
  done: '#4ADE80',
  working: '#8DB8FF',
  owed: '#FF8A95',
  quiet: '#A8A8B2',
};

export function Overline({ children, red }: { children: ReactNode; red?: boolean }) {
  const colors = useColors();
  return (
    <T variant="over" color={red ? '#FF8A95' : colors.textMuted}>
      {children}
    </T>
  );
}

/** A page title with a raised Back (or Close) button and a quiet line under it. */
export function BackHeader({
  title,
  sub,
  right,
  close = false,
  onBack,
}: {
  title: string;
  /** A quiet line, or (an enquiry's "Call · New") a row of its own. */
  sub?: ReactNode;
  right?: ReactNode;
  close?: boolean;
  onBack?: () => void;
}) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.header}>
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={close ? t('Close') : t('Back')}
        onPress={onBack ?? (() => (router.canGoBack() ? router.back() : go('/home')))}
      >
        <Raised radius={12} style={styles.square}>
          {close ? <IconX size={18} /> : <IconChevronLeft size={20} />}
        </Raised>
      </PressScale>
      <View style={styles.flex}>
        <T accessibilityRole="header" variant="title" numberOfLines={1}>
          {title}
        </T>
        {typeof sub === 'string' ? (
          sub ? (
            <T variant="t4" weight={400} color={colors.textSecondary} numberOfLines={1}>
              {sub}
            </T>
          ) : null
        ) : (
          sub
        )}
      </View>
      {right}
    </View>
  );
}

/**
 * All / Detlio / My own, and the other recessed switches (When, Payment). The label and each
 * option's label are English (msg), translated here.
 */
export function Seg<V extends string>({
  label,
  value,
  options,
  onChange,
  compact = false,
}: {
  label: string;
  value: V;
  options: ReadonlyArray<{ value: V; label: string; count?: number }>;
  onChange: (value: V) => void;
  /**
   * One line whatever the width (Enquiries' four tabs at 375pt; the web's .gb-seg--compact):
   * smaller type, tighter padding, a long label cut short, counts over 99 as 99+.
   */
  compact?: boolean;
}) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const size = compact ? 12 : 13;
  return (
    <Recessed radius={18} accessibilityLabel={t(label)} innerStyle={[styles.seg, compact && styles.segCompact]}>
      {options.map((option) => {
        const on = option.value === value;
        const label = (
          <View style={compact ? styles.segLabelCompact : styles.segLabel}>
            <T size={size} weight={on ? 600 : 500} color={on ? colors.textPrimary : colors.textSecondary} numberOfLines={compact ? 1 : undefined} style={compact ? styles.shrink : undefined}>
              {t(option.label)}
            </T>
            {option.count !== undefined ? (
              <T num size={size} weight={600} color={on ? colors.textSecondary : colors.textMuted} numberOfLines={compact ? 1 : undefined}>
                {compact ? compactCount(option.count) : option.count}
              </T>
            ) : null}
          </View>
        );
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(option.value)}
            style={[styles.segCell, compact && styles.segCellCompact]}
          >
            {on ? (
              <Raised radius={14} style={styles.segOn} innerStyle={styles.segOnInner}>
                {label}
                <RedLight width={22} style={styles.segLight} />
              </Raised>
            ) : (
              label
            )}
          </Pressable>
        );
      })}
    </Recessed>
  );
}

export function Tag({ detlio, children }: { detlio?: boolean; children?: string }) {
  const styles = useStyles();
  return detlio ? (
    <View style={styles.tagD}>
      <T size={10} weight={700} tracking={0.06} color="#FF8A95">
        DETLIO
      </T>
    </View>
  ) : (
    <View style={styles.tagO}>
      <T size={11} weight={500} color="#C8C8D0">
        {children}
      </T>
    </View>
  );
}

export function jobLine(job: BookJob): string {
  const labels = job.lines.map((line) => ('qty' in line && line.qty > 1 ? `${line.label} ×${line.qty}` : line.label)).join(', ');
  return [labels, job.car?.model || carName(job.car)].filter(Boolean).join(' · ');
}

export function jobStatus(job: BookJob) {
  if (job.source === 'own' && job.pending) return { text: translateNow('Waiting to send · no signal'), tone: 'owed' as const };
  return job.source === 'own'
    ? ownJobStatus({ status: job.status, payment: job.payment, visitNumber: job.visitNumber, totalPaise: job.totalPaise })
    : detlioJobStatus({ status: job.status, paymentMethod: job.paymentMethod, amount: job.amount, noFeeInspection: job.noFeeInspection });
}

/** One job on Today and Jobs: time, who, DETLIO, Walk-in or From your link, what, who did it, and how it stands. */
export function JobCard({ job, onPress }: { job: BookJob; onPress: () => void }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const status = jobStatus(job);
  return (
    <PressScale accessibilityRole="button" accessibilityLabel={`${jobTime(job.scheduledAt)}, ${job.name}`} onPress={onPress}>
      <Edge radius={18} innerStyle={styles.job}>
        <T num size={17} weight={600} lh={22} style={styles.jobTime}>
          {jobTime(job.scheduledAt)}
        </T>
        <View style={styles.flex}>
          <View style={styles.jobName}>
            <T variant="t3" weight={600} numberOfLines={1} style={styles.shrink}>
              {job.name}
            </T>
            {job.source === 'detlio' ? <Tag detlio /> : <Tag>{job.origin === 'link' ? t('From your link') : t('Walk-in')}</Tag>}
          </View>
          <T variant="t4" weight={400} color={colors.textSecondary} numberOfLines={1} style={styles.jobLine}>
            {jobLine(job)}
          </T>
          {job.workers && job.workers.length > 0 ? (
            <T size={12} color={colors.textSecondary} numberOfLines={1} style={styles.jobLine}>
              {t('By {names}', { names: job.workers.map((worker) => worker.name.split(' ')[0] ?? worker.name).join(', ') })}
            </T>
          ) : null}
          {status ? (
            <T size={12} weight={600} color={TONE[status.tone]} style={styles.jobStatus}>
              {status.text}
            </T>
          ) : null}
        </View>
      </Edge>
    </PressScale>
  );
}

export function Tile({ label, value, sub, style }: { label: string; value: ReactNode; sub?: string; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Edge radius={22} style={[styles.tile, style]} innerStyle={styles.tileInner}>
      <Overline>{label}</Overline>
      {typeof value === 'string' || typeof value === 'number' ? (
        <T num size={24} weight={600} lh={30} style={styles.tileValue}>
          {String(value)}
        </T>
      ) : (
        <View style={styles.tileValue}>{value}</View>
      )}
      {sub ? (
        <T size={12} color={colors.textSecondary} numberOfLines={1}>
          {sub}
        </T>
      ) : null}
    </Edge>
  );
}

/** A two-line pick from the price list, its red light waiting or on. */
export function PickTile({ title, sub, on, onPress }: { title: string; sub: string; on: boolean; onPress: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <PressScale accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={styles.pickCell}>
      <Raised radius={18} innerStyle={styles.pick}>
        <T size={14} weight={600} numberOfLines={1}>
          {title}
        </T>
        {/* Two lines: one cut "People who asked, not booked" short on a phone. */}
        <T size={12} color={colors.textSecondary} numberOfLines={2}>
          {sub}
        </T>
        <RedLight state={on ? 'on' : 'dim'} style={styles.pickLight} />
      </Raised>
    </PressScale>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (next: boolean) => void; label: string }) {
  const styles = useStyles();
  return (
    // A 44-point touch around the 28-point track.
    <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked }} onPress={() => onChange(!checked)} hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}>
      <Recessed radius={14} style={styles.switch}>
        {checked ? <RedLight width={12} style={styles.switchLight} /> : null}
        <View style={[styles.knob, checked && styles.knobOn]}>
          <Pearl size={24} />
        </View>
      </Recessed>
    </Pressable>
  );
}

export function Disc({ name, size = 40 }: { name: string; size?: number }) {
  const styles = useStyles();
  return (
    <View style={[styles.disc, { width: size, height: size, borderRadius: size / 2 }]}>
      <T size={13} weight={600} color="#D4D4DA">
        {initials(name)}
      </T>
    </View>
  );
}

export function IconWell({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.well}>{children}</View>;
}

export function Footnote({ children }: { children: ReactNode }) {
  const colors = useColors();
  return (
    <T size={12} lh={17} color={colors.textSecondary}>
      {children}
    </T>
  );
}

export function Empty({ children }: { children: string }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Edge radius={18} innerStyle={styles.empty}>
      <T variant="t4" weight={400} color={colors.textSecondary}>
        {children}
      </T>
    </Edge>
  );
}

/** A raised button of the finish (never the red one). */
export function RaisedButton({
  label,
  onPress,
  disabled,
  height = 48,
  radius = 18,
  icon,
  style,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  height?: number;
  radius?: number;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    // A short button (36, 40) still takes a 44-point touch.
    <PressScale accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} hitSlop={height < 44 ? Math.ceil((44 - height) / 2) : undefined} style={style}>
      <Raised radius={radius} style={{ height }} innerStyle={styles.raisedButton}>
        {icon}
        {/* One line in its fixed height: a long Tamil label is set smaller, never cut or spilled. */}
        <T size={height <= 40 ? 13 : 14} weight={600} color={disabled ? colors.textMuted : colors.textPrimary} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={styles.shrink}>
          {label}
        </T>
      </Raised>
    </PressScale>
  );
}

/** A recessed text field of the finish, with an icon before it if given. */
export function BookInput(props: TextInputProps & { height?: number; leading?: ReactNode }) {
  const colors = useColors();
  const styles = useStyles();
  const { height = 48, style, leading, ...rest } = props;
  return (
    <Recessed radius={18} style={[{ height }, style as StyleProp<ViewStyle>]} innerStyle={styles.inputWrap}>
      {leading}
      <TextInput placeholderTextColor="#8A8A94" style={[styles.input, { color: colors.textPrimary }]} {...rest} />
    </Recessed>
  );
}

/** The car's plate, as core lays it out. */
export function Plate({ plate, size = 'sm' }: { plate: string; size?: 'sm' | 'md' }) {
  return <PlateDrawing text={formatIndianPlate(plate)} size={size} />;
}

/** The customer app's wash gauge (moment 8), read with core's washGaugeAngle and washGaugeShare. */
export function CarGauge({ days, interval, over }: { days: number | null; interval: number; over: boolean }) {
  return <WashGaugeDial angle={washGaugeAngle(days, interval)} share={washGaugeShare(days, interval)} over={over} />;
}

// ─── Stages 2 and 3 (0074) ───────────────────────────────────────────────────

/** Running low and "needs a look": calm amber words, never a glow. */
export const AMBER = '#F5C46B';
export const OK = '#4ADE80';

/** The small raised "+ Add" beside a page title. */
export function AddButton({ label, onPress, accessibilityLabel }: { label: string; onPress: () => void; accessibilityLabel?: string }) {
  const styles = useStyles();
  return (
    <PressScale accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} onPress={onPress} hitSlop={2}>
      <Raised radius={12} style={styles.addButton} innerStyle={styles.addInner}>
        <IconPlus size={16} />
        <T size={13} weight={600} numberOfLines={1}>
          {label}
        </T>
      </Raised>
    </PressScale>
  );
}

/** A raised pill: an expense category with its sum, or a choice (GPay) whose words light when on. */
export function Chip({ label, figure, on, onPress }: { label: string; figure?: string; on?: boolean; onPress?: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  const body = (
    <Raised radius={999} style={styles.chip} innerStyle={styles.chipInner}>
      <T size={13} weight={on ? 600 : 500} color={on === false ? colors.textSecondary : colors.textPrimary} numberOfLines={1}>
        {label}
      </T>
      {figure ? (
        <T num size={13} weight={600} color="#D4D4DA">
          {figure}
        </T>
      ) : null}
    </Raised>
  );
  if (!onPress) return body;
  return (
    <PressScale accessibilityRole="button" accessibilityState={{ selected: Boolean(on) }} accessibilityLabel={label} onPress={onPress} style={styles.chipTarget}>
      {body}
    </PressScale>
  );
}

/** A name, chosen or not, with its red light under it ("Done by" Arun). At least 44 high. */
export function LitChoice({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <PressScale accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={styles.litCell}>
      <Raised radius={14} innerStyle={styles.lit}>
        <T size={13} weight={on ? 600 : 500} color={on ? colors.textPrimary : colors.textSecondary} numberOfLines={1}>
          {label}
        </T>
        <RedLight state={on ? 'on' : 'dim'} width={18} />
      </Raised>
    </PressScale>
  );
}

/** − 150 +: a recessed stepper. The labels say what each side does ("Less", "Fewer"). */
export function Stepper({
  value,
  onLess,
  onMore,
  lessLabel,
  moreLabel,
  disabled,
}: {
  value: string;
  onLess: () => void;
  onMore: () => void;
  lessLabel: string;
  moreLabel: string;
  disabled?: boolean;
}) {
  const styles = useStyles();
  return (
    <Recessed radius={12} innerStyle={styles.stepper}>
      <Pressable accessibilityRole="button" accessibilityLabel={lessLabel} disabled={disabled} onPress={onLess} hitSlop={6} style={styles.stepButton}>
        <IconMinus size={16} color="#D4D4DA" />
      </Pressable>
      <T num size={14} weight={600} align="center" style={styles.stepValue}>
        {value}
      </T>
      <Pressable accessibilityRole="button" accessibilityLabel={moreLabel} disabled={disabled} onPress={onMore} hitSlop={6} style={styles.stepButton}>
        <IconPlus size={16} color="#D4D4DA" />
      </Pressable>
    </Recessed>
  );
}

/** A list row on a hairline, as the mockups' `.row`. */
export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  return <View style={[styles.row, style]}>{children}</View>;
}

/** A setting with a switch: its name, a quiet line, and the finish's switch. */
export function SwitchRow({ title, sub, checked, onChange }: { title: string; sub?: string; checked: boolean; onChange: (next: boolean) => void }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Row>
      <View style={styles.flex}>
        <T size={14} weight={600}>
          {title}
        </T>
        {sub ? (
          <T size={12} color={colors.textSecondary}>
            {sub}
          </T>
        ) : null}
      </View>
      <Switch checked={checked} onChange={onChange} label={title} />
    </Row>
  );
}

/** A form field's name above it. */
export function FieldLabel({ children }: { children: string }) {
  return (
    <T variant="t4" weight={600} color="#D4D4DA">
      {children}
    </T>
  );
}

/** The silver NEW tag on a Business tile. */
export function NewBadge() {
  const t = useT();
  const styles = useStyles();
  return (
    <View style={styles.newBadge} accessibilityLabel={t('New')}>
      <T size={9} weight={700} tracking={0.08} color="#0A0A0B">
        {t('NEW')}
      </T>
    </View>
  );
}

export const useStyles = createStyles((c) => ({
  addButton: { height: 40 },
  addInner: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12 },
  chipTarget: { minHeight: 44, justifyContent: 'center' },
  chip: { height: 32 },
  chipInner: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12 },
  litCell: { flexGrow: 1, flexBasis: '30%', minWidth: 88 },
  lit: { minHeight: 44, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 6 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 2, padding: 2 },
  stepButton: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  stepValue: { minWidth: 28 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#1D1D23' },
  newBadge: { paddingHorizontal: 5, paddingVertical: 2, borderRadius: 5, backgroundColor: '#D4D7DE' },
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  square: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  seg: { flexDirection: 'row', padding: 4, gap: 4 },
  // At least 38; a longer Tamil option wraps to two lines inside it.
  segCell: { flex: 1, minHeight: 38, paddingVertical: 4, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  segLabel: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', columnGap: 4 },
  segCompact: { gap: 2 },
  segCellCompact: { minHeight: 44, paddingHorizontal: 3 },
  segLabelCompact: { flexDirection: 'row', flexWrap: 'nowrap', justifyContent: 'center', alignItems: 'center', columnGap: 3, maxWidth: '100%' },
  segOn: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  segOnInner: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  segLight: { position: 'absolute', bottom: 4, alignSelf: 'center' },
  tagD: {
    height: 20,
    paddingHorizontal: 7,
    borderRadius: 999,
    justifyContent: 'center',
    backgroundColor: 'rgba(228,0,43,0.13)',
    borderWidth: 1,
    borderColor: 'rgba(255,45,74,0.3)',
  },
  tagO: { height: 20, paddingHorizontal: 7, borderRadius: 999, justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  job: { flexDirection: 'row', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  jobTime: { width: 48 },
  jobName: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  jobLine: { marginTop: 2 },
  jobStatus: { marginTop: 4 },
  tile: { flex: 1 },
  tileInner: { paddingHorizontal: 14, paddingVertical: 12 },
  tileValue: { marginTop: 4 },
  pickCell: { width: '48.8%', flexGrow: 1, flexBasis: '45%' },
  pick: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8, gap: 2 },
  pickLight: { marginTop: 6, alignSelf: 'stretch', width: 'auto' },
  switch: { width: 48, height: 28 },
  switchLight: { position: 'absolute', left: 9, top: 12 },
  knob: { position: 'absolute', top: 2, left: 2 },
  knobOn: { left: 22 },
  disc: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#1B1B1F', borderWidth: 1, borderColor: 'rgba(255,255,255,0.05)' },
  well: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1B1B1F',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.05)',
  },
  empty: { paddingHorizontal: 16, paddingVertical: 16 },
  raisedButton: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 },
  inputWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 },
  input: { flex: 1, fontSize: 15, padding: 0 },
  canvasNote: { color: c.textSecondary },
}));
