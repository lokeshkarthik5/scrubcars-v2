/**
 * Partner 1.0.1 on the garage portal, button by button:
 *
 *   - P-09: a service priced on inspection takes an approx price range,
 *     "From" and "Up to" (0090). "Up to" below "From" is refused in place;
 *     the saved range is what the customer's garage page shows, "Approx
 *     ₹1,500–₹4,000 · price after inspection". Nothing is charged for it.
 *   - P-13: the description box says how to write the points and shows
 *     "Customers will see" as the garage types.
 *   - P-03: a new walk-in always has the optional "Customer's name" box,
 *     hidden only once an existing customer is chosen (a close match is
 *     offered above it, never in its place).
 *
 * INSPECTION_NO_FEE's garage and owner (7400–7449), which
 * inspection-no-fee-journey.spec.ts also uses: every name here carries this
 * try's stamp, and that journey only looks its own services up by name.
 * GARAGE_BOOK=on for the E2E API (.env.e2e), so /book/new can save.
 */
import { test, expect } from '../../support/fixtures'
import { API } from '../../support/auth'
import { sql } from '../../support/db'
import { openActors } from '../../support/journey'
import { INSPECTION_NO_FEE } from '../../support/seed-ids'

const I = INSPECTION_NO_FEE
const AT = { 'x-vendor-id': I.garage.id }

/** A stamp for this try: letters and digits. */
const stamp = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`
/** A made-up mobile (7 and nine digits) no other row has. */
const freshPhone = () => `7${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`

test.describe('Partner 1.0.1: the service form and a walk-in @p0', () => {
  test('a service on inspection takes a price range, and its description is previewed', async ({ browser }) => {
    const name = `Dent and paint ${stamp()}`
    const { customer, vendor, close } = await openActors(browser, 'customer-inspection', I.garage.id, 'vendor-inspection')
    await vendor.goto('/services')
    await vendor.getByRole('button', { name: 'Add a service' }).click()
    await vendor.getByLabel('Service name').fill(name)

    // P-13: the hint and the live preview.
    const description = vendor.getByLabel('Description (optional)')
    await expect(description).toHaveAttribute('rows', '5')
    await expect(vendor.getByText("What's included · one point per line, start with -")).toBeVisible()
    await expect(vendor.getByRole('region', { name: 'Customers will see' })).toHaveCount(0)
    await description.fill('Panel work, done in a day.\n- Dent pulled out\n- Paint matched\nTakes about a day.')
    const preview = vendor.getByRole('region', { name: 'Customers will see' })
    await expect(preview).toBeVisible()
    await expect(preview.getByRole('listitem')).toHaveText(['Dent pulled out', 'Paint matched'])
    await expect(preview.getByText('Panel work, done in a day.')).toBeVisible()
    await expect(preview.getByText('Takes about a day.')).toBeVisible()

    // P-09: From and Up to, under one group.
    await vendor.getByRole('button', { name: 'On inspection', exact: true }).click()
    const range = vendor.getByRole('group', { name: 'Approx price (optional)' })
    const from = range.getByLabel('From')
    const upTo = range.getByLabel('Up to')
    const add = vendor.getByRole('button', { name: 'Add service' })

    await upTo.fill('4000')
    await expect(vendor.getByRole('alert').filter({ hasText: 'Add the “From” price first.' })).toBeVisible()
    await expect(add).toBeDisabled()
    await from.fill('1500')
    await upTo.fill('1000')
    await expect(vendor.getByRole('alert').filter({ hasText: '“Up to” can’t be less than “From”.' })).toBeVisible()
    await expect(upTo).toHaveAttribute('aria-invalid', 'true')
    await expect(add).toBeDisabled()
    await upTo.fill('4000')
    await expect(add).toBeEnabled()
    await add.click()

    await expect
      .poll(async () => {
        const rows = await sql<
          { pricing_type: string; price: string; approx_price: string | null; approx_price_max: string | null; description: string | null }[]
        >`
          select pricing_type, price, approx_price, approx_price_max, description from services
           where vendor_id = ${I.garage.id} and name = ${name}
        `
        return rows[0]
      })
      .toEqual({
        pricing_type: 'on_inspection',
        // Nothing to pay at booking: the range is a guide, never charged.
        price: '0.00',
        approx_price: '1500.00',
        approx_price_max: '4000.00',
        description: 'Panel work, done in a day.\n- Dent pulled out\n- Paint matched\nTakes about a day.',
      })
    await expect(vendor.getByText('Approx ₹1,500–₹4,000 · price after inspection').first()).toBeVisible()

    // The public API and the customer's garage page carry the range.
    const services = await (await vendor.request.get(`${API}/api/v1/vendors/${I.garage.id}/services`)).json()
    const saved = services.data.find((s: { name: string }) => s.name === name)
    expect(saved).toMatchObject({ price: '0.00', approxPrice: '1500.00', approxPriceMax: '4000.00' })

    await customer.goto(`/garage/${I.garage.id}`)
    await expect(customer.getByRole('button', { name: `View details for ${name}` })).toBeVisible()
    await expect(
      customer.getByText('Approx ₹1,500–₹4,000 · price after inspection', { exact: true }).filter({ visible: true }).first()
    ).toBeVisible()

    // Editing it opens with the range; emptying Up to clears it.
    await vendor.goto('/services')
    await vendor.getByRole('button', { name: `Edit ${name}` }).click()
    await expect(range.getByLabel('From')).toHaveValue('1500')
    await expect(range.getByLabel('Up to')).toHaveValue('4000')
    await range.getByLabel('Up to').fill('')
    await vendor.getByRole('button', { name: 'Update service' }).click()
    await expect
      .poll(async () => {
        const rows = await sql<{ approx_price: string | null; approx_price_max: string | null }[]>`
          select approx_price, approx_price_max from services where vendor_id = ${I.garage.id} and name = ${name}
        `
        return rows[0]
      })
      .toEqual({ approx_price: '1500.00', approx_price_max: null })
    await close()
  })

  test('a new walk-in always has the name box, until an existing customer is chosen', async ({ browser }) => {
    // The portal's Garage Book pages are built off in E2E (NEXT_PUBLIC_GARAGE_BOOK unset, see .env.e2e),
    // so /book/new sends you Home; this runs only in a build with them on.
    test.skip(process.env.NEXT_PUBLIC_GARAGE_BOOK !== 'on', 'Garage Book pages are off in this build')
    const s = stamp()
    const phone = freshPhone()
    const known = `Regular Ravi ${s}`
    const { vendor, close } = await openActors(browser, 'customer-inspection', I.garage.id, 'vendor-inspection')
    // One of the garage's own customers, to match.
    const made = await vendor.request.post(`${API}/api/v1/vendors/me/book/customers`, {
      headers: AT,
      data: { name: known, phone },
    })
    expect(made.ok(), await made.text()).toBe(true)

    await vendor.goto('/book/new')
    await expect(vendor.getByRole('heading', { name: 'New walk-in job' })).toBeVisible()
    const nameBox = vendor.getByLabel("Customer's name", { exact: true })
    // Before anything is typed, and while a plate with no match is typed.
    await expect(nameBox).toBeVisible()
    await expect(nameBox).toHaveAttribute('placeholder', "Customer's name (optional)")
    await vendor.getByLabel('Number plate or phone').fill('TN 01 ZZ 0000')
    await expect(nameBox).toBeVisible()

    // A matching number offers the customer above the box, which stays.
    await vendor.getByLabel('Number plate or phone').fill(phone)
    const offer = vendor.getByRole('button', { name: new RegExp(`^${known}.*tap to use`) })
    await expect(offer).toBeVisible()
    await expect(offer).toHaveAttribute('aria-pressed', 'false')
    await expect(nameBox).toBeVisible()

    // Chosen: the box goes; un-choosing brings it back.
    await offer.click()
    const chosen = vendor.getByRole('button', { name: new RegExp(`^${known}`) })
    await expect(chosen).toHaveAttribute('aria-pressed', 'true')
    await expect(nameBox).toHaveCount(0)
    await chosen.click()
    await expect(nameBox).toBeVisible()

    // A walk-in for someone new, with the name typed, saves that name.
    const newPlate = 'TN 22 QQ 7777'
    const newName = `First timer ${s}`
    await vendor.getByLabel('Number plate or phone').fill(newPlate)
    await nameBox.fill(newName)
    await vendor.getByRole('button', { name: '+ Other' }).click()
    await vendor.getByLabel('The job').fill('Headlight polish')
    await vendor.getByLabel('Price in rupees').fill('300')
    await vendor.getByRole('button', { name: 'Save job' }).click()
    await vendor.waitForURL(/\/home\?added=/)
    await expect
      .poll(async () => {
        const rows = await sql<{ n: number }[]>`
          select count(*)::int as n from garage_customers where vendor_id = ${I.garage.id} and name = ${newName}
        `
        return rows[0]?.n
      })
      .toBe(1)
    await close()
  })
})
