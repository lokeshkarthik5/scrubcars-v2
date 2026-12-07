/**
 * The online payment fee (0087) through the money code that charges it:
 * lib/commission.ts (the fee, the free 25), lib/payouts.ts (what the garage
 * earns and is paid) and lib/stats.ts (Statistics keeps it apart from
 * commission). The token itself is lib/own-link.test.ts.
 */
import { describe, expect, test } from 'bun:test'
import {
  FREE_BOOKINGS,
  bookingCommission,
  chainCommission,
  chainOnlinePaymentFee,
  garageCommissionStatus,
  queuePositions,
  type CommissionBooking,
  type GarageQueueChain,
} from './commission.js'
import {
  bookingEarning,
  planPayout,
  statementLines,
  type EarningChain,
  type SettledPart,
} from './payouts.js'
import {
  commissionByChain,
  onlinePaymentFeeByChain,
  onlinePaymentFees,
  summariseKpis,
  type StatsChainRow,
  type StatsItemRow,
} from './stats.js'

const DONE = new Date('2026-12-06T06:00:00.000Z')
const SLOT = new Date('2026-12-06T04:30:00.000Z')

let nextId = 0
const chain = (overrides: Partial<EarningChain> = {}): EarningChain => ({
  rootId: `r${String(++nextId).padStart(4, '0')}`,
  vendorId: 'velan',
  status: 'completed',
  noShow: null,
  paymentMethod: 'online',
  paymentStatus: 'paid',
  paymentRefunded: '0.00',
  amount: '14999.00',
  subtotalAmount: '14999.00',
  discountFundedBy: null,
  items: [{ category: 'detailing', amount: '14999.00', pricingType: 'flat', sortOrder: 0 }],
  billsPaid: null,
  lastBillPaidAt: null,
  refunds: [],
  scheduledAt: SLOT,
  completedAt: DONE,
  cancelledAt: null,
  noShowMarkedAt: null,
  markedTest: false,
  ...overrides,
})

/** The garage's own customer, through its pay link, at 3%. */
const OWN = { ownLinkRateBps: 300 }
const PAYING = FREE_BOOKINGS + 1

const booking = (over: Partial<CommissionBooking> = {}): CommissionBooking => ({
  status: 'completed',
  noShow: null,
  paymentStatus: 'paid',
  paymentRefunded: '0.00',
  amount: '14999.00',
  subtotalAmount: '14999.00',
  discountFundedBy: null,
  items: [{ category: 'detailing', amount: '14999.00', pricingType: 'flat', sortOrder: 0 }],
  billsPaid: null,
  ...over,
})

describe('the fee on one booking', () => {
  test('₹14,999 at 3%: ₹449.97, where commission would be 5% (₹749.95)', () => {
    expect(bookingCommission(booking(OWN))).toBe(449.97)
    expect(bookingCommission(booking())).toBe(749.95)
  })

  test('the rate replaces every line’s category rate, a service’s own percent too', () => {
    const items = [
      { category: 'car_wash' as const, amount: '499.00', pricingType: 'flat', sortOrder: 0 },
      { category: 'coating' as const, amount: '9999.00', pricingType: 'flat', sortOrder: 1, overrideRate: 0.12 },
    ]
    // 3% of ₹499 = 14.97, 3% of ₹9,999 = 299.97.
    expect(bookingCommission(booking({ ...OWN, amount: '10498.00', subtotalAmount: '10498.00', items }))).toBe(314.94)
  })

  test('rounded per line, to the paisa', () => {
    const items = [
      { category: 'car_wash' as const, amount: '333.33', pricingType: 'flat', sortOrder: 0 },
      { category: 'car_wash' as const, amount: '333.33', pricingType: 'flat', sortOrder: 1 },
    ]
    // Each 9.9999 → ₹10.00.
    expect(bookingCommission(booking({ ...OWN, amount: '666.66', subtotalAmount: '666.66', items }))).toBe(20)
  })

  test('0% (a pilot garage): nothing', () => {
    expect(bookingCommission(booking({ ownLinkRateBps: 0 }))).toBe(0)
  })

  test('a garage-funded promo comes off first; a Detlio-funded one doesn’t', () => {
    // ₹1,000 off, the garage's: 3% of ₹13,999 = 419.97.
    expect(
      bookingCommission(booking({ ...OWN, amount: '13999.00', discountFundedBy: 'vendor' }))
    ).toBe(419.97)
    // Detlio's ₹1,000: the garage still earns on ₹14,999.
    expect(
      bookingCommission(booking({ ...OWN, amount: '13999.00', discountFundedBy: 'platform' }))
    ).toBe(449.97)
  })

  test('a paid final bill is charged at the same rate', () => {
    const items = [{ category: 'repairs' as const, amount: '0.00', pricingType: 'on_inspection', sortOrder: 0 }]
    expect(
      bookingCommission(booking({ ...OWN, amount: '0.00', subtotalAmount: '0.00', items, billsPaid: '8000.00' }))
    ).toBe(240)
  })

  test('the travel fee and Detlio’s convenience fee are never charged', () => {
    const items = [{ category: 'car_wash' as const, amount: '1000.00', pricingType: 'flat', sortOrder: 0 }]
    expect(
      bookingCommission(
        booking({ ...OWN, amount: '1249.00', subtotalAmount: '1249.00', travelFee: '200.00', convenienceFee: '49.00', items })
      )
    ).toBe(30)
  })
})

describe('commission and the fee never both', () => {
  test('a pay-link booking carries no commission, wherever it is in the queue', () => {
    expect(chainCommission(booking(OWN), PAYING)).toBe(0)
    expect(chainCommission(booking(OWN), 3)).toBe(0)
    expect(chainOnlinePaymentFee(booking(OWN))).toBe(449.97)
  })

  test('a commission booking carries no fee', () => {
    expect(chainOnlinePaymentFee(booking())).toBe(0)
    expect(chainCommission(booking(), PAYING)).toBe(749.95)
  })

  test('the fee is only on a booking that earns the garage its payout', () => {
    expect(chainOnlinePaymentFee(booking({ ...OWN, status: 'cancelled' }))).toBe(0)
    expect(chainOnlinePaymentFee(booking({ ...OWN, status: 'confirmed' }))).toBe(0)
    // A customer no-show keeps the payment: the fee is charged.
    expect(chainOnlinePaymentFee(booking({ ...OWN, status: 'cancelled', noShow: 'customer' }))).toBe(449.97)
  })
})

describe('the free 25', () => {
  const at = (minute: number, over: Partial<GarageQueueChain> = {}): GarageQueueChain => ({
    rootId: `q${String(minute).padStart(3, '0')}`,
    vendorId: 'velan',
    vendorName: 'Velan Car Care',
    bookedAt: new Date(DONE.getTime() + minute * 60_000),
    bookedDay: '2026-12-06',
    status: 'completed',
    acceptedBy: null,
    paymentStatus: 'paid',
    markedTest: false,
    ...over,
  })

  test('a pay-link booking uses none of them up', () => {
    const queue = [at(1), at(2, { ownLink: true }), at(3), at(4, { ownLink: true })]
    const positions = queuePositions(queue)
    expect(positions.get('q001')).toBe(1)
    expect(positions.has('q002')).toBe(false)
    expect(positions.get('q003')).toBe(2)
    expect(positions.has('q004')).toBe(false)
  })

  test('the 26th Detlio customer is the 26th, however many of the garage’s own came between', () => {
    const queue = [
      ...Array.from({ length: 25 }, (_, i) => at(i * 2)),
      ...Array.from({ length: 10 }, (_, i) => at(i * 2 + 1, { ownLink: true })),
      at(100),
    ]
    const status = garageCommissionStatus(queue, [], { from: '2026-12-06', to: '2026-12-06' })
    expect(status.active.map((garage) => garage.vendorId)).toEqual(['velan'])
    expect(queuePositions(queue).get('q100')).toBe(26)
  })

  test('still inside the free 25, a pay-link booking is charged its fee', () => {
    const e = bookingEarning(chain(OWN), 3)
    expect(e.freePosition).toBeNull()
    expect(e.feeKind).toBe('own_link')
    expect(e.commissionPaise).toBe(44_997)
    // And with no place in the queue at all (the reads give it none).
    expect(bookingEarning(chain(OWN), undefined).commissionPaise).toBe(44_997)
  })
})

describe('what the garage earns on a pay-link booking', () => {
  test('₹14,999 at 3%: the fee ₹449.97, the garage’s share ₹14,549.03, all of it due', () => {
    const e = bookingEarning(chain(OWN), PAYING)
    expect(e.kind).toBe('job')
    expect(e.feeKind).toBe('own_link')
    expect(e.pricePaise).toBe(1_499_900)
    expect(e.commissionRates).toEqual([0.03])
    expect(e.commissionPaise).toBe(44_997)
    expect(e.sharePaise).toBe(1_454_903)
    expect(e.duePaise).toBe(1_454_903)
  })

  test('a commission booking says so', () => {
    const e = bookingEarning(chain(), PAYING)
    expect(e.feeKind).toBe('commission')
    expect(e.commissionRates).toEqual([0.05])
    expect(e.commissionPaise).toBe(74_995)
  })

  test('a 2.5% garage: ₹374.98 (374.975 rounds up)', () => {
    const e = bookingEarning(chain({ ownLinkRateBps: 250 }), PAYING)
    expect(e.commissionRates).toEqual([0.025])
    expect(e.commissionPaise).toBe(37_498)
    expect(e.sharePaise).toBe(1_499_900 - 37_498)
  })

  test('0%: the garage keeps it all', () => {
    const e = bookingEarning(chain({ ownLinkRateBps: 0 }), PAYING)
    expect(e.commissionPaise).toBe(0)
    expect(e.sharePaise).toBe(1_499_900)
  })

  test('a part refund shrinks the fee with the price; a full one leaves nothing', () => {
    const half = bookingEarning(chain({ ...OWN, refunds: [{ amount: '7499.50', gatewayStatus: 'processed' }] }), PAYING)
    expect(half.earnedPaise).toBe(749_950)
    // 44,997 × 749,950 / 1,499,900 = 22,498.5 → 22,499.
    expect(half.commissionPaise).toBe(22_499)
    expect(half.sharePaise).toBe(749_950 - 22_499)

    const full = bookingEarning(chain({ ...OWN, refunds: [{ amount: '14999.00', gatewayStatus: 'processed' }] }), PAYING)
    expect(full.commissionPaise).toBe(0)
    expect(full.sharePaise).toBe(0)
  })

  test('nothing earned, nothing charged: a cancelled or Test booking', () => {
    expect(bookingEarning(chain({ ...OWN, status: 'cancelled' }), PAYING).commissionPaise).toBe(0)
    const test = bookingEarning(chain({ ...OWN, markedTest: true }), PAYING)
    expect(test.kind).toBeNull()
    expect(test.feeKind).toBe('own_link')
  })
})

describe('a payout with both kinds', () => {
  test('a Detlio customer (5% commission) and the garage’s own (3% fee): paid together, totals add up', () => {
    const detlio = chain({ rootId: 'detlio' })
    const own = chain({ rootId: 'own', ...OWN })
    const positions = new Map([['detlio', PAYING]])
    const lines = statementLines([detlio, own], positions, new Map())
    const plan = planPayout(lines, new Date(DONE.getTime() + 60_000))
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    // (14,999 − 749.95) + (14,999 − 449.97) = 14,249.05 + 14,549.03.
    expect(plan.amountPaise).toBe(1_424_905 + 1_454_903)
    const byRoot = new Map(plan.lines.map((line) => [line.rootId, line.earning]))
    expect(byRoot.get('detlio')).toMatchObject({ feeKind: 'commission', commissionPaise: 74_995 })
    expect(byRoot.get('own')).toMatchObject({ feeKind: 'own_link', commissionPaise: 44_997 })
  })

  test('paid once: after the payout, nothing more is due on it', () => {
    const own = chain({ rootId: 'own2', ...OWN })
    const paid: SettledPart = { payoutId: 'p1', amountPaise: 1_454_903, reference: 'UTR1', paidAt: DONE }
    const [line] = statementLines([own], new Map(), new Map([['own2', [paid]]]))
    expect(line.balance).toEqual({ settledPaise: 1_454_903, balancePaise: 0, status: 'paid' })
    expect(planPayout([line], new Date(DONE.getTime() + 60_000))).toEqual({ ok: false, reason: 'nothing_due' })
  })
})

describe('Statistics keep the fee apart from commission', () => {
  const row = (rootId: string, over: Partial<StatsChainRow> = {}): StatsChainRow => ({
    rootId,
    vendorId: 'velan',
    vendorName: 'Velan Car Care',
    bookedDay: '2026-12-06',
    status: 'completed',
    noShow: null,
    acceptedBy: null,
    paymentStatus: 'paid',
    paymentAmount: '14999.00',
    paymentRefunded: '0.00',
    amount: '14999.00',
    subtotalAmount: '14999.00',
    discountFundedBy: null,
    billsPaid: null,
    refundsRecorded: null,
    markedTest: false,
    ...over,
  })
  const item = (rootId: string): StatsItemRow =>
    ({ rootId, category: 'detailing', pricingType: 'flat', amount: '14999.00', sortOrder: 0 }) as StatsItemRow

  test('commission on the Detlio customer, the fee on the garage’s own, Test left out', () => {
    const rows = [row('a'), row('b', OWN), row('c', { ...OWN, markedTest: true })]
    const items = new Map(['a', 'b', 'c'].map((id) => [id, [item(id)]]))
    const commission = commissionByChain(rows, items, new Map([['a', PAYING], ['b', PAYING]]))
    expect(commission.get('a')).toBe(749.95)
    expect(commission.get('b')).toBe(0)
    expect(onlinePaymentFees(rows, items)).toBe(449.97)
  })

  test('the tiles count pay-link bookings apart, so each count lines up with its ₹', () => {
    const rows = [row('a'), row('b'), row('c', OWN), row('d', { ...OWN, status: 'confirmed', paymentStatus: 'pending' })]
    const items = new Map(['a', 'b', 'c', 'd'].map((id) => [id, [item(id)]]))
    const commission = commissionByChain(rows, items, new Map([['a', PAYING], ['b', PAYING]]))
    const kpis = summariseKpis(rows, { pending: 0, failed: 0 }, commission, onlinePaymentFeeByChain(rows, items))
    // Three paid: two at commission (2 × ₹749.95), one at the fee (₹449.97).
    expect(kpis.bookings).toBe(3)
    expect(kpis.commission).toBe(1499.9)
    expect(kpis.ownLinkBookings).toBe(1)
    expect(kpis.onlinePaymentFees).toBe(449.97)
  })

  test('per garage: its bookings are the ones its commission is on; pay-link ones beside them', () => {
    const queue: GarageQueueChain[] = Array.from({ length: 27 }, (_, i) => ({
      rootId: `q${i}`,
      vendorId: 'velan',
      vendorName: 'Velan Car Care',
      bookedDay: '2026-12-06',
      bookedAt: new Date(Date.UTC(2026, 11, 6, 0, i)),
      markedTest: false,
      status: 'completed',
      acceptedBy: null,
      paymentStatus: 'paid',
      ownLink: i === 26,
    }))
    const { active } = garageCommissionStatus(
      queue,
      [
        { rootId: 'q25', vendorId: 'velan', paid: true, commission: 749.95 },
        { rootId: 'q26', vendorId: 'velan', paid: true, commission: 0, ownLink: true, onlinePaymentFee: 449.97 },
      ],
      { from: '2026-12-06', to: '2026-12-06' }
    )
    expect(active).toEqual([
      {
        vendorId: 'velan',
        name: 'Velan Car Care',
        bookings: 1,
        commission: 749.95,
        activeSince: '2026-12-06',
        ownLinkBookings: 1,
        onlinePaymentFees: 449.97,
      },
    ])
  })
})
