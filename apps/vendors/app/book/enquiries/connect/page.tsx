'use client'

import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  IconAlertTriangle,
  IconBrandInstagram,
  IconBrandWhatsapp,
  IconShare,
} from '@tabler/icons-react'
import { toast } from 'react-toastify'
import type {
  ChannelConnection,
  ChannelName,
  EnquiryChannels,
} from '@repo/core/api/enquiry-channels'
import {
  useCompleteWhatsAppConnect,
  useDisconnectChannel,
  useEnquiryChannels,
  usePickInstagramAccount,
  useStartInstagramConnect,
  useWhatsAppSignupConfig,
} from '@repo/core/api/hooks/use-enquiry-channels'
import {
  CONNECT_ERROR_WORDS,
  channelErrorWords,
} from '@repo/core/enquiry-channels'
import { sinceWords } from '@repo/core/enquiries'
import { useIsVendorAdmin } from '@repo/core/hooks/use-vendor-role'
import { useT } from '@repo/core/i18n'
import { cn } from '@repo/core/utils'
import { ConfirmSheet } from '@repo/ui/sc/confirm-sheet'
import { SkeletonList } from '@repo/ui/sc/skeleton'
import {
  BackHeader,
  Footnote,
  IconWell,
  LoadFailed,
  raised,
  redButton,
} from '@/components/book/parts'
import {
  StatusDot,
  useChannelError,
  useNow,
} from '@/components/enquiries/channels'
import { EnquiryScreen } from '@/components/enquiries/parts'
import { useConnectReturn } from '@/lib/enquiry-connect'
import { useEmbeddedSignup } from '@/lib/whatsapp-signup'

/**
 * Connect your accounts (E7): Instagram through Meta's Instagram login,
 * WhatsApp Business through Embedded Signup (coexistence: the garage keeps
 * its WhatsApp Business app). The owner connects and disconnects; a staff
 * seat sees how each one stands. The native app's connect screen opens
 * this site's WhatsApp page (connect/whatsapp) in the phone's browser.
 */
export default function ConnectPage() {
  return (
    <Suspense fallback={null}>
      <Connect />
    </Suspense>
  )
}

function Connect() {
  const t = useT()
  const isOwner = useIsVendorAdmin()
  const channels = useEnquiryChannels()
  const back = useConnectReturn()
  const toasted = useRef(false)

  useEffect(() => {
    if (back.state?.kind === 'connected' && !toasted.current) {
      toasted.current = true
      toast.success(
        back.state.channel === 'instagram'
          ? t('Instagram connected')
          : t('WhatsApp connected')
      )
    }
  }, [back.state, channels, t])

  const error =
    back.state?.kind === 'error'
      ? {
          title: t(CONNECT_ERROR_WORDS[back.state.error].title),
          body: t(CONNECT_ERROR_WORDS[back.state.error].body),
        }
      : back.state?.kind === 'refused'
        ? {
            title: t('{name} wasn’t connected', {
              name:
                back.state.channel === 'instagram' ? 'Instagram' : 'WhatsApp',
            }),
            body: (() => {
              const words = channelErrorWords(
                back.state.code,
                back.state.channel
              )
              return words ? t(words) : t('Try again in a minute.')
            })(),
          }
        : null

  return (
    <EnquiryScreen className="gap-4">
      <BackHeader title={t('Connect your accounts')} back="/book/enquiries" />
      <p className="text-[14px] leading-5 text-[#A8A8B2]">
        {t(
          'Connect once. New DMs, comments and WhatsApp messages show up in Enquiries, and you reply from here.'
        )}
      </p>

      {error && (
        <div
          role="alert"
          data-testid="connect-error"
          className="fx-edge flex gap-3 rounded-surface border border-[#F5A524]/30 px-3.5 py-3"
        >
          <IconAlertTriangle
            size={20}
            className="mt-0.5 shrink-0 text-[#F5A524]"
            aria-hidden
          />
          <span className="min-w-0 flex-1">
            <span className="block text-t3 font-semibold text-text-primary">
              {error.title}
            </span>
            <span className="mt-0.5 block text-[12.5px] leading-[17px] text-[#A8A8B2]">
              {error.body}
            </span>
          </span>
          <button
            type="button"
            onClick={back.dismiss}
            className="h-11 shrink-0 px-1 text-t4 font-semibold text-[#D4D4DA]"
          >
            {t('OK')}
          </button>
        </div>
      )}

      {channels.isError && !channels.data ? (
        <LoadFailed
          what={t('your accounts')}
          onRetry={() => void channels.refetch()}
        />
      ) : !channels.data || back.finishing ? (
        <SkeletonList count={2} itemClassName="h-36" />
      ) : (
        <>
          <InstagramCard data={channels.data} isOwner={isOwner} />
          <WhatsAppCard data={channels.data} isOwner={isOwner} />
        </>
      )}

      {!isOwner && (
        <Footnote>
          {t('Only the garage owner can connect or disconnect accounts.')}
        </Footnote>
      )}

      <div className="fx-recessed rounded-[16px] px-3 py-2.5 text-[12.5px] leading-[17px] text-[#C8C8D0]">
        {t(
          'Instagram must be a Business or Creator account. In Instagram, turn on Settings → Messages → Allow access to messages.'
        )}
      </div>
      <div className="flex items-start gap-2.5 px-1 text-[12.5px] leading-[17px] text-[#A8A8B2]">
        <IconShare size={16} className="mt-px shrink-0" aria-hidden />
        <span>
          {t(
            'No Meta sign-in? Long-press a WhatsApp message → Share → Detlio.'
          )}
        </span>
      </div>
    </EnquiryScreen>
  )
}

/** "Last message 2 min ago", from the channel's last event. */
function useLastWords() {
  const t = useT()
  const now = useNow(60_000)
  return (iso: string | null) => {
    if (!iso) return t('No messages yet')
    const since = sinceWords(iso, now)
    const when =
      since.kind === 'now'
        ? t('just now')
        : since.kind === 'min'
          ? t('{count} min ago', { count: since.n ?? 0 })
          : since.kind === 'hour'
            ? t('{count} h ago', { count: since.n ?? 0 })
            : since.kind === 'yesterday'
              ? t('Yesterday')
              : (since.day ?? '')
    return t('Last message {when}', { when })
  }
}

function ChannelStatus({ connection }: { connection: ChannelConnection }) {
  const t = useT()
  if (connection.status === 'connected')
    return <StatusDot tone="good">{t('Connected')}</StatusDot>
  if (connection.status === 'needs_reconnect')
    return <StatusDot tone="warn">{t('Needs reconnecting')}</StatusDot>
  if (connection.status === 'choosing')
    return <StatusDot tone="warn">{t('Pick an account')}</StatusDot>
  return <StatusDot tone="off">{t('Not connected')}</StatusDot>
}

function ChannelCard({
  channel,
  icon,
  title,
  sub,
  connection,
  children,
}: {
  channel: ChannelName
  icon: ReactNode
  title: string
  sub: string
  connection: ChannelConnection
  children: ReactNode
}) {
  return (
    <section
      data-testid={`connect-${channel}`}
      data-status={connection.status}
      aria-label={title}
      className="fx-edge flex flex-col gap-3 rounded-surface px-4 py-3.5"
    >
      <div className="flex items-center gap-3">
        <IconWell>{icon}</IconWell>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-text-primary">
            {title}
          </span>
          <span className="block truncate text-[12px] text-[#A8A8B2]">
            {sub}
          </span>
        </span>
        <ChannelStatus connection={connection} />
      </div>
      {children}
    </section>
  )
}

/** The connected line: when the last message came, and Disconnect (the owner's). */
function ConnectedLine({
  channel,
  connection,
  isOwner,
}: {
  channel: ChannelName
  connection: ChannelConnection
  isOwner: boolean
}) {
  const t = useT()
  const last = useLastWords()
  const channelError = useChannelError()
  const disconnect = useDisconnectChannel()
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const name = channel === 'instagram' ? 'Instagram' : 'WhatsApp'
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <span className="text-[12px] text-[#A8A8B2]">
        {last(connection.lastEventAt)}
      </span>
      {isOwner && (
        <button
          type="button"
          onClick={() => {
            setError(undefined)
            setConfirm(true)
          }}
          className="h-11 px-1 text-[12.5px] font-semibold text-[#D4D4DA]"
        >
          {t('Disconnect')}
        </button>
      )}
      <ConfirmSheet
        open={confirm}
        onClose={() => setConfirm(false)}
        level="firm"
        title={t('Disconnect {name}?', { name })}
        body={
          channel === 'instagram'
            ? t(
                'New Instagram messages stop coming to Detlio. The enquiries you have stay here.'
              )
            : t(
                'New WhatsApp messages stop coming to Detlio. The enquiries you have stay here. Your WhatsApp Business app keeps working.'
              )
        }
        confirmLabel={t('Disconnect')}
        busy={disconnect.isPending}
        error={error}
        onConfirm={() =>
          new Promise<void>((resolve) =>
            disconnect.mutate(channel, {
              onSuccess: () => {
                toast.success(t('{name} disconnected', { name }))
                setConfirm(false)
                resolve()
              },
              onError: (failed) => {
                setError(
                  channelError(failed, channel, t("Couldn't disconnect it."))
                )
                resolve()
              },
            })
          )
        }
      />
    </div>
  )
}

function InstagramCard({
  data,
  isOwner,
}: {
  data: EnquiryChannels
  isOwner: boolean
}) {
  const t = useT()
  const channelError = useChannelError()
  const connection = data.instagram
  const start = useStartInstagramConnect()
  const pick = usePickInstagramAccount()
  const username = connection.account?.username
  const connect = () =>
    start.mutate('web', {
      onSuccess: ({ url }) => window.location.assign(url),
      onError: (error) =>
        toast.error(
          channelError(error, 'instagram', t("Couldn't open Instagram."))
        ),
    })

  return (
    <ChannelCard
      channel="instagram"
      icon={
        <IconBrandInstagram size={19} className="text-[#D4D4DA]" aria-hidden />
      }
      title="Instagram"
      sub={
        username
          ? t('@{username} · DMs and comments', { username })
          : t('DMs and comments')
      }
      connection={connection}
    >
      {!connection.available ? (
        <p className="text-[12.5px] text-[#A8A8B2]">
          {t('Connecting Instagram isn’t switched on yet.')}
        </p>
      ) : connection.status === 'connected' ? (
        <ConnectedLine
          channel="instagram"
          connection={connection}
          isOwner={isOwner}
        />
      ) : connection.status === 'choosing' && connection.choices?.length ? (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] text-[#C8C8D0]">
            {isOwner
              ? t('Which Instagram account is your garage’s?')
              : t('The owner is picking an Instagram account.')}
          </p>
          {isOwner &&
            connection.choices.map((choice) => (
              <button
                key={choice.id}
                type="button"
                disabled={pick.isPending}
                onClick={() =>
                  pick.mutate(choice.id, {
                    onSuccess: () => toast.success(t('Instagram connected')),
                    onError: (error) =>
                      toast.error(
                        channelError(
                          error,
                          'instagram',
                          t("Couldn't connect that account.")
                        )
                      ),
                  })
                }
                className={cn(
                  raised,
                  'flex min-h-12 items-center rounded-control px-3.5 text-t3 font-semibold text-text-primary'
                )}
              >
                {choice.username ? `@${choice.username}` : choice.id}
              </button>
            ))}
        </div>
      ) : isOwner ? (
        <>
          {connection.status === 'needs_reconnect' && (
            <p className="text-[12.5px] leading-[17px] text-[#F5C46B]">
              {t(
                'Instagram signed Detlio out. New messages won’t come in until you reconnect.'
              )}
            </p>
          )}
          <button
            type="button"
            onClick={connect}
            disabled={start.isPending}
            className={cn(
              redButton,
              'h-[50px] rounded-[18px] text-[15px] font-semibold text-white disabled:opacity-60'
            )}
          >
            {start.isPending
              ? t('Opening Instagram…')
              : connection.status === 'needs_reconnect'
                ? t('Reconnect Instagram')
                : t('Connect Instagram')}
          </button>
        </>
      ) : null}
    </ChannelCard>
  )
}

function WhatsAppCard({
  data,
  isOwner,
}: {
  data: EnquiryChannels
  isOwner: boolean
}) {
  const t = useT()
  const channelError = useChannelError()
  const connection = data.whatsapp
  const config = useWhatsAppSignupConfig()
  const complete = useCompleteWhatsAppConnect()
  const wanted =
    isOwner && connection.available && connection.status !== 'connected'
  const asked = useRef(false)

  // Facebook's window must open straight from the tap, so the config (and
  // Facebook's script) is fetched as soon as the card can be used.
  useEffect(() => {
    if (!wanted || asked.current) return
    asked.current = true
    config.mutate(undefined, {
      onError: () => {
        asked.current = false
      },
    })
  }, [wanted, config])

  const signup = useEmbeddedSignup(config.data ?? null, (finish) =>
    complete.mutateAsync(finish).then(
      () => toast.success(t('WhatsApp connected')),
      (error: unknown) =>
        toast.error(
          channelError(
            error,
            'whatsapp',
            t('WhatsApp didn’t finish connecting. Try again in a minute.')
          )
        )
    )
  )

  const account = connection.account
  const sub =
    connection.status === 'connected' && account?.phone
      ? [account.name, account.phone].filter(Boolean).join(' · ')
      : t('Keep using the app on your phone too')

  return (
    <ChannelCard
      channel="whatsapp"
      icon={
        <IconBrandWhatsapp size={19} className="text-[#D4D4DA]" aria-hidden />
      }
      title={t('WhatsApp Business')}
      sub={sub}
      connection={connection}
    >
      {!connection.available ? (
        <p className="text-[12.5px] text-[#A8A8B2]">
          {t('Connecting WhatsApp isn’t switched on yet.')}
        </p>
      ) : connection.status === 'connected' ? (
        <>
          <ConnectedLine
            channel="whatsapp"
            connection={connection}
            isOwner={isOwner}
          />
          <WhatsAppNotes />
        </>
      ) : isOwner ? (
        <>
          {connection.status === 'needs_reconnect' && (
            <p className="text-[12.5px] leading-[17px] text-[#F5C46B]">
              {t(
                'WhatsApp signed Detlio out. New messages won’t come in until you reconnect.'
              )}
            </p>
          )}
          <ol className="m-0 list-decimal pl-[18px] text-[13px] leading-5 text-[#C8C8D0]">
            <li>{t('Tap Connect and sign in with Facebook')}</li>
            <li>{t('Type your garage name and WhatsApp number')}</li>
            <li>{t('Confirm in your WhatsApp Business app')}</li>
          </ol>
          <button
            type="button"
            onClick={signup.start}
            disabled={
              !signup.ready ||
              signup.state === 'open' ||
              signup.state === 'finishing'
            }
            className={cn(
              redButton,
              'h-[50px] rounded-[18px] text-[15px] font-semibold text-white disabled:opacity-60'
            )}
          >
            {signup.state === 'finishing'
              ? t('Connecting…')
              : signup.state === 'open'
                ? t('Finish in the Facebook window')
                : !signup.ready && !config.isError
                  ? t('Getting ready…')
                  : connection.status === 'needs_reconnect'
                    ? t('Reconnect WhatsApp')
                    : t('Connect WhatsApp')}
          </button>
          {(signup.state === 'cancelled' || signup.state === 'failed') && (
            <p role="alert" className="text-[12.5px] text-[#FF8A95]">
              {signup.state === 'cancelled'
                ? t(
                    'WhatsApp wasn’t connected. The Facebook window was closed before the last step.'
                  )
                : t(
                    'Couldn’t open Facebook’s window. Turn off any pop-up blocker and try again.'
                  )}
            </p>
          )}
          {config.isError && (
            <p role="alert" className="text-[12.5px] text-[#FF8A95]">
              {channelError(
                config.error,
                'whatsapp',
                t('Couldn’t get WhatsApp ready.')
              )}
            </p>
          )}
          <p className="text-[12px] leading-4 text-[#A8A8B2]">
            {t(
              'Needs the WhatsApp Business app (the green one with a B). Your number and chats stay yours.'
            )}
          </p>
          <WhatsAppNotes />
        </>
      ) : null}
    </ChannelCard>
  )
}

/** What WhatsApp costs, and the 14-day rule of coexistence (META-FACTS). */
function WhatsAppNotes() {
  const t = useT()
  return (
    <div className="fx-recessed flex flex-col gap-1.5 rounded-[14px] px-3 py-2.5 text-[12px] leading-4 text-[#A8A8B2]">
      <p>
        {t(
          'Replies are free for the first 1,000 a month, then about ₹0.12 each, paid to Meta from your WhatsApp account. Add your own card in Meta’s WhatsApp Manager.'
        )}
      </p>
      <p>
        {t(
          'Open the WhatsApp Business app at least once every 2 weeks, or WhatsApp disconnects it from Detlio.'
        )}
      </p>
    </div>
  )
}
