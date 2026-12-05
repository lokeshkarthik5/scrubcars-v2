import { randomBytes, randomInt } from 'node:crypto'
import type { ChannelName, ChannelTemplateState } from '../../db/schema.js'
import { AiUnavailableError } from '../../lib/ai.js'
import { env, isInstagramConfigured, isWhatsAppConfigured } from '../../lib/env.js'
import { dayNamed, draftReply, redact } from '../../lib/enquiry-ai.js'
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
  type ConnectError,
  type ConnectReturn,
} from '../../lib/enquiry-channels.js'
import { AppError } from '../../lib/errors.js'
import { istDateKey, istDayLabel, istMidnight, istTimeLabel } from '../../lib/ist.js'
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
import { dialogBase, graphConfig, seal, unseal } from './enquiry-channels.meta.js'
import { channelsRepository as repo, type ConnectionRow } from './enquiry-channels.repository.js'
import { ChannelSendError, sendOnChannel, type Outgoing } from './enquiry-channels.send.js'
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
   * Meta sends the owner back here (GET, public). The state is checked, the
   * code exchanged, the garage's Instagram account found; one account is
   * connected at once, several are kept for the owner to pick. Always
   * answers a URL to send the browser (or the app) to.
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
      const me = await metaGraph.me(config, accessToken)
      const accounts = await metaGraph.assignedInstagramAccounts(config, accessToken)
      if (accounts.length === 0) return back({ ok: false, error: 'ig_no_account' })
      if (accounts.length > 1) {
        // The owner picks one next (ig=choose); until then the old account, if
        // any, is off (the pick connects the chosen one).
        await repo.transaction(async (tx) => {
          await repo.lockConnection(tx, vendorId, 'instagram')
          await repo.saveConnection(
            tx,
            vendorId,
            'instagram',
            {
              status: 'choosing',
              accountChoices: accounts,
              tokenCiphertext: seal(accessToken, vendorId, 'instagram'),
              metaUserId: me.id,
              clientBusinessId: me.clientBusinessId,
              externalAccountId: null,
              igUsername: null,
              connectedBy: userId,
            },
            now
          )
        })
        log.info({ vendorId, accounts: accounts.length }, 'enquiry_channels:instagram_choose')
        return back({ ok: true, choose: true })
      }
      await connectInstagram(vendorId, userId, accessToken, me, accounts[0]!, now)
      return back({ ok: true })
    } catch (err) {
      const error = err instanceof ConnectFailure ? err.code : connectErrorFor(err)
      log.warn(
        { vendorId, error, metaCode: err instanceof MetaError ? err.code : null },
        'enquiry_channels:instagram_connect_failed'
      )
      return back({ ok: false, error })
    }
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
        { id: current.metaUserId, clientBusinessId: current.clientBusinessId },
        choice,
        now
      )
    } catch (err) {
      const error = err instanceof ConnectFailure ? err.code : connectErrorFor(err)
      throw new AppError(error === 'ig_taken' ? 409 : 502, connectFailureWords(error), `ENQUIRY_${error.toUpperCase()}`)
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
          log.warn({ vendorId: viewer.vendorId, channel, metaCode: err instanceof MetaError ? err.code : null }, 'enquiry_channels:unsubscribe_failed')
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

  /** The connect page in the browser reads its config with the handoff (not used up). */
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

  /** Embedded Signup finished in the browser, outside the app: the handoff, used up, says whose. */
  async whatsAppCompleteWithHandoff(input: WhatsAppCompleteInput & { handoff: string }, now = new Date()) {
    if (!isWhatsAppConfigured()) throw off('whatsapp')
    const hash = hashHandoffCode(input.handoff)
    const used = hash ? await repo.consumeHandoff(hash, now) : null
    if (!used) throw new AppError(410, 'This link has expired. Start again from Detlio.', 'ENQUIRY_HANDOFF_EXPIRED')
    return channelsService.whatsAppComplete({ vendorId: used.vendorId, userId: used.userId }, input, now)
  },

  /**
   * Embedded Signup's FINISH: the code exchanged for the business token, the
   * WABA subscribed to Detlio's webhooks, a new number registered (not for
   * coexistence: the number stays on the WhatsApp Business app), the
   * number's details read, and Detlio's two utility templates asked for.
   * Message history is not synced (Detlio reads only what arrives from now).
   */
  async whatsAppComplete(who: { vendorId: string; userId: string }, input: WhatsAppCompleteInput, now = new Date()) {
    if (!isWhatsAppConfigured()) throw off('whatsapp')
    const { vendorId, userId } = who
    const garage = await repo.garage(vendorId)
    if (!garage || garage.deleted || !garage.enquiriesEnabled || !env.garageBook || !env.enquiries) {
      throw new AppError(404, 'Not found', 'NOT_FOUND')
    }
    if (!(await repo.isActiveOwner(vendorId, userId))) {
      throw new AppError(403, 'Only the owner can connect WhatsApp.', 'FORBIDDEN')
    }
    if (input.handoff) {
      // Sent from the app's own session too: used up, and it must be this garage's.
      const hash = hashHandoffCode(input.handoff)
      const used = hash ? await repo.consumeHandoff(hash, now) : null
      if (used && used.vendorId !== vendorId) throw new AppError(403, 'This link is for another garage.', 'FORBIDDEN')
    }
    if (!input.phone_number_id) {
      throw new AppError(400, 'Pick a WhatsApp number in the last step, then try again.', 'ENQUIRY_WA_NO_NUMBER')
    }
    const coexistence = input.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING'
    const config = graphConfig()
    const failed = (err: unknown, step: string): never => {
      log.warn({ vendorId, step, metaCode: err instanceof MetaError ? err.code : null }, 'enquiry_channels:whatsapp_connect_failed')
      throw new AppError(502, 'WhatsApp didn’t finish connecting. Try again in a minute.', 'ENQUIRY_WA_CONNECT_FAILED')
    }
    const token = await metaGraph
      .exchangeCode(config, { appId: env.waMetaAppId!, appSecret: env.waMetaAppSecret!, code: input.code })
      .then((answer) => answer.accessToken)
      .catch((err: unknown) => failed(err, 'exchange'))
    const me = await metaGraph.me(config, token).catch(() => ({ id: null, clientBusinessId: null }))
    await metaGraph.subscribeWaba(config, token, input.waba_id).catch((err: unknown) => failed(err, 'subscribe'))
    let pin: string | null = null
    if (!coexistence) {
      pin = String(randomInt(0, 1_000_000)).padStart(6, '0')
      await metaGraph.registerNumber(config, token, input.phone_number_id, pin).catch((err: unknown) => failed(err, 'register'))
    }
    const info = await metaGraph
      .phoneNumberInfo(config, token, input.phone_number_id)
      .catch(() => ({ displayPhone: null, verifiedName: null, onBusinessApp: null, platformType: null }))
    const templates = await askForTemplates(token, input.waba_id, now)

    try {
      await repo.transaction(async (tx) => {
        await repo.lockConnection(tx, vendorId, 'whatsapp')
        await repo.saveConnection(
          tx,
          vendorId,
          'whatsapp',
          {
            status: 'connected',
            externalAccountId: input.phone_number_id!,
            wabaId: input.waba_id,
            businessId: input.business_id ?? null,
            displayPhone: info.displayPhone,
            verifiedName: info.verifiedName,
            onBusinessApp: info.onBusinessApp ?? coexistence,
            platformType: info.platformType,
            metaUserId: me.id,
            tokenCiphertext: seal(token, vendorId, 'whatsapp'),
            pinCiphertext: pin ? seal(pin, vendorId, 'whatsapp_pin') : null,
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
    log.info({ vendorId, coexistence }, 'enquiry_channels:whatsapp_connected')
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
    if (await repo.messageByClientId(id, input.clientId)) return enquiryDetail(viewer, id, now)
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
    if (await repo.messageByClientId(id, input.clientId)) return enquiryDetail(viewer, id, now)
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
      priceRupees: service.price,
      durationMins: service.durationMins,
    }))
    let freeTimes: { day: string; times: string[] } | null = null
    const day = dayNamed(lastCustomer.body, istDateKey(now))
    const vendor = day ? await enquiriesRepository.vendor(viewer.vendorId) : null
    if (day && vendor) {
      const slots = await jobSlots(vendor, { date: day, bookingType: 'dropin', durationMins: 60, serviceIds: [] })
      const times = (slots.slots ?? []).slice(0, 8).map((slot: string) => istTimeLabel(new Date(slot)))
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
      log.warn({ err: err instanceof AiUnavailableError ? err.message : err, enquiryId: id }, 'enquiry_channels:draft_failed')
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
  me: { id: string | null; clientBusinessId: string | null },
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
 * A person's message out, claimed by its clientId first (the line is on the
 * thread while it goes), then sent; Meta's id put on it, or the line taken
 * back off when Meta refuses.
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
  const claimId = await repo.transaction(async (tx) => {
    await repo.lockEnquiry(tx, enquiryId)
    return repo.claimOutbound(tx, {
      vendorId: viewer.vendorId,
      enquiryId,
      direction: 'out',
      channel: connection.channel,
      kind: 'text',
      body: out.text,
      sentByUserId: viewer.userId,
      status: 'sent',
      replyKind: out.as,
      replyToCommentId: out.as === 'private_reply' || out.as === 'public_reply' ? out.commentId : null,
      clientId,
      at: now,
    })
  })
  // The same clientId at the same moment: the first one sends.
  if (!claimId) return
  let messageId: string | null
  try {
    messageId = (await sendOnChannel(connection, facts, out, now)).messageId
  } catch (err) {
    await repo.dropOutbound(claimId)
    if (err instanceof ChannelSendError) throw err.toAppError()
    throw err
  }
  await repo.transaction(async (tx) => {
    await repo.lockEnquiry(tx, enquiryId)
    await repo.confirmOutbound(tx, viewer.vendorId, claimId, messageId)
    await repo.touchOutbound(tx, enquiryId, now)
  })
  log.info({ vendorId: viewer.vendorId, enquiryId, channel: connection.channel, as: out.as }, 'enquiry_channels:replied')
}

