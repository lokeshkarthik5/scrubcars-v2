import { LabelIcon } from '@/components/label-icon';
import type { EnquiryDetail, EnquiryMessage, EnquiryPatch } from '@repo/core/api/enquiries';
import { useAddEnquiryNote, useDeleteEnquiry, useEnquiry, useUpdateEnquiry } from '@repo/core/api/hooks/use-enquiries';
import { ENQUIRY_LIMITS, STATUS_LABELS, enquiryWho, isOpen, phoneLooksRight, prefillPhone, slotLine, spacedTen } from '@repo/core/enquiries';
import { istDateKey, rupees } from '@repo/core/garage-book';
import { useT } from '@repo/core/i18n';
import { type Href, router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { TextInput, View } from 'react-native';

import { Edge, Raised, Recessed } from '@repo/native-ui/finish';
import { IconBrandWhatsapp, IconCheck, IconClock, IconDots, IconLink, IconPencil, IconPhone, IconSparkles } from '@repo/native-ui/icons';
import { Tap } from '@repo/native-ui/motion';
import { LoadError, SkeletonList } from '@repo/native-ui/primitives';
import { AFTER_SHEET_MS, ScSheet } from '@repo/native-ui/sheet';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';
import { toast } from '@repo/native-ui/toast';

import { garageScreen } from '@/components/app-shell';
import { BookInput, FieldLabel, Footnote, go, RaisedButton } from '@/components/book/parts';
import { ScreenHeader } from '@/components/nav/screen-header';
import { ChannelLine, ReplyBox, useNow, WindowTag } from '@/components/enquiries/channels';
import { IconUserShare } from '@/components/enquiries/icons';
import { EnquiryScreen, FollowUpSheet, LostSheet, PeopleSheet, SheetChoice, SourceLine, useWhen } from '@/components/enquiries/parts';
import { useIsVendorAdmin } from '@/lib/auth';
import { editPatch, firstName, moreChoices } from '@/lib/enquiries-view';
import { errorText } from '@/lib/error-text';
import { useGarageBookOn } from '@/lib/garage-book';
import { openLink } from '@/lib/open-link';

type Sheet = 'give' | 'later' | 'more' | 'lost' | 'edit' | null;

const QUIET = '#A8A8B2';
const QUIETER = '#8E8E98';

/**
 * One enquiry (E3; the web's app/book/enquiries/[id]/page.tsx): who and where from, its thread
 * (notes and what was done), the details, a note for the team, and what to do next: Book it,
 * Pay link, Give to, Later, and Call / WhatsApp when there is a phone. The menu marks it booked
 * or lost, opens it again, or deletes it. A push about one (a follow-up, given to you, booked
 * for you) opens here. One from Instagram or WhatsApp (part B) shows the chat with its ticks,
 * how long is left to reply, the details the AI read (marked suggested), and the reply box with
 * "Suggest a reply".
 */
function EnquiryScreenBody({ id }: { id: string }) {
  const t = useT();
  const enquiry = useEnquiry(id || null);
  return (
    <EnquiryScreen>
      {enquiry.data ? (
        <EnquiryBody detail={enquiry.data} />
      ) : (
        <>
          <ScreenHeader title={t('Enquiry')} parent="/book/enquiries" />
          {enquiry.isError ? <LoadError what={t('this enquiry')} onRetry={() => void enquiry.refetch()} /> : <SkeletonList count={3} height={96} />}
        </>
      )}
    </EnquiryScreen>
  );
}

function EnquiryBody({ detail }: { detail: EnquiryDetail }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const when = useWhen();
  const isOwner = useIsVendorAdmin();
  const bookOn = useGarageBookOn();
  const { enquiry, messages, job, price } = detail;
  const [sheet, setSheet] = useState<Sheet>(null);
  const [note, setNote] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const update = useUpdateEnquiry();
  const addNote = useAddEnquiryNote();
  const remove = useDeleteEnquiry();
  const now = useNow();
  const channel = detail.channel ?? null;
  const suggested = new Set(enquiry.aiSuggested ?? []);
  const open = isOpen(enquiry.status);
  const choices = moreChoices(enquiry.status, job !== null);
  const who = enquiryWho(enquiry) ?? t('No name yet');
  const failed = (error: unknown) => toast.error(errorText(error, t("Couldn't save that. Try again.")));

  const closeSheet = () => {
    setSheet(null);
    setConfirmDelete(false);
  };
  /** One sheet after another: iOS drops a sheet opened while the last is still going. */
  const switchTo = (next: Sheet) => {
    closeSheet();
    setTimeout(() => setSheet(next), AFTER_SHEET_MS);
  };

  const patch = (change: EnquiryPatch, done?: string) =>
    update.mutate(
      { id: enquiry.id, patch: change },
      {
        onSuccess: () => {
          closeSheet();
          if (done) toast.success(done);
        },
        onError: failed,
      }
    );

  // Calling or messaging a new one is its first reply.
  const contact = (url: string) => {
    if (enquiry.status === 'new') update.mutate({ id: enquiry.id, patch: { status: 'replied' } });
    openLink(url);
  };

  const sendNote = () => {
    const body = note.trim();
    if (!body) return;
    addNote.mutate({ id: enquiry.id, body }, { onSuccess: () => setNote(''), onError: failed });
  };

  const assignee = firstName(enquiry.assignee?.name);
  const cells: Array<{ label: string; value: string | null; suggested?: boolean }> = [
    { label: t('Phone'), value: enquiry.phone ? spacedTen(enquiry.phone) : null },
    { label: t('Car'), value: enquiry.car, suggested: suggested.has('car') },
    { label: t('Service'), value: enquiry.service, suggested: suggested.has('service') },
    { label: t('When they want it'), value: enquiry.wanted, suggested: suggested.has('wanted') },
    ...(price && isOwner ? [{ label: t('Your price'), value: rupees(price.pricePaise) }] : []),
    { label: t('Follow up'), value: enquiry.followUpAt ? `${when(enquiry.followUpAt, now)}${assignee ? ` · ${assignee}` : ''}` : null },
  ];

  return (
    <>
      <ScreenHeader
        title={who}
        parent="/book/enquiries"
        sub={
          <View style={styles.subRow}>
            <SourceLine source={enquiry.source} />
            <T size={11.5} color={QUIETER}>
              {`· ${t(STATUS_LABELS[enquiry.status])}`}
            </T>
          </View>
        }
        right={
          <View style={styles.headRight}>
            {channel?.canReply ? <WindowTag closesAt={channel.closesAt} now={now} /> : null}
            <Tap feel="card" accessibilityRole="button" accessibilityLabel={t('More')} onPress={() => setSheet('more')} hitSlop={2}>
              <Raised radius={12} style={styles.square}>
                <IconDots size={20} />
              </Raised>
            </Tap>
          </View>
        }
      />

      {job ? (
        <Edge radius={22} innerStyle={styles.job} testID="enquiry-job">
          <View style={styles.tick}>
            <IconCheck size={18} color="#4ADE80" />
          </View>
          <View style={styles.flex}>
            <T variant="t3" weight={600}>
              {job.status === 'cancelled' ? t('Job cancelled') : t('Booked {when}', { when: slotLine(job.scheduledAt) })}
            </T>
            <T size={12} color={QUIET}>
              {`${job.holdsDetlioSlot ? t('The time is blocked for Detlio customers too.') : t('A job in your book.')}${job.totalPaise !== undefined ? ` · ${rupees(job.totalPaise) ?? ''}` : ''}`}
            </T>
          </View>
          {bookOn ? <RaisedButton label={t('Jobs')} height={36} radius={12} onPress={() => go(`/book/jobs?date=${istDateKey(new Date(job.scheduledAt))}`)} /> : null}
        </Edge>
      ) : null}

      <View accessibilityLabel={t('Notes and history')} style={styles.thread}>
        {enquiry.note ? <Bubble side="in" body={enquiry.note} meta={t('Note when added')} /> : null}
        {messages.map((message) =>
          channel ? <ChannelLine key={message.id} message={message} at={when(message.createdAt, now)} onChannel enquiryId={enquiry.id} channel={channel.name} /> : <Line key={message.id} message={message} now={now} />
        )}
        {!enquiry.note && messages.length === 0 ? (
          <T size={12.5} color={QUIETER} align="center">
            {t('No notes yet.')}
          </T>
        ) : null}
      </View>

      <Edge radius={22} innerStyle={styles.details}>
        <View style={styles.detailsHead}>
          {suggested.size > 0 ? (
            <View style={styles.aiRead} testID="ai-read">
              <IconSparkles size={14} color="#FF8A95" />
              <T size={12} weight={600} ink="label">
                {t('Detlio read it')}
              </T>
            </View>
          ) : (
            <T size={12} weight={600} ink="label">
              {t('Details')}
            </T>
          )}
          <Tap feel="card" accessibilityRole="button" accessibilityLabel={t('Edit details')} onPress={() => setSheet('edit')} style={styles.edit}>
            <LabelIcon icon={IconPencil} size={15} />
            <T size={13} weight={600} ink="label">
              {t('Edit')}
            </T>
          </Tap>
        </View>
        <View style={styles.cells}>
          {cells.map((cell) => (
            <Recessed key={cell.label} radius={14} style={styles.cell} innerStyle={styles.cellInner}>
              <T size={11} color={QUIETER} numberOfLines={1}>
                {cell.label}
                {cell.suggested && cell.value ? (
                  <T size={10} weight={600} color="#FF8A95">
                    {` · ${t('suggested')}`}
                  </T>
                ) : null}
              </T>
              <T size={14} weight={600} numberOfLines={1} color={cell.value ? colors.textPrimary : '#5C5C66'} style={styles.cellValue}>
                {cell.value ?? '–'}
              </T>
            </Recessed>
          ))}
        </View>
      </Edge>

      {channel ? <ReplyBox detail={detail} /> : null}

      <Recessed radius={18} innerStyle={styles.composer}>
        <TextInput
          accessibilityLabel={t('A note for your team')}
          multiline
          value={note}
          maxLength={ENQUIRY_LIMITS.messageMax}
          onChangeText={setNote}
          placeholder={t('A note for your team: what they said, what you offered')}
          placeholderTextColor="#8A8A94"
          style={[styles.composerInput, { color: colors.textPrimary }]}
        />
        <RaisedButton label={addNote.isPending ? t('Saving…') : t('Add note')} height={40} radius={12} disabled={!note.trim() || addNote.isPending} onPress={sendNote} />
      </Recessed>

      <View style={styles.actions}>
        <Action icon={(ink) => <IconCheck size={17} color={ink} />} label={t('Book it')} disabled={!open} onPress={() => go(`/book/enquiries/${enquiry.id}/book`)} />
        <Action icon={(ink) => <IconLink size={17} color={ink} />} label={t('Pay link')} disabled={!open} onPress={() => go(`/book/enquiries/${enquiry.id}/book?pay=link`)} />
        <Action icon={(ink) => <IconUserShare size={17} color={ink} />} label={t('Give to')} onPress={() => setSheet('give')} />
        <Action icon={(ink) => <IconClock size={17} color={ink} />} label={t('Later')} disabled={!open} onPress={() => setSheet('later')} />
      </View>

      {enquiry.phone ? (
        <View style={styles.contact}>
          <RaisedButton label={t('Call')} icon={<IconPhone size={17} />} height={44} onPress={() => contact(`tel:+91${enquiry.phone}`)} style={styles.flex} />
          <RaisedButton label={t('WhatsApp')} icon={<IconBrandWhatsapp size={17} />} height={44} onPress={() => contact(`https://wa.me/91${enquiry.phone}`)} style={styles.flex} />
        </View>
      ) : null}

      <Footnote>
        {channel
          ? channel.name === 'instagram'
            ? t('The reply goes from your own Instagram. Customers never see Detlio in the chat.')
            : t('The reply goes from your own WhatsApp number. Customers never see Detlio in the chat.')
          : enquiry.status === 'booked' && !job
          ? t('Marked booked by hand: no job was made, so no time is blocked.')
          : t('Book it makes a job in your book and blocks that time for Detlio customers.')}
      </Footnote>

      {sheet === 'give' ? (
        <PeopleSheet title={t('Give to')} value={enquiry.assignee?.ref ?? null} onPick={(ref) => patch({ assignee: ref }, ref ? t('Given') : undefined)} onClose={closeSheet} />
      ) : null}
      {sheet === 'later' ? (
        <FollowUpSheet hasOne={Boolean(enquiry.followUpAt)} onPick={(at) => patch({ followUpAt: at }, at ? t('Follow-up set') : undefined)} onClose={closeSheet} />
      ) : null}
      {sheet === 'lost' ? <LostSheet onPick={(reason) => patch({ status: 'lost', lostReason: reason }, t('Marked lost'))} onClose={closeSheet} /> : null}
      {sheet === 'edit' ? <EditSheet detail={detail} onClose={closeSheet} /> : null}
      {sheet === 'more' ? (
        <ScSheet open onClose={closeSheet} accessibilityLabel={t('More')} horizontalPadding={16}>
          <View style={styles.sheet}>
            {choices.markBooked ? <SheetChoice title={t('Mark booked (booked another way)')} onPress={() => patch({ status: 'booked' }, t('Marked booked'))} /> : null}
            {choices.markLost ? <SheetChoice title={t('Mark lost')} onPress={() => switchTo('lost')} /> : null}
            {choices.openAgain ? <SheetChoice title={t('Open again')} onPress={() => patch({ status: 'follow_up' }, t('Opened again'))} /> : null}
            <T
              variant="t4"
              weight={500}
              color="#FF8A95"
              align="center"
              accessibilityRole="button"
              style={styles.delete}
              onPress={() => {
                if (remove.isPending) return;
                if (!confirmDelete) return setConfirmDelete(true);
                remove.mutate(enquiry.id, {
                  onSuccess: () => {
                    closeSheet();
                    toast.success(t('Enquiry deleted'));
                    router.replace('/book/enquiries' as Href);
                  },
                  onError: failed,
                });
              }}
            >
              {confirmDelete ? t('Tap again to delete it') : t('Delete enquiry')}
            </T>
          </View>
        </ScSheet>
      ) : null}
    </>
  );
}

function Action({ icon, label, onPress, disabled }: { icon: (ink: string) => ReactNode; label: string; onPress: () => void; disabled?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const ink = disabled ? '#5C5C66' : colors.textPrimary;
  return (
    <Tap feel="card" accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: Boolean(disabled) }} disabled={disabled} onPress={onPress} style={styles.actionCell}>
      <Raised radius={18} style={styles.action} innerStyle={styles.actionInner}>
        {icon(ink)}
        <T size={11.5} weight={600} color={ink} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {label}
        </T>
      </Raised>
    </Tap>
  );
}

function Bubble({ side, body, meta }: { side: 'in' | 'out'; body: string; meta: string }) {
  const styles = useStyles();
  return (
    <View style={[styles.bubbleWrap, side === 'out' ? styles.bubbleOut : styles.bubbleIn]}>
      <View style={[styles.bubble, side === 'out' ? styles.bubbleOutFill : styles.bubbleInFill]}>
        <T size={14} lh={19}>
          {body}
        </T>
      </View>
      <T size={11} color={QUIETER} style={styles.meta}>
        {meta}
      </T>
    </View>
  );
}

/** A note is a bubble with who wrote it; what was done is a quiet line in the middle. */
function Line({ message, now }: { message: EnquiryMessage; now: Date }) {
  const when = useWhen();
  const styles = useStyles();
  const at = when(message.createdAt, now);
  if (message.kind === 'system') {
    return (
      <T size={12} color={QUIETER} align="center" style={styles.system}>
        {`${message.body} · ${at}`}
      </T>
    );
  }
  const by = firstName(message.by);
  return <Bubble side={message.direction === 'out' ? 'out' : 'in'} body={message.body} meta={by ? `${by} · ${at}` : at} />;
}

function EditSheet({ detail, onClose }: { detail: EnquiryDetail; onClose: () => void }) {
  const t = useT();
  const styles = useStyles();
  const { enquiry } = detail;
  const [name, setName] = useState(enquiry.name ?? '');
  const [phone, setPhone] = useState(enquiry.phone ?? '');
  const [car, setCar] = useState(enquiry.car ?? '');
  const [service, setService] = useState(enquiry.service ?? '');
  const [wanted, setWanted] = useState(enquiry.wanted ?? '');
  const [note, setNote] = useState(enquiry.note ?? '');
  const update = useUpdateEnquiry();
  const phoneOk = phoneLooksRight(phone);
  const ok = phoneOk && (name.trim().length > 0 || prefillPhone(phone).length > 0 || Boolean(enquiry.handle));

  const save = () => {
    const change = editPatch(enquiry, { name, phone, car, service, wanted, note });
    if (Object.keys(change).length === 0) return onClose();
    update.mutate({ id: enquiry.id, patch: change }, { onSuccess: onClose, onError: (error) => toast.error(errorText(error, t("Couldn't save that. Try again."))) });
  };

  return (
    <ScSheet open onClose={onClose} accessibilityLabel={t('Edit details')} horizontalPadding={16}>
      <View style={styles.editSheet}>
        <T variant="t2">{t('Edit details')}</T>
        <FieldLabel>{t('Name')}</FieldLabel>
        <BookInput value={name} onChangeText={setName} maxLength={ENQUIRY_LIMITS.nameMax} accessibilityLabel={t('Name')} />
        <FieldLabel>{t('Phone')}</FieldLabel>
        <BookInput value={phone} onChangeText={(next) => setPhone(next.replace(/[^\d +-]/g, '').slice(0, 16))} keyboardType="phone-pad" accessibilityLabel={t('Phone')} />
        {!phoneOk ? (
          <T size={12} weight={600} color="#FF8A95">
            {t('A mobile number has 10 digits.')}
          </T>
        ) : null}
        <View style={styles.pair}>
          <View style={[styles.flex, styles.field]}>
            <FieldLabel>{t('Car')}</FieldLabel>
            <BookInput value={car} onChangeText={setCar} maxLength={ENQUIRY_LIMITS.carMax} accessibilityLabel={t('Car')} />
          </View>
          <View style={[styles.flex, styles.field]}>
            <FieldLabel>{t('Service')}</FieldLabel>
            <BookInput value={service} onChangeText={setService} maxLength={ENQUIRY_LIMITS.serviceMax} accessibilityLabel={t('Service')} />
          </View>
        </View>
        <FieldLabel>{t('When they want it')}</FieldLabel>
        <BookInput value={wanted} onChangeText={setWanted} maxLength={ENQUIRY_LIMITS.wantedMax} accessibilityLabel={t('When they want it')} />
        <FieldLabel>{t('Note')}</FieldLabel>
        <BookInput value={note} onChangeText={setNote} maxLength={ENQUIRY_LIMITS.noteMax} accessibilityLabel={t('Note')} />
        <RaisedButton label={update.isPending ? t('Saving…') : t('Save')} disabled={!ok || update.isPending} onPress={save} />
      </View>
    </ScSheet>
  );
}

/** One screen per enquiry: the same mounted screen reused for another id must not carry a typed note across. */
function EnquiryRoute() {
  const { id: raw } = useLocalSearchParams<{ id: string }>();
  const id = decodeURIComponent(raw ?? '');
  return <EnquiryScreenBody key={id} id={id} />;
}

export default garageScreen(EnquiryRoute);

const useStyles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0 },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  square: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headRight: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 },
  aiRead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  job: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  tick: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(34,197,94,0.15)' },
  thread: { gap: 6 },
  bubbleWrap: { maxWidth: '82%', gap: 2 },
  bubbleIn: { alignSelf: 'flex-start' },
  bubbleOut: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  bubble: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 18 },
  bubbleInFill: { backgroundColor: '#1C1C22', borderBottomLeftRadius: 6 },
  bubbleOutFill: { backgroundColor: '#25252C', borderBottomRightRadius: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  meta: { paddingHorizontal: 4 },
  system: { alignSelf: 'center', paddingHorizontal: 8, paddingVertical: 4 },
  details: { gap: 10, padding: 12 },
  detailsHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  edit: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4 },
  cells: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cell: { width: '48.5%', flexGrow: 1, flexBasis: '45%' },
  cellInner: { paddingHorizontal: 10, paddingVertical: 8 },
  cellValue: { marginTop: 2 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 10 },
  composerInput: { flex: 1, minHeight: 44, fontSize: 15, paddingHorizontal: 4, paddingVertical: 6 },
  actions: { flexDirection: 'row', gap: 6 },
  actionCell: { flex: 1, minWidth: 0 },
  action: { height: 50 },
  actionInner: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 4 },
  contact: { flexDirection: 'row', gap: 6 },
  sheet: { gap: 8, paddingBottom: 8 },
  delete: { minHeight: 44, paddingTop: 12 },
  editSheet: { gap: 10, paddingBottom: 8 },
  pair: { flexDirection: 'row', gap: 8 },
  field: { gap: 8 },
}));
