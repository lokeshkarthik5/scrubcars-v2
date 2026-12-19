import { LabelIcon } from '@/components/label-icon';
import type { ChannelConnection, ChannelName, EnquiryChannels } from '@repo/core/api/enquiry-channels';
import {
  CHANNELS_KEY,
  useDisconnectChannel,
  useEnquiryChannels,
  usePickInstagramAccount,
  useStartInstagramConnect,
  useWhatsAppSignupConfig,
} from '@repo/core/api/hooks/use-enquiry-channels';
import { channelErrorWords, CONNECT_ERROR_WORDS } from '@repo/core/enquiry-channels';
import { sinceWords } from '@repo/core/enquiries';
import { useT } from '@repo/core/i18n';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, View } from 'react-native';

import { Edge, Raised, Recessed, RedButton } from '@repo/native-ui/finish';
import { IconAlertTriangle, IconBrandInstagram, IconBrandWhatsapp, IconShare } from '@repo/native-ui/icons';
import { Tap } from '@repo/native-ui/motion';
import { LoadError, SkeletonList } from '@repo/native-ui/primitives';
import { ConfirmSheet } from '@repo/native-ui/sheet';
import { T } from '@repo/native-ui/text';
import { createStyles } from '@repo/native-ui/theme';
import { toast } from '@repo/native-ui/toast';

import { garageScreen } from '@/components/app-shell';
import { Footnote, IconWell } from '@/components/book/parts';
import { ScreenHeader } from '@/components/nav/screen-header';
import { Note, StatusDot, useChannelError, useNow } from '@/components/enquiries/channels';
import { EnquiryScreen } from '@/components/enquiries/parts';
import { useIsVendorAdmin } from '@/lib/auth';
import { useConnectReturn } from '@/lib/enquiry-connect';
import { APP_SCHEME } from '@/lib/enquiry-channels-view';
import { useRefreshOnFocus } from '@/lib/use-refresh-on-focus';

const QUIET = '#A8A8B2';
const INSTAGRAM_RETURN = `${APP_SCHEME}://book/enquiries/connect`;

/**
 * Connect your accounts (E7; the web's app/book/enquiries/connect/page.tsx): Instagram through
 * Meta's Instagram login in the phone's sign-in browser, which comes back to this screen;
 * WhatsApp Business through Embedded Signup, which runs only on a web page, so the app opens the
 * garage website's WhatsApp page (a one-time handoff in its link) in the phone's browser, and that
 * page's "Open the Detlio app" comes back here with `?wa=finish&pending=`. Either way this screen
 * finishes the connection (lib/enquiry-connect.ts). The owner connects and disconnects; a staff seat
 * sees how each one stands.
 */
function ConnectScreen() {
  const t = useT();
  const styles = useStyles();
  const isOwner = useIsVendorAdmin();
  const channels = useEnquiryChannels();
  const back = useConnectReturn();
  const toasted = useRef<unknown>(null);
  useRefreshOnFocus(CHANNELS_KEY);

  // Back from the browser (WhatsApp's page, or Android's Instagram login): read the status again.
  const refetch = channels.refetch;
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refetch();
    });
    return () => subscription.remove();
  }, [refetch]);

  useEffect(() => {
    if (back.state?.kind !== 'connected' || toasted.current === back.state) return;
    toasted.current = back.state;
    toast.success(back.state.channel === 'instagram' ? t('Instagram connected') : t('WhatsApp connected'));
    void refetch();
  }, [back.state, refetch, t]);

  const error =
    back.state?.kind === 'error'
      ? { title: t(CONNECT_ERROR_WORDS[back.state.error].title), body: t(CONNECT_ERROR_WORDS[back.state.error].body) }
      : back.state?.kind === 'refused'
        ? {
            title: t('{name} wasn’t connected', { name: back.state.channel === 'instagram' ? 'Instagram' : 'WhatsApp' }),
            body: (() => {
              const words = channelErrorWords(back.state.code, back.state.channel);
              return words ? t(words) : t('Try again in a minute.');
            })(),
          }
        : null;

  return (
    <EnquiryScreen>
      <ScreenHeader title={t('Connect your accounts')} parent="/book/enquiries" />
      <T size={14} lh={20} color={QUIET}>
        {t('Connect once. New DMs, comments and WhatsApp messages show up in Enquiries, and you reply from here.')}
      </T>

      {error ? (
        <Edge radius={22} style={styles.warnEdge} innerStyle={styles.errorCard} accessibilityRole="alert" testID="connect-error">
          <IconAlertTriangle size={20} color="#F5A524" />
          <View style={styles.flex}>
            <T variant="t3" weight={600}>
              {error.title}
            </T>
            <T size={12.5} lh={17} color={QUIET}>
              {error.body}
            </T>
          </View>
          <Tap feel="card" accessibilityRole="button" accessibilityLabel={t('OK')} onPress={back.dismiss} style={styles.ok}>
            <T variant="t4" weight={600} ink="label">
              {t('OK')}
            </T>
          </Tap>
        </Edge>
      ) : null}

      {channels.isError && !channels.data ? (
        <LoadError what={t('your accounts')} onRetry={() => void channels.refetch()} />
      ) : !channels.data || back.finishing ? (
        <SkeletonList count={2} height={144} />
      ) : (
        <>
          <InstagramCard data={channels.data} isOwner={isOwner} onReturn={back.take} />
          <WhatsAppCard data={channels.data} isOwner={isOwner} />
        </>
      )}

      {!isOwner ? <Footnote>{t('Only the garage owner can connect or disconnect accounts.')}</Footnote> : null}

      <Recessed radius={16} innerStyle={styles.tip}>
        <T size={12.5} lh={17} color="#C8C8D0">
          {t('Instagram must be a Business or Creator account. In Instagram, turn on Settings → Messages → Allow access to messages.')}
        </T>
      </Recessed>
      <View style={styles.shareTip}>
        <IconShare size={16} color={QUIET} />
        <T size={12.5} lh={17} color={QUIET} style={styles.flex}>
          {t('No Meta sign-in? Long-press a WhatsApp message → Share → Detlio.')}
        </T>
      </View>
    </EnquiryScreen>
  );
}

/** "Last message 2 min ago", from the channel's last event. */
function useLastWords() {
  const t = useT();
  const now = useNow(60_000);
  return (iso: string | null) => {
    if (!iso) return t('No messages yet');
    const since = sinceWords(iso, now);
    const when =
      since.kind === 'now'
        ? t('just now')
        : since.kind === 'min'
          ? t('{count} min ago', { count: since.n ?? 0 })
          : since.kind === 'hour'
            ? t('{count} h ago', { count: since.n ?? 0 })
            : since.kind === 'yesterday'
              ? t('Yesterday')
              : (since.day ?? '');
    return t('Last message {when}', { when });
  };
}

function ChannelStatus({ connection }: { connection: ChannelConnection }) {
  const t = useT();
  if (connection.status === 'connected') return <StatusDot tone="good">{t('Connected')}</StatusDot>;
  if (connection.status === 'needs_reconnect') return <StatusDot tone="warn">{t('Needs reconnecting')}</StatusDot>;
  if (connection.status === 'choosing') return <StatusDot tone="warn">{t('Pick an account')}</StatusDot>;
  return <StatusDot tone="off">{t('Not connected')}</StatusDot>;
}

function ChannelCard({ channel, icon, title, sub, connection, children }: { channel: ChannelName; icon: ReactNode; title: string; sub: string; connection: ChannelConnection; children: ReactNode }) {
  const styles = useStyles();
  return (
    <Edge radius={22} innerStyle={styles.card} accessibilityLabel={title} testID={`connect-${channel}`}>
      <View style={styles.cardHead}>
        <IconWell>{icon}</IconWell>
        <View style={styles.flex}>
          <T size={15} weight={600}>
            {title}
          </T>
          <T size={12} color={QUIET} numberOfLines={2}>
            {sub}
          </T>
        </View>
        <ChannelStatus connection={connection} />
      </View>
      {children}
    </Edge>
  );
}

/** The connected line: when the last message came, and Disconnect (the owner's). */
function ConnectedLine({ channel, connection, isOwner }: { channel: ChannelName; connection: ChannelConnection; isOwner: boolean }) {
  const t = useT();
  const styles = useStyles();
  const last = useLastWords();
  const channelError = useChannelError();
  const disconnect = useDisconnectChannel();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const name = channel === 'instagram' ? 'Instagram' : 'WhatsApp';
  return (
    <View style={styles.connectedLine}>
      <T size={12} color={QUIET} style={styles.flex}>
        {last(connection.lastEventAt)}
      </T>
      {isOwner ? (
        <Tap feel="card"
          accessibilityRole="button"
          accessibilityLabel={t('Disconnect {name}?', { name })}
          onPress={() => {
            setError(undefined);
            setConfirm(true);
          }}
          style={styles.ok}
        >
          <T size={12.5} weight={600} ink="label">
            {t('Disconnect')}
          </T>
        </Tap>
      ) : null}
      <ConfirmSheet
        open={confirm}
        onClose={() => setConfirm(false)}
        level="firm"
        title={t('Disconnect {name}?', { name })}
        body={
          channel === 'instagram'
            ? t('New Instagram messages stop coming to Detlio. The enquiries you have stay here.')
            : t('New WhatsApp messages stop coming to Detlio. The enquiries you have stay here. Your WhatsApp Business app keeps working.')
        }
        confirmLabel={t('Disconnect')}
        busy={disconnect.isPending}
        error={error}
        onConfirm={() =>
          new Promise<void>((resolve) =>
            disconnect.mutate(channel, {
              onSuccess: () => {
                toast.success(t('{name} disconnected', { name }));
                setConfirm(false);
                resolve();
              },
              onError: (failed) => {
                setError(channelError(failed, channel, t("Couldn't disconnect it.")));
                resolve();
              },
            })
          )
        }
      />
    </View>
  );
}

function BigRedButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <RedButton height={50} radius={18} disabled={disabled} onPress={onPress} accessibilityLabel={label}>
      {label}
    </RedButton>
  );
}

function InstagramCard({ data, isOwner, onReturn }: { data: EnquiryChannels; isOwner: boolean; onReturn: (url: string | null | undefined) => void }) {
  const t = useT();
  const styles = useStyles();
  const channelError = useChannelError();
  const connection = data.instagram;
  const start = useStartInstagramConnect();
  const pick = usePickInstagramAccount();
  const [opening, setOpening] = useState(false);
  const username = connection.account?.username;

  // Meta's login in the phone's sign-in browser; it comes back to this screen's address.
  const connect = () =>
    start.mutate('app', {
      onSuccess: async ({ url }) => {
        setOpening(true);
        try {
          const result = await WebBrowser.openAuthSessionAsync(url, INSTAGRAM_RETURN);
          if (result.type === 'success') onReturn(result.url);
        } catch {
          toast.error(t("Couldn't open Instagram."));
        } finally {
          setOpening(false);
        }
      },
      onError: (error) => toast.error(channelError(error, 'instagram', t("Couldn't open Instagram."))),
    });

  return (
    <ChannelCard
      channel="instagram"
      icon={<LabelIcon icon={IconBrandInstagram} size={19} />}
      title="Instagram"
      sub={username ? t('@{username} · DMs and comments', { username }) : t('DMs and comments')}
      connection={connection}
    >
      {!connection.available ? (
        <Note>{t('Connecting Instagram isn’t switched on yet.')}</Note>
      ) : connection.status === 'connected' ? (
        <ConnectedLine channel="instagram" connection={connection} isOwner={isOwner} />
      ) : connection.status === 'choosing' && connection.choices?.length ? (
        <View style={styles.choices}>
          <T size={13} color="#C8C8D0">
            {isOwner ? t('Which Instagram account is your garage’s?') : t('The owner is picking an Instagram account.')}
          </T>
          {isOwner
            ? connection.choices.map((choice) => {
                const label = choice.username ? `@${choice.username}` : choice.id;
                return (
                  <Tap feel="card"
                    key={choice.id}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    disabled={pick.isPending}
                    onPress={() =>
                      pick.mutate(choice.id, {
                        onSuccess: () => toast.success(t('Instagram connected')),
                        onError: (error) => toast.error(channelError(error, 'instagram', t("Couldn't connect that account."))),
                      })
                    }
                  >
                    <Raised radius={18} innerStyle={styles.choice}>
                      <T variant="t3" weight={600} numberOfLines={1}>
                        {label}
                      </T>
                    </Raised>
                  </Tap>
                );
              })
            : null}
        </View>
      ) : isOwner ? (
        <>
          {connection.status === 'needs_reconnect' ? <Note tone="warn">{t('Instagram signed Detlio out. New messages won’t come in until you reconnect.')}</Note> : null}
          <BigRedButton
            label={start.isPending || opening ? t('Opening Instagram…') : connection.status === 'needs_reconnect' ? t('Reconnect Instagram') : t('Connect Instagram')}
            disabled={start.isPending || opening}
            onPress={connect}
          />
        </>
      ) : null}
    </ChannelCard>
  );
}

function WhatsAppCard({ data, isOwner }: { data: EnquiryChannels; isOwner: boolean }) {
  const t = useT();
  const styles = useStyles();
  const channelError = useChannelError();
  const connection = data.whatsapp;
  const config = useWhatsAppSignupConfig();
  const channels = useEnquiryChannels();
  const [opening, setOpening] = useState(false);
  const account = connection.account;
  const sub = connection.status === 'connected' && account?.phone ? [account.name, account.phone].filter(Boolean).join(' · ') : t('Keep using the app on your phone too');

  // Embedded Signup runs only on a web page: the garage website's, by a one-time handoff.
  const connect = () =>
    config.mutate(undefined, {
      onSuccess: async ({ connectUrl }) => {
        setOpening(true);
        try {
          await WebBrowser.openBrowserAsync(connectUrl);
        } catch {
          toast.error(t('Couldn’t get WhatsApp ready.'));
        } finally {
          setOpening(false);
          void channels.refetch();
        }
      },
      onError: (error) => toast.error(channelError(error, 'whatsapp', t('Couldn’t get WhatsApp ready.'))),
    });

  return (
    <ChannelCard channel="whatsapp" icon={<LabelIcon icon={IconBrandWhatsapp} size={19} />} title={t('WhatsApp Business')} sub={sub} connection={connection}>
      {!connection.available ? (
        <Note>{t('Connecting WhatsApp isn’t switched on yet.')}</Note>
      ) : connection.status === 'connected' ? (
        <>
          <ConnectedLine channel="whatsapp" connection={connection} isOwner={isOwner} />
          <WhatsAppNotes />
        </>
      ) : isOwner ? (
        <>
          {connection.status === 'needs_reconnect' ? <Note tone="warn">{t('WhatsApp signed Detlio out. New messages won’t come in until you reconnect.')}</Note> : null}
          <View style={styles.steps}>
            {[t('Tap Connect and sign in with Facebook'), t('Type your garage name and WhatsApp number'), t('Confirm in your WhatsApp Business app')].map((step, index) => (
              <View key={step} style={styles.step}>
                <T size={13} lh={20} color="#C8C8D0" style={styles.stepNumber}>
                  {`${index + 1}.`}
                </T>
                <T size={13} lh={20} color="#C8C8D0" style={styles.flex}>
                  {step}
                </T>
              </View>
            ))}
          </View>
          <BigRedButton
            label={config.isPending || opening ? t('Getting ready…') : connection.status === 'needs_reconnect' ? t('Reconnect WhatsApp') : t('Connect WhatsApp')}
            disabled={config.isPending || opening}
            onPress={connect}
          />
          <T size={12} lh={16} color={QUIET}>
            {t('Opens in your phone’s browser. Come back here when it’s done.')}
          </T>
          <T size={12} lh={16} color={QUIET}>
            {t('Needs the WhatsApp Business app (the green one with a B). Your number and chats stay yours.')}
          </T>
          <WhatsAppNotes />
        </>
      ) : null}
    </ChannelCard>
  );
}

/** What WhatsApp costs, and the 14-day rule of coexistence (META-FACTS). */
function WhatsAppNotes() {
  const t = useT();
  const styles = useStyles();
  return (
    <Recessed radius={14} innerStyle={styles.notes}>
      <T size={12} lh={16} color={QUIET}>
        {t('Replies are free for the first 1,000 a month, then about ₹0.12 each, paid to Meta from your WhatsApp account. Add your own card in Meta’s WhatsApp Manager.')}
      </T>
      <T size={12} lh={16} color={QUIET}>
        {t('Open the WhatsApp Business app at least once every 2 weeks, or WhatsApp disconnects it from Detlio.')}
      </T>
    </Recessed>
  );
}

export default garageScreen(ConnectScreen);

const useStyles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0 },
  warnEdge: { borderWidth: 1, borderColor: 'rgba(245,165,36,0.3)' },
  errorCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  ok: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  card: { gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  connectedLine: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  choices: { gap: 8 },
  choice: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 14 },
  steps: { gap: 0 },
  step: { flexDirection: 'row', gap: 6 },
  stepNumber: { minWidth: 14 },
  notes: { gap: 6, paddingHorizontal: 12, paddingVertical: 10 },
  tip: { paddingHorizontal: 12, paddingVertical: 10 },
  shareTip: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 4 },
}));
