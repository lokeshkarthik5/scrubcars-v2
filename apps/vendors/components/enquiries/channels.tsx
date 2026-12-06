'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import {
  IconAlertTriangle,
  IconCheck,
  IconChecks,
  IconClock,
  IconExternalLink,
  IconRefresh,
  IconSend,
  IconSparkles,
} from '@tabler/icons-react'
import { toast } from 'react-toastify'
import { ApiError } from '@repo/core/api/client'
import type { EnquiryDetail, EnquiryMessage } from '@repo/core/api/enquiries'
import type { EnquiryChannels } from '@repo/core/api/enquiry-channels'
import {
  useDraftEnquiryReply,
  useEnquiryChannels,
  usePublicReplyToEnquiry,
  useReplyToEnquiry,
} from '@repo/core/api/hooks/use-enquiry-channels'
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
} from '@repo/core/enquiry-channels'
import { useIsVendorAdmin } from '@repo/core/hooks/use-vendor-role'
import { useT } from '@repo/core/i18n'
import { cn } from '@repo/core/utils'
import { ScSheet } from '@repo/ui/sc/modal'
import { errorText, raised, redButton } from '@/components/book/parts'

/**
 * Enquiries part B's parts (0089) on the web: the reply-window tag, the
 * Instagram/WhatsApp thread line with its ticks, the reply box with
 * "Suggest a reply", and the reconnect banner. The native app's
 * components/enquiries/channels.tsx draws the same parts.
 */

/** A server error in words the garage reads: our own for a known code, else the server's. */
export function useChannelError() {
  const t = useT()
  return (error: unknown, channel: Channel | null, fallback: string) => {
    const code = error instanceof ApiError ? error.code : undefined
    const words = channelErrorWords(code, channel)
    return words ? t(words) : errorText(error, fallback)
  }
}

/** The clock moving on: every 30 s, for the countdowns. */
export function useNow(everyMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), everyMs)
    return () => clearInterval(timer)
  }, [everyMs])
  return now
}

/** "23 h to reply", amber in the header (the mockup's tag-o with a clock). */
export function WindowTag({
  closesAt,
  now,
}: {
  closesAt: string | null
  now: Date
}) {
  const t = useT()
  const words = replyWindowWords(closesAt, now)
  if (!words) return null
  return (
    <span
      className="gb-tag-o h-[26px] gap-1.5 px-2.5 text-[12px] font-semibold text-[#F5C46B]"
      data-testid="reply-window-tag"
    >
      <IconClock size={13} aria-hidden />
      {t(words.short, words.shortVars)}
    </span>
  )
}

/** A green, amber or grey dot with its word: Connected / Needs reconnecting / Not connected. */
export function StatusDot({
  tone,
  children,
}: {
  tone: 'good' | 'warn' | 'off'
  children: ReactNode
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 text-[12px] font-semibold',
        tone === 'good'
          ? 'text-[#22C55E]'
          : tone === 'warn'
            ? 'text-[#F5A524]'
            : 'text-[#8E8E98]'
      )}
    >
      <span
        aria-hidden
        className={cn(
          'size-[7px] rounded-full',
          tone === 'good'
            ? 'bg-[#22C55E] shadow-[0_0_8px_rgb(34_197_94/0.8)]'
            : tone === 'warn'
              ? 'bg-[#F5A524] shadow-[0_0_8px_rgb(245_165_36/0.7)]'
              : 'bg-[#5C5C66]'
        )}
      />
      {children}
    </span>
  )
}

/**
 * The inbox's banner when Instagram or WhatsApp signed Detlio out: the
 * owner gets Reconnect, a staff seat is told to ask the owner.
 */
export function ReconnectBanner({ channels }: { channels?: EnquiryChannels }) {
  const t = useT()
  const isOwner = useIsVendorAdmin()
  if (!channels) return null
  const which = (['instagram', 'whatsapp'] as const).filter(
    (name) => channels[name].status === 'needs_reconnect'
  )
  if (which.length === 0) return null
  const names = which
    .map((name) => (name === 'instagram' ? 'Instagram' : 'WhatsApp'))
    .join(' · ')
  return (
    <div
      role="status"
      data-testid="reconnect-banner"
      className="fx-edge flex items-center gap-3 rounded-surface border border-[#F5A524]/30 px-3.5 py-3"
    >
      <IconAlertTriangle
        size={20}
        className="shrink-0 text-[#F5A524]"
        aria-hidden
      />
      <span className="min-w-0 flex-1">
        <span className="block text-t3 font-semibold text-text-primary">
          {t('{names} needs connecting again', { names })}
        </span>
        <span className="block text-[12px] text-[#A8A8B2]">
          {isOwner
            ? t('New messages won’t come in until you reconnect.')
            : t('Ask the garage owner to reconnect it.')}
        </span>
      </span>
      {isOwner && (
        <Link
          href="/book/enquiries/connect"
          className={cn(
            redButton,
            'flex h-10 shrink-0 items-center rounded-small px-3.5 text-t4 font-semibold text-white'
          )}
        >
          {t('Reconnect')}
        </Link>
      )}
    </div>
  )
}

function Ticks({ status }: { status: string }) {
  const t = useT()
  const delivery = deliveryOf(status)
  if (!delivery || delivery === 'failed') return null
  const label = t(DELIVERY_WORDS[delivery])
  if (delivery === 'sending')
    return <span className="text-[#8E8E98]">{label}</span>
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex',
        delivery === 'read' ? 'text-[#5AB2FF]' : 'text-[#8E8E98]'
      )}
    >
      {delivery === 'sent' ? (
        <IconCheck size={13} aria-hidden />
      ) : (
        <IconChecks size={13} aria-hidden />
      )}
    </span>
  )
}

/**
 * One line of an Instagram/WhatsApp enquiry's thread: theirs on the left,
 * the garage's on the right with who sent it and its ticks; an automatic
 * reply, a public reply or a team note labelled; a failed one in red with
 * why. System lines stay quiet lines in the middle.
 */
export function ChannelLine({
  message,
  at,
  onChannel,
  enquiryId,
  channel,
}: {
  message: EnquiryMessage
  at: string
  onChannel: boolean
  /** With the channel: a refused reply gets Try again (the same clientId, the same line). */
  enquiryId?: string
  channel?: Channel
}) {
  const t = useT()
  const channelError = useChannelError()
  const reply = useReplyToEnquiry()
  if (message.kind === 'system') {
    return (
      <p className="self-center px-2 py-1 text-center text-[12px] text-[#8E8E98]">
        {message.body} · {at}
      </p>
    )
  }
  const side = message.direction === 'out' ? 'out' : 'in'
  const failed = message.status === 'failed'
  const kind =
    onChannel && message.channel === 'note'
      ? t('Team note')
      : (() => {
          const words = lineKindWords(message)
          return words ? t(words) : null
        })()
  const by = message.by?.split(' ')[0]
  return (
    <div
      data-testid="thread-line"
      data-direction={side}
      className={cn(
        'flex max-w-[82%] flex-col gap-0.5',
        side === 'out' ? 'items-end self-end' : 'self-start'
      )}
    >
      {kind && (
        <span className="px-1 text-[10.5px] font-semibold tracking-[0.02em] text-[#8E8E98] uppercase">
          {kind}
        </span>
      )}
      <div
        className={cn(
          'px-3 py-[9px] text-[14px] leading-[19px] break-words whitespace-pre-wrap text-text-primary',
          side === 'out'
            ? 'rounded-[18px] rounded-br-[6px] bg-[linear-gradient(180deg,#2b2b32,#202027)] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.08)]'
            : 'rounded-[18px] rounded-bl-[6px] bg-[#1c1c22]',
          onChannel &&
            message.channel === 'note' &&
            'border border-dashed border-white/15 bg-none bg-transparent shadow-none',
          failed && 'shadow-[inset_0_0_0_1px_rgb(255_77_94/0.55)]'
        )}
      >
        {message.body}
      </div>
      <span className="flex items-center gap-1 px-1 text-[11px] text-[#8E8E98]">
        {by ? `${by} · ${at}` : at}
        {side === 'out' && message.channel !== 'note' && (
          <Ticks status={message.status} />
        )}
      </span>
      {failed && (
        <span
          role="alert"
          className="flex items-center gap-1 px-1 text-[11.5px] font-semibold text-[#FF8A95]"
        >
          <IconAlertTriangle size={13} aria-hidden />
          {t(DELIVERY_WORDS.failed)}: {t(failureWords(message.errorCode))}
        </span>
      )}
      {failed &&
        enquiryId &&
        channel &&
        message.retryClientId &&
        message.replyKind !== 'public_reply' && (
          <button
            type="button"
            disabled={reply.isPending}
            onClick={() =>
              reply.mutate(
                {
                  id: enquiryId,
                  text: message.body,
                  clientId: message.retryClientId!,
                },
                {
                  onSuccess: () => toast.success(t('Sent')),
                  onError: (error) =>
                    toast.error(
                      channelError(
                        error,
                        channel,
                        t("Couldn't send it. Try again.")
                      )
                    ),
                }
              )
            }
            className={cn(
              raised,
              'flex h-11 items-center gap-1.5 rounded-small px-3.5 text-[13px] font-semibold text-text-primary disabled:text-[#8E8E98]'
            )}
          >
            <IconRefresh size={15} aria-hidden />
            {reply.isPending ? t('Sending…') : t('Try again')}
          </button>
        )}
    </div>
  )
}

/**
 * The reply box of an Instagram/WhatsApp enquiry (E3): how long is left to
 * reply, the text (the channel's limit counted near the end), "Suggest a
 * reply" (the AI's draft fills the box, never sends), and Send on
 * Instagram / WhatsApp. Closed: why, and a button to the channel's own app.
 * A comment enquiry also gets "Reply under the comment".
 */
export function ReplyBox({ detail }: { detail: EnquiryDetail }) {
  const t = useT()
  const isOwner = useIsVendorAdmin()
  const channelError = useChannelError()
  const now = useNow()
  const block = detail.channel!
  const channel: Channel = block.name
  const { enquiry } = detail
  const channels = useEnquiryChannels()
  const reply = useReplyToEnquiry()
  const draft = useDraftEnquiryReply()
  const [text, setText] = useState('')
  const [drafted, setDrafted] = useState(false)
  const [clientId, setClientId] = useState(() => newReplyClientId())
  const [publicOpen, setPublicOpen] = useState(false)
  const length = replyLength(channel, text)
  const left = replyWindowWords(block.closesAt, now)
  // The window can close while the page is open: the box closes with it.
  const aiOn = channels.data?.ai.enabled !== false
  const lastIn = [...detail.messages]
    .reverse()
    .find((line) => line.direction === 'in')

  const send = () => {
    if (!text.trim() || length.over || reply.isPending) return
    reply.mutate(
      { id: enquiry.id, text: text.trim(), clientId },
      {
        onSuccess: () => {
          setText('')
          setDrafted(false)
          setClientId(newReplyClientId())
          toast.success(t('Sent'))
        },
        onError: (error) => {
          toast.error(
            channelError(error, channel, t("Couldn't send it. Try again."))
          )
          if (
            error instanceof ApiError &&
            ['ENQUIRY_RECONNECT', 'ENQUIRY_WINDOW_CLOSED'].includes(
              error.code ?? ''
            )
          ) {
            void channels.refetch()
          }
        },
      }
    )
  }

  const suggest = () =>
    draft.mutate(enquiry.id, {
      onSuccess: (answer) => {
        setText(answer.draft)
        setDrafted(true)
      },
      onError: (error) =>
        toast.error(
          channelError(error, channel, t("Couldn't write a draft just now."))
        ),
    })

  if (!block.canReply || !left) {
    const reason = block.reason ?? 'ENQUIRY_WINDOW_CLOSED'
    const reconnect =
      reason === 'ENQUIRY_RECONNECT' || reason === 'ENQUIRY_NOT_CONNECTED'
    return (
      <div
        className="fx-recessed flex flex-col gap-2.5 rounded-[18px] p-3"
        data-testid="reply-closed"
      >
        <p className="text-t4 font-semibold text-[#D4D4DA]">
          {reconnect
            ? (() => {
                const words = channelErrorWords(reason, channel)
                return words ? t(words) : ''
              })()
            : t(windowClosedWords(channel))}
        </p>
        <textarea
          aria-label={t('Reply')}
          disabled
          rows={2}
          placeholder={t('Replies here are closed for now.')}
          className="min-h-11 resize-none rounded-[12px] border-0 bg-transparent px-1 py-1.5 text-t3 text-[#5C5C66] outline-none placeholder:text-[#5C5C66]"
        />
        <div className="flex flex-wrap justify-end gap-2">
          {reconnect && isOwner && (
            <Link
              href="/book/enquiries/connect"
              className={cn(
                raised,
                'flex h-11 items-center rounded-control px-4 text-t4 font-semibold text-text-primary'
              )}
            >
              {t('Connect again')}
            </Link>
          )}
          <a
            href={openInAppUrl(channel, enquiry)}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              raised,
              'flex h-11 items-center gap-2 rounded-control px-4 text-t4 font-semibold text-text-primary'
            )}
          >
            <IconExternalLink size={16} aria-hidden />
            {channel === 'instagram' ? t('Open Instagram') : t('Open WhatsApp')}
          </a>
        </div>
      </div>
    )
  }

  return (
    <div
      className="fx-recessed flex flex-col gap-2 rounded-[18px] px-3 py-2.5"
      data-testid="reply-box"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[#F5C46B]">
          <IconClock size={13} aria-hidden />
          {t(left.text, left.vars)}
        </span>
        {drafted && (
          <span className="text-[11px] text-[#8E8E98]">
            {t('Suggested reply · edit before sending')}
          </span>
        )}
      </div>
      {block.replyAs === 'private_reply' && (
        <p className="text-[12px] leading-[16px] text-[#A8A8B2]">
          {t(
            'This goes as a private message answering their comment. Instagram allows one, so make it count.'
          )}
        </p>
      )}
      <textarea
        aria-label={t('Reply')}
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          if (!event.target.value) setDrafted(false)
        }}
        rows={3}
        maxLength={CHANNEL_LIMITS.whatsappChars * 2}
        placeholder={
          channel === 'instagram'
            ? t('Reply on Instagram')
            : t('Reply on WhatsApp')
        }
        className="min-h-[72px] resize-none border-0 bg-transparent px-1 py-1 text-[14px] leading-[19px] text-text-primary outline-none placeholder:text-[#8A8A94]"
      />
      {length.near && (
        <p
          className={cn(
            'text-right font-numeric text-[11.5px]',
            length.over ? 'font-semibold text-[#FF8A95]' : 'text-[#8E8E98]'
          )}
        >
          {channel === 'instagram'
            ? t(
                '{used} of {max} (Instagram counts emoji and Tamil letters as more than one)',
                {
                  used: length.used,
                  max: length.max,
                }
              )
            : t('{used} of {max}', { used: length.used, max: length.max })}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {aiOn && lastIn && (
          <button
            type="button"
            onClick={suggest}
            disabled={draft.isPending}
            className={cn(
              raised,
              'flex h-10 items-center gap-1.5 rounded-small px-3 text-[13px] font-semibold text-text-primary disabled:text-[#8E8E98]'
            )}
          >
            <IconSparkles size={15} className="text-[#FF8A95]" aria-hidden />
            {draft.isPending ? t('Writing…') : t('Suggest a reply')}
          </button>
        )}
        {block.canReplyPublicly && (
          <button
            type="button"
            onClick={() => setPublicOpen(true)}
            className={cn(
              raised,
              'flex h-10 items-center rounded-small px-3 text-[13px] font-semibold text-text-primary'
            )}
          >
            {t('Reply under the comment')}
          </button>
        )}
        <button
          type="button"
          onClick={send}
          disabled={!text.trim() || length.over || reply.isPending}
          className={cn(
            redButton,
            'flex h-10 items-center gap-1.5 rounded-[14px] px-4 text-[14px] font-semibold text-white disabled:opacity-50'
          )}
        >
          <IconSend size={16} aria-hidden />
          {reply.isPending ? t('Sending…') : t(sendOnWords(channel))}
        </button>
      </div>
      {publicOpen && (
        <PublicReplySheet
          enquiryId={enquiry.id}
          onClose={() => setPublicOpen(false)}
        />
      )}
    </div>
  )
}

/** A short public reply under their Instagram comment (300 characters). */
function PublicReplySheet({
  enquiryId,
  onClose,
}: {
  enquiryId: string
  onClose: () => void
}) {
  const t = useT()
  const channelError = useChannelError()
  const publicReply = usePublicReplyToEnquiry()
  const [text, setText] = useState('')
  const [clientId] = useState(() => newReplyClientId())
  const length = replyLength('public', text)
  const post = () =>
    publicReply.mutate(
      { id: enquiryId, text: text.trim(), clientId },
      {
        onSuccess: () => {
          toast.success(t('Posted under the comment'))
          onClose()
        },
        onError: (error) =>
          toast.error(
            channelError(error, 'instagram', t("Couldn't post it. Try again."))
          ),
      }
    )
  return (
    <ScSheet
      open
      onClose={onClose}
      aria-label={t('Reply under the comment')}
      className="px-4"
    >
      <div className="flex flex-col gap-2.5 pb-2">
        <h2 className="text-t2 font-semibold text-text-primary">
          {t('Reply under the comment')}
        </h2>
        <p className="text-t4 text-[#A8A8B2]">
          {t(
            'Everyone can see this. Keep prices and phone numbers for the private reply.'
          )}
        </p>
        <textarea
          aria-label={t('Public reply')}
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={3}
          className="fx-recessed min-h-[84px] resize-none rounded-control px-3.5 py-3 text-t3 text-text-primary outline-none"
        />
        <p
          className={cn(
            'text-right font-numeric text-[11.5px]',
            length.over ? 'font-semibold text-[#FF8A95]' : 'text-[#8E8E98]'
          )}
        >
          {t('{used} of {max}', { used: length.used, max: length.max })}
        </p>
        <button
          type="button"
          disabled={!text.trim() || length.over || publicReply.isPending}
          onClick={post}
          className={cn(
            redButton,
            'h-12 rounded-control text-t3 font-semibold text-white disabled:opacity-50'
          )}
        >
          {publicReply.isPending ? t('Posting…') : t('Post publicly')}
        </button>
      </div>
    </ScSheet>
  )
}
