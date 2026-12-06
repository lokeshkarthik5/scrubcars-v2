/**
 * Enquiries part B (0089) in the garage portal, button by button: Connect
 * (Instagram through the fake's login, Meta's refusals in plain words), a
 * DM arriving in the inbox with its Instagram mark, the enquiry's thread,
 * the reply box (Send on Instagram into the fake's outbox, "Suggest a
 * reply", the window closing, a refused reply's Try again), WhatsApp's
 * handoff page and the finish on the signed-in screen (the B1 security
 * fix), the reconnect banner, Automatic replies,
 * the four tabs on one line at 375px, and the admin's pilot switch.
 *
 * CHANNELS_UI's garages (ids 8800–8899), both in the Enquiries pilot, used
 * by this file alone; Meta's side is the API's fake (META_FAKE, .env.e2e)
 * and webhooks are signed as Meta signs them (support/meta.ts). Every
 * Instagram contact carries this try's stamp.
 */
import type { APIRequestContext, Page } from '@playwright/test'
import { test, expect, asRole } from '../../support/fixtures'
import { API, setActiveVendor } from '../../support/auth'
import { sql } from '../../support/db'
import { CHANNELS_UI } from '../../support/seed-ids'
import { ig, outbox, postWebhook } from '../../support/meta'

const BASE = '/api/v1/vendors/me/book/enquiries'
const INBOX = CHANNELS_UI.inbox
const PILOT = CHANNELS_UI.pilot
const AT = { 'x-vendor-id': INBOX.garage.id }
/** The admin site, for the pilot switch (the vendors project's baseURL is the portal). */
const ADMIN_SITE = process.env.E2E_ADMIN_URL ?? 'http://localhost:3002'

/** Digits for this try: Meta's ids are numeric. */
const stamp = () =>
  `${Date.now()}${Math.floor(Math.random() * 1e4)
    .toString()
    .padStart(4, '0')}`

const toast = (page: Page, text: string | RegExp) =>
  page.getByRole('alert').filter({ hasText: text })

async function data<T = any>(
  res: Awaited<ReturnType<APIRequestContext['get']>>
): Promise<T> {
  expect(res.ok(), `${res.url()} → ${res.status()} ${await res.text()}`).toBe(
    true
  )
  return (await res.json()).data as T
}

async function channels(api: APIRequestContext) {
  return data(await api.get(`${API}${BASE}/channels`, { headers: AT }))
}

/**
 * The inbox garage's Instagram, connected through the login with the page's
 * own cookies (the start URL, the fake's dialog, the API's callback, then the
 * owner's own finish with the callback's `pending`, as the page does): the
 * tests that start from a DM need an account, whichever ran first.
 */
async function instagramAccount(api: APIRequestContext): Promise<string> {
  const now = await channels(api)
  if (now.instagram.status === 'connected') return now.instagram.account.id
  const start = await data<{ url: string }>(
    await api.post(`${API}${BASE}/connect/instagram/start`, {
      headers: AT,
      data: { return: 'web' },
    })
  )
  const toCallback = await api.get(start.url, { maxRedirects: 0 })
  const back = await api.get(toCallback.headers()['location']!, {
    maxRedirects: 0,
  })
  const location = new URL(back.headers()['location']!)
  expect(location.pathname).toBe('/book/enquiries/connect')
  expect(location.searchParams.get('ig')).toBe('finish')
  const pending = location.searchParams.get('pending')!
  expect(pending).toMatch(/^[A-Za-z0-9_-]{43}$/)
  await data(
    await api.post(`${API}${BASE}/connect/instagram/finish`, {
      headers: AT,
      data: { pending },
    })
  )
  const after = await channels(api)
  expect(after.instagram.status).toBe('connected')
  return after.instagram.account.id
}

/** A DM from a new customer, through Meta's webhook; resolves to the enquiry's id once read. */
async function dmEnquiry(
  page: Page,
  text: string
): Promise<{ id: string; from: string }> {
  const account = await instagramAccount(page.context().request)
  const from = stamp()
  const res = await postWebhook(
    page.context().request,
    'instagram',
    ig.dm(account, from, `m.${from}`, text)
  )
  expect(res.status()).toBe(200)
  let id = ''
  await expect
    .poll(
      async () => {
        const rows = await sql<{ id: string }[]>`
          select id from garage_enquiries
           where vendor_id = ${INBOX.garage.id} and ig_user_id = ${from}`
        id = rows[0]?.id ?? ''
        return rows.length
      },
      { timeout: 15_000 }
    )
    .toBe(1)
  return { id, from }
}

test.describe('Enquiries part B in the garage portal (owner)', () => {
  test.use({ storageState: asRole('vendor-channels-ui') })
  test.beforeEach(async ({ context }) => {
    await setActiveVendor(context, INBOX.garage.id)
  })

  test('Connect: Instagram through Meta’s login shows @username; Meta’s “turn on messages” refusal is said plainly; Disconnect asks first', async ({
    page,
  }) => {
    const api = page.context().request
    if ((await channels(api)).instagram.status === 'connected') {
      await data(
        await api.post(`${API}${BASE}/channels/instagram/disconnect`, {
          headers: AT,
        })
      )
    }

    await page.goto('/book/enquiries')
    await page.getByRole('button', { name: 'More' }).click()
    await page.getByRole('link', { name: /Connect accounts/ }).click()
    await expect(page).toHaveURL(/\/book\/enquiries\/connect$/)
    await expect(
      page.getByRole('heading', { name: 'Connect your accounts' })
    ).toBeVisible()
    await expect(
      page.getByText(
        'No Meta sign-in? Long-press a WhatsApp message → Share → Detlio.'
      )
    ).toBeVisible()

    // Meta says the account blocks messages to apps (#200): the page says what to switch on.
    await page.route('**/fake-meta/**/dialog/oauth**', (route) => {
      const url = new URL(route.request().url())
      url.searchParams.set('fake_code', 'ig-off')
      return route.continue({ url: url.toString() })
    })
    const card = page.getByRole('region', { name: 'Instagram' })
    await expect(card).toHaveAttribute('data-status', 'disconnected')
    await card.getByRole('button', { name: 'Connect Instagram' }).click()
    await expect(page).toHaveURL(/\/book\/enquiries\/connect$/)
    const refusal = page.getByTestId('connect-error')
    await expect(refusal).toContainText('Turn on “Allow access to messages”')
    await expect(refusal).toContainText('Message controls')
    await refusal.getByRole('button', { name: 'OK' }).click()
    await expect(refusal).toBeHidden()
    await page.unroute('**/fake-meta/**/dialog/oauth**')

    // The whole login: Meta's dialog (the fake), the API's callback, back here connected.
    await card.getByRole('button', { name: 'Connect Instagram' }).click()
    await expect(toast(page, 'Instagram connected')).toBeVisible()
    await expect(card).toHaveAttribute('data-status', 'connected')
    await expect(
      card.getByText(/^@e2e_garage_\d{6} · DMs and comments$/)
    ).toBeVisible()
    await expect(card.getByText('Connected')).toBeVisible()
    await expect(page).toHaveURL(/\/book\/enquiries\/connect$/)

    // Disconnect asks first; keeping it changes nothing.
    await card.getByRole('button', { name: 'Disconnect' }).click()
    const confirm = page.getByRole('dialog', { name: 'Disconnect Instagram?' })
    await expect(confirm).toContainText('New Instagram messages stop coming')
    await confirm.getByRole('button', { name: 'Keep it' }).click()
    await expect(card).toHaveAttribute('data-status', 'connected')
  })

  test('a DM arrives in the inbox with its Instagram mark; the reply goes to Meta and shows in the thread; Suggest a reply fills the box', async ({
    page,
    request,
  }) => {
    const s = stamp()
    const said = `Ceramic coating price for Creta? ${s}`
    const { id, from } = await dmEnquiry(page, said)
    // The AI (AI_FAKE) reads it in the background: the car comes from the words.
    await expect
      .poll(
        async () =>
          (
            await sql<{ car: string | null }[]>`
              select car from garage_enquiries where id = ${id}`
          )[0]?.car,
        { timeout: 15_000 }
      )
      .toBe('Creta')

    await page.goto('/book/enquiries')
    const row = page.getByTestId('enquiry-card').filter({ hasText: said })
    await expect(row).toBeVisible()
    await expect(row).toContainText('Instagram DM')
    await expect(row.getByRole('img', { name: 'Not opened yet' })).toBeVisible()
    await row.click()

    await expect(page.getByTestId('reply-window-tag')).toContainText(
      /^2[34] h to reply$/
    )
    const theirs = page.getByTestId('thread-line').filter({ hasText: said })
    await expect(theirs).toHaveAttribute('data-direction', 'in')
    // The AI (AI_FAKE) read the car: marked as suggested.
    await expect(page.getByTestId('ai-read')).toBeVisible()
    await expect(page.getByText('· suggested').first()).toBeVisible()

    const box = page.getByTestId('reply-box')
    await expect(box).toContainText(/You can reply for 2[34] h \d+ m/)
    await box.getByRole('button', { name: 'Suggest a reply' }).click()
    const composer = box.getByRole('textbox', { name: 'Reply' })
    await expect(composer).toHaveValue(/^Thanks for your message!/)
    await expect(
      box.getByText('Suggested reply · edit before sending')
    ).toBeVisible()
    // Never sent by itself.
    expect(await outbox(request, from)).toHaveLength(0)

    const reply = `Hi! ₹14,999 for a Creta. Saturday 9:00 works ${s}`
    await composer.fill(reply)
    await box.getByRole('button', { name: 'Send on Instagram' }).click()
    await expect(toast(page, /^Sent$/)).toBeVisible()
    await expect(composer).toHaveValue('')
    const ours = page.getByTestId('thread-line').filter({ hasText: reply })
    await expect(ours).toHaveAttribute('data-direction', 'out')
    await expect
      .poll(async () =>
        (await outbox(request, from)).map((entry) => entry.text)
      )
      .toEqual([reply])
    await expect(
      page.getByText(
        'The reply goes from your own Instagram. Customers never see Detlio in the chat.'
      )
    ).toBeVisible()
  })

  test('a reply Meta refuses stays on the thread as failed; Try again resends it on the same line', async ({
    page,
    request,
  }) => {
    const s = stamp()
    const { id, from } = await dmEnquiry(page, `Free on Friday? ${s}`)
    await page.goto(`/book/enquiries/${id}`)
    const box = page.getByTestId('reply-box')
    // The fake refuses a message with [fail-rate] in it, as Meta does when too many go at once.
    const refused = `Friday 10:00 works [fail-rate] ${s}`
    await box.getByRole('textbox', { name: 'Reply' }).fill(refused)
    await box.getByRole('button', { name: 'Send on Instagram' }).click()
    const line = page.getByTestId('thread-line').filter({ hasText: s })
    const failed = line.filter({ hasText: 'Friday 10:00' })
    await expect(failed).toHaveCount(1)
    await expect(failed).toContainText('Not delivered')
    const retry = failed.getByRole('button', { name: 'Try again' })
    await expect(retry).toBeVisible()
    expect(await outbox(request, from)).toHaveLength(0)

    // Meta lets it through now (the fake goes by the words, so the words lose the marker).
    await sql`
      update garage_enquiry_messages set body = ${`Friday 10:00 works ${s}`}
       where enquiry_id = ${id} and direction = 'out'`
    await page.reload()
    await failed.getByRole('button', { name: 'Try again' }).click()
    await expect(toast(page, /^Sent$/)).toBeVisible()
    await expect(failed).toHaveCount(1)
    await expect(failed.getByRole('button', { name: 'Try again' })).toHaveCount(
      0
    )
    await expect(failed).not.toContainText('Not delivered')
    await expect
      .poll(async () =>
        (await outbox(request, from)).map((entry) => entry.text)
      )
      .toEqual([`Friday 10:00 works ${s}`])
    const lines = await sql<{ n: number }[]>`
      select count(*)::int as n from garage_enquiry_messages
       where enquiry_id = ${id} and direction = 'out'`
    expect(lines[0]?.n).toBe(1)
  })

  test('WhatsApp from the phone: the handoff page names the garage; the signed-in screen finishes it once', async ({
    page,
    request,
  }) => {
    const api = page.context().request
    const config = await data<{ handoff: string; connectUrl: string }>(
      await api.post(`${API}${BASE}/connect/whatsapp/config`, { headers: AT })
    )
    await page.goto(
      `/book/enquiries/connect/whatsapp?handoff=${config.handoff}`
    )
    await expect(page.getByTestId('handoff-garage')).toHaveText(
      `Connecting WhatsApp to ${INBOX.garage.name}`
    )
    // Continue waits on Facebook's SDK, which never loads here: the steps say what it does.
    await expect(
      page.getByText('Tap Continue and sign in with Facebook')
    ).toBeVisible()

    // Meta's window (Facebook's SDK) can't run here: its answer goes straight to the API.
    const waba = `1088${stamp()}`
    const kept = await data<{ pending: string; appUrl: string }>(
      await request.post(`${API}/api/v1/meta/whatsapp/complete`, {
        data: {
          handoff: config.handoff,
          code: `wa-${stamp()}`,
          waba_id: waba,
          phone_number_id: (BigInt(waba) + 1n).toString(),
          event: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING',
        },
      })
    )
    expect(kept.appUrl).toBe(
      `detliogarages://book/enquiries/connect?wa=finish&pending=${kept.pending}`
    )

    // The app's link, opened where the owner is signed in, finishes it; the address is cleared.
    await page.goto(`/book/enquiries/connect?wa=finish&pending=${kept.pending}`)
    await expect(toast(page, 'WhatsApp connected')).toBeVisible()
    await expect(page).toHaveURL(/\/book\/enquiries\/connect$/)
    const card = page.getByRole('region', { name: 'WhatsApp Business' })
    await expect(card).toHaveAttribute('data-status', 'connected')

    // The same link again is spent: said plainly.
    await page.goto(`/book/enquiries/connect?wa=finish&pending=${kept.pending}`)
    const refusal = page.getByTestId('connect-error')
    await expect(refusal).toContainText('WhatsApp wasn’t connected')
    await expect(refusal).toContainText(
      'That took too long — tap Connect again.'
    )
    await expect(page).toHaveURL(/\/book\/enquiries\/connect$/)

    await data(
      await api.post(`${API}${BASE}/channels/whatsapp/disconnect`, {
        headers: AT,
      })
    )
  })

  test('24 hours after their last message the box closes, with Open Instagram', async ({
    page,
  }) => {
    const s = stamp()
    const { id } = await dmEnquiry(page, `Is Sunday free? ${s}`)
    await sql`
      update garage_enquiry_messages set created_at = now() - interval '25 hours'
       where enquiry_id = ${id} and direction = 'in'`

    await page.goto(`/book/enquiries/${id}`)
    const closed = page.getByTestId('reply-closed')
    await expect(closed).toContainText(
      'Reply window closed — reply in the Instagram app'
    )
    await expect(closed.getByRole('textbox', { name: 'Reply' })).toBeDisabled()
    await expect(
      closed.getByRole('link', { name: 'Open Instagram' })
    ).toHaveAttribute('href', /instagram\.com|ig\.me/)
    await expect(page.getByTestId('reply-window-tag')).toBeHidden()
    await expect(page.getByTestId('reply-box')).toBeHidden()
  })

  test('Instagram signed out: the inbox says so, and Reconnect goes through the login again', async ({
    page,
  }) => {
    await instagramAccount(page.context().request)
    await sql`
      update garage_channel_connections set status = 'needs_reconnect'
       where vendor_id = ${INBOX.garage.id} and channel = 'instagram'`

    await page.goto('/book/enquiries')
    const banner = page.getByTestId('reconnect-banner')
    await expect(banner).toContainText('Instagram needs connecting again')
    await banner.getByRole('link', { name: 'Reconnect' }).click()
    await expect(page).toHaveURL(/\/book\/enquiries\/connect$/)
    const card = page.getByRole('region', { name: 'Instagram' })
    await expect(card).toHaveAttribute('data-status', 'needs_reconnect')
    await expect(card.getByText('Needs reconnecting')).toBeVisible()
    await card.getByRole('button', { name: 'Reconnect Instagram' }).click()
    await expect(toast(page, 'Instagram connected')).toBeVisible()
    await expect(card).toHaveAttribute('data-status', 'connected')

    await page.goto('/book/enquiries')
    await expect(page.getByRole('heading', { name: 'Enquiries' })).toBeVisible()
    await expect(page.getByTestId('reconnect-banner')).toBeHidden()
  })

  test('Automatic replies: a switch saves on tap; the words are checked as typed, previewed and saved', async ({
    page,
  }) => {
    const api = page.context().request
    await page.goto('/book/enquiries')
    await page.getByRole('button', { name: 'More' }).click()
    await page.getByRole('link', { name: /Automatic replies/ }).click()
    await expect(page).toHaveURL(/\/book\/enquiries\/automations$/)
    await expect(
      page.getByText(
        'Messages go to our AI provider with names, phone numbers and links taken out.',
        { exact: false }
      )
    ).toBeVisible()

    const closed = page.getByTestId('automation-closed_hours')
    const toggle = closed.getByRole('switch', {
      name: 'Instant reply when you’re closed',
    })
    const was = (await toggle.getAttribute('aria-checked')) === 'true'
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', String(!was))
    const rules = async () =>
      (
        await data<{
          rules: Array<{ key: string; enabled: boolean; text: string | null }>
        }>(await api.get(`${API}${BASE}/automations`, { headers: AT }))
      ).rules
    await expect
      .poll(
        async () =>
          (await rules()).find((r) => r.key === 'closed_hours')?.enabled
      )
      .toBe(!was)

    const s = stamp()
    await closed.getByRole('button', { name: /^Change the words of/ }).click()
    const editor = closed.getByTestId('automation-editor')
    const words = editor.getByRole('textbox', { name: 'Message' })
    await words.fill(`Hi {name}, we’re shut {price} ${s}`)
    await expect(editor.getByRole('alert')).toHaveText(
      '{price} can’t be filled in here. Use {name}, {garage}, {time}, {link}.'
    )
    await expect(editor.getByRole('button', { name: 'Save' })).toBeDisabled()
    await words.fill(`Hi {name}, we’re shut now ${s}. Book any time:`)
    await editor.getByRole('button', { name: /Add Your Detlio page/ }).click()
    await expect(words).toHaveValue(
      `Hi {name}, we’re shut now ${s}. Book any time: {link}`
    )
    await expect(editor.getByTestId('automation-preview')).toHaveText(
      `Hi Karthik, we’re shut now ${s}. Book any time: detlio.com/garage/…`
    )
    await editor.getByRole('button', { name: 'Save' }).click()
    await expect(toast(page, 'Saved')).toBeVisible()
    await expect(editor).toBeHidden()
    await expect
      .poll(
        async () => (await rules()).find((r) => r.key === 'closed_hours')?.text
      )
      .toBe(`Hi {name}, we’re shut now ${s}. Book any time: {link}`)
    // Back as it was.
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', String(was))
  })

  test('at 375px the four tabs sit on one line', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/book/enquiries')
    const tabs = page
      .getByRole('group', { name: 'Show enquiries' })
      .getByRole('button')
    await expect(tabs).toHaveCount(4)
    await expect(tabs.first()).toBeVisible()
    const boxes = await tabs.evaluateAll((buttons) =>
      buttons.map((button) => {
        const rect = button.getBoundingClientRect()
        const label = button.querySelector('.gb-l') as HTMLElement | null
        return {
          top: Math.round(rect.top),
          height: Math.round(rect.height),
          labelHeight: label?.getBoundingClientRect().height ?? 0,
          lineHeight: label
            ? parseFloat(getComputedStyle(label).lineHeight)
            : 0,
        }
      })
    )
    for (const box of boxes) {
      expect(box.top).toBe(boxes[0]!.top)
      expect(box.height).toBeLessThanOrEqual(48)
      expect(box.labelHeight).toBeLessThanOrEqual(box.lineHeight + 1)
    }
  })
})

test.describe('Enquiries part B: what staff see', () => {
  test.use({ storageState: asRole('vendor-channels-ui-operator') })
  test.beforeEach(async ({ context }) => {
    await setActiveVendor(context, INBOX.garage.id)
  })

  test('staff see the connections but can’t change them, and Automatic replies is the owner’s', async ({
    page,
  }) => {
    await page.goto('/book/enquiries')
    await page.getByRole('button', { name: 'More' }).click()
    await expect(
      page.getByRole('link', { name: /Connect accounts/ })
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: /Automatic replies/ })
    ).toHaveCount(0)

    await page.goto('/book/enquiries/connect')
    await expect(
      page.getByText(
        'Only the garage owner can connect or disconnect accounts.'
      )
    ).toBeVisible()
    const card = page.getByRole('region', { name: 'Instagram' })
    await expect(card).toBeVisible()
    await expect(card.getByRole('button')).toHaveCount(0)

    await page.goto('/book/enquiries/automations')
    await expect(
      page.getByText(
        'Only the garage owner sees and changes automatic replies.'
      )
    ).toBeVisible()
    await expect(page.getByRole('switch')).toHaveCount(0)
  })
})

test.describe('the admin’s pilot switch', () => {
  test.use({ storageState: asRole('vendor-channels-pilot') })
  test.beforeEach(async ({ context }) => {
    await setActiveVendor(context, PILOT.garage.id)
  })

  test('off, the garage’s Enquiries goes away; on, it’s back', async ({
    page,
    browser,
  }) => {
    await page.goto('/book/enquiries')
    await expect(page.getByRole('heading', { name: 'Enquiries' })).toBeVisible()

    const admin = await browser.newContext({
      storageState: asRole('admin'),
      baseURL: ADMIN_SITE,
    })
    const panel = await admin.newPage()
    try {
      await panel.goto(`/vendors/${PILOT.garage.id}/edit?tab=operations`)
      const card = panel.getByRole('region', { name: 'Enquiries (pilot)' })
      const toggle = card.getByRole('switch', {
        name: 'Enquiries for this garage',
      })
      await expect(toggle).toHaveAttribute('aria-checked', 'true')
      await toggle.click()
      await expect(card.getByText('Saved')).toBeVisible()
      await expect(toggle).toHaveAttribute('aria-checked', 'false')
      await expect
        .poll(
          async () =>
            (
              await sql<{ on: boolean }[]>`
                select enquiries_enabled as on from vendors where id = ${PILOT.garage.id}`
            )[0]?.on
        )
        .toBe(false)
      await expect(card.getByText(/^Last changed by /)).toBeVisible()

      await page.goto('/book/enquiries')
      await expect(page).toHaveURL(/\/home/)

      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-checked', 'true')
      await expect
        .poll(
          async () =>
            (
              await sql<{ on: boolean }[]>`
                select enquiries_enabled as on from vendors where id = ${PILOT.garage.id}`
            )[0]?.on
        )
        .toBe(true)
    } finally {
      await admin.close()
    }

    await page.goto('/book/enquiries')
    await expect(page.getByRole('heading', { name: 'Enquiries' })).toBeVisible()
  })
})
