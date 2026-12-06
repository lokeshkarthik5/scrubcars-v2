/**
 * The Graph API calls Enquiries makes for a garage's Instagram and WhatsApp
 * (0089; META-FACTS-DEC-2026.md). One small client, with the base URL, the
 * version and `fetch` passed in: production calls https://graph.facebook.com,
 * E2E (META_FAKE) this API's own /api/v1/fake-meta, and unit tests a canned
 * fetch, the way lib/meta-capi.ts is tested. No env is read here.
 *
 * Tokens go in the Authorization header, never the URL (except the code
 * exchange, where Meta wants the app secret as a query parameter, and
 * debug_token, whose token to inspect is a query parameter by Meta's
 * design; both server to server over HTTPS). Logs
 * never carry a token, a message's text or a customer's id; the caller logs
 * Meta's error code.
 */

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

export interface GraphConfig {
  /** https://graph.facebook.com, or the fake. No trailing slash. */
  baseUrl: string
  /** v27.0 */
  version: string
  fetch: FetchLike
  /** Per call; Meta answers in well under a second when it answers. */
  timeoutMs?: number
}

/** Meta said no (or didn't answer). `code`/`subcode` are Graph's error code and subcode. */
export class MetaError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: number | null,
    public readonly subcode: number | null,
    public readonly type: string | null
  ) {
    super(message)
    this.name = 'MetaError'
  }
}

type Query = Record<string, string | undefined>

async function call<T>(
  config: GraphConfig,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  options: { token?: string; query?: Query; body?: unknown } = {}
): Promise<T> {
  const url = new URL(`${config.baseUrl}/${config.version}/${path.replace(/^\/+/, '')}`)
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, value)
  }
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.token) headers.Authorization = `Bearer ${options.token}`
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  let response: Response
  try {
    response = await config.fetch(url.toString(), {
      method,
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      signal: AbortSignal.timeout(config.timeoutMs ?? 10_000),
    })
  } catch (err) {
    throw new MetaError(err instanceof Error ? err.message : 'network error', 0, null, null, 'network')
  }
  const json = (await response.json().catch(() => null)) as
    | (T & { error?: { message?: string; code?: number; error_subcode?: number; type?: string } })
    | null
  if (!response.ok || !json || json.error) {
    const error = json?.error
    throw new MetaError(
      error?.message ?? `Graph answered ${response.status}`,
      response.status,
      typeof error?.code === 'number' ? error.code : null,
      typeof error?.error_subcode === 'number' ? error.error_subcode : null,
      error?.type ?? null
    )
  }
  return json
}

export interface InstagramAccount {
  id: string
  username: string | null
}

export interface PhoneNumberInfo {
  displayPhone: string | null
  verifiedName: string | null
  onBusinessApp: boolean | null
  platformType: string | null
}

/** A WhatsApp template as Meta reports it. */
export interface TemplateInfo {
  id: string | null
  name: string
  status: string
  category: string | null
}

/** A WhatsApp message's addressee: the phone (wa_id) when known, else the business-scoped user id. */
export type WhatsAppTo = { waId: string } | { userId: string }

export const metaGraph = {
  /**
   * A login's code for the business token. Instagram passes the redirect URI
   * the dialog used; WhatsApp's Embedded Signup code is exchanged without one.
   */
  async exchangeCode(
    config: GraphConfig,
    input: { appId: string; appSecret: string; code: string; redirectUri?: string }
  ): Promise<{ accessToken: string }> {
    const json = await call<{ access_token?: string }>(config, 'GET', 'oauth/access_token', {
      query: {
        client_id: input.appId,
        client_secret: input.appSecret,
        code: input.code,
        redirect_uri: input.redirectUri,
      },
    })
    if (!json.access_token) throw new MetaError('No access token in the answer', 200, null, null, 'shape')
    return { accessToken: json.access_token }
  },

  /** Who the token is, and (Unified Login) the garage's business portfolio. */
  async me(config: GraphConfig, token: string): Promise<{ id: string | null; clientBusinessId: string | null }> {
    const json = await call<{ id?: string; client_business_id?: string }>(config, 'GET', 'me', {
      token,
      query: { fields: 'id,client_business_id' },
    })
    return { id: json.id ?? null, clientBusinessId: json.client_business_id ?? null }
  },

  /**
   * What Meta says about a token, asked with the app's own token
   * (`<app id>|<app secret>`, in the header): the person's app-scoped
   * `user_id`, which is how Meta names them in the deauthorize and
   * data-deletion callbacks (it may differ from /me's id for a Business
   * Integration System User token).
   */
  async debugToken(
    config: GraphConfig,
    app: { appId: string; appSecret: string },
    inputToken: string
  ): Promise<{ userId: string | null; appId: string | null; valid: boolean }> {
    const json = await call<{ data?: { user_id?: string | number; app_id?: string | number; is_valid?: boolean } }>(
      config,
      'GET',
      'debug_token',
      { token: `${app.appId}|${app.appSecret}`, query: { input_token: inputToken } }
    )
    const data = json.data ?? {}
    return {
      userId: data.user_id === undefined || data.user_id === null ? null : String(data.user_id),
      appId: data.app_id === undefined || data.app_id === null ? null : String(data.app_id),
      valid: data.is_valid === true,
    }
  },

  /** The phone numbers on a WhatsApp Business Account (their ids). */
  async wabaPhoneNumbers(config: GraphConfig, token: string, wabaId: string): Promise<string[]> {
    const json = await call<{ data?: Array<{ id?: string | number }> }>(config, 'GET', `${wabaId}/phone_numbers`, {
      token,
      query: { fields: 'id', limit: '100' },
    })
    return (json.data ?? []).flatMap((row) => (row.id === undefined || row.id === null ? [] : [String(row.id)]))
  },

  async assignedInstagramAccounts(config: GraphConfig, token: string): Promise<InstagramAccount[]> {
    const json = await call<{ data?: Array<{ id?: string; username?: string }> }>(
      config,
      'GET',
      'me/assigned_instagram_accounts',
      { token, query: { fields: 'id,username' } }
    )
    return (json.data ?? [])
      .filter((row): row is { id: string; username?: string } => typeof row.id === 'string' && /^\d{1,40}$/.test(row.id))
      .map((row) => ({ id: row.id, username: row.username ?? null }))
  },

  /** Webhooks for the account's DMs and comments. */
  async subscribeInstagram(config: GraphConfig, token: string, igId: string): Promise<void> {
    await call(config, 'POST', `${igId}/subscribed_apps`, {
      token,
      query: { subscribed_fields: 'messages,comments' },
    })
  },

  async unsubscribeInstagram(config: GraphConfig, token: string, igId: string): Promise<void> {
    await call(config, 'DELETE', `${igId}/subscribed_apps`, { token })
  },

  /** A DM to someone who wrote first (`{id: IGSID}`), or a private reply to a comment (`{comment_id}`). */
  async sendInstagram(
    config: GraphConfig,
    token: string,
    igId: string,
    recipient: { id: string } | { comment_id: string },
    text: string
  ): Promise<{ messageId: string | null }> {
    const json = await call<{ message_id?: string }>(config, 'POST', `${igId}/messages`, {
      token,
      body: { recipient, message: { text } },
    })
    return { messageId: json.message_id ?? null }
  },

  /** A public reply under a comment. */
  async replyToComment(config: GraphConfig, token: string, commentId: string, text: string): Promise<{ id: string | null }> {
    const json = await call<{ id?: string }>(config, 'POST', `${commentId}/replies`, {
      token,
      body: { message: text },
    })
    return { id: json.id ?? null }
  },

  /** A DM sender's name and username (best effort; the caller ignores a failure). */
  async instagramProfile(
    config: GraphConfig,
    token: string,
    igsid: string
  ): Promise<{ name: string | null; username: string | null }> {
    const json = await call<{ name?: string; username?: string }>(config, 'GET', igsid, {
      token,
      query: { fields: 'name,username' },
    })
    return { name: json.name ?? null, username: json.username ?? null }
  },

  /** Webhooks for the WhatsApp Business Account. */
  async subscribeWaba(config: GraphConfig, token: string, wabaId: string): Promise<void> {
    await call(config, 'POST', `${wabaId}/subscribed_apps`, { token })
  },

  async unsubscribeWaba(config: GraphConfig, token: string, wabaId: string): Promise<void> {
    await call(config, 'DELETE', `${wabaId}/subscribed_apps`, { token })
  },

  /** A new number (not coexistence) is registered for the Cloud API with a 6-digit PIN. */
  async registerNumber(config: GraphConfig, token: string, phoneNumberId: string, pin: string): Promise<void> {
    await call(config, 'POST', `${phoneNumberId}/register`, {
      token,
      body: { messaging_product: 'whatsapp', pin },
    })
  },

  async phoneNumberInfo(config: GraphConfig, token: string, phoneNumberId: string): Promise<PhoneNumberInfo> {
    const json = await call<{
      display_phone_number?: string
      verified_name?: string
      is_on_biz_app?: boolean
      platform_type?: string
    }>(config, 'GET', phoneNumberId, {
      token,
      query: { fields: 'display_phone_number,verified_name,is_on_biz_app,platform_type' },
    })
    return {
      displayPhone: json.display_phone_number ?? null,
      verifiedName: json.verified_name ?? null,
      onBusinessApp: typeof json.is_on_biz_app === 'boolean' ? json.is_on_biz_app : null,
      platformType: json.platform_type ?? null,
    }
  },

  /**
   * A WhatsApp message: free text (inside the 24-hour window) or a template.
   * A user known only by the business-scoped id goes in `recipient` (with
   * `to` left out), as Meta's send-messages page says.
   */
  async sendWhatsApp(
    config: GraphConfig,
    token: string,
    phoneNumberId: string,
    to: WhatsAppTo,
    message:
      | { type: 'text'; text: string }
      | { type: 'template'; name: string; language: string; params: string[] }
  ): Promise<{ messageId: string | null }> {
    const address = 'waId' in to ? { to: to.waId } : { recipient: to.userId }
    const content =
      message.type === 'text'
        ? { type: 'text', text: { preview_url: false, body: message.text } }
        : {
            type: 'template',
            template: {
              name: message.name,
              language: { code: message.language },
              components: [
                { type: 'body', parameters: message.params.map((text) => ({ type: 'text', text })) },
              ],
            },
          }
    const json = await call<{ messages?: Array<{ id?: string }> }>(config, 'POST', `${phoneNumberId}/messages`, {
      token,
      body: { messaging_product: 'whatsapp', recipient_type: 'individual', ...address, ...content },
    })
    return { messageId: json.messages?.[0]?.id ?? null }
  },

  async createTemplate(
    config: GraphConfig,
    token: string,
    wabaId: string,
    template: { name: string; language: string; category: 'UTILITY'; body: string; examples: string[] }
  ): Promise<TemplateInfo> {
    const json = await call<{ id?: string; status?: string; category?: string }>(
      config,
      'POST',
      `${wabaId}/message_templates`,
      {
        token,
        body: {
          name: template.name,
          language: template.language,
          category: template.category,
          components: [{ type: 'BODY', text: template.body, example: { body_text: [template.examples] } }],
        },
      }
    )
    return { id: json.id ?? null, name: template.name, status: json.status ?? 'PENDING', category: json.category ?? null }
  },

  /** The account's templates with these names, as Meta has them now. */
  async templates(config: GraphConfig, token: string, wabaId: string): Promise<TemplateInfo[]> {
    const json = await call<{ data?: Array<{ id?: string; name?: string; status?: string; category?: string }> }>(
      config,
      'GET',
      `${wabaId}/message_templates`,
      { token, query: { fields: 'id,name,status,category,language', limit: '100' } }
    )
    return (json.data ?? [])
      .filter((row): row is { id?: string; name: string; status?: string; category?: string } => typeof row.name === 'string')
      .map((row) => ({ id: row.id ?? null, name: row.name, status: row.status ?? 'PENDING', category: row.category ?? null }))
  },
}
