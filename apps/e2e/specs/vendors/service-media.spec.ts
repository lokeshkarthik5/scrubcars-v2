/**
 * Service photos and video, from the garage's own app.
 *
 * Every upload needs the privacy tick ("no number plates or faces can be
 * read, or the owner agreed"), and a video is at most 60 seconds. Photos go
 * to MinIO standing in for R2, as in photos.spec.ts. A video is an H.264 MP4
 * and a JPEG poster, uploaded the same way and ready as soon as it is saved.
 *
 * Each test owns one service on VENDORS.media, which nobody else reads.
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect, asRole } from '../../support/fixtures'
import { loginViaApi, setActiveVendor } from '../../support/auth'
import { sql } from '../../support/db'
import { SERVICES, STAFF, VENDORS } from '../../support/seed-ids'

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures')
const PIXEL = path.join(FIXTURES, 'pixel.png')
const CLIP_45 = path.join(FIXTURES, 'clip-45s.mp4')
const CLIP_72 = path.join(FIXTURES, 'clip-72s.webm')
const GARAGE_PAGE = `http://localhost:3000/garage/${VENDORS.media.id}`

test.use({ storageState: asRole('vendor-media') })

test.beforeEach(async ({ context }) => {
  await setActiveVendor(context, VENDORS.media.id)
})

const block = (page: import('@playwright/test').Page, serviceName: string) =>
  page.getByRole('group', { name: `Photos and video of ${serviceName}` })

/** The register call, not the presign. Ready stays on screen across a replace, so this is the signal the new file landed. */
const videoRegistered = (page: import('@playwright/test').Page) =>
  page.waitForResponse((res) => {
    const path = new URL(res.url()).pathname
    return res.request().method() === 'POST' && path.endsWith('/videos') && res.ok()
  })

test.describe('service photos and video', () => {
  test('a photo needs the privacy tick, then customers see it as the garage’s @p0', async ({
    page,
    context,
  }) => {
    const name = SERVICES.mediaPhoto.name
    await page.goto('/services')
    // The photo-and-video block lives in the service's edit view: tap its card.
    await page.getByRole('button', { name: `Edit ${name}` }).click()
    const media = block(page, name)

    // Nothing can be added before the tick.
    const addPhoto = media.getByRole('button', { name: `Add a photo of ${name}` }).first()
    await expect(addPhoto).toBeDisabled()
    // The tick is a styled box over a visually hidden input: tap its label, as a person does.
    await media.getByText('Before adding:', { exact: true }).click()
    await expect(media.getByRole('checkbox', { name: /Before adding/ })).toBeChecked()
    await expect(addPhoto).toBeEnabled()

    await media.getByLabel(`Photo file for ${name}`).setInputFiles(PIXEL)
    await expect(media.getByRole('button', { name: `Remove photo 1 of ${name}` })).toBeVisible()

    // Stored with the tick and who added it; neither ever reaches a customer.
    const [row] = await sql<
      { source: string; uploaded_by: string; consent_confirmed_at: Date | null; kind: string }[]
    >`
      select source, uploaded_by, consent_confirmed_at, kind from service_images
       where service_id = ${SERVICES.mediaPhoto.id}
    `
    expect(row).toMatchObject({ kind: 'image', source: 'upload', uploaded_by: 'garage' })
    expect(row.consent_confirmed_at).not.toBeNull()

    const customer = await context.newPage()
    await customer.goto(GARAGE_PAGE)
    await customer.getByRole('button', { name: `View details for ${name}` }).click()
    const sheet = customer.getByRole('dialog', { name: `${name} details` })
    await expect(sheet.getByText(VENDORS.media.name)).toBeVisible()
    await expect(sheet.getByText('From', { exact: true })).toBeVisible()
    await expect(sheet.getByText('Sample image')).toHaveCount(0)

    // The public payload carries no uploader or tick.
    const res = await customer.request.get(
      `http://localhost:8080/api/v1/vendors/${VENDORS.media.id}/services`
    )
    const body = await res.json()
    const service = body.data.find((s: { id: string }) => s.id === SERVICES.mediaPhoto.id)
    expect(Object.keys(service.media[0]).sort()).toEqual(
      ['durationSecs', 'id', 'kind', 'posterUrl', 'source', 'url'].sort()
    )
  })

  test('a video uploads and reaches customers at once @p0', async ({ page, context }) => {
    const name = SERVICES.mediaVideo.name
    await page.goto('/services')
    await page.getByRole('button', { name: `Edit ${name}` }).click()
    const media = block(page, name)

    await media.getByText('Before adding:', { exact: true }).click()
    await expect(media.getByRole('checkbox', { name: /Before adding/ })).toBeChecked()
    const saved = videoRegistered(page)
    await media.getByLabel(`Video file for ${name}`).setInputFiles(CLIP_45)
    await saved
    await expect(media.getByText('Ready', { exact: true })).toBeVisible()
    await expect(media.getByRole('button', { name: 'Replace' })).toBeVisible()

    const again = await context.newPage()
    await again.goto(GARAGE_PAGE)
    await expect(again.getByText('0:45').first()).toBeVisible()
    await again.getByRole('button', { name: `View details for ${name}` }).click()
    const sheet = again.getByRole('dialog', { name: `${name} details` })
    const clip = sheet.locator('video')
    await expect(clip).toBeVisible()
    await expect
      .poll(async () => clip.evaluate((el: HTMLVideoElement) => !el.paused && !el.ended))
      .toBe(true)
    await expect(sheet.getByText('0:45')).toBeVisible()
    await again.close()

    // Replacing swaps in the new file and leaves one ready video.
    const replaced = videoRegistered(page)
    await media.getByLabel(`Video file for ${name}`).setInputFiles(CLIP_45)
    await replaced
    await expect(media.getByText('Ready', { exact: true })).toBeVisible()

    // A clip that is too long never replaces the one customers already see.
    await media.getByLabel(`Video file for ${name}`).setInputFiles(CLIP_72)
    await expect(
      media.getByText('Longer than 60 seconds — trim it on the phone and upload again')
    ).toBeVisible()

    const videos = await sql<{ video_status: string; storage_key: string; poster_url: string | null }[]>`
      select video_status, storage_key, poster_url from service_images
       where service_id = ${SERVICES.mediaVideo.id} and kind = 'video'
    `
    expect(videos).toHaveLength(1)
    expect(videos[0]?.video_status).toBe('ready')
    expect(videos[0]?.storage_key.endsWith('.mp4')).toBe(true)
    expect(videos[0]?.poster_url).toBeTruthy()
  })

  test('a clip over 60 seconds is refused before any upload @p0', async ({
    page,
  }) => {
    const name = SERVICES.mediaRefused.name
    await page.goto('/services')
    // The photo-and-video block lives in the service's edit view: tap its card.
    await page.getByRole('button', { name: `Edit ${name}` }).click()
    const media = block(page, name)

    // The tick is a styled box over a visually hidden input: tap its label, as a person does.
    await media.getByText('Before adding:', { exact: true }).click()
    await expect(media.getByRole('checkbox', { name: /Before adding/ })).toBeChecked()
    await media.getByLabel(`Video file for ${name}`).setInputFiles(CLIP_72)

    await expect(
      media.getByText('Longer than 60 seconds — trim it on the phone and upload again')
    ).toBeVisible()
    await expect(media.getByText('1:12')).toBeVisible()

    const rows = await sql`select 1 from service_images where service_id = ${SERVICES.mediaRefused.id}`
    expect(rows).toHaveLength(0)
  })

  test('without the privacy tick the API refuses every upload @p0', async () => {
    const owner = await loginViaApi(STAFF.mediaOwner.phone, 'vendor')
    const headers = { 'x-vendor-id': VENDORS.media.id }
    try {
      const links = await owner.post(
        `/api/v1/vendors/me/services/${SERVICES.mediaRefused.id}/videos/upload-url`,
        {
          headers,
          data: { videoSizeBytes: 1000, posterSizeBytes: 1000 },
        }
      )
      expect(links.status()).toBe(400)
      expect(await links.json()).toMatchObject({ success: false, code: 'MEDIA_CONSENT_REQUIRED' })

      const video = await owner.post(
        `/api/v1/vendors/me/services/${SERVICES.mediaRefused.id}/videos`,
        {
          headers,
          data: {
            url: `${process.env.R2_PUBLIC_BASE_URL}/vendors/${VENDORS.media.id}/services/${SERVICES.mediaRefused.id}/00000000-0000-4000-8000-000000000001.mp4`,
            posterUrl: `${process.env.R2_PUBLIC_BASE_URL}/vendors/${VENDORS.media.id}/services/${SERVICES.mediaRefused.id}/00000000-0000-4000-8000-000000000001.jpg`,
            durationSecs: 20,
          },
        }
      )
      expect(video.status()).toBe(400)
      expect(await video.json()).toMatchObject({ success: false, code: 'MEDIA_CONSENT_REQUIRED' })

      const photo = await owner.post(
        `/api/v1/vendors/me/services/${SERVICES.mediaRefused.id}/images`,
        {
          headers,
          data: {
            url: `${process.env.R2_PUBLIC_BASE_URL}/vendors/${VENDORS.media.id}/services/${SERVICES.mediaRefused.id}/00000000-0000-4000-8000-000000000000.jpg`,
            consent: false,
          },
        }
      )
      expect(photo.status()).toBe(400)
      expect(await photo.json()).toMatchObject({ success: false, code: 'MEDIA_CONSENT_REQUIRED' })
    } finally {
      await owner.dispose()
    }
  })
})
