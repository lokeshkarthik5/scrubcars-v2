/**
 * Monthly plans (0091, P-12) and deleting an own customer (P-11) through the
 * real services, reads and writes, against a real Postgres:
 *
 *   - selling a plan is money taken that day (Today's takings, UPI or cash),
 *     and a cancelled sale is not
 *   - a plan wash on a job: payment 'plan', ₹0, never more than its washes
 *   - a wash goes back when its job is cancelled, and when the job is deleted
 *   - no wash on a job after the plan's month ends, or before it starts
 *   - a sale with a wash used can't be cancelled; one plan per customer and
 *     month
 *   - a deleted customer leaves the list but their old jobs keep their name
 *
 * Needs a throwaway, fully migrated local database, so it runs on its own
 * and only when asked (skipped in the ordinary suite):
 *
 *   GARAGE_PLANS_DB_URL='postgresql://detlio:detlio@localhost:55432/detlio_e2e?sslmode=disable' \
 *     bun test src/modules/garage-book/garage-book-plans.db.test.ts
 *
 * Never point it at a real database: it refuses any host but localhost.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

const url = process.env.GARAGE_PLANS_DB_URL
const local = url !== undefined && /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)
if (local) process.env.DATABASE_URL = url

describe.skipIf(!local)('monthly plans against a real database (0091)', () => {
  const tail = String(Date.now()).slice(-7)
  const mobile = (n: number) => `9${n}${tail}`.slice(0, 10).padEnd(10, '0')
  const ids = { owner: randomUUID(), garage: randomUUID(), service: randomUUID() }
  const NOW = new Date()

  let mod: {
    db: typeof import('../../db/index.js').db
    sql: typeof import('drizzle-orm').sql
    book: typeof import('./garage-book.service.js').garageBookService
    plans: typeof import('./garage-book-plans.service.js').plansService
    repo: typeof import('./garage-book.repository.js').garageBookRepository
    lib: typeof import('../../lib/garage-book.js')
  }
  let owner: { vendorId: string; userId: string; role: 'vendor_admin' }
  let staff: { vendorId: string; userId: string; role: 'vendor_operator' }

  /** An own customer, as the book adds one. */
  async function customer(n: number, name = `Plan customer ${n}`) {
    const made = await mod.book.createCustomer(owner, { name, phone: mobile(n) })
    return made.id as string
  }

  let jobs = 0
  async function walkIn(customerId: string, extra: Record<string, unknown> = {}, at = NOW) {
    jobs += 1
    const { job } = await mod.book.createJob(owner, {
      clientId: `plan-test-${tail}-${jobs}`,
      customer: { id: customerId },
      lines: [{ serviceId: ids.service }],
      scheduledAt: at.toISOString(),
      status: 'booked',
      payment: 'cash',
      ...extra,
    } as never)
    return job
  }

  async function used(customerId: string) {
    const detail = await mod.book.customer(owner, customerId)
    return (detail.plans as Array<{ id: string; visitsUsed: number; visitsLeft: number }>).map((p) => [p.visitsUsed, p.visitsLeft])
  }

  async function makePlan(visits: number, pricePaise = 159_900) {
    return mod.plans.create(owner, { name: `Wash club ${visits}`, serviceId: ids.service, visitsPerPeriod: visits, pricePaise })
  }

  async function takenToday() {
    const day = await mod.book.today(owner, undefined, NOW)
    return day.taken!
  }

  async function refusal(work: Promise<unknown>) {
    try {
      await work
    } catch (err) {
      return (err as { code?: string }).code
    }
    return null
  }

  beforeAll(async () => {
    const { db } = await import('../../db/index.js')
    const { sql } = await import('drizzle-orm')
    mod = {
      db,
      sql,
      book: (await import('./garage-book.service.js')).garageBookService,
      plans: (await import('./garage-book-plans.service.js')).plansService,
      repo: (await import('./garage-book.repository.js')).garageBookRepository,
      lib: await import('../../lib/garage-book.js'),
    }
    await db.execute(sql`insert into users (id, name, phone) values (${ids.owner}, 'Plan test owner', ${mobile(1)})`)
    await db.execute(sql`
      insert into vendors (id, owner_id, business_name, phone, address, city)
      values (${ids.garage}, ${ids.owner}, 'Plan Test Garage', ${mobile(1)}, '1 Test Road', 'Chennai')`)
    await db.execute(sql`
      insert into services (id, vendor_id, name, category, price, duration_mins)
      values (${ids.service}, ${ids.garage}, 'Foam wash', 'car_wash', 499, 40)`)
    owner = { vendorId: ids.garage, userId: ids.owner, role: 'vendor_admin' }
    staff = { vendorId: ids.garage, userId: ids.owner, role: 'vendor_operator' }
  })

  afterAll(async () => {
    if (!local) return
    const { db, sql } = mod
    // The vendor's rows go with it (cascade), plans and the book included.
    await db.execute(sql`delete from vendors where id = ${ids.garage}`)
    await db.execute(sql`delete from users where id = ${ids.owner}`)
  })

  test('selling a plan is money taken today, in UPI; a cancelled sale is not', async () => {
    const before = await takenToday()
    const plan = await makePlan(4)
    const who = await customer(2)
    const sale = await mod.plans.sell(owner, plan.id, { customerId: who, paidVia: 'upi' })
    expect(sale).toMatchObject({ visitsTotal: 4, visitsUsed: 0, visitsLeft: 4, pricePaise: 159_900, paidVia: 'upi', live: true })
    expect(sale.month).toBe(mod.lib.istMonth(NOW))

    const after = await takenToday()
    expect(after.ownPaise - before.ownPaise).toBe(159_900)
    expect(after.upiPaise - before.upiPaise).toBe(159_900)
    expect(after.cashPaise - before.cashPaise).toBe(0)
    expect(after.plansPaise - before.plansPaise).toBe(159_900)
    expect(after.totalPaise - before.totalPaise).toBe(159_900)

    // The same plan again for the same month is refused, not sold twice.
    expect(await refusal(mod.plans.sell(owner, plan.id, { customerId: who, paidVia: 'cash' }))).toBe('PLAN_ALREADY_SOLD')

    await mod.plans.cancel(owner, sale.id)
    const cancelled = await takenToday()
    expect(cancelled.ownPaise).toBe(before.ownPaise)
    expect(cancelled.upiPaise).toBe(before.upiPaise)
    // Once cancelled, it can be sold again.
    const again = await mod.plans.sell(owner, plan.id, { customerId: who, paidVia: 'cash' })
    expect(again.paidVia).toBe('cash')
  })

  test('a plan wash: payment plan, ₹0 due, and never more than its washes', async () => {
    const plan = await makePlan(2)
    const who = await customer(3)
    const sale = await mod.plans.sell(owner, plan.id, { customerId: who, paidVia: 'cash' })

    const first = await walkIn(who, { planSubscriptionId: sale.id, payment: 'later' })
    expect(first).toMatchObject({ payment: 'plan', totalPaise: 0, plan: { subscriptionId: sale.id, name: 'Wash club 2' } })
    expect(first.lines.every((line: { pricePaise?: number }) => line.pricePaise === 0)).toBe(true)
    expect(await used(who)).toEqual([[1, 1]])

    // On an existing open job, by any seat.
    const second = await walkIn(who)
    const redeemed = await mod.book.redeemOnJob(staff, second.id, sale.id)
    expect(redeemed).toMatchObject({ payment: 'plan', plan: { subscriptionId: sale.id } })
    expect(redeemed.totalPaise).toBeUndefined() // staff see no money
    expect(await used(who)).toEqual([[2, 0]])

    const third = await walkIn(who)
    expect(await refusal(mod.book.redeemOnJob(owner, third.id, sale.id))).toBe('PLAN_USED_UP')
    expect(await refusal(walkIn(who, { planSubscriptionId: sale.id }))).toBe('PLAN_USED_UP')

    // Done, a plan job owes nothing (no Pay later row) and takes nothing.
    const before = await takenToday()
    await mod.book.updateJob(owner, first.id, { status: 'done' })
    expect((await takenToday()).ownPaise).toBe(before.ownPaise)
    expect((await mod.book.owed(owner)).customers.some((row: { customerId: string }) => row.customerId === who)).toBe(false)

    // Its payment and services can't be changed while it is on the plan.
    expect(await refusal(mod.book.updateJob(owner, second.id, { payment: 'upi' }))).toBe('JOB_ON_PLAN')

    // Someone else's plan is refused.
    const other = await customer(4)
    const otherJob = await walkIn(other)
    expect(await refusal(mod.book.redeemOnJob(owner, otherJob.id, sale.id))).toBe('PLAN_NOT_THEIRS')

    // A sale with a wash used can't be cancelled.
    expect(await refusal(mod.plans.cancel(owner, sale.id))).toBe('PLAN_IN_USE')
  })

  test('the wash goes back when the job is cancelled, and when the job is deleted', async () => {
    const plan = await makePlan(1)
    const who = await customer(5)
    const sale = await mod.plans.sell(owner, plan.id, { customerId: who, paidVia: 'upi' })

    const job = await walkIn(who, { planSubscriptionId: sale.id })
    expect(await used(who)).toEqual([[1, 0]])
    await mod.book.updateJob(owner, job.id, { status: 'cancelled' })
    expect(await used(who)).toEqual([[0, 1]])

    const next = await walkIn(who, { planSubscriptionId: sale.id })
    expect(await used(who)).toEqual([[1, 0]])
    await mod.db.execute(mod.sql`delete from garage_jobs where id = ${next.id}`)
    expect(await used(who)).toEqual([[0, 1]])
  })

  test('no wash after the plan’s month ends, or before it starts', async () => {
    const plan = await makePlan(4)
    const who = await customer(6)
    const thisMonth = await mod.plans.sell(owner, plan.id, { customerId: who, paidVia: 'cash' })
    const next = mod.lib.nextMonth(mod.lib.istMonth(NOW))
    const nextStart = mod.lib.monthBounds(next)!.start
    const inNextMonth = new Date(nextStart.getTime() + 2 * 86_400_000 + 4 * 3_600_000)

    expect(await refusal(walkIn(who, { planSubscriptionId: thisMonth.id }, inNextMonth))).toBe('PLAN_ENDED')

    const nextMonthSale = await mod.plans.sell(owner, plan.id, { customerId: who, paidVia: 'cash', month: next })
    expect(await refusal(walkIn(who, { planSubscriptionId: nextMonthSale.id }))).toBe('PLAN_NOT_STARTED')
    const fine = await walkIn(who, { planSubscriptionId: nextMonthSale.id }, inNextMonth)
    expect(fine.payment).toBe('plan')

    // A plan job can't be moved out of its plan's month and keep its wash.
    const december = await walkIn(who, { planSubscriptionId: thisMonth.id })
    expect(await refusal(mod.book.updateJob(owner, december.id, { scheduledAt: inNextMonth.toISOString() }))).toBe('PLAN_ENDED')
    expect(await refusal(mod.book.updateJob(owner, fine.id, { scheduledAt: NOW.toISOString() }))).toBe('PLAN_NOT_STARTED')
    // Within the month it moves, its wash not counted against it (here, the last one).
    const lastDay = new Date(mod.lib.monthBounds(mod.lib.istMonth(NOW))!.end.getTime() - 3_600_000)
    const solo = await makePlan(1)
    const one = await customer(11)
    const oneSale = await mod.plans.sell(owner, solo.id, { customerId: one, paidVia: 'cash' })
    const only = await walkIn(one, { planSubscriptionId: oneSale.id })
    if (lastDay.getTime() > NOW.getTime() + 60_000) {
      expect((await mod.book.updateJob(owner, only.id, { scheduledAt: lastDay.toISOString() })).payment).toBe('plan')
    }
    expect(await used(one)).toEqual([[1, 0]])

    // Two months ahead can't be sold.
    const later = mod.lib.nextMonth(next)
    expect(await refusal(mod.plans.sell(owner, plan.id, { customerId: who, paidVia: 'cash', month: later }))).toBe(
      'PLAN_MONTH_OUT_OF_RANGE'
    )
  })

  test('a plan on sale only, and never to a Detlio customer', async () => {
    const plan = await makePlan(3)
    const who = await customer(7)
    await mod.plans.update(owner, plan.id, { active: false })
    expect(await refusal(mod.plans.sell(owner, plan.id, { customerId: who, paidVia: 'cash' }))).toBe('PLAN_NOT_ON_SALE')
    expect(
      await refusal(mod.plans.sell(owner, plan.id, { customerId: `detlio:${randomUUID()}`, paidVia: 'cash' }))
    ).toBe('PLAN_OWN_CUSTOMERS_ONLY')
    await mod.plans.archive(owner, plan.id)
    expect((await mod.plans.list(owner)).plans.some((row: { id: string }) => row.id === plan.id)).toBe(false)
  })

  test('deleting an own customer: gone from the list, old jobs keep the name, the number can come back', async () => {
    const who = await customer(8, 'Deleted Dinesh')
    const job = await walkIn(who)
    await mod.book.updateJob(owner, job.id, { status: 'done' })

    await mod.book.deleteCustomer(owner, who)
    const list = await mod.book.customers(owner, { filter: 'own' })
    expect(list.customers.some((row: { id: string }) => row.id === who)).toBe(false)
    expect(await refusal(mod.book.customer(owner, who))).toBe('NOT_FOUND')

    // History still renders, with their name.
    const row = await mod.repo.job(ids.garage, job.id)
    expect(row?.customerName).toBe('Deleted Dinesh')
    const day = await mod.book.today(owner, undefined, NOW)
    expect(day.jobs.some((j: { id: string; name: string }) => j.id === job.id && j.name === 'Deleted Dinesh')).toBe(true)

    // The same number can be added again as a new customer.
    const back = await mod.book.createCustomer(owner, { name: 'Dinesh again', phone: mobile(8) })
    expect(back.id).not.toBe(who)

    // Refused while a job is booked or in progress: it could still become a debt.
    const open = await customer(12)
    const booked = await walkIn(open, { payment: 'later' })
    expect(await refusal(mod.book.deleteCustomer(owner, open))).toBe('CUSTOMER_HAS_OPEN_JOBS')
    await mod.book.updateJob(owner, booked.id, { status: 'cancelled' })
    await mod.book.deleteCustomer(owner, open)

    // A deleted customer's old debt (from before this rule) still shows in
    // Money owed, and Mark paid settles it.
    const old = await customer(13, 'Old debt Devi')
    const debt = await walkIn(old, { payment: 'later' })
    await mod.book.updateJob(owner, debt.id, { status: 'done' })
    await mod.db.execute(mod.sql`update garage_customers set deleted_at = now() where id = ${old.replace('own:', '')}`)
    const owedRow = (await mod.book.owed(owner)).customers.find((row: { customerId: string }) => row.customerId === old)
    expect(owedRow?.balancePaise).toBe(49_900)
    const after = await mod.book.markPaid(owner, old, { amountPaise: 49_900, method: 'cash' })
    expect(after.customers.some((row: { customerId: string }) => row.customerId === old)).toBe(false)

    // Refused while they owe money, or have a plan running.
    const owes = await customer(9)
    const later = await walkIn(owes, { payment: 'later' })
    await mod.book.updateJob(owner, later.id, { status: 'done' })
    expect(await refusal(mod.book.deleteCustomer(owner, owes))).toBe('CUSTOMER_OWES')
    const plan = await makePlan(2)
    const member = await customer(10)
    await mod.plans.sell(owner, plan.id, { customerId: member, paidVia: 'cash' })
    expect(await refusal(mod.book.deleteCustomer(owner, member))).toBe('CUSTOMER_HAS_PLAN')
  })
})
