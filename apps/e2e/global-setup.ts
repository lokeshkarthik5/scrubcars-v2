/**
 * Runs once before the suite.
 *
 * Resets the database and mints a storageState per role. The reset is skipped
 * when E2E_SKIP_RESET=1, which is what makes a tight edit-run loop bearable
 * locally — but it is never skipped in CI, where a run must not inherit
 * anything from the one before it.
 */
import { config as loadEnv } from 'dotenv'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { AUTH_DIR, saveAdminState, saveState } from './support/auth'
import { closeDb } from './support/db'
import {
  ADD_ONS,
  ADMIN,
  CALENDAR,
  CUSTOMERS,
  INSPECTION_NO_FEE,
  CONDITION_CHECK,
  REPAIR_QUOTES,
  SHINE,
  BRING,
  PICKUP_FEE,
  PHOTO_ORDER,
  OWNER_DELETE,
  ENQUIRIES,
  CHANNELS_UI,
  PRE_IOS,
  STAFF,
} from './support/seed-ids'

const dir = path.dirname(fileURLToPath(import.meta.url))
loadEnv({ path: path.join(dir, '.env.e2e') })

async function globalSetup() {
  const skipReset = process.env.E2E_SKIP_RESET === '1' && !process.env.CI

  if (skipReset) {
    console.log('[e2e] E2E_SKIP_RESET=1 — reusing the existing database')
  } else {
    console.log('[e2e] resetting database…')
    execFileSync(
      path.join(dir, 'node_modules/.bin/tsx'),
      [path.join(dir, 'scripts/reset-db.ts')],
      { stdio: 'inherit', env: process.env }
    )
  }

  // Stale cookies would survive a reseed and point at users that no longer
  // exist, so the states are always reminted.
  fs.rmSync(AUTH_DIR, { recursive: true, force: true })
  fs.mkdirSync(AUTH_DIR, { recursive: true })

  console.log('[e2e] minting sessions…')

  // Sequential on purpose: the auth routes are rate limited per IP, and every
  // one of these is the same IP.
  for (const [role, customer] of Object.entries(CUSTOMERS)) {
    await saveState(`customer-${role}`, customer.phone, 'customer')
  }

  await saveState('vendor-owner', STAFF.owner.phone, 'vendor')
  await saveState('vendor-schedule', STAFF.scheduleOwner.phone, 'vendor')
  await saveState('vendor-inspect', STAFF.inspectOwner.phone, 'vendor')
  await saveState('vendor-refunds', STAFF.refundsOwner.phone, 'vendor')
  await saveState('vendor-media', STAFF.mediaOwner.phone, 'vendor')
  await saveState('vendor-payouts', STAFF.payoutsOwner.phone, 'vendor')
  await saveState('vendor-proposals', STAFF.proposalsOwner.phone, 'vendor')
  await saveState('vendor-photos', STAFF.photosOwner.phone, 'vendor')
  await saveState('vendor-contact', STAFF.contactOwner.phone, 'vendor')
  // Customer reach, part 2: the request garages' owner (VENDORS.reqFirst, reqSecond).
  await saveState('vendor-requests', STAFF.requestOwner.phone, 'vendor')
  await saveState('vendor-today', STAFF.todayOwner.phone, 'vendor')
  await saveState('vendor-operator', STAFF.operator.phone, 'vendor')
  await saveState('super-admin', STAFF.superAdmin.phone, 'vendor')
  // Pre-iOS, part A (0065): its people are seeded apart from CUSTOMERS and STAFF.
  await saveState(
    'customer-preios-reporter',
    PRE_IOS.reporter.phone,
    'customer'
  )
  await saveState('vendor-preios', PRE_IOS.owner.phone, 'vendor')
  await saveState('customer-add-ons', ADD_ONS.customer.phone, 'customer')
  await saveState('vendor-add-ons', ADD_ONS.owner.phone, 'vendor')
  // The garage's Bookings calendar (CALENDAR, 6200–6249).
  await saveState('vendor-calendar', CALENDAR.owner.phone, 'vendor')
  // On inspection with no fee (INSPECTION_NO_FEE, 7400–7449).
  await saveState('customer-inspection', INSPECTION_NO_FEE.customer.phone, 'customer')
  await saveState('vendor-inspection', INSPECTION_NO_FEE.owner.phone, 'vendor')
  // Car condition check at handover (CONDITION_CHECK, 7500–7549).
  await saveState('customer-condition', CONDITION_CHECK.customer.phone, 'customer')
  await saveState('vendor-condition', CONDITION_CHECK.owner.phone, 'vendor')
  // Repair & bodywork quotes (REPAIR_QUOTES, 7550–7599).
  await saveState('customer-repair', REPAIR_QUOTES.customer.phone, 'customer')
  await saveState('vendor-repair', REPAIR_QUOTES.owner.phone, 'vendor')
  await saveState('vendor-repair-second', REPAIR_QUOTES.secondOwner.phone, 'vendor')
  // Shine Score (SHINE, 7600–7699).
  await saveState('customer-shine', SHINE.customer.phone, 'customer')
  // Bring your garage (BRING, 8400–8449).
  await saveState('customer-bring', BRING.customer.phone, 'customer')
  // The pickup fee (PICKUP_FEE, 7750–7799): the customer side.
  await saveState('customer-pickup-fee', PICKUP_FEE.customer.phone, 'customer')
  // Garage photo order (PHOTO_ORDER, 8000–8049): the garage's owner seat.
  await saveState('vendor-photo-order', PHOTO_ORDER.owner.phone, 'vendor')
  // Enquiries (ENQUIRIES, 8500–8549): the garage's owner and operator seats.
  await saveState('vendor-enquiries', ENQUIRIES.owner.phone, 'vendor')
  await saveState('vendor-enquiries-operator', ENQUIRIES.operator.phone, 'vendor')
  // Enquiries part B's screens (CHANNELS_UI, 8800–8899): the inbox garage's seats, the pilot garage's owner.
  await saveState('vendor-channels-ui', CHANNELS_UI.inbox.owner.phone, 'vendor')
  await saveState('vendor-channels-ui-operator', CHANNELS_UI.inbox.operator.phone, 'vendor')
  await saveState('vendor-channels-pilot', CHANNELS_UI.pilot.owner.phone, 'vendor')
  await saveAdminState('admin')
  await saveAdminState('admin-shared', ADMIN)
  // A personal login that is not the owner (10 Nov 2026): the old rules.
  await saveAdminState('admin-teammate', OWNER_DELETE.teammate)

  await closeDb()
  console.log('[e2e] ready.')
}

export default globalSetup
