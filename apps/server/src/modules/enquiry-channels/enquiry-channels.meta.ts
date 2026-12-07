import { env } from '../../lib/env.js'
import type { ChannelName } from '../../db/schema.js'
import type { FetchLike, GraphConfig } from '../../lib/meta-graph.js'
import { openToken, sealToken } from '../../lib/token-crypto.js'

/**
 * Where Enquiries' Meta calls go (0089): graph.facebook.com, or with
 * META_FAKE the fake Graph API this server serves at /api/v1/fake-meta (the
 * E2E run; refused in production by readTestFake). Tests swap the fetch.
 */

const REAL_GRAPH = 'https://graph.facebook.com'
const REAL_DIALOG = 'https://www.facebook.com'
export const FAKE_META_PATH = '/api/v1/fake-meta'

let fetchOverride: FetchLike | null = null

/** For tests: answer Meta's calls with this instead of the network (null puts it back). */
export function setGraphFetch(fetcher: FetchLike | null) {
  fetchOverride = fetcher
}

export function graphConfig(): GraphConfig {
  return {
    baseUrl: env.metaFake ? `${env.metaFakeBaseUrl}${FAKE_META_PATH}` : REAL_GRAPH,
    version: env.metaGraphVersion,
    fetch: fetchOverride ?? ((url, init) => fetch(url, init)),
  }
}

/** The Facebook Login for Business dialog (Instagram's Unified Login), or the fake's. */
export function dialogBase(): string {
  return env.metaFake ? `${env.metaFakeBaseUrl}${FAKE_META_PATH}` : REAL_DIALOG
}

// ─── Tokens at rest ──────────────────────────────────────────────────────────

/**
 * What a sealed value is for: a channel's token, a login waiting to be
 * finished (`<channel>_pending`), or a WhatsApp number's PIN (bound to the
 * number as well as the garage: `whatsapp_pin:<phone number id>`).
 */
export type SealPurpose = ChannelName | 'instagram_pending' | 'whatsapp_pending' | `whatsapp_pin:${string}`

function purposeOf(what: SealPurpose): string {
  if (what === 'instagram' || what === 'whatsapp') return `${what}_token`
  return what
}

export function seal(plain: string, vendorId: string, what: SealPurpose): string {
  return sealToken(plain, env.metaTokenKeys, { vendorId, purpose: purposeOf(what) })
}

/** The token, or null when it doesn't open (a key no longer set, a copied row). */
export function unseal(sealed: string | null, vendorId: string, what: SealPurpose): string | null {
  if (!sealed || env.metaTokenKeys.length === 0) return null
  return openToken(sealed, env.metaTokenKeys, { vendorId, purpose: purposeOf(what) })
}

/** The app whose login made a channel's tokens (debug_token asks with its own token). */
export function appFor(app: ChannelName): { appId: string; appSecret: string } | null {
  const appId = app === 'instagram' ? env.igMetaAppId : env.waMetaAppId
  const appSecret = appSecretFor(app)
  return appId && appSecret ? { appId, appSecret } : null
}

/** A short, data-free description of an error for the logs: its name and code, never its message. */
export function errInfo(err: unknown): { errName: string; errCode: string | number | null } {
  const e = err as { name?: unknown; code?: unknown; cause?: { code?: unknown } } | null
  const code = e?.code ?? e?.cause?.code
  return {
    errName: typeof e?.name === 'string' ? e.name.slice(0, 60) : typeof err,
    errCode: typeof code === 'string' || typeof code === 'number' ? code : null,
  }
}

/** The app secret Meta signs each object's webhooks and callbacks with. */
export function appSecretFor(app: ChannelName): string | undefined {
  return app === 'instagram' ? env.igMetaAppSecret : env.waMetaAppSecret
}
