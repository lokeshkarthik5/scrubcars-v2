import { LabelIcon } from '@/components/label-icon';
import { ApiError } from '@repo/core/api/client';
import type { EnquiryDetail, EnquiryMessage } from '@repo/core/api/enquiries';
import type { EnquiryChannels } from '@repo/core/api/enquiry-channels';
import { useDraftEnquiryReply, useEnquiryChannels, usePublicReplyToEnquiry, useReplyToEnquiry } from '@repo/core/api/hooks/use-enquiry-channels';
import {
  CHANNEL_LIMITS,
  DELIVERY_WORDS,
  channelErrorWords,
  deliveryOf,
  failureWords,
  lineKindWords,
  newReplyClientId,
  openInAppUrl,
  replyLength,
  replyWindowWords,
  sendOnWords,
  windowClosedWords,
  type Channel,
} from '@repo/core/enquiry-channels';
import { useT } from '@repo/core/i18n';
import { useEffect, useState, type ReactNode } from 'react';
import { TextInput, View } from 'react-native';

import { Edge, Recessed, RedButton } from '@repo/native-ui/finish';
import { IconAlertTriangle, IconCheck, IconClock, IconRefresh, IconSend, IconSparkles } from '@repo/native-ui/icons';
import { ScSheet } from '@repo/native-ui/sheet';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';
import { toast } from '@repo/native-ui/toast';

import { go, RaisedButton } from '@/components/book/parts';
import { useIsVendorAdmin } from '@/lib/auth';
import { firstName } from '@/lib/enquiries-view';
import { errorText } from '@/lib/error-text';
import { openLink } from '@/lib/open-link';

import { IconChecks, IconExternalLink } from './icons';

/**
 * Enquiries part B's parts (0089) on the phone: the native twins of the web's
 * components/enquiries/channels.tsx (the reply-window tag, the Instagram/WhatsApp thread line
 * with its ticks, the reply box with "Suggest a reply", and the reconnect banner). Read the web
 * file first when changing one.
 */

const QUIET = '#A8A8B2';
const QUIETER = '#8E8E98';
const AMBER = '#F5C46B';
const WARN = '#F5A524';
const BAD = '#FF8A95';

/** A server error in words the garage reads: our own for a known code, else the server's. */
export function useChannelError() {
  const t = useT();
  return (error: unknown, channel: Channel | null, fallback: string) => {
    const code = error instanceof ApiError ? error.code : undefined;
    const words = channelErrorWords(code, channel);
    return words ? t(words) : errorText(error, fallback);
  };
}

/** The clock moving on: every 30 s, for the countdowns. */
export function useNow(everyMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

/** "23 h to reply", amber in the header (the mockup's tag-o with a clock). */
export function WindowTag({ closesAt, now }: { closesAt: string | null; now: Date }) {
  const t = useT();
  const styles = useStyles();
  const words = replyWindowWords(closesAt, now);
  if (!words) return null;
  return (
    <View style={styles.windowTag} testID="reply-window-tag">
      <IconClock size={13} color={AMBER} />
      <T size={12} weight={600} color={AMBER} numberOfLines={1}>
        {t(words.short, words.shortVars)}
      </T>
    </View>
  );
}

/** A green, amber or grey dot with its word: Connected / Needs reconnecting / Not connected. */
export function StatusDot({ tone, children }: { tone: 'good' | 'warn' | 'off'; children: string }) {
  const styles = useStyles();
  const color = tone === 'good' ? '#22C55E' : tone === 'warn' ? WARN : QUIETER;
  return (
    <View style={styles.statusDot}>
      <View style={[styles.dot, { backgroundColor: tone === 'off' ? '#5C5C66' : color, shadowColor: color, shadowOpacity: tone === 'off' ? 0 : 0.8 }]} />
      <T size={12} weight={600} color={color} numberOfLines={1}>
        {children}
      </T>
    </View>
  );
}

/**
 * The inbox's banner when Instagram or WhatsApp signed Detlio out: the owner gets Reconnect, a
 * staff seat is told to ask the owner.
 */
export function ReconnectBanner({ channels }: { channels?: EnquiryChannels }) {
  const t = useT();
  const styles = useStyles();
  const isOwner = useIsVendorAdmin();
  if (!channels) return null;
  const which = (['instagram', 'whatsapp'] as const).filter((name) => channels[name].status === 'needs_reconnect');
  if (which.length === 0) return null;
  const names = which.map((name) => (name === 'instagram' ? 'Instagram' : 'WhatsApp')).join(' · ');
  return (
    <Edge radius={22} style={styles.warnEdge} innerStyle={styles.banner} accessibilityRole="summary" testID="reconnect-banner">
      <IconAlertTriangle size={20} color={WARN} />
      <View style={styles.flex}>
        <T variant="t3" weight={600}>
          {t('{names} needs connecting again', { names })}
        </T>
        <T size={12} color={QUIET}>
          {isOwner ? t('New messages won’t come in until you reconnect.') : t('Ask the garage owner to reconnect it.')}
        </T>
      </View>
      {isOwner ? (
        <RedButton height={44} radius={12} onPress={() => go('/book/enquiries/connect')} style={styles.reconnect}>
          <T size={13} weight={600} color="#FFFFFF">
            {t('Reconnect')}
          </T>
        </RedButton>
      ) : null}
    </Edge>
  );
}

function Ticks({ status }: { status: string }) {
  const t = useT();
  const delivery = deliveryOf(status);
  if (!delivery || delivery === 'failed') return null;
  const label = t(DELIVERY_WORDS[delivery]);
  if (delivery === 'sending') {
    return (
      <T size={11} color={QUIETER}>
        {label}
      </T>
    );
  }
  const color = delivery === 'read' ? '#5AB2FF' : QUIETER;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label}>
      {delivery === 'sent' ? <IconCheck size={13} color={color} /> : <IconChecks size={13} color={color} />}
    </View>
  );
}

/**
 * One line of an Instagram/WhatsApp enquiry's thread: theirs on the left, the garage's on the
 * right with who sent it and its ticks; an automatic reply, a public reply or a team note
 * labelled; a failed one in red with why. System lines stay quiet lines in the middle.
 */
export function ChannelLine({
  message,
  at,
  onChannel,
  enquiryId,
  channel,
}: {
  message: EnquiryMessage;
  at: string;
  onChannel: boolean;
  /** With the channel: a refused reply gets Try again (the same clientId, the same line). */
  enquiryId?: string;
  channel?: Channel;
}) {
  const t = useT();
  const styles = useStyles();
  const channelError = useChannelError();
  const reply = useReplyToEnquiry();
  if (message.kind === 'system') {
    return (
      <T size={12} color={QUIETER} align="center" style={styles.system}>
        {`${message.body} · ${at}`}
      </T>
    );
  }
  const side = message.direction === 'out' ? 'out' : 'in';
  const failed = message.status === 'failed';
  const note = onChannel && message.channel === 'note';
  const kindWords = note ? null : lineKindWords(message);
  const kind = note ? t('Team note') : kindWords ? t(kindWords) : null;
  const by = firstName(message.by);
  return (
    <View testID="thread-line" style={[styles.lineWrap, side === 'out' ? styles.lineOut : styles.lineIn]}>
      {kind ? (
        <T size={10.5} weight={600} tracking={0.02} uppercase color={QUIETER} style={styles.meta}>
          {kind}
        </T>
      ) : null}
      <View style={[styles.bubble, side === 'out' ? styles.bubbleOutFill : styles.bubbleInFill, note && styles.bubbleNote, failed && styles.bubbleFailed]}>
        <T size={14} lh={19}>
          {message.body}
        </T>
      </View>
      <View style={styles.metaRow}>
        <T size={11} color={QUIETER}>
          {by ? `${by} · ${at}` : at}
        </T>
        {side === 'out' && message.channel !== 'note' ? <Ticks status={message.status} /> : null}
      </View>
      {failed ? (
        <View accessibilityRole="alert" style={styles.metaRow}>
          <IconAlertTriangle size={13} color={BAD} />
          <T size={11.5} weight={600} color={BAD} style={styles.shrink}>
            {`${t(DELIVERY_WORDS.failed)}: ${t(failureWords(message.errorCode))}`}
          </T>
        </View>
      ) : null}
      {failed && enquiryId && channel && message.retryClientId && message.replyKind !== 'public_reply' ? (
        <RaisedButton
          label={reply.isPending ? t('Sending…') : t('Try again')}
          height={44}
          radius={12}
          icon={<LabelIcon icon={IconRefresh} size={15} />}
          disabled={reply.isPending}
          onPress={() =>
            reply.mutate(
              { id: enquiryId, text: message.body, clientId: message.retryClientId! },
              {
                onSuccess: () => toast.success(t('Sent')),
                onError: (error) => toast.error(channelError(error, channel, t("Couldn't send it. Try again."))),
              }
            )
          }
        />
      ) : null}
    </View>
  );
}

/**
 * The reply box of an Instagram/WhatsApp enquiry (E3): how long is left to reply, the text (the
 * channel's limit counted near the end), "Suggest a reply" (the AI's draft fills the box, never
 * sends), and Send on Instagram / WhatsApp. Closed: why, and a button to the channel's own app.
 * A comment enquiry also gets "Reply under the comment".
 */
export function ReplyBox({ detail }: { detail: EnquiryDetail }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const isOwner = useIsVendorAdmin();
  const channelError = useChannelError();
  const now = useNow();
  const block = detail.channel!;
  const channel: Channel = block.name;
  const { enquiry } = detail;
  const channels = useEnquiryChannels();
  const reply = useReplyToEnquiry();
  const draft = useDraftEnquiryReply();
  const [text, setText] = useState('');
  const [drafted, setDrafted] = useState(false);
  const [clientId, setClientId] = useState(() => newReplyClientId());
  const [publicOpen, setPublicOpen] = useState(false);
  const length = replyLength(channel, text);
  // The window can close while the screen is open: the box closes with it.
  const left = replyWindowWords(block.closesAt, now);
  const aiOn = channels.data?.ai.enabled !== false;
  const lastIn = [...detail.messages].reverse().find((line) => line.direction === 'in');

  const send = () => {
    if (!text.trim() || length.over || reply.isPending) return;
    reply.mutate(
      { id: enquiry.id, text: text.trim(), clientId },
      {
        onSuccess: () => {
          setText('');
          setDrafted(false);
          setClientId(newReplyClientId());
          toast.success(t('Sent'));
        },
        onError: (error) => {
          toast.error(channelError(error, channel, t("Couldn't send it. Try again.")));
          if (error instanceof ApiError && ['ENQUIRY_RECONNECT', 'ENQUIRY_WINDOW_CLOSED'].includes(error.code ?? '')) void channels.refetch();
        },
      }
    );
  };

  const suggest = () =>
    draft.mutate(enquiry.id, {
      onSuccess: (answer) => {
        setText(answer.draft);
        setDrafted(true);
      },
      onError: (error) => toast.error(channelError(error, channel, t("Couldn't write a draft just now."))),
    });

  if (!block.canReply || !left) {
    const reason = block.reason ?? 'ENQUIRY_WINDOW_CLOSED';
    const reconnect = reason === 'ENQUIRY_RECONNECT' || reason === 'ENQUIRY_NOT_CONNECTED';
    const reconnectWords = reconnect ? channelErrorWords(reason, channel) : null;
    return (
      <Recessed radius={18} innerStyle={styles.closed} testID="reply-closed">
        <T variant="t4" weight={600} ink="label">
          {reconnect ? (reconnectWords ? t(reconnectWords) : '') : t(windowClosedWords(channel))}
        </T>
        <T size={15} color="#5C5C66" style={styles.closedHint}>
          {t('Replies here are closed for now.')}
        </T>
        <View style={styles.buttons}>
          {reconnect && isOwner ? <RaisedButton label={t('Connect again')} height={44} onPress={() => go('/book/enquiries/connect')} /> : null}
          <RaisedButton
            label={channel === 'instagram' ? t('Open Instagram') : t('Open WhatsApp')}
            icon={<IconExternalLink size={16} />}
            height={44}
            onPress={() => openLink(openInAppUrl(channel, enquiry))}
          />
        </View>
      </Recessed>
    );
  }

  return (
    <Recessed radius={18} innerStyle={styles.box} testID="reply-box">
      <View style={styles.boxHead}>
        <View style={styles.statusDot}>
          <IconClock size={13} color={AMBER} />
          <T size={11.5} weight={600} color={AMBER}>
            {t(left.text, left.vars)}
          </T>
        </View>
        {drafted ? (
          <T size={11} color={QUIETER} style={styles.shrink}>
            {t('Suggested reply · edit before sending')}
          </T>
        ) : null}
      </View>
      {block.replyAs === 'private_reply' ? (
        <T size={12} lh={16} color={QUIET}>
          {t('This goes as a private message answering their comment. Instagram allows one, so make it count.')}
        </T>
      ) : null}
      <TextInput
        accessibilityLabel={t('Reply')}
        multiline
        value={text}
        onChangeText={(next) => {
          setText(next);
          if (!next) setDrafted(false);
        }}
        maxLength={CHANNEL_LIMITS.whatsappChars * 2}
        placeholder={channel === 'instagram' ? t('Reply on Instagram') : t('Reply on WhatsApp')}
        placeholderTextColor="#8A8A94"
        style={[styles.input, { color: colors.textPrimary }]}
      />
      {length.near ? (
        <T num size={11.5} weight={length.over ? 600 : 400} color={length.over ? BAD : QUIETER} align="right">
          {channel === 'instagram'
            ? t('{used} of {max} (Instagram counts emoji and Tamil letters as more than one)', { used: length.used, max: length.max })
            : t('{used} of {max}', { used: length.used, max: length.max })}
        </T>
      ) : null}
      <View style={styles.buttons}>
        {aiOn && lastIn ? (
          <RaisedButton
            label={draft.isPending ? t('Writing…') : t('Suggest a reply')}
            icon={<IconSparkles size={15} color={BAD} />}
            height={40}
            radius={12}
            disabled={draft.isPending}
            onPress={suggest}
          />
        ) : null}
        {block.canReplyPublicly ? <RaisedButton label={t('Reply under the comment')} height={40} radius={12} onPress={() => setPublicOpen(true)} /> : null}
        <RedButton height={44} radius={14} disabled={!text.trim() || length.over || reply.isPending} onPress={send} style={styles.send}>
          <View style={styles.sendInner}>
            <IconSend size={16} color="#FFFFFF" />
            <T size={14} weight={600} color="#FFFFFF" numberOfLines={1}>
              {reply.isPending ? t('Sending…') : t(sendOnWords(channel))}
            </T>
          </View>
        </RedButton>
      </View>
      {publicOpen ? <PublicReplySheet enquiryId={enquiry.id} onClose={() => setPublicOpen(false)} /> : null}
    </Recessed>
  );
}

/** A short public reply under their Instagram comment (300 characters). */
function PublicReplySheet({ enquiryId, onClose }: { enquiryId: string; onClose: () => void }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const channelError = useChannelError();
  const publicReply = usePublicReplyToEnquiry();
  const [text, setText] = useState('');
  const [clientId] = useState(() => newReplyClientId());
  const length = replyLength('public', text);
  const post = () =>
    publicReply.mutate(
      { id: enquiryId, text: text.trim(), clientId },
      {
        onSuccess: () => {
          toast.success(t('Posted under the comment'));
          onClose();
        },
        onError: (error) => toast.error(channelError(error, 'instagram', t("Couldn't post it. Try again."))),
      }
    );
  return (
    <ScSheet open onClose={onClose} accessibilityLabel={t('Reply under the comment')} horizontalPadding={16}>
      <View style={styles.sheet}>
        <T variant="t2">{t('Reply under the comment')}</T>
        <T variant="t4" weight={400} color={QUIET}>
          {t('Everyone can see this. Keep prices and phone numbers for the private reply.')}
        </T>
        <Recessed radius={18} innerStyle={styles.sheetInputWrap}>
          <TextInput
            accessibilityLabel={t('Public reply')}
            multiline
            value={text}
            onChangeText={setText}
            style={[styles.sheetInput, { color: colors.textPrimary }]}
          />
        </Recessed>
        <T num size={11.5} weight={length.over ? 600 : 400} color={length.over ? BAD : QUIETER} align="right">
          {t('{used} of {max}', { used: length.used, max: length.max })}
        </T>
        <RedButton height={48} radius={18} disabled={!text.trim() || length.over || publicReply.isPending} onPress={post}>
          {publicReply.isPending ? t('Posting…') : t('Post publicly')}
        </RedButton>
      </View>
    </ScSheet>
  );
}

/** A section's quiet amber or red line, as the web's `text-[12.5px]` notes. */
export function Note({ children, tone = 'quiet', alert }: { children: ReactNode; tone?: 'quiet' | 'warn' | 'bad'; alert?: boolean }) {
  return (
    <T accessibilityRole={alert ? 'alert' : undefined} size={12.5} lh={17} color={tone === 'warn' ? AMBER : tone === 'bad' ? BAD : QUIET}>
      {children}
    </T>
  );
}

const useStyles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  windowTag: { height: 26, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  statusDot: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  dot: { width: 7, height: 7, borderRadius: 4, shadowRadius: 4, shadowOffset: { width: 0, height: 0 } },
  warnEdge: { borderWidth: 1, borderColor: 'rgba(245,165,36,0.3)' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  reconnect: { paddingHorizontal: 14, justifyContent: 'center' },
  system: { alignSelf: 'center', paddingHorizontal: 8, paddingVertical: 4 },
  lineWrap: { maxWidth: '82%', gap: 2 },
  lineIn: { alignSelf: 'flex-start' },
  lineOut: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  bubble: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 18 },
  bubbleInFill: { backgroundColor: '#1C1C22', borderBottomLeftRadius: 6 },
  bubbleOutFill: { backgroundColor: '#25252C', borderBottomRightRadius: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  bubbleNote: { backgroundColor: 'transparent', borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.15)' },
  bubbleFailed: { borderWidth: 1, borderColor: 'rgba(255,77,94,0.55)' },
  meta: { paddingHorizontal: 4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4 },
  closed: { gap: 10, padding: 12 },
  closedHint: { paddingHorizontal: 4, paddingVertical: 6 },
  box: { gap: 8, paddingHorizontal: 12, paddingVertical: 10 },
  boxHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  input: { minHeight: 72, fontSize: 14, lineHeight: 19, paddingHorizontal: 4, paddingVertical: 4, textAlignVertical: 'top' },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: 8 },
  send: { paddingHorizontal: 16 },
  sendInner: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sheet: { gap: 10, paddingBottom: 8 },
  sheetInputWrap: { paddingHorizontal: 14, paddingVertical: 12 },
  sheetInput: { minHeight: 84, fontSize: 15, padding: 0, textAlignVertical: 'top' },
}));
