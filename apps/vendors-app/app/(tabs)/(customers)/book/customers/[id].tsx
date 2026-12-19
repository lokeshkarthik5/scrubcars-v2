import { useBookCustomer, useSendReminder, useUpdateBookCustomer } from '@repo/core/api/hooks/use-garage-book';
import { carName, monthYear, payWord, plateText, rupees, shortDate, statusWord, unpaidInspectionPrice, washWords } from '@repo/core/garage-book';
import { useT } from '@repo/core/i18n';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, TextInput, View } from 'react-native';

import { Edge, Recessed } from '@repo/native-ui/finish';
import { IconBrandWhatsapp, IconPlus, IconTrash } from '@repo/native-ui/icons';
import { LoadError, SkeletonList } from '@repo/native-ui/primitives';
import { Tap } from '@repo/native-ui/motion';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';
import { toast } from '@repo/native-ui/toast';

import { garageScreen } from '@/components/app-shell';
import { BookScreen } from '@/components/book/book-screen';
import { CarGauge, go, Overline, Plate, RaisedButton, Tag, Tile } from '@/components/book/parts';
import { DeleteCustomerSheet } from '@/components/book/delete-customer';
import { CustomerPlans } from '@/components/book/plan-card';
import { ScreenHeader, useBack } from '@/components/nav/screen-header';
import { canDeleteCustomer } from '@/lib/customer-delete';
import { sendReminder } from '@/components/book/reminders';
import { useIsVendorAdmin } from '@/lib/auth';

/**
 * One customer (S3; the web's app/book/customers/[id]/page.tsx): plate, wash gauge, the
 * actions, their note (B11), monthly plan (P-12), history, and for the owner, Delete on one of the garage's own
 * customers (P-11).
 */
function CustomerScreen({ id }: { id: string }) {
  const t = useT();
  const styles = useStyles();
  const colors = useColors();
  const isOwner = useIsVendorAdmin();
  const customer = useBookCustomer(id || null);
  const send = useSendReminder();
  const save = useUpdateBookCustomer();
  const [note, setNote] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const back = useBack('/book/customers');
  const c = customer.data;
  const now = new Date();

  if (!c) {
    return (
      <BookScreen>
        <ScreenHeader title={t('Customer')} />
        {customer.isError ? <LoadError what={t('this customer')} onRetry={() => void customer.refetch()} /> : <SkeletonList count={3} height={96} />}
      </BookScreen>
    );
  }

  const sub = c.viaDetlio
    ? t('Via Detlio · since {month}', { month: monthYear(c.since) })
    : [c.phone ? `+91 ${c.phone.slice(0, 5)} ${c.phone.slice(5)}` : null, t('your customer since {month}', { month: monthYear(c.since) })]
        .filter(Boolean)
        .join(' · ');

  return (
    <BookScreen>
      <ScreenHeader title={c.name} sub={sub} />
      {c.cars.map((car) => {
        const words = washWords(car.wash, now);
        const plate = plateText(car.plate);
        return (
          <Edge key={car.id} radius={22} innerStyle={styles.car}>
            <View style={styles.carText}>
              {plate ? <Plate plate={plate} /> : null}
              <T size={14} weight={600}>
                {[carName(car), car.colour].filter(Boolean).join(' · ') || t('Car')}
              </T>
              <T size={12} color={colors.textSecondary}>
                <T size={12} weight={500}>
                  {words.lead}
                </T>
                {words.rest}
              </T>
            </View>
            <View style={styles.gauge}>
              <CarGauge days={car.wash.daysSinceWash} interval={car.wash.intervalDays} over={car.wash.dueState === 'overdue'} />
              {car.wash.daysSinceWash !== null ? (
                <View style={styles.days}>
                  <T num size={28} weight={500} lh={28} tracking={-0.045}>
                    {String(car.wash.daysSinceWash)}
                  </T>
                  <T size={11} color={colors.textSecondary}>
                    {car.wash.daysSinceWash === 1 ? t('day ago') : t('days ago')}
                  </T>
                </View>
              ) : null}
            </View>
          </Edge>
        );
      })}
      <View style={styles.row}>
        <Tile label={t('Visits')} value={c.visits} />
        {isOwner ? <Tile label={t('Spent')} value={rupees(c.spentPaise) ?? '–'} /> : null}
        {isOwner ? <Tile label={t('Owes')} value={rupees(c.owesPaise) ?? '₹0'} /> : null}
      </View>
      <View style={styles.row}>
        <RaisedButton
          label={c.viaDetlio ? t('Remind via Detlio') : c.phone ? t('Remind') : t('Add a phone to remind')}
          icon={<IconBrandWhatsapp size={18} />}
          disabled={send.isPending || (!c.viaDetlio && !c.phone)}
          onPress={() => sendReminder(send, c.id, c.name)}
          style={styles.flex}
        />
        {!c.viaDetlio ? (
          <RaisedButton label={t('New job')} icon={<IconPlus size={18} />} onPress={() => go(`/book/new?customer=${encodeURIComponent(c.id)}`)} style={styles.flex} />
        ) : null}
      </View>
      {/* The note (B11): its own card under the actions, above the plan and the history. */}
      <NoteCard
        value={note ?? c.note ?? ''}
        onChangeText={setNote}
        onBlur={() => {
          if (note === null || note === (c.note ?? '')) return;
          save.mutate(
            { id: c.id, patch: { note: note.trim() || null } },
            {
              onSuccess: () => toast.success(t('Note saved')),
              onError: (error) => toast.error(error instanceof Error ? error.message : t("Couldn't save the note.")),
            }
          );
        }}
      />
      <CustomerPlans customer={c} isOwner={isOwner} />
      <View>
        <Overline>{t('History · Detlio and yours')}</Overline>
        {c.history.length === 0 ? (
          <T variant="t4" weight={400} color={colors.textSecondary} style={styles.none}>
            {t('No visits yet.')}
          </T>
        ) : (
          c.history.map((h) => (
            <View key={`${h.source}-${h.id}`} style={styles.hist}>
              <T size={12} color={colors.textSecondary} style={styles.histDate}>
                {shortDate(h.at)}
              </T>
              <View style={styles.flex}>
                <View style={styles.histName}>
                  <T size={14} weight={600} numberOfLines={1} style={styles.shrink}>
                    {h.lines.join(', ') || t('Job')}
                  </T>
                  {h.source === 'detlio' ? <Tag detlio /> : <Tag>{t('walk-in')}</Tag>}
                </View>
                <T size={12} color={colors.textSecondary}>
                  {h.source === 'detlio'
                    ? t('Detlio booking · {status}', { status: statusWord(h.status) })
                    : `${t('Walk-in · {pay}', { pay: payWord(h.payment) })}${h.status !== 'done' ? ` · ${statusWord(h.status.replace('_', ' '))}` : ''}`}
                </T>
              </View>
              {h.amountPaise === undefined ? null : unpaidInspectionPrice(h.noFeeInspection) ? (
                // A no-fee inspection whose bill is unpaid (0073): never ₹0 (as the web).
                <T size={12} weight={600} align="right" style={{ flexShrink: 1, maxWidth: '40%' }}>
                  {unpaidInspectionPrice(h.noFeeInspection)}
                </T>
              ) : (
                <T num size={14} weight={600}>
                  {rupees(h.amountPaise) ?? ''}
                </T>
              )}
            </View>
          ))
        )}
      </View>
      {canDeleteCustomer(c, isOwner) ? (
        <>
          <Tap feel="row" accessibilityRole="button" onPress={() => setDeleting(true)} style={styles.delete}>
            <IconTrash size={16} color="#FF8A95" />
            <T size={14} weight={500} color="#FF8A95">
              {t('Delete this customer')}
            </T>
          </Tap>
          <DeleteCustomerSheet target={deleting ? { id: c.id, name: c.name } : null} onClose={() => setDeleting(false)} onDeleted={back} />
        </>
      ) : null}
    </BookScreen>
  );
}

/**
 * "Your note" (B11): a raised card of its own, its edge and wash faintly red in the dark theme
 * (#4A1020, #211014 to #141417), a light card with a faint red edge in the light one.
 */
function NoteCard({ value, onChangeText, onBlur }: { value: string; onChangeText: (text: string) => void; onBlur: () => void }) {
  const t = useT();
  const styles = useStyles();
  const colors = useColors();
  const dark = colors.scheme === 'dark';
  return (
    <View style={[styles.noteCard, { borderColor: dark ? '#4A1020' : 'rgba(228,0,43,0.22)', shadowOpacity: dark ? 0.25 : 0.06 }]}>
      <LinearGradient
        pointerEvents="none"
        colors={dark ? ['#211014', '#141417'] : ['#FFF4F6', '#FFFFFF']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.6, y: 1 }}
        style={[StyleSheet.absoluteFill, styles.noteWash]}
      />
      <View style={styles.noteHead}>
        <T variant="t3" weight={600}>
          {t('Your note')}
        </T>
        <T size={12} color={colors.textSecondary} numberOfLines={1} style={styles.shrink}>
          {t('Only your team sees it')}
        </T>
      </View>
      <Recessed radius={14} innerStyle={styles.noteBox}>
        <TextInput
          accessibilityLabel={t('Your note')}
          multiline
          maxLength={500}
          value={value}
          onChangeText={onChangeText}
          onBlur={onBlur}
          placeholder={t('Likes tyre shine. Pays on UPI.')}
          placeholderTextColor="#8A8A94"
          textAlignVertical="top"
          style={[styles.noteInput, { color: colors.textPrimary }]}
        />
      </Recessed>
    </View>
  );
}

/** One screen per customer: the same mounted screen reused for another id must not carry a typed note across. */
function CustomerRoute() {
  const { id: raw } = useLocalSearchParams<{ id: string }>();
  const id = decodeURIComponent(raw ?? '');
  return <CustomerScreen key={id} id={id} />;
}

export default garageScreen(CustomerRoute);

const useStyles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  car: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  carText: { flex: 1, minWidth: 0, gap: 8 },
  gauge: { alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  days: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  row: { flexDirection: 'row', gap: 8 },
  none: { paddingVertical: 12 },
  hist: { flexDirection: 'row', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#1D1D23' },
  histDate: { width: 56, paddingTop: 2 },
  histName: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  noteCard: {
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 16,
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 14,
  },
  // Inside the 1-point edge, so the card keeps its shadow (no overflow clip).
  noteWash: { borderRadius: 21 },
  noteHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  noteBox: { paddingHorizontal: 12, paddingVertical: 10 },
  noteInput: { fontSize: 15, lineHeight: 21, minHeight: 90, padding: 0 },
  delete: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
}));
