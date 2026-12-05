import { describe, expect, test } from 'bun:test'
import { MetaError, metaGraph, type GraphConfig } from './meta-graph.js'

interface Call {
  method: string
  url: URL
  headers: Record<string, string>
  body: Record<string, any> | null
}

function graph(answer: (call: Call) => { status?: number; json: unknown }) {
  const calls: Call[] = []
  const config: GraphConfig = {
    baseUrl: 'https://graph.test',
    version: 'v27.0',
    fetch: async (url, init) => {
      const call: Call = {
        method: init?.method ?? 'GET',
        url: new URL(url),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: init?.body ? JSON.parse(String(init.body)) : null,
      }
      calls.push(call)
      const { status = 200, json } = answer(call)
      return new Response(JSON.stringify(json), { status })
    },
  }
  return { config, calls }
}

describe('the Graph calls Enquiries makes', () => {
  test('the token goes in a header, never the URL; the version in the path', async () => {
    const { config, calls } = graph(() => ({ json: { id: '1', client_business_id: '2' } }))
    expect(await metaGraph.me(config, 'TOKEN')).toEqual({ id: '1', clientBusinessId: '2' })
    expect(calls[0]!.url.pathname).toBe('/v27.0/me')
    expect(calls[0]!.url.search).not.toContain('TOKEN')
    expect(calls[0]!.headers.Authorization).toBe('Bearer TOKEN')
  })

  test('the code exchange passes the redirect URI for Instagram, none for WhatsApp', async () => {
    const { config, calls } = graph(() => ({ json: { access_token: 'T' } }))
    await metaGraph.exchangeCode(config, { appId: 'A', appSecret: 'S', code: 'C', redirectUri: 'https://api/cb' })
    await metaGraph.exchangeCode(config, { appId: 'A', appSecret: 'S', code: 'C' })
    expect(calls[0]!.url.searchParams.get('redirect_uri')).toBe('https://api/cb')
    expect(calls[1]!.url.searchParams.has('redirect_uri')).toBe(false)
  })

  test('Instagram: a DM to the IGSID, a private reply to the comment, a public reply under it', async () => {
    const { config, calls } = graph((call) => ({ json: call.url.pathname.endsWith('/replies') ? { id: 'R' } : { message_id: 'M' } }))
    expect(await metaGraph.sendInstagram(config, 'T', '178', { id: 'IGSID' }, 'Hi')).toEqual({ messageId: 'M' })
    await metaGraph.sendInstagram(config, 'T', '178', { comment_id: 'C1' }, 'Prices: …')
    expect(await metaGraph.replyToComment(config, 'T', 'C1', 'Sent you a DM')).toEqual({ id: 'R' })
    expect(calls[0]!.body).toEqual({ recipient: { id: 'IGSID' }, message: { text: 'Hi' } })
    expect(calls[1]!.body).toEqual({ recipient: { comment_id: 'C1' }, message: { text: 'Prices: …' } })
    expect(calls[2]!.url.pathname).toBe('/v27.0/C1/replies')
  })

  test('WhatsApp: `to` for a wa_id, `recipient` (no `to`) for a business-scoped id; templates with body params', async () => {
    const { config, calls } = graph(() => ({ json: { messages: [{ id: 'wamid.X' }] } }))
    await metaGraph.sendWhatsApp(config, 'T', 'PN', { waId: '919840011223' }, { type: 'text', text: 'Hi' })
    await metaGraph.sendWhatsApp(config, 'T', 'PN', { userId: 'IN.BSUID' }, {
      type: 'template',
      name: 'detlio_booking_confirmed',
      language: 'en',
      params: ['Foam wash', 'Sat 12 Dec, 10 AM', 'Sample Car Care'],
    })
    expect(calls[0]!.body).toMatchObject({ messaging_product: 'whatsapp', to: '919840011223', type: 'text', text: { body: 'Hi', preview_url: false } })
    expect(calls[1]!.body!.to).toBeUndefined()
    expect(calls[1]!.body).toMatchObject({
      recipient: 'IN.BSUID',
      type: 'template',
      template: {
        name: 'detlio_booking_confirmed',
        language: { code: 'en' },
        components: [{ type: 'body', parameters: [{ type: 'text', text: 'Foam wash' }, { type: 'text', text: 'Sat 12 Dec, 10 AM' }, { type: 'text', text: 'Sample Car Care' }] }],
      },
    })
  })

  test('Meta’s error comes back as a MetaError with its code and subcode', async () => {
    const { config } = graph(() => ({ status: 400, json: { error: { message: 'outside window', code: 10, error_subcode: 2018278, type: 'OAuthException' } } }))
    const err = await metaGraph.sendInstagram(config, 'T', '178', { id: 'X' }, 'Hi').catch((e) => e)
    expect(err).toBeInstanceOf(MetaError)
    expect(err).toMatchObject({ status: 400, code: 10, subcode: 2018278 })
  })

  test('no network is status 0', async () => {
    const config: GraphConfig = { baseUrl: 'https://graph.test', version: 'v27.0', fetch: async () => { throw new Error('ECONNREFUSED') } }
    const err = await metaGraph.me(config, 'T').catch((e) => e)
    expect(err).toMatchObject({ status: 0, code: null })
  })

  test('assigned accounts keep numeric ids only', async () => {
    const { config } = graph(() => ({ json: { data: [{ id: '178414', username: 'garage' }, { id: 'x' }, {}] } }))
    expect(await metaGraph.assignedInstagramAccounts(config, 'T')).toEqual([{ id: '178414', username: 'garage' }])
  })
})
