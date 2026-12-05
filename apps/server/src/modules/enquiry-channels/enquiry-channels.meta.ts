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

const PURPOSE: Record<ChannelName | 'whatsapp_pin', string> = {
  instagram: 'instagram_token',
  whatsapp: 'whatsapp_token',
  whatsapp_pin: 'whatsapp_pin',
}

export function seal(plain: string, vendorId: string, what: ChannelName | 'whatsapp_pin'): string {
  return sealToken(plain, env.metaTokenKeys, { vendorId, purpose: PURPOSE[what] })
}

/** The token, or null when it doesn't open (a key no longer set, a copied row). */
export function unseal(sealed: string | null, vendorId: string, what: ChannelName | 'whatsapp_pin'): string | null {
  if (!sealed || env.metaTokenKeys.length === 0) return null
  return openToken(sealed, env.metaTokenKeys, { vendorId, purpose: PURPOSE[what] })
}

/** The app secret Meta signs each object's webhooks and callbacks with. */
export function appSecretFor(app: ChannelName): string | undefined {
  return app === 'instagram' ? env.igMetaAppSecret : env.waMetaAppSecret
}
