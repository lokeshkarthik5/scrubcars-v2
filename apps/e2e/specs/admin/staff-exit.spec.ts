/**
 * Staff leave / delete-account requests (0084), the team's side: the
 * Garages list names a garage with open staff requests; its page lists them
 * with Approve and Decline. Approving a leave takes that person off the
 * garage; approving a delete deletes that person's login; declining leaves
 * a note the person sees. Each is audited. PREIOS.quitting's exit people,
 * whom nobody else reads.
 */
import type { Page } from '@playwright/test'
import { test, expect, asRole } from '../../support/fixtures'
import { API } from '../../support/auth'
import { sql } from '../../support/db'
import { PREIOS } from '../../support/seed-ids'

test.use({ storageState: asRole('admin') })

const Q = PREIOS.quitting
const R = PREIOS.exitRequests

/** The request's card, found by its heading. */
function card(page: Page, heading: string) {
  return page.getByText(heading, { exact: true }).locator('xpath=..')
}

test('open staff requests are listed; Approve and Decline act on that person @p0', async ({ page }) => {
  const open = await page.request.get(`${API}/api/v1/admin/exit-requests`)
  expect(open.status()).toBe(200)
  expect((await open.json()).data).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: R.leave.id, kind: 'leave', vendorId: Q.id, personName: PREIOS.exitLeaver.name }),
      expect.objectContaining({ id: R.delete.id, kind: 'delete', vendorId: Q.id, personName: PREIOS.exitDeleter.name }),
      expect.objectContaining({ id: R.declined.id, kind: 'leave', reason: R.declined.reason }),
    ])
  )

  await page.goto('/vendors')
  const notice = page.getByRole('region', { name: 'Staff asking to leave or delete their login' })
  await expect(notice).toBeVisible()
  await notice.getByRole('link', { name: Q.name }).click()
  await expect(page).toHaveURL(new RegExp(`/vendors/${Q.id}/edit`))

  // A leave: approved, the person is off this garage.
  const leave = card(page, `${PREIOS.exitLeaver.name} asks to leave this garage`)
  await expect(leave.getByText(`“${R.leave.reason}”`)).toBeVisible()
  await leave.getByRole('button', { name: 'Approve' }).click()
  await leave.getByRole('button', { name: 'Yes, take them off' }).click()
  await expect(page.getByRole('status').filter({ hasText: `${PREIOS.exitLeaver.name} is off this garage's team.` })).toBeVisible()

  // A leave: declined with a note.
  const declined = card(page, `${PREIOS.exitDeclined.name} asks to leave this garage`)
  await declined.getByRole('button', { name: 'Decline' }).click()
  await declined.getByLabel(`Note to ${PREIOS.exitDeclined.name} (they see it word for word)`).fill('Please stay until the 20th.')
  await declined.getByRole('button', { name: 'Decline' }).click()
  await expect(page.getByRole('status').filter({ hasText: `Declined. ${PREIOS.exitDeclined.name} sees your note` })).toBeVisible()

  // A delete: approved, that person's login is deleted (not the admin's).
  const del = card(page, `${PREIOS.exitDeleter.name} asks to delete their login`)
  await del.getByRole('button', { name: 'Approve' }).click()
  await del.getByRole('button', { name: 'Yes, delete the login' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'login is deleted' })).toBeVisible()

  const rows = await sql<{ id: string; status: string; team_note: string | null; decided_by: string | null }[]>`
    select id, status, team_note, decided_by from account_exit_requests
     where id in (${R.leave.id}, ${R.delete.id}, ${R.declined.id}) order by id
  `
  expect(rows).toEqual([
    { id: R.leave.id, status: 'approved', team_note: null, decided_by: 'E2E Admin' },
    { id: R.delete.id, status: 'approved', team_note: null, decided_by: 'E2E Admin' },
    { id: R.declined.id, status: 'declined', team_note: 'Please stay until the 20th.', decided_by: 'E2E Admin' },
  ])

  const [people] = await sql<{ leaver_seats: string; declined_seats: string; deleter_name: string; deleter_deleted: boolean }[]>`
    select
      (select count(*) from user_member_mapping where user_id = ${PREIOS.exitLeaver.id})::text as leaver_seats,
      (select count(*) from user_member_mapping where user_id = ${PREIOS.exitDeclined.id})::text as declined_seats,
      (select name from users where id = ${PREIOS.exitDeleter.id}) as deleter_name,
      (select deleted_at is not null from users where id = ${PREIOS.exitDeleter.id}) as deleter_deleted
  `
  expect(people).toEqual({ leaver_seats: '0', declined_seats: '1', deleter_name: 'Deleted account', deleter_deleted: true })

  const audits = await sql<{ action: string; request: string }[]>`
    select action, summary->>'requestId' as request from admin_audit_log
     where action in ('staff_exit_approved', 'staff_exit_declined') and summary->>'vendorId' = ${Q.id}
     order by created_at
  `
  expect(audits).toEqual([
    { action: 'staff_exit_approved', request: R.leave.id },
    { action: 'staff_exit_declined', request: R.declined.id },
    { action: 'staff_exit_approved', request: R.delete.id },
  ])

  // None left open at this garage: off the Garages list (other specs may leave theirs).
  await page.goto('/vendors')
  await expect(
    page.getByRole('region', { name: 'Staff asking to leave or delete their login' }).getByRole('link', { name: Q.name })
  ).toHaveCount(0)
})
