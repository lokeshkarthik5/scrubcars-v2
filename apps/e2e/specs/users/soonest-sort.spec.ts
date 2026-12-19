/**
 * "Soonest available" (Dec 2026): the garage list sorted by each garage's
 * first bookable time in the mode on screen (GET /vendors?sort=soonest).
 * At the API: every card carries the time it was ranked by, the times only
 * ever get later down the list, garages with none come last, and every
 * other sort carries none. On the website: the sort sheet offers it, the
 * list asks for it, the choice is kept in the URL, and Back from a garage
 * keeps it.
 *
 * As a guest, read-only: nothing here books.
 */
import { request } from '@playwright/test'
import { test, expect } from '../../support/fixtures'
import { API } from '../../support/auth'
import { VENDORS } from '../../support/seed-ids'

const LIST = `${API}/api/v1/vendors`

type Card = { id: string; nextFree?: { day: string; times: string[]; serviceId: string | null } | null }

test.describe('soonest available sort @p0', () => {
  test('the API ranks by the first free time, and carries it with each card', async () => {
    const guest = await request.newContext()
    const response = await guest.get(LIST, { params: { sort: 'soonest', bookingType: 'dropin', limit: '50' } })
    expect(response.status()).toBe(200)
    const items = (await response.json()).data.items as Card[]
    expect(items.length).toBeGreaterThan(0)

    // Every card says its time (or null for none in two weeks).
    for (const card of items) expect(card.nextFree === null || Array.isArray(card.nextFree?.times)).toBe(true)

    // Open 06:00–22:00 every day: the main garage always has a time.
    const main = items.find((card) => card.id === VENDORS.main.id)
    expect(main?.nextFree?.times.length).toBeGreaterThan(0)
    expect(Date.parse(main!.nextFree!.times[0]!)).toBeGreaterThan(Date.now())

    // Never earlier further down; none at all only at the end.
    const firsts = items.map((card) => (card.nextFree ? Date.parse(card.nextFree.times[0]!) : Number.POSITIVE_INFINITY))
    expect([...firsts].sort((a, b) => a - b)).toEqual(firsts)

    // A paused garage is never listed, on this sort as on any.
    expect(items.some((card) => card.id === VENDORS.paused.id)).toBe(false)

    // Every other sort computes nothing and carries nothing.
    const plain = await guest.get(LIST, { params: { sort: 'relevance', bookingType: 'dropin' } })
    const plainItems = (await plain.json()).data.items as Card[]
    expect(plainItems.every((card) => card.nextFree === undefined)).toBe(true)
    await guest.dispose()
  })

  test('the list sorts by it, keeps it in the URL, and Back keeps it', async ({ page }) => {
    await page.goto('/garages')
    await page.getByRole('button', { name: /^(Relevance|Nearest First)$/ }).click()
    const sheet = page.getByRole('dialog', { name: 'Sort by' })
    await expect(sheet).toBeVisible()

    const asked = page.waitForRequest((r) => r.url().includes('/api/v1/vendors?') && r.url().includes('sort=soonest'))
    await sheet.getByRole('button', { name: 'Soonest available' }).click()
    await asked
    await expect(sheet).toBeHidden()
    await expect(page).toHaveURL(/[?&]sort=soonest/)
    await expect(page.getByRole('button', { name: 'Soonest available', exact: true })).toBeVisible()

    // The top card shows the time it was ranked by. The top card, not a named garage: late in
    // the evening twenty-odd test garages tie on the same first time and a given one can fall
    // to the next page.
    const card = page.locator('[data-garage-card]').filter({ hasText: 'Next free' }).first()
    await expect(card).toBeVisible()
    const heading = card.getByRole('heading', { level: 3 }).first()

    // Into the garage and back: still sorted by it.
    await heading.click()
    await expect(page).toHaveURL(/\/garage\//)
    await page.goBack()
    await expect(page).toHaveURL(/[?&]sort=soonest/)
    await expect(page.getByRole('button', { name: 'Soonest available', exact: true })).toBeVisible()
  })
})
