import type { Enquiry, EnquiryPerson } from '@repo/core/api/enquiries';
import { useEnquiryPeople } from '@repo/core/api/hooks/use-enquiries';
import {
  ENQUIRY_LIMITS,
  LOST_REASON_LABELS,
  LOST_REASONS,
  enquiryWho,
  followUpAt,
  sinceWords,
  sourceGroup,
  sourceLabel,
  whenWords,
  type EnquirySource,
  type FollowUpChoice,
  type LostReason,
  type SourceGroup,
} from '@repo/core/enquiries';
import { istDateKey } from '@repo/core/garage-book';
import { useT } from '@repo/core/i18n';
import { type Href, router } from 'expo-router';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';

import { Edge, Raised, RedLight } from '@repo/native-ui/finish';
import {
  IconBrandInstagram,
  IconBrandWhatsapp,
  IconChevronDown,
  IconMessageCircle,
  IconPhone,
  IconShare,
  IconUsers,
  type IconProps,
} from '@repo/native-ui/icons';
import { PressScale } from '@repo/native-ui/motion';
import { ScSheet } from '@repo/native-ui/sheet';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';

import { AppShell } from '@/components/app-shell';
import { go, RaisedButton } from '@/components/book/parts';
import { DateField } from '@/components/form-controls';
import { useEnquiriesOn } from '@/lib/enquiries';
import { firstName } from '@/lib/enquiries-view';

import { IconFileSpreadsheet, IconWalk } from './icons';

/**
 * The parts of the Enquiries screens (0088, part A): the native twins of the web's
 * components/enquiries/parts.tsx, drawn with Garage Book's finish (the mockup,
 * reference/mockups/enquiries). Read the web file first when changing one.
 */

/**
 * An Enquiries screen: the app's shell. With Enquiries off (the server's ENQUIRIES or
 * GARAGE_BOOK) it is never shown: Home instead.
 */
export function EnquiryScreen({ children, gap = 16, footer, hasNav = true }: { children: ReactNode; gap?: number; footer?: ReactNode; hasNav?: boolean }) {
  const { on, known } = useEnquiriesOn();
  useEffect(() => {
    if (known && !on) router.replace('/home' as Href);
  }, [known, on]);
  if (!on) return null;
  return (
    <AppShell gap={gap} footer={footer} hasNav={hasNav}>
      {children}
    </AppShell>
  );
}

/** Back from an enquiries screen: where it came from, else the given place (a push opens one with nothing behind it). */
export function backTo(path: string) {
  return () => (router.canGoBack() ? router.back() : router.replace(path as Href));
}

export const SOURCE_ICONS: Record<SourceGroup, (props: IconProps) => ReactElement> = {
  instagram: IconBrandInstagram,
  whatsapp: IconBrandWhatsapp,
  call: IconPhone,
  walk_in: IconWalk,
  referral: IconUsers,
  other: IconMessageCircle,
  import: IconFileSpreadsheet,
  shared: IconShare,
};

const QUIET = '#A8A8B2';
const QUIETER = '#8E8E98';

/** "📞 Call": where it came from, small and grey, as on the card. */
export function SourceLine({ source }: { source: EnquirySource }) {
  const t = useT();
  const styles = useStyles();
  const Glyph = SOURCE_ICONS[sourceGroup(source)];
  return (
    <View style={styles.sourceLine}>
      <Glyph size={14} stroke={1.8} color={QUIET} />
      <T size={11.5} weight={500} color={QUIET} numberOfLines={1}>
        {t(sourceLabel(source))}
      </T>
    </View>
  );
}

/** The red dot of an enquiry nobody has opened yet. */
export function NewDot({ label }: { label?: string }) {
  const styles = useStyles();
  return label ? <View accessible accessibilityRole="image" accessibilityLabel={label} style={styles.dot} /> : <View accessibilityElementsHidden importantForAccessibility="no" style={styles.dot} />;
}

export function Pill({ children }: { children: string }) {
  const styles = useStyles();
  return (
    <View style={styles.pill}>
      <T size={11.5} color="#D4D4DA" numberOfLines={1}>
        {children}
      </T>
    </View>
  );
}

/** "2 min", "1 h", "Yesterday", "Sat 13 Dec": when a card came in. */
export function useSince() {
  const t = useT();
  return (iso: string, now: Date) => {
    const since = sinceWords(iso, now);
    if (since.kind === 'now') return t('just now');
    if (since.kind === 'min') return t('{count} min', { count: since.n ?? 0 });
    if (since.kind === 'hour') return t('{count} h', { count: since.n ?? 0 });
    if (since.kind === 'yesterday') return t('Yesterday');
    return since.day ?? '';
  };
}

/** "Today, 6 PM", "Tomorrow, 10 AM", "Sat 13 Dec, 10 AM". */
export function useWhen() {
  const t = useT();
  return (iso: string, now: Date) => whenWords(iso, now, { today: t('Today'), tomorrow: t('Tomorrow') });
}

/** The card's last line: the follow-up (amber once due), booked, or lost and why. */
function statusNote(enquiry: Enquiry, now: Date, t: ReturnType<typeof useT>, when: ReturnType<typeof useWhen>): { text: string; tone: string } | null {
  if (enquiry.status === 'booked') return { text: t('Booked'), tone: '#4ADE80' };
  if (enquiry.status === 'lost') return { text: enquiry.lostReason ? t('Lost: {reason}', { reason: t(LOST_REASON_LABELS[enquiry.lostReason]) }) : t('Lost'), tone: QUIETER };
  if (!enquiry.followUpAt) return null;
  const at = when(enquiry.followUpAt, now);
  const who = firstName(enquiry.assignee?.name);
  const text = who ? t('Follow up {when} · {name}', { when: at, name: who }) : t('Follow up {when}', { when: at });
  return { text, tone: enquiry.dueToday ? '#F5A524' : QUIETER };
}

/** One enquiry in the list, as the mockup's card: where from, who, what they said, its pills. */
export function EnquiryCard({ enquiry, now }: { enquiry: Enquiry; now: Date }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const since = useSince();
  const when = useWhen();
  const who = enquiryWho(enquiry) ?? t('No name yet');
  const said = enquiry.lastLine ?? enquiry.note;
  const note = statusNote(enquiry, now, t, when);
  const pills = [enquiry.car, enquiry.service, enquiry.wanted].filter((value): value is string => Boolean(value));
  return (
    <PressScale
      accessibilityRole="link"
      accessibilityLabel={who}
      testID="enquiry-card"
      onPress={() => go(`/book/enquiries/${enquiry.id}`)}
      style={enquiry.status === 'lost' ? styles.lost : undefined}
    >
      <Edge radius={22} innerStyle={styles.card}>
        <View style={styles.cardTop}>
          <SourceLine source={enquiry.source} />
          {!enquiry.seen ? <NewDot label={t('Not opened yet')} /> : null}
          <T size={12} color={QUIETER} style={styles.since}>
            {since(enquiry.lastMessageAt, now)}
          </T>
        </View>
        <T size={15} weight={600} numberOfLines={1}>
          {who}
        </T>
        {said ? (
          <T size={13.5} lh={18} color={QUIET} numberOfLines={2}>
            {said}
          </T>
        ) : null}
        {pills.length > 0 ? (
          <View style={styles.pills}>
            {pills.map((pill) => (
              <Pill key={pill}>{pill}</Pill>
            ))}
          </View>
        ) : null}
        {note ? (
          <T size={12} color={note.tone ?? colors.textSecondary}>
            {note.text}
          </T>
        ) : null}
      </Edge>
    </PressScale>
  );
}

/** A person's name with "(you)" for this seat. */
export function personName(person: EnquiryPerson, t: ReturnType<typeof useT>): string {
  return person.you ? t('{name} (you)', { name: person.name }) : person.name;
}

/** A raised row of a sheet: a title, a quiet line under it, and its red light when chosen. */
export function SheetChoice({ title, sub, on, onPress }: { title: string; sub?: string; on?: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <PressScale accessibilityRole="button" accessibilityState={on === undefined ? undefined : { selected: on }} accessibilityLabel={title} onPress={onPress}>
      <Raised radius={18} innerStyle={styles.choice}>
        <View style={styles.flex}>
          <T variant="t3" weight={600} numberOfLines={1}>
            {title}
          </T>
          {sub ? (
            <T size={12} color={QUIET}>
              {sub}
            </T>
          ) : null}
        </View>
        {on !== undefined ? <RedLight state={on ? 'on' : 'dim'} width={18} /> : null}
      </Raised>
    </PressScale>
  );
}

/**
 * Give to / Who follows up / Give the job to: the garage's seats and team, and Nobody. `value`
 * is the chosen ref ("seat:<id>", "member:<id>") or null.
 */
export function PeopleSheet({
  title,
  value,
  onPick,
  onClose,
  seatsOnly = false,
}: {
  title: string;
  value: string | null;
  onPick: (ref: string | null) => void;
  onClose: () => void;
  /** "Who follows up": a reminder goes to a seat, so the team without one isn't offered. */
  seatsOnly?: boolean;
}) {
  const t = useT();
  const styles = useStyles();
  const people = useEnquiryPeople();
  const list = (people.data?.people ?? []).filter((person) => !seatsOnly || person.kind === 'seat');
  return (
    <ScSheet open onClose={onClose} accessibilityLabel={title} horizontalPadding={16}>
      <View style={styles.sheet}>
        <T variant="t2" style={styles.sheetTitle}>
          {title}
        </T>
        {people.isError ? (
          <T variant="t4" weight={400} color={QUIET}>
            {t("Couldn't load your team. Try again.")}
          </T>
        ) : null}
        {list.map((person) => (
          <SheetChoice
            key={person.ref}
            title={personName(person, t)}
            sub={person.kind === 'seat' ? t('Gets it in the garage app') : t('In your team')}
            on={value === person.ref}
            onPress={() => onPick(person.ref)}
          />
        ))}
        <SheetChoice title={t('Nobody')} sub={t('Anyone in the garage can pick it up')} on={value === null} onPress={() => onPick(null)} />
      </View>
    </ScSheet>
  );
}

/** The chosen person's name, for the raised picker button. */
export function usePersonName(ref: string | null): string {
  const t = useT();
  const people = useEnquiryPeople();
  if (!ref) return t('Nobody');
  const person = people.data?.people.find((p) => p.ref === ref);
  return person ? personName(person, t) : '…';
}

/** The raised "Ravi ⌄" button that opens the people sheet. */
export function PickerButton({ label, onPress, accessibilityLabel }: { label: string; onPress: () => void; accessibilityLabel: string }) {
  const styles = useStyles();
  return (
    <PressScale accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityValue={{ text: label }} onPress={onPress} hitSlop={5} style={styles.pickerCell}>
      <Raised radius={12} style={styles.picker} innerStyle={styles.pickerInner}>
        <T size={13} weight={600} numberOfLines={1} style={styles.shrink}>
          {label}
        </T>
        <IconChevronDown size={14} stroke={1.8} />
      </Raised>
    </PressScale>
  );
}

/** A card with a title, a quiet line and a picker on its right: Who follows up, Give the job to. */
export function PickerCard({ title, sub, label, onPress }: { title: string; sub: string; label: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Edge radius={18} innerStyle={styles.pickerCard}>
      <View style={styles.flex}>
        <T variant="t3" weight={600}>
          {title}
        </T>
        <T size={12} color={QUIET}>
          {sub}
        </T>
      </View>
      <PickerButton label={label} accessibilityLabel={title} onPress={onPress} />
    </Edge>
  );
}

/** The last day a follow-up may be put on (the server's year ahead). */
export function lastFollowUpDay(now: Date): string {
  return istDateKey(new Date(now.getTime() + (ENQUIRY_LIMITS.followUpMaxDays - 1) * 86_400_000));
}

/** Later: this evening, tomorrow, a day picked, or no follow-up. */
export function FollowUpSheet({ hasOne, onPick, onClose }: { hasOne: boolean; onPick: (at: string | null) => void; onClose: () => void }) {
  const t = useT();
  const styles = useStyles();
  const now = new Date();
  const [day, setDay] = useState('');
  const pick = (choice: FollowUpChoice) => {
    const at = followUpAt(choice, new Date(), choice === 'pick' ? day : null);
    if (at) onPick(at);
  };
  return (
    <ScSheet open onClose={onClose} accessibilityLabel={t('Follow up')} horizontalPadding={16}>
      <View style={styles.sheet}>
        <T variant="t2">{t('Follow up')}</T>
        <T variant="t4" weight={400} color={QUIET} style={styles.sheetTitle}>
          {t('You get a reminder on your phone then.')}
        </T>
        <RaisedButton label={t('This evening')} onPress={() => pick('evening')} />
        <RaisedButton label={t('Tomorrow morning')} onPress={() => pick('tomorrow')} />
        <View style={styles.dayRow}>
          <View style={styles.flex}>
            <DateField value={day} onChange={setDay} min={istDateKey(now)} max={lastFollowUpDay(now)} placeholder={t('Pick a day')} />
          </View>
          <RaisedButton label={t('Set')} disabled={!day} onPress={() => pick('pick')} style={styles.set} />
        </View>
        {hasOne ? (
          <T variant="t4" weight={500} color="#FF8A95" align="center" accessibilityRole="button" onPress={() => onPick(null)} style={styles.quietButton}>
            {t('No follow-up')}
          </T>
        ) : null}
      </View>
    </ScSheet>
  );
}

/** Mark lost: why they didn't book. */
export function LostSheet({ onPick, onClose }: { onPick: (reason: LostReason) => void; onClose: () => void }) {
  const t = useT();
  const styles = useStyles();
  return (
    <ScSheet open onClose={onClose} accessibilityLabel={t('Why didn’t they book?')} horizontalPadding={16}>
      <View style={styles.sheet}>
        <T variant="t2" style={styles.sheetTitle}>
          {t('Why didn’t they book?')}
        </T>
        {LOST_REASONS.map((reason) => (
          <SheetChoice key={reason} title={t(LOST_REASON_LABELS[reason])} onPress={() => onPick(reason)} />
        ))}
      </View>
    </ScSheet>
  );
}

/** The row in the docked bar at the foot of Add, Book it and Bring in a list, with its one red button. */
export function BarRow({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.bar}>{children}</View>;
}

export const useStyles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  sourceLine: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#FF2D4A',
    shadowColor: '#FF2D4A',
    shadowOpacity: 0.9,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 0 },
  },
  pill: { height: 22, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: 8, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.06)' },
  lost: { opacity: 0.7 },
  card: { gap: 7, paddingHorizontal: 14, paddingVertical: 12 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  since: { marginLeft: 'auto' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  sheet: { gap: 8, paddingBottom: 8 },
  sheetTitle: { marginBottom: 4 },
  choice: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 8 },
  pickerCell: { maxWidth: '45%', flexShrink: 0 },
  picker: { height: 34 },
  pickerInner: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12 },
  pickerCard: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  dayRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  set: { minWidth: 72 },
  quietButton: { minHeight: 44, paddingTop: 12 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12 },
}));
