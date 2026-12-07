import { randomBytes, randomInt } from 'node:crypto'
import type { ChannelName, ChannelTemplateState } from '../../db/schema.js'
import { AiUnavailableError } from '../../lib/ai.js'
import { env, isInstagramConfigured, isWhatsAppConfigured } from '../../lib/env.js'
import { dayNamed, draftReply, partNamed, redact, timesToOffer } from '../../lib/enquiry-ai.js'
import {
  AUTOMATION_DEFAULTS,
  AUTOMATION_KEYS,
  AUTOMATION_LIMITS,
  TEMPLATE_LANGUAGE,
  WHATSAPP_TEMPLATES,
  automationTextProblem,
  type AutomationKey,
} from '../../lib/enquiry-automations.js'
import {
  CHANNEL_LIMITS,
  connectErrorFor,
  connectReturnUrl,
  replyTextProblem,
  whatsAppFinishAppUrl,
  type ConnectError,
  type ConnectReturn,
} from '../../lib/enquiry-channels.js'
import { AppError } from '../../lib/errors.js'
import { istDateKey, istDayLabel, istMidnight, istParts, istTimeLabel } from '../../lib/ist.js'
import { logger } from '../../lib/logger.js'
import { MetaError, metaGraph, type TemplateInfo } from '../../lib/meta-graph.js'
import { hashHandoffCode, newHandoffCode, signCode, verifyCode } from '../../lib/token-crypto.js'
import { vendorInBin } from '../../lib/vendor-bin.js'
import { notFound, type Viewer } from '../garage-book/garage-book.viewer.js'
import { enquiriesRepository } from '../enquiries/enquiries.repository.js'
import { enquiriesService } from '../enquiries/enquiries.service.js'
import { jobSlots } from '../vendors/vendors.service.js'
import { rulesFor } from './enquiry-channels.automations.js'
import { enquiryAiClient } from './enquiry-channels.ingest.js'
import { appFor, dialogBase, errInfo, graphConfig, seal, unseal } from './enquiry-channels.meta.js'
import { channelsRepository as repo, type ConnectionRow } from './enquiry-channels.repository.js'
import { ChannelSendError, OUTBOUND_STALE_MS, sendOnChannel, type Outgoing } from './enquiry-channels.send.js'
import { replyChannel, replyPlan } from './enquiry-channels.view.js'
import type {
  AutomationsInput,
  InstagramStartInput,
  PublicReplyInput,
  ReplyInput,
  WhatsAppCompleteInput,
} from './enquiry-channels.validation.js'

/**
 * Enquiries part B (0089; ENQUIRIES-SPEC.md): a garage connects its own
 * Instagram (DMs and comments, through Instagram's Unified Login) and its
 * WhatsApp Business number (Embedded Signup, coexistence with the app), so
 * enquiries arrive by themselves; it replies from Detlio inside Meta's
 * windows, the AI drafts, and its automations run.
 *
 * Who: connecting and disconnecting, and the automations, are the owner's;
 * replying and drafting are every seat's. Tokens are sealed at rest
 * (META_TOKEN_KEY) and never leave the server. Logs carry ids, never a
 * message, a name, a phone or a token.
 */

const log = logger.child({ module: 'enquiry-channels' })

const LOGIN_STATE_MS = 15 * 60 * 1000
const HANDOFF_MS = 10 * 60 * 1000
/** A login finished at Meta waits this long for the garage's owner to finish it in Detlio. */
const PENDING_MS = 15 * 60 * 1000
/** Delivered, or on its way to being: a resend of the same clientId is the same reply. */
const SENT_STATUSES = new Set(['sent', 'delivered', 'read'])

/** WhatsApp's register errors for a number whose two-step verification PIN isn't Detlio's. */
const PIN_MISMATCH_CODES = new Set([133005, 133008, 133009])

function off(channel: ChannelName) {
  return new AppError(
    503,
    channel === 'instagram'
      ? 'Connecting Instagram isn’t switched on yet.'
      : 'Connecting WhatsApp isn’t switched on yet.',
    channel === 'instagram' ? 'ENQUIRY_IG_OFF' : 'ENQUIRY_WA_OFF'
  )
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null
  return e?.code === '23505' || e?.cause?.code === '23505'
}

/** The connection as the screens show it: never the token or Meta's user id. */
function connectionView(channel: ChannelName, row: ConnectionRow | null) {
  const configured = channel === 'instagram' ? isInstagramConfigured() : isWhatsAppConfigured()
  return {
    channel,
    available: configured,
    status: row?.status ?? 'disconnected',
    account:
      row && row.status !== 'disconnected'
        ? channel === 'instagram'
          ? { id: row.externalAccountId, username: row.igUsername }
          : {
              id: row.externalAccountId,
              phone: row.displayPhone,
              name: row.verifiedName,
              onBusinessApp: row.onBusinessApp,
            }
        : null,
    // Several Instagram accounts came back from the login: the owner picks one.
    choices: row?.status === 'choosing' ? (row.accountChoices ?? []) : null,
    templates:
      channel === 'whatsapp' && row?.templates
        ? Object.entries(row.templates).map(([name, state]) => ({ name, status: state.status }))
        : null,
    connectedAt: row?.connectedAt?.toISOString() ?? null,
    lastEventAt: row?.lastEventAt?.toISOString() ?? null,
    lastError: row?.lastErrorCode ?? null,
  }
}

interface LoginState extends Record<string, unknown> {
  v: string
  u: string
  n: string
  r: ConnectReturn
}

class ConnectFailure extends Error {
  constructor(public readonly code: ConnectError) {
    super(code)
  }
}

/** What an Instagram login left to finish: sealed, for the garage that started it. */
interface InstagramPending {
  token: string
  metaUserId: string | null
  metaUserIds: string[]
  clientBusinessId: string | null
  accounts: Array<{ id: string; username: string | null }>
}

/** What an Embedded Signup left to finish (the code already exchanged; it lasts 5 minutes). */
interface WhatsAppExchanged {
  token: string
  wabaId: string
  phoneNumberId: string
  businessId: string | null
  coexistence: boolean
  metaUserId: string | null
  metaUserIds: string[]
}

const pendingExpired = () =>
  new AppError(410, 'That connection took too long or was already used. Start connecting again.', 'ENQUIRY_CONNECT_EXPIRED')

/** Keep a login's result for the garage's owner to finish: the one-time id to carry back. */
async function keepPending(
  channel: ChannelName,
  who: { vendorId: string; userId: string },
  result: InstagramPending | WhatsAppExchanged,
  now: Date
): Promise<{ pending: string; expiresAt: Date }> {
  const { code, hash } = newHandoffCode()
  const expiresAt = new Date(now.getTime() + PENDING_MS)
  await repo.createPending({
    hash,
    channel,
    vendorId: who.vendorId,
    userId: who.userId,
    sealed: seal(JSON.stringify(result), who.vendorId, channel === 'instagram' ? 'instagram_pending' : 'whatsapp_pending'),
    expiresAt,
  })
  return { pending: code, expiresAt }
}

/**
 * Use a pending login up (once, whoever tries) and open it, only for the
 * garage and owner who started it: a link forwarded to another garage's
 * owner, finished in their session, is refused (and spent).
 */
async function takePending<T>(viewer: Viewer, channel: ChannelName, pending: string, now: Date): Promise<T> {
  const hash = hashHandoffCode(pending)
  const row = hash ? await repo.consumePending(hash, channel, now) : null
  if (!row) throw pendingExpired()
  if (row.vendorId !== viewer.vendorId || row.userId !== viewer.userId) {
    log.warn({ vendorId: viewer.vendorId, channel }, 'enquiry_channels:pending_other_garage')
    throw new AppError(
      403,
      'This connection was started from another garage or account on Detlio. Start connecting again from this garage.',
      'ENQUIRY_CONNECT_OTHER_GARAGE'
    )
  }
  const plain = unseal(row.sealed, row.vendorId, channel === 'instagram' ? 'instagram_pending' : 'whatsapp_pending')
  if (!plain) throw pendingExpired()
  return JSON.parse(plain) as T
}

/** Every id Meta may name the person who logged in by: /me's, and debug_token's app-scoped user_id. */
async function metaIdsOf(channel: ChannelName, token: string): Promise<{ metaUserId: string | null; metaUserIds: string[]; clientBusinessId: string | null }> {
  const config = graphConfig()
  const me = await metaGraph.me(config, token).catch(() => ({ id: null, clientBusinessId: null }))
  const app = appFor(channel)
  const debug = app ? await metaGraph.debugToken(config, app, token).catch(() => null) : null
  const ids = [...new Set([me.id, debug?.userId].filter((id): id is string => Boolean(id)))]
  return { metaUserId: me.id, metaUserIds: ids, clientBusinessId: me.clientBusinessId }
}

async function enquiryDetail(viewer: Viewer, id: string, now: Date) {
  const row = await enquiriesRepository.byId(viewer.vendorId, id)
  if (!row) notFound('Enquiry')
  return enquiriesService.detail(viewer, row, now)
}

async function channelFactsOr404(viewer: Viewer, id: string) {
  const facts = await repo.facts(viewer.vendorId, id)
  if (!facts) notFound('Enquiry')
  return facts
}

/** The connection a reply goes on, live, or the reason it can't. */
async function liveConnectionFor(vendorId: string, channel: ChannelName): Promise<ConnectionRow> {
  const connection = await repo.connection(vendorId, channel)
  if (connection?.status === 'needs_reconnect') {
    throw new AppError(
      409,
      channel === 'instagram'
        ? 'Instagram signed Detlio out. Connect Instagram again.'
        : 'WhatsApp signed Detlio out. Connect WhatsApp again.',
      'ENQUIRY_RECONNECT'
    )
  }
  if (!connection || connection.status !== 'connected') {
    throw new AppError(
      409,
      channel === 'instagram' ? 'Connect Instagram to reply here.' : 'Connect WhatsApp to reply here.',
      'ENQUIRY_NOT_CONNECTED'
    )
  }
  return connection
}

export const channelsService = {
  // ─── What's connected ──────────────────────────────────────────────────────

  async channels(viewer: Pick<Viewer, 'vendorId'>) {
    const rows = await repo.connectionsOf(viewer.vendorId)
    const garage = await repo.garage(viewer.vendorId)
    return {
      instagram: connectionView('instagram', rows.find((row) => row.channel === 'instagram') ?? null),
      whatsapp: connectionView('whatsapp', rows.find((row) => row.channel === 'whatsapp') ?? null),
      ai: { enabled: garage?.aiEnabled ?? false, available: enquiryAiClient() !== null },
    }
  },

  // ─── Instagram (Unified Login) ─────────────────────────────────────────────

  /** The login dialog's URL, with a signed state naming the garage, the owner and where to come back to. */
  instagramStart(viewer: Viewer, input: InstagramStartInput, now = new Date()) {
    if (!isInstagramConfigured()) throw off('instagram')
    const state = signCode(
      { v: viewer.vendorId, u: viewer.userId, n: randomBytes(9).toString('base64url'), r: input.return },
      { keys: env.metaTokenKeys, purpose: 'instagram_login', expiresAt: new Date(now.getTime() + LOGIN_STATE_MS) }
    )
    const params = new URLSearchParams({
      client_id: env.igMetaAppId!,
      config_id: env.igLoginConfigId!,
      redirect_uri: env.igRedirectUri!,
      response_type: 'code',
      prompt: 'login',
      state,
    })
    log.info({ vendorId: viewer.vendorId }, 'enquiry_channels:instagram_start')
    return { url: `${dialogBase()}/${env.metaGraphVersion}/dialog/oauth?${params.toString()}` }
  },

  /**
   * Meta sends the browser back here (GET, public). The state is checked,
   * the code exchanged, the garage's Instagram accounts read; nothing is
   * connected here. The result is kept (sealed, 15 minutes, one use) for the
   * garage and owner the state names, and the browser (or app) is sent to
   * `…/book/enquiries/connect?ig=finish&pending=<id>`, where that owner's own
   * session finishes it (`POST /connect/instagram/finish`). Whoever's
   * browser this is, it can't attach an account to anyone else's garage.
   */
  async instagramCallback(
    query: { code?: string; state?: string; error?: string; error_reason?: string },
    now = new Date()
  ): Promise<string> {
    const verdict = verifyCode<LoginState>(query.state, {
      keys: env.metaTokenKeys,
      purpose: 'instagram_login',
      now,
    })
    const target: ConnectReturn = verdict.ok && verdict.payload.r === 'app' ? 'app' : 'web'
    const back = (outcome: Parameters<typeof connectReturnUrl>[2]) => connectReturnUrl(target, env.vendorSiteUrl, outcome)
    if (!verdict.ok) return back({ ok: false, error: verdict.code === 'expired' ? 'ig_expired' : 'ig_failed' })
    if (query.error || !query.code) return back({ ok: false, error: 'ig_cancelled' })
    if (!isInstagramConfigured()) return back({ ok: false, error: 'ig_off' })
    const { v: vendorId, u: userId } = verdict.payload
    const garage = await repo.garage(vendorId)
    if (!garage || garage.deleted || !garage.enquiriesEnabled || !env.garageBook || !env.enquiries) {
      return back({ ok: false, error: 'ig_off' })
    }
    if (!(await repo.isActiveOwner(vendorId, userId))) return back({ ok: false, error: 'ig_failed' })

    const config = graphConfig()
    try {
      const { accessToken } = await metaGraph.exchangeCode(config, {
        appId: env.igMetaAppId!,
        appSecret: env.igMetaAppSecret!,
        code: query.code,
        redirectUri: env.igRedirectUri!,
      })
      const ids = await metaIdsOf('instagram', accessToken)
      const accounts = await metaGraph.assignedInstagramAccounts(config, accessToken)
      if (accounts.length === 0) return back({ ok: false, error: 'ig_no_account' })
      const { pending } = await keepPending(
        'instagram',
        { vendorId, userId },
        { token: accessToken, ...ids, accounts },
        now
      )
      log.info({ vendorId, accounts: accounts.length }, 'enquiry_channels:instagram_pending')
      return back({ ok: true, pending })
    } catch (err) {
      const error = err instanceof ConnectFailure ? err.code : connectErrorFor(err)
      log.warn(
        { vendorId, error, metaCode: err instanceof MetaError ? err.code : null },
        'enquiry_channels:instagram_connect_failed'
      )
      return back({ ok: false, error })
    }
  },

  /**
   * The garage's owner, signed in, finishes the Instagram login it started:
   * one account is connected at once (subscribed to Detlio's webhooks);
   * several are kept to pick from (`status: choosing`, then `/pick`).
   */
  async instagramFinish(viewer: Viewer, pending: string, now = new Date()) {
    if (!isInstagramConfigured()) throw off('instagram')
    const result = await takePending<InstagramPending>(viewer, 'instagram', pending, now)
    const me = { id: result.metaUserId, ids: result.metaUserIds, clientBusinessId: result.clientBusinessId }
    if (result.accounts.length > 1) {
      // The owner picks one next; until then the old account, if any, is off
      // (the pick connects the chosen one).
      await repo.transaction(async (tx) => {
        await repo.lockConnection(tx, viewer.vendorId, 'instagram')
        await repo.saveConnection(
          tx,
          viewer.vendorId,
          'instagram',
          {
            status: 'choosing',
            accountChoices: result.accounts,
            tokenCiphertext: seal(result.token, viewer.vendorId, 'instagram'),
            metaUserId: me.id,
            metaUserIds: me.ids,
            clientBusinessId: me.clientBusinessId,
            externalAccountId: null,
            igUsername: null,
            connectedBy: viewer.userId,
          },
          now
        )
      })
      log.info({ vendorId: viewer.vendorId, accounts: result.accounts.length }, 'enquiry_channels:instagram_choose')
      return channelsService.channels(viewer)
    }
    try {
      await connectInstagram(viewer.vendorId, viewer.userId, result.token, me, result.accounts[0]!, now)
    } catch (err) {
      throw connectFailureError(err instanceof ConnectFailure ? err.code : connectErrorFor(err))
    }
    return channelsService.channels(viewer)
  },

  /** The owner picks one of the Instagram accounts the login returned. */
  async instagramPick(viewer: Viewer, accountId: string, now = new Date()) {
    if (!isInstagramConfigured()) throw off('instagram')
    const current = await repo.connection(viewer.vendorId, 'instagram')
    const choice = current?.accountChoices?.find((account) => account.id === accountId)
    if (!current || current.status !== 'choosing' || !choice) {
      throw new AppError(409, 'Connect Instagram again to pick an account.', 'ENQUIRY_IG_PICK_EXPIRED')
    }
    const token = unseal(current.tokenCiphertext, viewer.vendorId, 'instagram')
    if (!token) throw new AppError(409, 'Connect Instagram again to pick an account.', 'ENQUIRY_IG_PICK_EXPIRED')
    try {
      await connectInstagram(
        viewer.vendorId,
        viewer.userId,
        token,
        { id: current.metaUserId, ids: current.metaUserIds, clientBusinessId: current.clientBusinessId },
        choice,
        now
      )
    } catch (err) {
      throw connectFailureError(err instanceof ConnectFailure ? err.code : connectErrorFor(err))
    }
    return channelsService.channels(viewer)
  },

  /** Disconnect a channel: Meta's webhooks for it stopped (best effort), the token wiped. Threads stay. */
  async disconnect(viewer: Viewer, channel: ChannelName, now = new Date()) {
    const current = await repo.connection(viewer.vendorId, channel)
    if (current && current.status !== 'disconnected') {
      const token = unseal(current.tokenCiphertext, viewer.vendorId, channel)
      if (token) {
        const config = graphConfig()
        const stop =
          channel === 'instagram'
            ? current.externalAccountId
              ? metaGraph.unsubscribeInstagram(config, token, current.externalAccountId)
              : Promise.resolve()
            : current.wabaId
              ? metaGraph.unsubscribeWaba(config, token, current.wabaId)
              : Promise.resolve()
        await stop.catch((err: unknown) =>
          log.warn(
            { vendorId: viewer.vendorId, channel, metaCode: err instanceof MetaError ? err.code : null },
            'enquiry_channels:unsubscribe_failed'
          )
        )
      }
      await repo.disconnect(current.id, now, { errorCode: null })
      log.info({ vendorId: viewer.vendorId, channel, by: viewer.userId }, 'enquiry_channels:disconnected')
    }
    return channelsService.channels(viewer)
  },

  // ─── WhatsApp (Embedded Signup) ────────────────────────────────────────────

  /**
   * What the connect page needs to run Embedded Signup: the app and its
   * configuration, and a one-time handoff (10 minutes) for when the page
   * runs in the phone's browser, outside the app's session.
   */
  async whatsAppConfig(viewer: Viewer, now = new Date()) {
    if (!isWhatsAppConfigured()) throw off('whatsapp')
    const { code, hash } = newHandoffCode()
    const expiresAt = new Date(now.getTime() + HANDOFF_MS)
    await repo.createHandoff({ hash, vendorId: viewer.vendorId, userId: viewer.userId, expiresAt })
    return {
      appId: env.waMetaAppId!,
      configId: env.waEsConfigId!,
      graphVersion: env.metaGraphVersion,
      handoff: code,
      expiresAt: expiresAt.toISOString(),
      connectUrl: `${env.vendorSiteUrl}/book/enquiries/connect/whatsapp?handoff=${code}`,
    }
  },

  /**
   * The connect page in the browser reads its config with the handoff (not
   * used up), and the garage it connects (`garage`: show "Connecting to
   * <garage>" before Meta opens, so a link from someone else is noticed).
   */
  async whatsAppHandoff(handoff: string, now = new Date()) {
    if (!isWhatsAppConfigured()) throw off('whatsapp')
    const hash = hashHandoffCode(handoff)
    const found = hash ? await repo.peekHandoff(hash, now) : null
    if (!found) throw new AppError(410, 'This link has expired. Start again from Detlio.', 'ENQUIRY_HANDOFF_EXPIRED')
    const garage = await repo.garage(found.vendorId)
    return {
      appId: env.waMetaAppId!,
      configId: env.waEsConfigId!,
      graphVersion: env.metaGraphVersion,
      garage: garage?.businessName ?? null,
      expiresAt: found.expiresAt.toISOString(),
    }
  },

  /**
   * Embedded Signup finished in the browser, outside the app: the handoff,
   * used up, says whose. The code is exchanged now (it lasts 5 minutes) and
   * the number checked, but nothing is connected: the result is kept for
   * the garage app's owner to finish signed in (`POST /connect/whatsapp/finish`
   * with `pending`; the page sends the phone back with `appUrl`).
   */
  async whatsAppCompleteWithHandoff(input: WhatsAppCompleteInput & { handoff: string }, now = new Date()) {
    if (!isWhatsAppConfigured()) throw off('whatsapp')
    const hash = hashHandoffCode(input.handoff)
    const used = hash ? await repo.consumeHandoff(hash, now) : null
    if (!used) throw new AppError(410, 'This link has expired. Start again from Detlio.', 'ENQUIRY_HANDOFF_EXPIRED')
    const garage = await whatsAppGarage(used)
    const exchanged = await exchangeWhatsApp(used.vendorId, input)
    const kept = await keepPending('whatsapp', used, exchanged, now)
    log.info({ vendorId: used.vendorId }, 'enquiry_channels:whatsapp_pending')
    return {
      pending: kept.pending,
      expiresAt: kept.expiresAt.toISOString(),
      garage: garage.businessName,
      appUrl: whatsAppFinishAppUrl(kept.pending),
    }
  },

  /** The garage app's owner, signed in, finishes what the connect page left. */
  async whatsAppFinish(viewer: Viewer, pending: string, now = new Date()) {
    if (!isWhatsAppConfigured()) throw off('whatsapp')
    await whatsAppGarage(viewer)
    const exchanged = await takePending<WhatsAppExchanged>(viewer, 'whatsapp', pending, now)
    await connectWhatsApp(viewer.vendorId, viewer.userId, exchanged, now)
    return channelsService.channels({ vendorId: viewer.vendorId })
  },

  /**
   * Embedded Signup's FINISH from the owner's own signed-in session (the
   * portal): exchanged and connected at once. The code is exchanged for the
   * business token, the number checked to be on the WABA, the WABA
   * subscribed to Detlio's webhooks, a new number registered (not for
   * coexistence: the number stays on the WhatsApp Business app), the
   * number's details read, and Detlio's two utility templates asked for.
   * Message history is not synced (Detlio reads only what arrives from now).
   */
  async whatsAppComplete(who: { vendorId: string; userId: string }, input: WhatsAppCompleteInput, now = new Date()) {
    if (!isWhatsAppConfigured()) throw off('whatsapp')
    const { vendorId, userId } = who
    await whatsAppGarage(who)
    if (input.handoff) {
      // Sent from the app's own session too: used up, and it must be this garage's.
      const hash = hashHandoffCode(input.handoff)
      const used = hash ? await repo.consumeHandoff(hash, now) : null
      if (used && used.vendorId !== vendorId) throw new AppError(403, 'This link is for another garage.', 'FORBIDDEN')
    }
    const exchanged = await exchangeWhatsApp(vendorId, input)
    await connectWhatsApp(vendorId, userId, exchanged, now)
    return channelsService.channels({ vendorId })
  },

  // ─── Replying ──────────────────────────────────────────────────────────────

  /**
   * A seat's reply on the enquiry's channel: inside 24 hours of their last
   * message as a DM / WhatsApp text, else (Instagram) as the private reply
   * to a comment of the last 7 days, else refused (ENQUIRY_WINDOW_CLOSED).
   * Claimed by clientId before it goes, so a resend never sends twice.
   */
  async reply(viewer: Viewer, id: string, input: ReplyInput, now = new Date()) {
    const facts = await channelFactsOr404(viewer, id)
    const channel = replyChannel(facts)
    if (!channel) {
      throw new AppError(409, 'This enquiry didn’t come from a connected Instagram or WhatsApp. Call or message them yourself.', 'ENQUIRY_NO_CHANNEL')
    }
    if (await alreadySent(id, input.clientId, now)) return enquiryDetail(viewer, id, now)
    const problem = replyTextProblem(channel, input.text)
    if (problem) throw new AppError(400, problem, 'ENQUIRY_TEXT_INVALID')
    const connection = await liveConnectionFor(viewer.vendorId, channel)
    const plan = await replyPlan(facts, channel, now)
    if (plan.as === null) throw new AppError(plan.refusal.status, plan.refusal.message, plan.refusal.code)
    const text = input.text.trim()
    const out: Outgoing = plan.as === 'dm' ? { as: 'dm', text } : { as: 'private_reply', commentId: plan.commentId, text }
    await sendClaimed(viewer, facts.id, connection, facts, out, input.clientId, now)
    return enquiryDetail(viewer, id, now)
  },

  /** A short public reply under the customer's comment (the latest, or the one named). */
  async publicReply(viewer: Viewer, id: string, input: PublicReplyInput, now = new Date()) {
    const facts = await channelFactsOr404(viewer, id)
    if (replyChannel(facts) !== 'instagram') {
      throw new AppError(409, 'Only an Instagram comment can get a public reply.', 'ENQUIRY_NO_COMMENT')
    }
    if (await alreadySent(id, input.clientId, now)) return enquiryDetail(viewer, id, now)
    const text = input.text.trim()
    if (!text) throw new AppError(400, 'Type a reply first.', 'ENQUIRY_TEXT_INVALID')
    if ([...text].length > CHANNEL_LIMITS.publicReplyChars) {
      throw new AppError(400, 'Keep a public reply under 300 characters.', 'ENQUIRY_TEXT_INVALID')
    }
    const comments = await repo.comments(viewer.vendorId, id)
    const comment = input.commentId ? comments.find((c) => c.commentId === input.commentId) : comments[0]
    if (!comment) throw new AppError(409, 'There’s no comment to reply to.', 'ENQUIRY_NO_COMMENT')
    const connection = await liveConnectionFor(viewer.vendorId, 'instagram')
    await sendClaimed(viewer, id, connection, facts, { as: 'public_reply', commentId: comment.commentId, text }, input.clientId, now)
    return enquiryDetail(viewer, id, now)
  },

  /**
   * An AI draft for the garage to edit and send (never sent from here): the
   * thread with contact details and names taken out, the garage's services
   * and prices, and free times on a day the customer named.
   */
  async draft(viewer: Viewer, id: string, now = new Date()) {
    const garage = await repo.garage(viewer.vendorId)
    if (!garage?.aiEnabled) throw new AppError(409, 'Turn on AI in Enquiries settings first.', 'ENQUIRY_AI_OFF')
    const client = enquiryAiClient()
    if (!client) throw new AppError(503, 'AI isn’t available right now.', 'AI_UNAVAILABLE')
    const facts = await channelFactsOr404(viewer, id)
    const thread = (await repo.thread(viewer.vendorId, id, 20)).filter((line) => line.kind !== 'system')
    const names = [facts.contactName, facts.handle, ...(await repo.teamNames(viewer.vendorId))]
    const lines = thread.map((line) => ({
      from: line.direction === 'in' ? ('customer' as const) : ('garage' as const),
      text: redact(line.body, names),
    }))
    const lastCustomer = [...thread].reverse().find((line) => line.direction === 'in')
    if (!lastCustomer) throw new AppError(409, 'There’s no message from them to answer yet.', 'ENQUIRY_NOTHING_TO_ANSWER')
    const services = (await repo.services(viewer.vendorId)).map((service) => ({
      name: service.name,
      // "700.00" → "700", "749.50" → "749.50": the AI repeats what it's given.
      priceRupees: String(service.price).replace(/\.00$/, ''),
      durationMins: service.durationMins,
    }))
    let freeTimes: { day: string; times: string[] } | null = null
    const day = dayNamed(lastCustomer.body, istDateKey(now))
    const vendor = day ? await enquiriesRepository.vendor(viewer.vendorId) : null
    if (day && vendor) {
      const slots = await jobSlots(vendor, { date: day, bookingType: 'dropin', durationMins: 60, serviceIds: [] })
      // Within the part of the day they asked for ("Saturday morning"), and never 12 AM first.
      const offered = timesToOffer<string>(slots.slots ?? [], (slot) => istParts(new Date(slot)).hour, partNamed(lastCustomer.body))
      const times = offered.map((slot) => istTimeLabel(new Date(slot)))
      freeTimes = { day: istDayLabel(new Date(istMidnight(day).getTime() + 12 * 3_600_000)), times }
    }
    try {
      const draft = await draftReply(client, {
        lines,
        garage: garage.businessName,
        services,
        freeTimes,
        channel: replyChannel(facts) ?? 'whatsapp',
      })
      if (!draft) throw new AiUnavailableError('empty draft')
      log.info({ vendorId: viewer.vendorId, enquiryId: id }, 'enquiry_channels:drafted')
      return { draft }
    } catch (err) {
      log.warn({ ...errInfo(err), enquiryId: id }, 'enquiry_channels:draft_failed')
      throw new AppError(503, 'Couldn’t write a draft just now. Try again, or type your reply.', 'AI_UNAVAILABLE')
    }
  },

  // ─── Automations (owner) ───────────────────────────────────────────────────

  async automations(viewer: Pick<Viewer, 'vendorId'>) {
    const rules = await rulesFor(viewer.vendorId)
    const garage = await repo.garage(viewer.vendorId)
    const whatsapp = await repo.connection(viewer.vendorId, 'whatsapp')
    return {
      ai: { enabled: garage?.aiEnabled ?? false, available: enquiryAiClient() !== null },
      rules: AUTOMATION_KEYS.map((key) => ({
        key,
        enabled: rules[key].enabled,
        text: rules[key].text,
        settings: rules[key].settings,
        defaultText: AUTOMATION_DEFAULTS[key].text,
        variables: AUTOMATION_DEFAULTS[key].variables,
        // The nudge is a notification to the garage, not a message to the customer.
        sends: key === 'follow_up_nudge' ? 'push' : 'message',
      })),
      whatsappTemplates: whatsapp?.templates
        ? Object.entries(whatsapp.templates).map(([name, state]) => ({ name, status: state.status }))
        : [],
    }
  },

  async saveAutomations(viewer: Viewer, input: AutomationsInput, now = new Date()) {
    const current = await rulesFor(viewer.vendorId)
    const seen = new Set<string>()
    const writes: Array<{ key: AutomationKey; enabled: boolean; text: string | null; settings: Record<string, unknown> }> = []
    for (const rule of input.rules ?? []) {
      if (seen.has(rule.key)) throw new AppError(400, 'Each automation once.', 'ENQUIRY_AUTOMATION_INVALID')
      seen.add(rule.key)
      let text: string | null = null
      if (rule.key !== 'follow_up_nudge') {
        text = (rule.text ?? current[rule.key].text ?? '').trim()
        const problem = automationTextProblem(rule.key, text)
        if (problem) throw new AppError(400, problem, 'ENQUIRY_AUTOMATION_TEXT')
      } else if (rule.text) {
        throw new AppError(400, 'The follow-up reminder has no message.', 'ENQUIRY_AUTOMATION_INVALID')
      }
      let settings: Record<string, unknown> = current[rule.key].settings
      if (rule.settings) {
        if (rule.key !== 'price_comment') {
          throw new AppError(400, 'Only the price reply has settings.', 'ENQUIRY_AUTOMATION_INVALID')
        }
        const publicReplyText = (rule.settings.publicReplyText ?? (settings.publicReplyText as string | undefined) ?? '').trim()
        if ([...publicReplyText].length > AUTOMATION_LIMITS.publicReplyMax) {
          throw new AppError(400, 'Keep the public reply under 300 characters.', 'ENQUIRY_AUTOMATION_TEXT')
        }
        const publicReply = rule.settings.publicReply ?? settings.publicReply === true
        if (publicReply) {
          const problem = automationTextProblem('price_comment', publicReplyText)
          if (problem) throw new AppError(400, problem, 'ENQUIRY_AUTOMATION_TEXT')
        }
        settings = { publicReply, publicReplyText }
      }
      writes.push({ key: rule.key, enabled: rule.enabled, text, settings })
    }
    for (const write of writes) await repo.saveAutomation(viewer.vendorId, write, viewer.userId, now)
    if (input.ai !== undefined) await repo.setAiEnabled(viewer.vendorId, input.ai)
    log.info({ vendorId: viewer.vendorId, rules: writes.length, ai: input.ai ?? null }, 'enquiry_channels:automations_saved')
    return channelsService.automations(viewer)
  },

  // ─── Admin: the pilot switch ───────────────────────────────────────────────

  async adminGet(vendorId: string) {
    const garage = await repo.adminGarage(vendorId)
    if (!garage || garage.purgedAt) throw new AppError(404, 'Garage not found', 'VENDOR_NOT_FOUND')
    const last = await repo.lastAdminChange(vendorId)
    const rows = await repo.connectionsOf(vendorId)
    return {
      enabled: garage.enabled,
      // Off server-wide (ENQUIRIES or GARAGE_BOOK), the switch does nothing yet.
      serverOn: env.garageBook && env.enquiries,
      instagram: { configured: isInstagramConfigured(), status: rows.find((r) => r.channel === 'instagram')?.status ?? 'disconnected' },
      whatsapp: { configured: isWhatsAppConfigured(), status: rows.find((r) => r.channel === 'whatsapp')?.status ?? 'disconnected' },
      lastChange: last ? { by: last.actorName, at: last.createdAt.toISOString() } : null,
    }
  },

  async adminSet(vendorId: string, enabled: boolean, actor: { sub: string; name: string }) {
    const garage = await repo.adminGarage(vendorId)
    if (!garage || garage.purgedAt) throw new AppError(404, 'Garage not found', 'VENDOR_NOT_FOUND')
    if (garage.deletedAt) throw vendorInBin()
    const saved = await repo.setEnabledByAdmin({ vendorId, enabled, actor })
    if (!saved) throw new AppError(404, 'Garage not found', 'VENDOR_NOT_FOUND')
    log.info({ vendorId, before: saved.before, after: enabled, by: actor.name }, 'enquiry_channels:switched')
    return channelsService.adminGet(vendorId)
  },
}

/** A connect that failed, as the finish and pick answer it: 409 for what the owner fixes, 502 for Meta. */
function connectFailureError(error: ConnectError): AppError {
  const theirs = error === 'ig_taken' || error === 'ig_messages_off' || error === 'ig_not_professional'
  return new AppError(theirs ? 409 : 502, connectFailureWords(error), `ENQUIRY_${error.toUpperCase()}`)
}

function connectFailureWords(error: ConnectError): string {
  switch (error) {
    case 'ig_taken':
      return 'This Instagram account is connected to another garage on Detlio.'
    case 'ig_messages_off':
      return 'In Instagram, open Settings → Messages and story replies → Message controls, and turn on “Allow access to messages”. Then connect again.'
    case 'ig_not_professional':
      return 'This Instagram account needs to be a Business or Creator account. Switch it in Instagram, then connect again.'
    default:
      return 'Instagram didn’t finish connecting. Try again in a minute.'
  }
}

/** Subscribe the account to Detlio's webhooks and save the connection. Throws ConnectFailure. */
async function connectInstagram(
  vendorId: string,
  userId: string,
  token: string,
  me: { id: string | null; ids: string[]; clientBusinessId: string | null },
  account: { id: string; username: string | null },
  now: Date
) {
  try {
    await metaGraph.subscribeInstagram(graphConfig(), token, account.id)
  } catch (err) {
    throw new ConnectFailure(connectErrorFor(err))
  }
  try {
    await repo.transaction(async (tx) => {
      await repo.lockConnection(tx, vendorId, 'instagram')
      await repo.saveConnection(
        tx,
        vendorId,
        'instagram',
        {
          status: 'connected',
          externalAccountId: account.id,
          igUsername: account.username,
          accountChoices: null,
          clientBusinessId: me.clientBusinessId,
          metaUserId: me.id,
          metaUserIds: me.ids,
          tokenCiphertext: seal(token, vendorId, 'instagram'),
          connectedBy: userId,
          connectedAt: now,
          lastErrorCode: null,
        },
        now
      )
    })
  } catch (err) {
    if (isUniqueViolation(err)) throw new ConnectFailure('ig_taken')
    throw err
  }
  log.info({ vendorId }, 'enquiry_channels:instagram_connected')
}

/** Detlio's two utility templates on the account, made now (or found, when they already are). */
async function askForTemplates(token: string, wabaId: string, now: Date): Promise<Record<string, ChannelTemplateState>> {
  const config = graphConfig()
  const out: Record<string, ChannelTemplateState> = {}
  let existing: TemplateInfo[] | null = null
  for (const [name, template] of Object.entries(WHATSAPP_TEMPLATES)) {
    try {
      const made = await metaGraph.createTemplate(config, token, wabaId, {
        name,
        language: TEMPLATE_LANGUAGE,
        category: 'UTILITY',
        body: template.body,
        examples: [...template.examples],
      })
      out[name] = { id: made.id, status: made.status, category: made.category, checkedAt: now.toISOString() }
    } catch {
      existing ??= await metaGraph.templates(config, token, wabaId).catch(() => [])
      const found = existing.find((row) => row.name === name)
      out[name] = found
        ? { id: found.id, status: found.status, category: found.category, checkedAt: now.toISOString() }
        : { id: null, status: 'NOT_CREATED', category: null, checkedAt: now.toISOString() }
    }
  }
  return out
}

/**
 * Whether a reply with this clientId already went (a resend from the phone
 * is the same reply). One still pending (another request sending it right
 * now) is refused rather than answered as sent; a failed or stuck one is
 * sent again by the caller.
 */
async function alreadySent(enquiryId: string, clientId: string, now: Date): Promise<boolean> {
  const existing = await repo.messageByClientId(enquiryId, clientId)
  if (!existing) return false
  if (SENT_STATUSES.has(existing.status)) return true
  if (existing.status === 'pending' && !pendingIsStale(existing, now)) throw stillSending()
  return false
}

const pendingIsStale = (row: { statusAt: Date | null; createdAt: Date }, now: Date) =>
  now.getTime() - (row.statusAt ?? row.createdAt).getTime() > OUTBOUND_STALE_MS

const stillSending = () =>
  new AppError(409, 'That reply is still sending. Check the thread in a moment.', 'ENQUIRY_REPLY_SENDING')

/**
 * A person's message out, claimed by its clientId first (the line is on the
 * thread, `pending`, while it goes), then sent: Meta's id put on it and it
 * becomes `sent`, or it becomes `failed` when Meta refuses (the same
 * clientId may then try again, on the same line).
 */
async function sendClaimed(
  viewer: Viewer,
  enquiryId: string,
  connection: ConnectionRow,
  facts: Awaited<ReturnType<typeof repo.facts>> & object,
  out: Outgoing,
  clientId: string,
  now: Date
) {
  const line = {
    body: out.text,
    replyKind: out.as,
    replyToCommentId: out.as === 'private_reply' || out.as === 'public_reply' ? out.commentId : null,
    sentByUserId: viewer.userId,
    at: now,
  }
  const claim = await repo.transaction(async (tx) => {
    await repo.lockEnquiry(tx, enquiryId)
    const existing = await repo.messageByClientId(enquiryId, clientId, tx)
    if (existing) {
      if (SENT_STATUSES.has(existing.status)) return null
      if (existing.status === 'pending' && !pendingIsStale(existing, now)) throw stillSending()
      await repo.reclaimOutbound(tx, existing.id, line)
      return existing.id
    }
    return repo.claimOutbound(tx, {
      vendorId: viewer.vendorId,
      enquiryId,
      direction: 'out',
      channel: connection.channel,
      kind: 'text',
      status: 'pending',
      clientId,
      ...line,
    })
  })
  // Sent already by a request just before this one.
  if (!claim) return
  let messageId: string | null
  try {
    messageId = (await sendOnChannel(connection, facts, out, now)).messageId
  } catch (err) {
    await repo.failOutbound(claim, err instanceof ChannelSendError ? err.tag : 'error', new Date())
    if (err instanceof ChannelSendError) throw err.toAppError()
    throw err
  }
  await repo.transaction(async (tx) => {
    await repo.lockEnquiry(tx, enquiryId)
    await repo.confirmOutbound(tx, viewer.vendorId, claim, messageId, now)
    await repo.touchOutbound(tx, enquiryId, now)
  })
  log.info({ vendorId: viewer.vendorId, enquiryId, channel: connection.channel, as: out.as }, 'enquiry_channels:replied')
}

/** The garage a WhatsApp connect is for: in the pilot, and the person still its active owner. */
async function whatsAppGarage(who: { vendorId: string; userId: string }) {
  const garage = await repo.garage(who.vendorId)
  if (!garage || garage.deleted || !garage.enquiriesEnabled || !env.garageBook || !env.enquiries) {
    throw new AppError(404, 'Not found', 'NOT_FOUND')
  }
  if (!(await repo.isActiveOwner(who.vendorId, who.userId))) {
    throw new AppError(403, 'Only the owner can connect WhatsApp.', 'FORBIDDEN')
  }
  return garage
}

/**
 * Embedded Signup's code for the business token (it lasts 5 minutes, so at
 * once), and the number the page names checked to be on the WABA the page
 * names (the browser could send any id). Meta's ids for the person kept for
 * the deauthorize and data-deletion callbacks.
 */
async function exchangeWhatsApp(vendorId: string, input: WhatsAppCompleteInput): Promise<WhatsAppExchanged> {
  if (!input.phone_number_id) {
    throw new AppError(400, 'Pick a WhatsApp number in the last step, then try again.', 'ENQUIRY_WA_NO_NUMBER')
  }
  const config = graphConfig()
  const token = await metaGraph
    .exchangeCode(config, { appId: env.waMetaAppId!, appSecret: env.waMetaAppSecret!, code: input.code })
    .then((answer) => answer.accessToken)
    .catch((err: unknown) => whatsAppFailed(vendorId, err, 'exchange'))
  const numbers = await metaGraph
    .wabaPhoneNumbers(config, token, input.waba_id)
    .catch((err: unknown) => whatsAppFailed(vendorId, err, 'phone_numbers'))
  if (!numbers.includes(input.phone_number_id)) {
    log.warn({ vendorId }, 'enquiry_channels:whatsapp_number_mismatch')
    throw new AppError(
      409,
      'That number isn’t on the WhatsApp Business account you picked. Start connecting again and pick the number there.',
      'ENQUIRY_WA_NUMBER_MISMATCH'
    )
  }
  const ids = await metaIdsOf('whatsapp', token)
  return {
    token,
    wabaId: input.waba_id,
    phoneNumberId: input.phone_number_id,
    businessId: input.business_id ?? null,
    coexistence: input.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING',
    metaUserId: ids.metaUserId,
    metaUserIds: ids.metaUserIds,
  }
}

function whatsAppFailed(vendorId: string, err: unknown, step: string): never {
  log.warn({ vendorId, step, metaCode: err instanceof MetaError ? err.code : null }, 'enquiry_channels:whatsapp_connect_failed')
  throw new AppError(502, 'WhatsApp didn’t finish connecting. Try again in a minute.', 'ENQUIRY_WA_CONNECT_FAILED')
}

/**
 * The PIN a new number (not coexistence) is registered with: the one this
 * garage registered it with before (kept across disconnects, so connecting
 * again passes WhatsApp's two-step check), else a new one, kept first.
 */
async function pinFor(vendorId: string, phoneNumberId: string): Promise<string> {
  const purpose = `whatsapp_pin:${phoneNumberId}` as const
  const kept = await repo.whatsAppPin(vendorId, phoneNumberId)
  const opened = kept ? unseal(kept, vendorId, purpose) : null
  if (opened) return opened
  const fresh = String(randomInt(0, 1_000_000)).padStart(6, '0')
  if (kept) {
    // Sealed under a key no longer set: the new PIN replaces it.
    await repo.replaceWhatsAppPin(vendorId, phoneNumberId, seal(fresh, vendorId, purpose))
    return fresh
  }
  const stored = await repo.keepWhatsAppPin(vendorId, phoneNumberId, seal(fresh, vendorId, purpose))
  return unseal(stored, vendorId, purpose) ?? fresh
}

/** Subscribe, register (a new number), read its details, ask for the templates, and save the connection. */
async function connectWhatsApp(vendorId: string, userId: string, exchanged: WhatsAppExchanged, now: Date) {
  const config = graphConfig()
  const { token } = exchanged
  await metaGraph.subscribeWaba(config, token, exchanged.wabaId).catch((err: unknown) => whatsAppFailed(vendorId, err, 'subscribe'))
  if (!exchanged.coexistence) {
    const pin = await pinFor(vendorId, exchanged.phoneNumberId)
    await metaGraph.registerNumber(config, token, exchanged.phoneNumberId, pin).catch((err: unknown) => {
      if (err instanceof MetaError && err.code !== null && PIN_MISMATCH_CODES.has(err.code)) {
        log.warn({ vendorId, metaCode: err.code }, 'enquiry_channels:whatsapp_pin_mismatch')
        throw new AppError(
          409,
          'This number has a two-step verification PIN Detlio doesn’t know. In WhatsApp Manager, open Phone numbers → this number → Two-step verification, turn it off, then connect again.',
          'ENQUIRY_WA_PIN_MISMATCH'
        )
      }
      return whatsAppFailed(vendorId, err, 'register')
    })
  }
  const info = await metaGraph
    .phoneNumberInfo(config, token, exchanged.phoneNumberId)
    .catch(() => ({ displayPhone: null, verifiedName: null, onBusinessApp: null, platformType: null }))
  const templates = await askForTemplates(token, exchanged.wabaId, now)

  try {
    await repo.transaction(async (tx) => {
      await repo.lockConnection(tx, vendorId, 'whatsapp')
      await repo.saveConnection(
        tx,
        vendorId,
        'whatsapp',
        {
          status: 'connected',
          externalAccountId: exchanged.phoneNumberId,
          wabaId: exchanged.wabaId,
          businessId: exchanged.businessId,
          displayPhone: info.displayPhone,
          verifiedName: info.verifiedName,
          onBusinessApp: info.onBusinessApp ?? exchanged.coexistence,
          platformType: info.platformType,
          metaUserId: exchanged.metaUserId,
          metaUserIds: exchanged.metaUserIds,
          tokenCiphertext: seal(token, vendorId, 'whatsapp'),
          templates,
          accountChoices: null,
          connectedBy: userId,
          connectedAt: now,
          lastErrorCode: null,
        },
        now
      )
    })
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new AppError(409, 'This WhatsApp number is connected to another garage on Detlio.', 'ENQUIRY_WA_TAKEN')
    }
    throw err
  }
  log.info({ vendorId, coexistence: exchanged.coexistence }, 'enquiry_channels:whatsapp_connected')
}
