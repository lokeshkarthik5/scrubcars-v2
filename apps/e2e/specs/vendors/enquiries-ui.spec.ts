/**
 * Enquiries (0088, part A) in the garage portal, button by button: Home's
 * row, the inbox (tabs, chips, search, Show more, the menu), Add an enquiry
 * (and the prefill a shared contact opens it with), one enquiry's every
 * action, Book it, Pay link, Bring in a list and Stats, as the owner; and
 * what staff can't do, as the operator.
 *
 * ENQUIRIES=on for the E2E API (.env.e2e). The web reads the switch from
 * /vendors/me, so the classic Home (NEXT_PUBLIC_GARAGE_BOOK off) shows the
 * row. ENQUIRIES' own one-bay garage, which enquiries-api.spec.ts shares:
 * every name here carries this try's stamp and lists are searched by it, and
 * the times booked here are on days that spec never books (4 and 5 out).
 */
import type { APIRequestContext, Page } from '@playwright/test'
import { test, expect, asRole } from '../../support/fixtures'
import { API, setActiveVendor } from '../../support/auth'
import { sql } from '../../support/db'
import { ENQUIRIES } from '../../support/seed-ids'

const BASE = '/api/v1/vendors/me/book/enquiries'
const AT = { 'x-vendor-id': ENQUIRIES.garage.id }

/** A stamp for this try: letters and digits, so it fits a clientId and a name. */
const stamp = () =>
  `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`
/** A made-up mobile (7 and nine digits) no other row has. */
const freshPhone = () =>
  `7${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`
/** An IST day, `days` from today. */
const istDay = (days: number) =>
  new Date(Date.now() + 330 * 60_000 + days * 86_400_000)
    .toISOString()
    .slice(0, 10)

/**
 * An enquiry made through the API, for the tests that start on one. `api` is
 * the page's own context.request, signed in by the same cookies: a second
 * OTP sign-in for the owner would meet enquiries-api.spec.ts's at the rate limit.
 */
async function seedEnquiry(
  api: APIRequestContext,
  s: string,
  extra: Record<string, unknown> = {}
): Promise<{ id: string; name: string; phone: string }> {
  const name = `Caller Murugan ${s}`
  const phone = (extra.phone as string | undefined) ?? freshPhone()
  const res = await api.post(`${API}${BASE}`, {
    headers: AT,
    data: {
      clientId: `e2e-enqui-${s}-${Math.floor(Math.random() * 1e6)}`,
      source: 'call',
      name,
      phone,
      car: 'Swift',
      service: 'Foam wash',
      ...extra,
    },
  })
  expect(res.ok(), await res.text()).toBe(true)
  const id = (await res.json()).data.enquiry.id as string
  return { id, name: (extra.name as string | undefined) ?? name, phone }
}

const sheet = (page: Page, name: string | RegExp) =>
  page.getByRole('dialog', { name })

/** A toast (react-toastify's alert) saying this. */
const toast = (page: Page, text: string | RegExp) =>
  page.getByRole('alert').filter({ hasText: text })

/** Types in the inbox's search and waits for the list that answers it. */
async function search(page: Page, text: string) {
  const answered = page.waitForResponse(
    (res) =>
      res.url().includes('/book/enquiries?') &&
      new URL(res.url()).searchParams.get('q') === text.trim()
  )
  await page.getByLabel('Search enquiries').fill(text)
  await answered
}

/** The enquiry page's header line: where from · status. */
const statusIs = async (page: Page, status: string) =>
  expect(page.getByText(`· ${status}`, { exact: true })).toBeVisible()

/** The Details card's cell for a label. */
const cell = (page: Page, label: string) =>
  page
    .locator('div.fx-recessed')
    .filter({ has: page.getByText(label, { exact: true }) })

test.describe('enquiries in the garage portal (owner)', () => {
  test.use({ storageState: asRole('vendor-enquiries') })
  test.beforeEach(async ({ context }) => {
    await setActiveVendor(context, ENQUIRIES.garage.id)
  })

  test('Home’s row opens the inbox; Add an enquiry saves every field and opens it', async ({
    page,
  }) => {
    const s = stamp()
    const phone = freshPhone()
    await page.goto('/home')
    await page.getByRole('link', { name: /^Enquiries/ }).click()
    await expect(page).toHaveURL(/\/book\/enquiries$/)
    await expect(page.getByRole('heading', { name: 'Enquiries' })).toBeVisible()
    await expect(
      page
        .getByRole('group', { name: 'Show enquiries' })
        .getByRole('button', { name: /^New/ })
    ).toHaveAttribute('aria-pressed', 'true')

    await page.getByRole('link', { name: 'Add' }).click()
    await expect(page).toHaveURL(/\/book\/enquiries\/new$/)
    const sources = page.getByRole('group', { name: 'Where it came from' })
    await expect(sources.getByRole('button')).toHaveCount(6)
    await expect(
      sources.getByRole('button', { name: /^Phone call/ })
    ).toHaveAttribute('aria-pressed', 'true')
    await sources.getByRole('button', { name: /^Walk-in/ }).click()
    await expect(
      sources.getByRole('button', { name: /^Walk-in/ })
    ).toHaveAttribute('aria-pressed', 'true')

    await page.locator('#enquiry-name').fill(`Walk-in Lakshmi ${s}`)
    // A short number says what's wrong, and Save waits.
    await page.locator('#enquiry-phone').fill('98400')
    await expect(page.getByText('A mobile number has 10 digits.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled()
    await page
      .locator('#enquiry-phone')
      .fill(`+91 ${phone.slice(0, 5)} ${phone.slice(5)}`)
    await expect(page.getByText('A mobile number has 10 digits.')).toBeHidden()
    await page.locator('#enquiry-car').fill('Innova Crysta')
    await page.locator('#enquiry-service').fill('Ceramic coating')
    await page.locator('#enquiry-wanted').fill('Sat morning')
    await page.locator('#enquiry-note').fill(`Asked about pickup ${s}`)

    const later = page.getByRole('group', { name: 'Follow up' })
    await later.getByRole('button', { name: 'Tomorrow' }).click()
    await expect(
      later.getByRole('button', { name: 'Tomorrow' })
    ).toHaveAttribute('aria-pressed', 'true')

    // Who follows up starts as you; give it to the operator.
    const who = page.getByRole('button', { name: 'Who follows up' })
    await expect(who).toContainText('(you)')
    await who.click()
    const people = sheet(page, 'Who follows up')
    await people.getByRole('button', { name: /Enquiry Staff Selvi/ }).click()
    await expect(people).toBeHidden()
    await expect(who).toContainText('Enquiry Staff Selvi')

    await page.getByRole('button', { name: 'Save' }).click()
    await expect(toast(page, 'Enquiry added')).toBeVisible()
    await expect(page).toHaveURL(/\/book\/enquiries\/[0-9a-f-]{36}$/)
    await expect(
      page.getByRole('heading', { name: `Walk-in Lakshmi ${s}` })
    ).toBeVisible()
    // Added with a follow-up, it starts in Follow up.
    await statusIs(page, 'Follow up')
    await expect(page.getByText(`Asked about pickup ${s}`)).toBeVisible()
    await expect(cell(page, 'Car')).toContainText('Innova Crysta')
    await expect(cell(page, 'Service')).toContainText('Ceramic coating')
    await expect(cell(page, 'When they want it')).toContainText('Sat morning')
    await expect(cell(page, 'Phone')).toContainText(
      `${phone.slice(0, 5)} ${phone.slice(5)}`
    )
    await expect(cell(page, 'Follow up')).toContainText('Tomorrow')
    await expect(cell(page, 'Follow up')).toContainText('Enquiry')

    const [row] = await sql<
      { source: string; phone: string; assigned_user_id: string | null }[]
    >`
      select source, phone, assigned_user_id from garage_enquiries where contact_name = ${`Walk-in Lakshmi ${s}`}
    `
    expect(row).toEqual({
      source: 'walk_in',
      phone,
      assigned_user_id: ENQUIRIES.operator.id,
    })
  })

  test('a shared contact opens Add filled in (name, +91 phone, note, WhatsApp), with a day picked', async ({
    page,
  }) => {
    const s = stamp()
    const phone = freshPhone()
    const day = istDay(3)
    const query = new URLSearchParams({
      name: `  Shared   Anitha ${s} `,
      phone: `+91 ${phone.slice(0, 5)} ${phone.slice(5)}`,
      note: `Sent from contacts ${s}`,
      source: 'whatsapp',
    })
    await page.goto(`/book/enquiries/new?${query}`)
    await expect(page.locator('#enquiry-name')).toHaveValue(
      `Shared Anitha ${s}`
    )
    await expect(page.locator('#enquiry-phone')).toHaveValue(phone)
    await expect(page.locator('#enquiry-note')).toHaveValue(
      `Sent from contacts ${s}`
    )
    await expect(
      page
        .getByRole('group', { name: 'Where it came from' })
        .getByRole('button', { name: /^WhatsApp/ })
    ).toHaveAttribute('aria-pressed', 'true')

    // Pick a day: Save waits for the day.
    await page
      .getByRole('group', { name: 'Follow up' })
      .getByRole('button', { name: 'Pick a day' })
      .click()
    await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled()
    await page.getByLabel('Pick a day').fill(day)
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(toast(page, 'Enquiry added')).toBeVisible()
    await expect(
      page.getByRole('heading', { name: `Shared Anitha ${s}` })
    ).toBeVisible()

    const [row] = await sql<{ source: string; phone: string; day: string }[]>`
      select source, phone, to_char(follow_up_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day
        from garage_enquiries where contact_name = ${`Shared Anitha ${s}`}
    `
    expect(row).toEqual({ source: 'whatsapp', phone, day })
  })

  test('one enquiry: Call and WhatsApp, Edit, a note, Give to, Later, Mark lost, Open again, Mark booked, Delete', async ({
    page,
    context,
  }) => {
    const s = stamp()
    const { id, name, phone } = await seedEnquiry(context.request, s)
    await page.goto(`/book/enquiries/${id}`)
    await expect(page.getByRole('heading', { name })).toBeVisible()
    await statusIs(page, 'New')

    // Call and WhatsApp open the phone's apps; the click itself is the first reply.
    const call = page.getByRole('link', { name: 'Call' })
    const whatsapp = page.getByRole('link', { name: 'WhatsApp' })
    await expect(call).toHaveAttribute('href', `tel:+91${phone}`)
    await expect(whatsapp).toHaveAttribute('href', `https://wa.me/91${phone}`)
    await expect(whatsapp).toHaveAttribute('target', '_blank')
    await page.evaluate(() =>
      document.addEventListener(
        'click',
        (event) => {
          if (
            (event.target as Element).closest(
              'a[href^="tel:"], a[href^="https://wa.me/"]'
            )
          )
            event.preventDefault()
        },
        true
      )
    )
    await call.click()
    await statusIs(page, 'Replied')
    await whatsapp.click()
    await statusIs(page, 'Replied')

    // Edit details.
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    const edit = sheet(page, 'Edit details')
    await expect(edit.locator('#edit-name')).toHaveValue(name)
    await edit.locator('#edit-car').fill('Swift Dzire')
    await edit.locator('#edit-wanted').fill('Sunday')
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(edit).toBeHidden()
    await expect(cell(page, 'Car')).toContainText('Swift Dzire')
    await expect(cell(page, 'When they want it')).toContainText('Sunday')

    // A note for the team.
    await expect(page.getByRole('button', { name: 'Add note' })).toBeDisabled()
    await page.getByLabel('A note for your team').fill(`Call back after 6 ${s}`)
    await page.getByRole('button', { name: 'Add note' }).click()
    await expect(
      page
        .getByRole('region', { name: 'Notes and history' })
        .getByText(`Call back after 6 ${s}`)
    ).toBeVisible()
    await expect(page.getByLabel('A note for your team')).toHaveValue('')

    // Give to.
    await page.getByRole('button', { name: 'Give to' }).click()
    await sheet(page, 'Give to')
      .getByRole('button', { name: /Enquiry Staff Selvi/ })
      .click()
    await expect(toast(page, 'Given')).toBeVisible()

    // Later: this evening, tomorrow morning, a day picked, then none.
    await page.getByRole('button', { name: 'Later' }).click()
    await sheet(page, 'Follow up')
      .getByRole('button', { name: 'This evening' })
      .click()
    await expect(toast(page, 'Follow-up set').first()).toBeVisible()
    await expect(cell(page, 'Follow up')).toContainText('Today')
    await page.getByRole('button', { name: 'Later' }).click()
    await sheet(page, 'Follow up')
      .getByRole('button', { name: 'Tomorrow morning' })
      .click()
    await expect(cell(page, 'Follow up')).toContainText('Tomorrow')
    await page.getByRole('button', { name: 'Later' }).click()
    const later = sheet(page, 'Follow up')
    await expect(later.getByRole('button', { name: 'Set' })).toBeDisabled()
    await later.getByLabel('Pick a day').fill(istDay(6))
    await later.getByRole('button', { name: 'Set' }).click()
    await expect(later).toBeHidden()
    await expect
      .poll(
        async () =>
          (
            await sql`select to_char(follow_up_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as d from garage_enquiries where id = ${id}`
          )[0]!.d
      )
      .toBe(istDay(6))
    await page.getByRole('button', { name: 'Later' }).click()
    await sheet(page, 'Follow up')
      .getByRole('button', { name: 'No follow-up' })
      .click()
    await expect(cell(page, 'Follow up')).toContainText('–')

    // Mark lost, with why.
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await sheet(page, 'More').getByRole('button', { name: 'Mark lost' }).click()
    await sheet(page, 'Why didn’t they book?')
      .getByRole('button', { name: 'Went quiet' })
      .click()
    await expect(toast(page, 'Marked lost')).toBeVisible()
    await statusIs(page, 'Lost')
    await expect(page.getByRole('button', { name: 'Book it' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Later' })).toBeDisabled()

    // Open again.
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await sheet(page, 'More')
      .getByRole('button', { name: 'Open again' })
      .click()
    await expect(toast(page, 'Opened again')).toBeVisible()
    await statusIs(page, 'Follow up')
    await expect(page.getByRole('link', { name: 'Book it' })).toBeVisible()

    // Mark booked another way: no job, so no time blocked.
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await sheet(page, 'More')
      .getByRole('button', { name: 'Mark booked (booked another way)' })
      .click()
    await expect(toast(page, /^Marked booked$/)).toBeVisible()
    await statusIs(page, 'Booked')
    await expect(
      page.getByText(
        'Marked booked by hand: no job was made, so no time is blocked.'
      )
    ).toBeVisible()

    // Delete takes two taps, then back to the inbox.
    await page.getByRole('button', { name: 'More', exact: true }).click()
    const more = sheet(page, 'More')
    await more.getByRole('button', { name: 'Delete enquiry' }).click()
    await more.getByRole('button', { name: 'Tap again to delete it' }).click()
    await expect(toast(page, 'Enquiry deleted')).toBeVisible()
    await expect(page).toHaveURL(/\/book\/enquiries$/)
    const [row] = await sql<
      { deleted: boolean; status: string; lost_reason: string | null }[]
    >`
      select deleted_at is not null as deleted, status, lost_reason from garage_enquiries where id = ${id}
    `
    expect(row).toEqual({ deleted: true, status: 'booked', lost_reason: null })
  })

  test('Book it with “+ Other”: a time on day 4, given to staff; the job card shows and Booked lists it', async ({
    page,
    context,
  }) => {
    const s = stamp()
    const { id, name } = await seedEnquiry(context.request, s)
    await page.goto(`/book/enquiries/${id}`)
    await page.getByRole('link', { name: 'Book it' }).click()
    await expect(page).toHaveURL(new RegExp(`/book/enquiries/${id}/book$`))
    await expect(page.getByRole('heading', { name: 'Book it' })).toBeVisible()
    await expect(
      page
        .getByRole('group', { name: 'Payment' })
        .getByRole('button', { name: 'Pay at the garage' })
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(
      page.getByText('Pick a service to see the times it fits.')
    ).toBeVisible()

    // A service tile turns on and off.
    const wash = page.getByRole('button', { name: /Enquiry Foam Wash/ })
    await wash.click()
    await expect(wash).toHaveAttribute('aria-pressed', 'true')
    await wash.click()
    await expect(wash).toHaveAttribute('aria-pressed', 'false')

    // + Other: a job of its own, its price and how long it takes.
    await page.getByRole('button', { name: /\+ Other/ }).click()
    await expect(page.getByRole('textbox', { name: 'The job' })).toHaveValue(
      'Foam wash'
    )
    await page
      .getByRole('textbox', { name: 'The job' })
      .fill(`Headlight polish ${s}`)
    await page.getByLabel('Price in rupees').fill('800')
    await page.getByLabel('How long it takes').selectOption('90')
    await expect(page.getByText('₹800')).toBeVisible()

    const days = page.getByRole('group', { name: 'Day' }).getByRole('button')
    await expect(days).toHaveCount(7)
    await days.nth(4).click()
    await expect(days.nth(4)).toHaveAttribute('aria-pressed', 'true')
    const times = page.getByRole('group', { name: 'Time' }).getByRole('button')
    await expect(times.first()).toBeVisible()
    const time = times.last()
    const label = (await time.textContent())!.trim()
    await time.click()
    await expect(time).toHaveAttribute('aria-pressed', 'true')
    await expect(
      page.getByText(/is blocked for Detlio customers too/)
    ).toBeVisible()

    await page.getByRole('button', { name: 'Give the job to' }).click()
    await sheet(page, 'Give the job to')
      .getByRole('button', { name: /Enquiry Staff Selvi/ })
      .click()
    await expect(page.getByText('They see it in their jobs')).toBeVisible()

    await page.getByRole('button', { name: 'Confirm booking' }).click()
    await expect(toast(page, /^Booked /)).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`/book/enquiries/${id}$`))
    await statusIs(page, 'Booked')
    const job = page.getByTestId('enquiry-job')
    await expect(job).toContainText('Booked')
    await expect(job).toContainText(label)
    await expect(job).toContainText(
      'The time is blocked for Detlio customers too.'
    )
    await expect(page.getByRole('button', { name: 'Book it' })).toBeDisabled()

    // A booked one with a job changes only through its job: no Open again or Mark lost.
    await page.getByRole('button', { name: 'More', exact: true }).click()
    const more = sheet(page, 'More')
    await expect(more.getByRole('button', { name: 'Open again' })).toHaveCount(
      0
    )
    await expect(more.getByRole('button', { name: 'Mark lost' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    const [row] = await sql<
      {
        day: string
        mins: number
        holds: boolean
        assignee: string | null
        total: string
      }[]
    >`
      select to_char(j.scheduled_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day, j.duration_mins as mins,
             j.holds_detlio_slot as holds, e.assigned_user_id as assignee, j.total_paise::text as total
        from garage_jobs j join garage_enquiries e on e.garage_job_id = j.id where e.id = ${id}
    `
    expect(row).toEqual({
      day: istDay(4),
      mins: 90,
      holds: true,
      assignee: ENQUIRIES.operator.id,
      total: '80000',
    })

    // The Booked tab lists it.
    await page.goto('/book/enquiries?tab=booked')
    await search(page, s)
    const card = page.getByTestId('enquiry-card').filter({ hasText: name })
    await expect(card).toBeVisible()
    await expect(card).toContainText('Booked')
  })

  test('Pay link: Online link, Make the link, the message, WhatsApp, Copy link and Done', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const s = stamp()
    const { id } = await seedEnquiry(context.request, s)
    await page.goto(`/book/enquiries/${id}`)
    await page.getByRole('link', { name: 'Pay link' }).click()
    await expect(page).toHaveURL(/\?pay=link$/)
    await expect(
      page
        .getByRole('group', { name: 'Payment' })
        .getByRole('button', { name: 'Online link' })
    ).toHaveAttribute('aria-pressed', 'true')
    // A link is for the price list only: no "+ Other", no one to give it to.
    await expect(page.getByRole('button', { name: /\+ Other/ })).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: 'Give the job to' })
    ).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: 'Make the link' })
    ).toBeDisabled()

    await page.getByRole('button', { name: /Enquiry Foam Wash/ }).click()
    await page
      .getByRole('group', { name: 'Day' })
      .getByRole('button')
      .nth(5)
      .click()
    await expect(page.getByText('Any time that day')).toBeVisible()
    await page.getByRole('button', { name: 'Make the link' }).click()

    const send = sheet(page, 'Send the link')
    const message = send.getByTestId('pay-link-message')
    await expect(message).toContainText('http')
    const url = (await message.textContent())!.match(/https?:\/\/\S+/)![0]
    await expect(
      send.getByRole('link', { name: 'Send on WhatsApp' })
    ).toHaveAttribute('href', /^https:\/\/wa\.me\/91\d{10}\?text=/)
    await send.getByRole('button', { name: 'Copy link' }).click()
    await expect(toast(page, 'Link copied')).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url)
    await send.getByRole('link', { name: 'Done' }).click()
    await expect(page).toHaveURL(new RegExp(`/book/enquiries/${id}$`))
    // A link books nothing yet: the enquiry stays open.
    await expect(page.getByRole('link', { name: 'Book it' })).toBeVisible()
  })

  test('a phone that paid for a Detlio booking here is sent to the link, not a garage booking', async ({
    page,
    context,
  }) => {
    const s = stamp()
    const { id } = await seedEnquiry(context.request, s, {
      phone: ENQUIRIES.paidBefore.phone,
    })
    await page.goto(`/book/enquiries/${id}/book`)
    await page.getByRole('button', { name: /Enquiry Foam Wash/ }).click()
    await page
      .getByRole('group', { name: 'Day' })
      .getByRole('button')
      .nth(5)
      .click()
    await page
      .getByRole('group', { name: 'Time' })
      .getByRole('button')
      .first()
      .click()
    await page.getByRole('button', { name: 'Confirm booking' }).click()
    await expect(
      page
        .getByRole('group', { name: 'Payment' })
        .getByRole('button', { name: 'Online link' })
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(
      page.getByRole('button', { name: 'Make the link' })
    ).toBeEnabled()
    const [row] = await sql<{ status: string; job: string | null }[]>`
      select status, garage_job_id as job from garage_enquiries where id = ${id}
    `
    expect(row).toEqual({ status: 'new', job: null })
  })

  test('the inbox: tabs, where-from chips, search, Show more, and the menu’s Stats', async ({
    page,
    context,
  }) => {
    const s = stamp()
    // 30 a page: 31 calls and one walk-in, all carrying the stamp.
    for (let n = 0; n < 31; n++)
      await seedEnquiry(context.request, `${s}c${n}`, {
        name: `Bulk Caller ${s} ${n}`,
      })
    const walkIn = await seedEnquiry(context.request, `${s}w`, {
      name: `Walk-in Ravi ${s}`,
      source: 'walk_in',
    })

    await page.goto('/book/enquiries')
    const tabs = page.getByRole('group', { name: 'Show enquiries' })
    await search(page, s)
    const cards = page.getByTestId('enquiry-card')
    await expect(cards).toHaveCount(30)
    await expect(page.getByRole('button', { name: 'Show more' })).toBeVisible()
    await page.getByRole('button', { name: 'Show more' }).click()
    await expect(cards).toHaveCount(32)
    await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(0)

    // A chip keeps only that kind; tapping it again (or All) lets them all back.
    const chips = page.getByRole('group', { name: 'Where they came from' })
    await chips.getByRole('button', { name: 'Walk-ins' }).click()
    await expect(
      chips.getByRole('button', { name: 'Walk-ins' })
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(cards).toHaveCount(1)
    await expect(cards.first()).toContainText(walkIn.name)
    await chips.getByRole('button', { name: 'All', exact: true }).click()
    await expect(
      chips.getByRole('button', { name: 'All', exact: true })
    ).toHaveAttribute('aria-pressed', 'true')
    // Back to the list already open, both pages of it.
    await expect(cards).toHaveCount(32)
    await chips.getByRole('button', { name: 'Calls' }).click()
    await expect(cards.filter({ hasText: walkIn.name })).toHaveCount(0)
    await chips.getByRole('button', { name: 'Calls' }).click()
    await expect(
      chips.getByRole('button', { name: 'All', exact: true })
    ).toHaveAttribute('aria-pressed', 'true')

    // A narrower search, then one that matches nothing.
    await search(page, `Walk-in Ravi ${s}`)
    await expect(cards).toHaveCount(1)
    // A phone, typed as people do, finds its one.
    await search(
      page,
      `+91 ${walkIn.phone.slice(0, 5)} ${walkIn.phone.slice(5)}`
    )
    await expect(cards).toHaveCount(1)
    await expect(cards.first()).toContainText(walkIn.name)
    await search(page, `nobody-${s}`)
    await expect(page.getByText('No enquiry matches that.')).toBeVisible()

    // Tabs: Follow up (none of these) and back; the URL says which.
    await tabs.getByRole('button', { name: /^Follow up/ }).click()
    await expect(page).toHaveURL(/\?tab=follow_up$/)
    await expect(
      tabs.getByRole('button', { name: /^Follow up/ })
    ).toHaveAttribute('aria-pressed', 'true')
    await tabs.getByRole('button', { name: /^All/ }).click()
    await expect(page).toHaveURL(/\?tab=all$/)
    await search(page, `Walk-in Ravi ${s}`)
    await expect(cards).toHaveCount(1)
    await tabs.getByRole('button', { name: /^Booked/ }).click()
    await expect(page).toHaveURL(/\?tab=booked$/)
    await tabs.getByRole('button', { name: /^New/ }).click()
    await expect(page).toHaveURL(/\/book\/enquiries$/)

    // A card opens its enquiry (the search stays as it was), and Back comes home to the inbox.
    await expect(page.getByLabel('Search enquiries')).toHaveValue(
      `Walk-in Ravi ${s}`
    )
    await expect(cards).toHaveCount(1)
    await cards.first().click()
    await expect(page).toHaveURL(new RegExp(`/book/enquiries/${walkIn.id}$`))
    await page.getByRole('link', { name: 'Back' }).click()
    await expect(page).toHaveURL(/\/book\/enquiries$/)

    // The menu: Stats.
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await expect(
      sheet(page, 'More').getByRole('link', { name: /Bring in a list/ })
    ).toBeVisible()
    await sheet(page, 'More').getByRole('link', { name: /Stats/ }).click()
    await expect(page).toHaveURL(/\/book\/enquiries\/stats$/)
    await expect(
      page.getByRole('heading', { name: 'Enquiries this month' })
    ).toBeVisible()
    await expect(page.getByText('Booked value')).toBeVisible()
    await expect(page.getByText('First reply')).toBeVisible()
    await expect(page.getByText('Walk-ins')).toBeVisible()
    // Another month.
    const month = page.getByLabel('Month')
    const options = await month.locator('option').allTextContents()
    expect(options.length).toBeGreaterThan(1)
    await month.selectOption({ index: 1 })
    await expect(
      page.getByRole('heading', { name: `Enquiries in ${options[1]}` })
    ).toBeVisible()
    await page.getByRole('link', { name: 'Back' }).click()
    await expect(page).toHaveURL(/\/book\/enquiries$/)
  })

  test('Bring in a list: a CSV, its columns matched, one left out, added, then seen in the inbox', async ({
    page,
  }) => {
    const s = stamp()
    const csv = [
      'Customer Name,Mobile,Vehicle,Remarks',
      `List Kumar ${s},${freshPhone()},Baleno,Called twice`,
      `List Meena ${s},${freshPhone()},Nexon,Wants ceramic`,
      `List Arun ${s},,City,No number`,
    ].join('\n')

    await page.goto('/book/enquiries')
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await sheet(page, 'More')
      .getByRole('link', { name: /Bring in a list/ })
      .click()
    await expect(page).toHaveURL(/\/book\/enquiries\/import$/)
    await expect(
      page.getByRole('heading', { name: 'Bring in a list' })
    ).toBeVisible()

    await page.getByLabel('Choose a spreadsheet').setInputFiles({
      name: `enquiries-${s}.csv`,
      mimeType: 'text/csv',
      buffer: Buffer.from(csv),
    })
    await expect(page.getByText('Detlio matched your columns')).toBeVisible()
    await expect(page.getByText(`enquiries-${s}.csv`)).toBeVisible()
    const summary = page.getByTestId('import-summary')
    await expect(summary).toContainText('3 ready to add')
    await expect(summary).toContainText('1 has no phone, added without one')

    // Leave the Remarks column out.
    const remarks = page.getByLabel('What “Remarks” holds')
    await remarks.selectOption({ label: 'Leave out' })
    await expect(remarks.locator('option:checked')).toHaveText('Leave out')

    await page.getByRole('button', { name: 'Add 3' }).click()
    const done = page.getByTestId('import-done')
    await expect(done).toContainText('3 enquiries added')
    await done.getByRole('link', { name: 'See them in Enquiries' }).click()
    await expect(page).toHaveURL(/\?tab=all$/)
    await search(page, s)
    const cards = page.getByTestId('enquiry-card')
    await expect(cards).toHaveCount(3)
    await expect(cards.filter({ hasText: `List Meena ${s}` })).toContainText(
      'Nexon'
    )
    await expect(
      page
        .getByRole('group', { name: 'Where they came from' })
        .getByRole('button', { name: 'From a list' })
    ).toBeVisible()

    const rows = await sql<{ source: string; note: string | null }[]>`
      select source, note from garage_enquiries where contact_name like ${`List % ${s}`}
    `
    expect(rows).toHaveLength(3)
    expect(
      rows.every((row) => row.source === 'import' && row.note === null)
    ).toBe(true)
  })
})

test.describe('enquiries in the garage portal (staff)', () => {
  test.use({ storageState: asRole('vendor-enquiries-operator') })
  test.beforeEach(async ({ context }) => {
    await setActiveVendor(context, ENQUIRIES.garage.id)
  })

  test('staff work the inbox but can’t bring in a list or see the booked value', async ({
    page,
  }) => {
    await page.goto('/book/enquiries')
    await page.getByRole('button', { name: 'More', exact: true }).click()
    const more = sheet(page, 'More')
    await expect(more.getByRole('link', { name: /Stats/ })).toBeVisible()
    await expect(
      more.getByRole('link', { name: /Bring in a list/ })
    ).toHaveCount(0)
    await more.getByRole('link', { name: /Stats/ }).click()
    await expect(page.getByText('Still open')).toBeVisible()
    await expect(page.getByText('Booked value')).toHaveCount(0)

    await page.goto('/book/enquiries/import')
    await expect(
      page.getByText('Only the garage’s owner can bring in a list.')
    ).toBeVisible()
    await expect(page.getByLabel('Choose a spreadsheet')).toHaveCount(0)
  })
})
