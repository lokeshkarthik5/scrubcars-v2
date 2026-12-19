import { formatINR } from '@repo/core/format';
import type { Booking, ExtraWork } from '@repo/core/types';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Image, View } from 'react-native';
import { Tap } from '@repo/native-ui/motion';

import { useIsVendorAdmin } from '@/lib/auth';
import { askExtraWork, withdrawExtraWork } from '@/lib/job-records-api';
import { type PreparedPhoto, prepareForUpload } from '@/lib/photo-prepare';
import { createStyles, useColors } from '@repo/native-ui/theme';

import { ScButton } from '@repo/native-ui/button';
import { IconCameraPlus, IconTool, IconX } from '@repo/native-ui/icons';
import { ScInput, ScTextarea } from '@repo/native-ui/inputs';
import { JobSheetRow } from './job-sheet-row';
import { type StatusTone, StatusChip } from '@repo/native-ui/primitives';
import { AFTER_SHEET_MS, ScSheet } from '@repo/native-ui/sheet';
import { T } from '@repo/native-ui/text';
import { toast } from '@repo/native-ui/toast';
import { errorText } from '@/lib/error-text';
import { msg, t } from '@repo/core/i18n/translate';
import { fill, useT, useTn } from '@repo/core/i18n';

const MAX_DESCRIPTION = 80;
const MAX_NOTE = 500;
const MAX_PHOTOS = 3;

const STATE: Record<ExtraWork['state'], { label: string; tone: StatusTone }> = {
  awaiting: { label: msg('Waiting for customer'), tone: 'progress' },
  paid: { label: msg('Approved & paid — go ahead'), tone: 'done' },
  declined: { label: msg('Declined by customer'), tone: 'closed' },
  withdrawn: { label: msg('Withdrawn'), tone: 'closed' },
  closed: { label: msg('Closed with the booking'), tone: 'closed' },
};

function formProblem(description: string, amount: string): string | null {
  if (!description.trim()) return t('Say what the extra work is.');
  const n = Number(amount);
  if (!amount || !Number.isFinite(n) || n < 1) return t('Give a price of at least ₹1.');
  if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return t('Use at most two decimals.');
  return null;
}

/** ExtraWorkPanel (apps/vendors/components/extra-work.tsx). */
export function ExtraWorkPanel({ booking, onChanged }: { booking: Booking; onChanged: () => void }) {
  const t = useT();
  const tn = useTn();
  const colors = useColors();
  const styles = useStyles();
  const [listOpen, setListOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);
  const who = booking.customerName ?? t('the customer');
  const canAsk = booking.extraWorkRefusal === null;
  const isVendorAdmin = useIsVendorAdmin();

  const jobOn = booking.status === 'confirmed' || booking.status === 'in_progress';
  if (booking.extraWork.length === 0 && !jobOn) return null;

  const handleWithdraw = async (work: ExtraWork) => {
    if (withdrawing) return;
    setWithdrawing(work.id);
    try {
      await withdrawExtraWork(booking.id, work.id);
      toast.success(t('Extra work withdrawn.'));
    } catch (error) {
      toast.error(errorText(error, t('Could not withdraw it')));
    } finally {
      setWithdrawing(null);
      onChanged();
    }
  };

  const latest = booking.extraWork[0];
  const live = booking.extraWork.filter((work) => work.state === 'awaiting' || work.state === 'paid');
  const total = live.reduce((sum, work) => sum + Number(work.amount), 0);
  const refusal =
    booking.extraWorkRefusal === 'on_inspection'
      ? t('This job is priced on inspection: add any extra work to its final bill.')
      : booking.extraWorkRefusal === 'too_many_open'
        ? t('{who} has 3 requests to answer. Wait for an answer, or withdraw one, to ask for more.', { who })
        : null;

  return (
    <>
      <JobSheetRow
        icon={<IconTool size={22} stroke={1.6} color={colors.textSecondary} />}
        title={
          <>
            {t('Extra work')}
            {isVendorAdmin && total > 0 ? (
              <T num size={17} weight={600}>{` · ${formatINR(total, { paise: true })}`}</T>
            ) : null}
          </>
        }
        detail={
          latest
            ? `${latest.description} · ${t(STATE[latest.state].label)}`
            : (refusal ?? t('Found more to do? Ask the customer'))
        }
        accessibilityLabel={
          latest ? t('Extra work for {who}', { who }) : canAsk ? t('Ask {who} for extra work', { who }) : undefined
        }
        onOpen={latest ? () => setListOpen(true) : canAsk ? () => setAsking(true) : undefined}
      />

      <ScSheet open={listOpen} onClose={() => setListOpen(false)} accessibilityLabel={t('Extra work for {who}', { who })} horizontalPadding={16}>
        <T accessibilityRole="header" size={20} weight={600}>
          {t('Extra work')}
        </T>
        <View style={styles.list}>
          {booking.extraWork.map((work) => (
            <View key={work.id} style={styles.request}>
              <View style={styles.requestHead}>
                <T size={16} style={styles.flex}>
                  {work.description}
                </T>
                <T num size={18} weight={600}>
                  {formatINR(Number(work.amount), { paise: true })}
                </T>
              </View>
              <View style={styles.requestState}>
                <StatusChip tone={STATE[work.state].tone}>{t(STATE[work.state].label)}</StatusChip>
                {work.photos.length > 0 ? (
                  <T num size={13} color={colors.textSecondary}>
                    {tn(work.photos.length, '{count} photo', '{count} photos')}
                  </T>
                ) : null}
              </View>
              {work.state === 'awaiting' ? (
                <ScButton
                  variant="outline"
                  disabled={withdrawing !== null}
                  accessibilityLabel={t('Withdraw extra work {work} for {who}', { work: work.description, who })}
                  onPress={() => void handleWithdraw(work)}
                >
                  {withdrawing === work.id ? t('Withdrawing…') : t('Withdraw')}
                </ScButton>
              ) : null}
            </View>
          ))}
          {refusal ? (
            <T size={14} color={colors.textSecondary}>
              {refusal}
            </T>
          ) : canAsk ? (
            <ScButton
              variant="outline"
              size="lg"
              accessibilityLabel={t('Ask {who} for extra work', { who })}
              onPress={() => {
                setListOpen(false);
                setTimeout(() => setAsking(true), AFTER_SHEET_MS);
              }}
            >
              {t('Ask for extra work')}
            </ScButton>
          ) : null}
        </View>
      </ScSheet>

      {asking ? (
        <ExtraWorkSheet
          booking={booking}
          onClose={() => setAsking(false)}
          onSent={() => {
            setAsking(false);
            onChanged();
          }}
        />
      ) : null}
    </>
  );
}

function ExtraWorkSheet({ booking, onClose, onSent }: { booking: Booking; onClose: () => void; onSent: () => void }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const who = booking.customerName ?? t('the customer');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<PreparedPhoto[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [sending, setSending] = useState(false);
  const problem = formProblem(description, amount);

  const addPhotos = async () => {
    const limit = Math.max(0, MAX_PHOTOS - photos.length);
    if (limit === 0) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'images',
      allowsMultipleSelection: limit > 1,
      selectionLimit: limit,
      exif: false,
    });
    if (result.canceled) return;
    setPreparing(true);
    try {
      for (const asset of result.assets) {
        try {
          const prepared = await prepareForUpload(asset.uri);
          setPhotos((current) => (current.length >= MAX_PHOTOS ? current : [...current, prepared]));
        } catch (error) {
          toast.error(errorText(error, t('That photo could not be used')));
        }
      }
    } finally {
      setPreparing(false);
    }
  };

  const handleSend = async () => {
    if (problem || sending) return;
    setSending(true);
    try {
      await askExtraWork(booking.id, {
        description: description.trim(),
        amount: Number(amount),
        note: note.trim() || undefined,
        photos: photos.map((photo) => photo.bytes),
      });
      toast.success(
        t('Sent. {who} can approve and pay {amount} in the Detlio app.', {
          who,
          amount: formatINR(Number(amount), { paise: true }),
        })
      );
      onSent();
    } catch (error) {
      toast.error(errorText(error, t('Could not send it')));
    } finally {
      setSending(false);
    }
  };

  return (
    <ScSheet open onClose={onClose} dismissible={!sending} accessibilityLabel={t('Extra work for {who}', { who })} horizontalPadding={16}>
      <T accessibilityRole="header" size={20} weight={600}>
        {t('Ask for extra work')}
      </T>
      <T size={14} color={colors.textSecondary} style={styles.mt1}>
        {t("{who} approves it by paying in the Detlio app. Don't start it until it says Approved & paid.", { who })}
      </T>

      <View style={styles.form}>
        <ScInput
          label={t('What needs doing')}
          placeholder={t('e.g. Replace front brake pads')}
          maxLength={MAX_DESCRIPTION}
          value={description}
          onChangeText={setDescription}
        />
        <ScInput
          label={t('Price (₹)')}
          accessibilityLabel={t('Price in rupees')}
          keyboardType="decimal-pad"
          placeholder="0"
          numeric
          value={amount}
          onChangeText={(text) => setAmount(text.replace(/[^\d.]/g, ''))}
        />

        <View style={styles.photos}>
          <T size={14} weight={500}>
            {fill(t('Photos {count}'), {
              count: (
                <T num size={14} weight={500} color={colors.textSecondary}>
                  {`${photos.length}/${MAX_PHOTOS}`}
                </T>
              ),
            })}
          </T>
          <T size={13} color={colors.textSecondary}>
            {t('Optional. Show the customer what you found.')}
          </T>
          <View style={styles.photoRow}>
            {photos.map((photo, i) => (
              <View key={photo.uri}>
                <Image source={{ uri: photo.uri }} style={styles.preview} />
                <Tap
                  feel="icon"
                  accessibilityRole="button"
                  accessibilityLabel={t('Remove photo {n}', { n: i + 1 })}
                  onPress={() => setPhotos((current) => current.filter((_, j) => j !== i))}
                  style={styles.removePhoto}
                >
                  <IconX size={14} />
                </Tap>
              </View>
            ))}
            {photos.length < MAX_PHOTOS ? (
              <Tap
                feel="card"
                accessibilityRole="button"
                accessibilityLabel={t('Add photos of the extra work')}
                disabled={preparing || sending}
                onPress={() => void addPhotos()}
                style={styles.addPhoto}
              >
                <IconCameraPlus size={20} color={colors.textSecondary} />
              </Tap>
            ) : null}
          </View>
        </View>

        <ScTextarea
          label={t('Note for the customer (optional)')}
          rows={2}
          maxLength={MAX_NOTE}
          value={note}
          onChangeText={setNote}
        />
      </View>

      {problem && (description || amount) ? (
        <T size={13} color={colors.error} style={styles.mt2}>
          {problem}
        </T>
      ) : null}

      <View style={styles.actions}>
        <View style={styles.half}>
          <ScButton variant="outline" size="lg" disabled={sending} onPress={onClose}>
            {t('Cancel')}
          </ScButton>
        </View>
        <View style={styles.half}>
          <ScButton
            variant="main"
            size="lg"
            disabled={Boolean(problem) || sending || preparing}
            onPress={() => void handleSend()}
          >
            {sending ? t('Sending…') : t('Send to customer')}
          </ScButton>
        </View>
      </View>
    </ScSheet>
  );
}

const useStyles = createStyles((colors) => ({
  flex: { flex: 1, minWidth: 0 },
  half: { flex: 1, minWidth: 0 },
  list: { marginTop: 16, gap: 12 },
  request: {
    gap: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  requestHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  requestState: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  mt1: { marginTop: 4 },
  mt2: { marginTop: 8 },
  form: { marginTop: 16, gap: 12 },
  photos: { gap: 6 },
  photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  preview: { width: 64, height: 64, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  removePhoto: {
    position: 'absolute',
    right: -8,
    top: -8,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addPhoto: {
    width: 64,
    height: 64,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: { marginTop: 20, flexDirection: 'row', gap: 8 },
}));
