import { apiClient } from './client'
import { signedBody } from './admin-signer'
import type { EnquiryDetail } from './enquiries'
import type { AutomationKey, AutomationVariable } from '../enquiry-channels'

/**
 * Enquiries part B's API (0089): connecting Instagram and WhatsApp,
 * replying on them, the AI's draft and the automatic replies. At
 * /vendors/me/book/enquiries like part A's (a 404 while ENQUIRIES or Garage
 * Book is off, or the garage isn't in the pilot), plus Meta's public
 * WhatsApp handoff at /meta and the admin's pilot switch.
 *
 * Who: every seat reads the channels, replies and drafts; connecting,
 * disconnecting and the automatic replies are the owner's (403 for staff).
 */

export type ChannelName = 'instagram' | 'whatsapp'
export type ConnectionStatus =
  'connected' | 'choosing' | 'needs_reconnect' | 'disconnected'

/** A WhatsApp template's state at Meta: PENDING, APPROVED, REJECTED, PAUSED, NOT_CREATED… */
export interface ChannelTemplate {
  name: string
  status: string
}

export interface ChannelConnection {
  channel: ChannelName
  /** Detlio's Meta app for this channel is set up on the server. */
  available: boolean
  status: ConnectionStatus
  /** Instagram: { id, username }; WhatsApp: { id, phone, name, onBusinessApp }. */
  account: {
    id: string | null
    username?: string | null
    phone?: string | null
    name?: string | null
    onBusinessApp?: boolean | null
  } | null
  /** Several Instagram accounts came back from the login: the owner picks one. */
  choices: Array<{ id: string; username: string | null }> | null
  templates: ChannelTemplate[] | null
  connectedAt: string | null
  lastEventAt: string | null
  lastError: string | null
}

export interface EnquiryChannels {
  instagram: ChannelConnection
  whatsapp: ChannelConnection
  /** The AI that reads new messages: the garage's switch, and whether the server has it. */
  ai: { enabled: boolean; available: boolean }
}

export interface WhatsAppSignupConfig {
  appId: string
  configId: string
  graphVersion: string
  /** A one-time code (10 minutes) for the connect page opened outside a sign-in. */
  handoff: string
  expiresAt: string
  /** The garage website's WhatsApp connect page, for the phone app's browser. */
  connectUrl: string
}

export interface WhatsAppHandoffConfig {
  appId: string
  configId: string
  graphVersion: string
  garage: string | null
  expiresAt: string
}

/** The WhatsApp page opened from the app, done: back to the app to finish. */
export interface WhatsAppHandoffDone {
  pending: string
  expiresAt: string
  garage: string | null
  /** detliogarages://book/enquiries/connect?wa=finish&pending=… */
  appUrl: string
}

/** What Embedded Signup's FINISH message hands the page, as it hands it. */
export interface WhatsAppFinish {
  code: string
  waba_id: string
  phone_number_id?: string
  business_id?: string
  event:
    'FINISH' | 'FINISH_ONLY_WABA' | 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING'
  handoff?: string
}

export interface AutomationRuleView {
  key: AutomationKey
  enabled: boolean
  /** The garage's words; null for the follow-up reminder (a notification to the garage). */
  text: string | null
  settings: { publicReply?: boolean; publicReplyText?: string } & Record<
    string,
    unknown
  >
  defaultText: string | null
  variables: AutomationVariable[]
  sends: 'message' | 'push'
}

export interface EnquiryAutomations {
  ai: { enabled: boolean; available: boolean }
  rules: AutomationRuleView[]
  whatsappTemplates: ChannelTemplate[]
}

export interface AutomationsInput {
  ai?: boolean
  rules?: Array<{
    key: AutomationKey
    enabled: boolean
    text?: string | null
    settings?: { publicReply?: boolean; publicReplyText?: string }
  }>
}

/** GET / PUT /admin/vendors/:vendorId/enquiries: the pilot switch. */
export interface AdminEnquiriesPilot {
  enabled: boolean
  /** ENQUIRIES and GARAGE_BOOK on the API: off, the switch does nothing yet. */
  serverOn: boolean
  instagram: { configured: boolean; status: ConnectionStatus }
  whatsapp: { configured: boolean; status: ConnectionStatus }
  lastChange: { by: string; at: string } | null
}

const BASE = '/vendors/me/book/enquiries'
const json = (body: unknown) => ({ body: JSON.stringify(body) })

export function getEnquiryChannels(): Promise<EnquiryChannels> {
  return apiClient(`${BASE}/channels`)
}

/** Meta's login dialog for Instagram; `app` sends the garage back to the phone app. */
export function startInstagramConnect(
  returnTo: 'web' | 'app'
): Promise<{ url: string }> {
  return apiClient(`${BASE}/connect/instagram/start`, {
    method: 'POST',
    ...json({ return: returnTo }),
  })
}

export function pickInstagramAccount(
  accountId: string
): Promise<EnquiryChannels> {
  return apiClient(`${BASE}/connect/instagram/pick`, {
    method: 'POST',
    ...json({ accountId }),
  })
}

/**
 * The owner's finish after Meta's login (the B1 security fix): the login
 * only kept the result, under a one-time `pending` id that came back as
 * `?ig=finish&pending=` (web or app) or `?wa=finish&pending=` (the app, from
 * the WhatsApp page opened in the browser). 403 ENQUIRY_CONNECT_OTHER_GARAGE
 * for another garage's or owner's id, 410 ENQUIRY_CONNECT_EXPIRED when used
 * or too old; Instagram's own refusals as ENQUIRY_IG_*.
 */
export function finishInstagramConnect(
  pending: string
): Promise<EnquiryChannels> {
  return apiClient(`${BASE}/connect/instagram/finish`, {
    method: 'POST',
    ...json({ pending }),
  })
}

export function finishWhatsAppConnect(
  pending: string
): Promise<EnquiryChannels> {
  return apiClient(`${BASE}/connect/whatsapp/finish`, {
    method: 'POST',
    ...json({ pending }),
  })
}

export function getWhatsAppSignupConfig(): Promise<WhatsAppSignupConfig> {
  return apiClient(`${BASE}/connect/whatsapp/config`, { method: 'POST' })
}

export function completeWhatsAppConnect(
  input: WhatsAppFinish
): Promise<EnquiryChannels> {
  return apiClient(`${BASE}/connect/whatsapp/complete`, {
    method: 'POST',
    ...json(input),
  })
}

export function disconnectChannel(
  channel: ChannelName
): Promise<EnquiryChannels> {
  return apiClient(`${BASE}/channels/${channel}/disconnect`, {
    method: 'POST',
  })
}

/** The connect page opened from the phone app: its config, by the handoff (not used up). */
export function getWhatsAppHandoff(
  handoff: string
): Promise<WhatsAppHandoffConfig> {
  return apiClient('/meta/whatsapp/handoff', {
    method: 'POST',
    auth: false,
    ...json({ handoff }),
  })
}

/**
 * Embedded Signup finished on the page opened from the phone app: the
 * handoff says whose. Nothing is connected yet: the page sends the phone
 * back to the app with `appUrl` (`?wa=finish&pending=`), where the signed-in
 * owner finishes it.
 */
export function completeWhatsAppHandoff(
  input: WhatsAppFinish & { handoff: string }
): Promise<WhatsAppHandoffDone> {
  return apiClient('/meta/whatsapp/complete', {
    method: 'POST',
    auth: false,
    ...json(input),
  })
}

export function getEnquiryAutomations(): Promise<EnquiryAutomations> {
  return apiClient(`${BASE}/automations`)
}

export function saveEnquiryAutomations(
  input: AutomationsInput
): Promise<EnquiryAutomations> {
  return apiClient(`${BASE}/automations`, { method: 'PUT', ...json(input) })
}

/** A reply on the enquiry's Instagram or WhatsApp; the same clientId sends once. */
export function replyToEnquiry(
  id: string,
  input: { text: string; clientId: string }
): Promise<EnquiryDetail> {
  return apiClient(`${BASE}/${id}/reply`, { method: 'POST', ...json(input) })
}

/** A short public reply under the customer's Instagram comment. */
export function publicReplyToEnquiry(
  id: string,
  input: { text: string; clientId: string; commentId?: string }
): Promise<EnquiryDetail> {
  return apiClient(`${BASE}/${id}/public-reply`, {
    method: 'POST',
    ...json(input),
  })
}

/** The AI's draft, for the garage to edit and send itself. */
export function draftEnquiryReply(id: string): Promise<{ draft: string }> {
  return apiClient(`${BASE}/${id}/draft`, { method: 'POST' })
}

export function getAdminEnquiriesPilot(
  vendorId: string
): Promise<AdminEnquiriesPilot> {
  return apiClient(`/admin/vendors/${vendorId}/enquiries`)
}

export function setAdminEnquiriesPilot(
  vendorId: string,
  enabled: boolean
): Promise<AdminEnquiriesPilot> {
  return apiClient(`/admin/vendors/${vendorId}/enquiries`, {
    method: 'PUT',
    body: signedBody({ enabled }),
  })
}
