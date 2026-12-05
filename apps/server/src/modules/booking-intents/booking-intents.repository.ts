import { and, asc, eq, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import {
  bookingIntentItems,
  bookingIntents,
  bookingItems,
  bookingRequests,
  bookings,
  discountRedemptions,
  discounts,
  payments,
  users,
  vendors,
  type GatewayMode,
} from '../../db/schema.js'
import {
  allocateReceiptNumber,
  bookedCategory,
  checkGarageCanTake,
  countHeldRedemptions,
  findOverlappingVehicleBooking,
  lockDiscount,
  lockVehicle,
  respondByFor,
  type ReceiptNumberAllocation,
} from '../bookings/bookings.repository.js'
import {
  insertCreditDraws,
  lockAndPlanCreditDraw,
} from '../gift-credit/gift-credit.repository.js'
import { paise, rupees } from '../../lib/gift-credit.js'
import { nothingPaidCheckoutKind } from '../../lib/pricing.js'
import { DETLIO_CUSTOMER_WINDOW_DAYS, phoneVariants, type DetlioCustomerReason } from '../../lib/own-link.js'

export type BookingIntentRecord = typeof bookingIntents.$inferSelect
type BookingIntentInsert = typeof bookingIntents.$inferInsert

// The lines an intent was priced from, in the customer's order. Copied
// verbatim into booking_items when the payment lands.
export interface BookingIntentItemInput {
  serviceId: string
  name: string
  amount: string
  durationMins: number
  isAddon?: boolean
}

// What `consumeIntent` did. Everything except 'created' and 'already' means no
// booking exists for money that may already have been captured, so the service
// layer decides which of those are the customer's problem (expired, not found)
// and which are ours to refund (clash, the garage refusing, discount_exhausted).
//
// 'created' carries the receipt number issued with the booking's payment.
export type ConsumeIntentResult =
  | {
      kind: 'created'
      bookingId: string
      receipt: ReceiptNumberAllocation
      /**
       * The fee the booking was written with (0087), or 'own_link_used' when
       * checkout chose the online payment fee but its link had paid for
       * another booking meanwhile (it is then commission).
       */
      fee?: 'commission' | 'own_link' | 'own_link_used'
    }
  | { kind: 'already'; bookingId: string }
  | { kind: 'not_found' }
  | { kind: 'expired' }
  | { kind: 'order_mismatch' }
  | { kind: 'vehicle_clash'; clashingBookingId: string }
  | { kind: 'slot_full' }
  | { kind: 'garage_closed' }
  | { kind: 'garage_paused' }
  | { kind: 'discount_exhausted' }
  // The customer's Detlio credit no longer covers what this checkout was
  // priced with (spent in another checkout, or expired, meanwhile; 0049).
  | { kind: 'credit_exhausted' }
  // The accepted request this checkout confirms is no longer accepted
  // (cancelled, lapsed, or confirmed by another checkout; 0062).
  | { kind: 'request_gone' }
  | { kind: 'previously_failed'; failureReason: string | null }

export const bookingIntentsRepository = {
  /**
   * What the online payment fee (0087) needs to know about a pay link at
   * checkout, read one after another (never Promise.all): the garage's own
   * rate and branch group, whether the link already paid for a booking, and
   * whether this customer is one Detlio brought (owner: they always pay
   * commission). Detlio brought them when, at this garage or any branch of
   * its group, by this account or any account with the same phone:
   *
   *   paid_booking  a paid (or collected, or since refunded) booking that
   *                 carries commission (not a Test one, not a free redo)
   *   request       a customer reach request (0062) in the last 180 days,
   *                 answered or not, paid or not
   *   repair_quote  a repair & bodywork quote request (0076) the garage was
   *                 asked about in the last 180 days
   *
   * Only whether one exists, and which: nothing about the customer is read
   * out, and the customer is never told (the booking just takes commission).
   */
  async ownLinkFacts(params: { vendorId: string; userId: string; linkId: string; now?: Date }) {
    const [garage] = await db
      .select({ ownLinkFeeBps: vendors.ownLinkFeeBps, groupId: vendors.groupId })
      .from(vendors)
      .where(eq(vendors.id, params.vendorId))
      .limit(1)
    const [used] = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(eq(bookings.ownLinkId, params.linkId))
      .limit(1)
    const [me] = await db.select({ phone: users.phone }).from(users).where(eq(users.id, params.userId)).limit(1)

    const variants = phoneVariants(me?.phone)
    const since = new Date((params.now ?? new Date()).getTime() - DETLIO_CUSTOMER_WINDOW_DAYS * 86_400_000)
    // This garage, or every branch of its group (0081).
    const garages = garage?.groupId
      ? sql`(select g.id from vendors g where g.group_id = ${garage.groupId} or g.id = ${params.vendorId})`
      : sql`(${params.vendorId}::uuid)`
    // This account, or any live account on the same number however written.
    const people = variants.length
      ? sql`(select p.id from users p where p.id = ${params.userId}
              or p.phone in (${sql.join(variants.map((v) => sql`${v}`), sql`, `)}))`
      : sql`(${params.userId}::uuid)`
    const rows = await db.execute<{ paid_booking: boolean; request: boolean; repair_quote: boolean }>(sql`
      select
        exists (
          select 1 from bookings b
           where b.vendor_id in ${garages}
             and b.user_id in ${people}
             and b.fee_kind = 'commission'
             and not b.guarantee_redo
             and b.marked_test_at is null
             and exists (
               select 1 from payments p
                where p.booking_id = b.id and p.status in ('paid', 'collected', 'refunded')
             )
        ) as paid_booking,
        exists (
          select 1 from booking_requests r
           where r.vendor_id in ${garages}
             and r.user_id in ${people}
             and r.created_at >= ${since.toISOString()}::timestamptz
        ) as request,
        exists (
          select 1 from repair_quotes q
            join repair_quote_requests rq on rq.id = q.request_id
           where q.vendor_id in ${garages}
             and rq.user_id in ${people}
             and rq.created_at >= ${since.toISOString()}::timestamptz
        ) as repair_quote
    `)
    const found = Array.from(rows)[0]
    const detlioReason: DetlioCustomerReason | null = found?.paid_booking
      ? 'paid_booking'
      : found?.request
        ? 'request'
        : found?.repair_quote
          ? 'repair_quote'
          : null
    return {
      garageBps: garage?.ownLinkFeeBps ?? null,
      used: Boolean(used),
      detlioCustomer: detlioReason !== null,
      detlioReason,
    }
  },

  /**
   * Whether the car already has a booking at this time, read before a
   * checkout opens so nobody pays for one that can't be written. consumeIntent
   * checks again under the lock.
   */
  findVehicleClash(params: { vehicleId: string; scheduledAt: Date; durationMins: number }) {
    return db.transaction((tx) => findOverlappingVehicleBooking(tx, params))
  },

  /**
   * One intent and its lines, in a transaction. An intent without its items
   * would price a booking nobody could reconstruct — and `consumeIntent`
   * builds the booking's lines from exactly these rows.
   *
   * A checkout that confirms an accepted request (0062) takes the request's
   * row lock first (the lock order's first step, as in `consumeIntent`) and
   * opens only while it is still accepted: null otherwise. A cancel (the
   * customer's, or the team's, 0064) either comes first and is seen here,
   * or waits for this intent and then sees it (REQUEST_CHECKOUT_OPEN), so
   * nobody pays for a request that was cancelled under them.
   */
  createIntent(
    data: BookingIntentInsert,
    items: BookingIntentItemInput[]
  ): Promise<[BookingIntentRecord] | null> {
    return db.transaction(async (tx) => {
      if (data.requestId) {
        const [request] = await tx
          .select({ status: bookingRequests.status })
          .from(bookingRequests)
          .where(eq(bookingRequests.id, data.requestId))
          .for('update')
          .limit(1)
        if (!request || request.status !== 'accepted') return null
      }

      const [intent] = await tx.insert(bookingIntents).values(data).returning()

      await tx.insert(bookingIntentItems).values(
        items.map((item, index) => ({
          intentId: intent.id,
          serviceId: item.serviceId,
          name: item.name,
          amount: item.amount,
          durationMins: item.durationMins,
          sortOrder: index,
          isAddon: item.isAddon ?? false,
        }))
      )

      return [intent]
    })
  },

  // With the order's Razorpay mode (0032), so the test-data reset can tell
  // test money from real without asking Razorpay.
  setGatewayTxnId(intentId: string, gatewayTxnId: string, gatewayMode: GatewayMode) {
    return db
      .update(bookingIntents)
      .set({ gatewayTxnId, gatewayMode })
      .where(eq(bookingIntents.id, intentId))
      .returning()
  },

  findById(id: string) {
    return db.query.bookingIntents.findFirst({
      where: eq(bookingIntents.id, id),
    })
  },

  findByGatewayTxnId(gatewayTxnId: string) {
    return db.query.bookingIntents.findFirst({
      where: eq(bookingIntents.gatewayTxnId, gatewayTxnId),
    })
  },

  /**
   * Records a captured payment that produced no booking. Only a still-pending
   * intent is written: when the browser callback and the webhook both fail
   * the same intent, the second write matches nothing and returns no row, so
   * the refund is flagged once.
   */
  markFailed(intentId: string, paymentRef: string | null, failureReason: string) {
    return db
      .update(bookingIntents)
      .set({ status: 'failed', paymentRef, failureReason })
      .where(and(eq(bookingIntents.id, intentId), eq(bookingIntents.status, 'pending')))
      .returning()
  },

  /**
   * Turn a paid intent into a booking, once.
   *
   * The whole point of the intent flow lives here: the booking, its *paid*
   * payment and any discount redemption are written in one transaction, so a
   * customer who abandons checkout leaves none of them behind.
   *
   * Idempotent by construction. Both the client callback and the Razorpay
   * webhook confirm the same intent — whichever arrives second sees
   * `status: 'consumed'` under the row lock and gets the booking the first one
   * created, rather than a duplicate. That row lock is taken before anything
   * else, so the two can never interleave.
   *
   * The vehicle-overlap, garage and discount-limit checks are re-run here
   * rather than trusted from intent-creation time: minutes of Razorpay sheet
   * can pass in between, and the intent deliberately holds no claim on any of
   * them while it waits. In particular it holds no bay, so the last one can
   * go to whoever pays first — the garage's check runs under its vendor-day
   * lock so only one of two racing payments gets it.
   */
  consumeIntent(params: {
    intentId: string
    /**
     * The captured Razorpay payment. Null only for a checkout paid wholly
     * with Detlio credit (0049), which has no Razorpay order and is consumed
     * the moment it is made.
     */
    razorpayPaymentId: string | null
    // The order this payment settled. Must match what the intent was created
    // against, or the two are unrelated and nothing should be written.
    razorpayOrderId?: string
    // Set on the customer-facing path; omitted for the webhook, which is
    // authenticated by signature rather than by session.
    userId?: string
    // Fresh handover codes from the service (lib/pickup.ts). Written only if
    // the intent turns out to be a pickup & drop booking; the CHECK in 0037
    // keeps them off every other type.
    handoverCodes: { pickupCode: string; deliveryCode: string }
    /**
     * GARAGE_RESPONSE_MINUTES (0042): the booking is written paid and
     * pending, so the garage's deadline to answer is written with it.
     */
    responseWindowMins: number
  }): Promise<ConsumeIntentResult> {
    return db.transaction(async (tx): Promise<ConsumeIntentResult> => {
      const [intent] = await tx
        .select()
        .from(bookingIntents)
        .where(eq(bookingIntents.id, params.intentId))
        .for('update')
        .limit(1)

      if (!intent) return { kind: 'not_found' }
      if (params.userId && intent.userId !== params.userId) {
        return { kind: 'not_found' }
      }

      if (intent.status === 'consumed' && intent.bookingId) {
        return { kind: 'already', bookingId: intent.bookingId }
      }

      if (intent.status === 'failed') {
        return { kind: 'previously_failed', failureReason: intent.failureReason }
      }

      if (
        params.razorpayOrderId &&
        intent.gatewayTxnId &&
        intent.gatewayTxnId !== params.razorpayOrderId
      ) {
        return { kind: 'order_mismatch' }
      }

      if (intent.expiresAt.getTime() <= Date.now()) {
        return { kind: 'expired' }
      }

      // A checkout with a Razorpay part is only ever consumed by its captured
      // payment; one with none (paid wholly with credit) only without one.
      const creditPaise = paise(intent.creditAmount)
      const cashPaise = paise(intent.amount)
      if ((params.razorpayPaymentId === null) !== (cashPaise === 0)) {
        return { kind: 'order_mismatch' }
      }
      // Never a booking that nothing paid for, except one a zone's free
      // wash covered whole (0062): it must name a code, which is checked to
      // be a free wash under the discount lock below. Or one with nothing to
      // pay at all (0073): its services came to ₹0, which only an inspection
      // with no fee can (every other price is positive; createIntent checks
      // the line is one), with no code and no travel fee.
      const nothingPaid = params.razorpayPaymentId === null && creditPaise === 0
      const nothingPaidKind = nothingPaid ? nothingPaidCheckoutKind(intent) : null
      if (nothingPaid && nothingPaidKind === null) {
        return { kind: 'order_mismatch' }
      }
      const freeWash = nothingPaidKind === 'free_wash'

      // An accepted request's row first (0062): a new first step in the lock
      // order, before the vehicle, taken only by a checkout that confirms
      // one. Still accepted, or the money goes back.
      let requestYes: { repliedBy: string | null } | null = null
      if (intent.requestId) {
        const [request] = await tx
          .select({ status: bookingRequests.status, repliedBy: bookingRequests.repliedBy })
          .from(bookingRequests)
          .where(eq(bookingRequests.id, intent.requestId))
          .for('update')
          .limit(1)
        if (!request || request.status !== 'accepted') return { kind: 'request_gone' }
        requestYes = { repliedBy: request.repliedBy }
      }

      await lockVehicle(tx, intent.vehicleId)

      const clash = await findOverlappingVehicleBooking(tx, {
        vehicleId: intent.vehicleId,
        scheduledAt: intent.scheduledAt,
        durationMins: intent.serviceDurationMins,
      })

      if (clash) {
        return { kind: 'vehicle_clash', clashingBookingId: clash.id }
      }

      // After the vehicle lock and before the discount lock: the order every
      // booking write takes them in (see bookings.repository.ts).
      const garageRefusal = await checkGarageCanTake(tx, {
        vendorId: intent.vendorId,
        scheduledAt: intent.scheduledAt,
        durationMins: intent.serviceDurationMins,
      })

      if (garageRefusal === 'slot_full') return { kind: 'slot_full' }
      if (garageRefusal === 'closed') return { kind: 'garage_closed' }
      if (garageRefusal === 'paused') return { kind: 'garage_paused' }

      // Limits are read live rather than snapshotted onto the intent: an admin
      // who tightens a code while a checkout is open means it to bite.
      if (intent.discountId) {
        await lockDiscount(tx, intent.discountId)

        const [discount] = await tx
          .select({
            totalUsageLimit: discounts.totalUsageLimit,
            perUserLimit: discounts.perUserLimit,
            source: discounts.source,
          })
          .from(discounts)
          .where(eq(discounts.id, intent.discountId))
          .limit(1)

        if (!discount) return { kind: 'discount_exhausted' }
        // Only a free wash may leave nothing to pay (lib/discounts.ts).
        if (freeWash && discount.source !== 'free_wash') return { kind: 'order_mismatch' }

        if (discount.totalUsageLimit !== null) {
          const used = await countHeldRedemptions(tx, intent.discountId)
          if (used >= discount.totalUsageLimit) {
            return { kind: 'discount_exhausted' }
          }
        }

        if (discount.perUserLimit !== null) {
          const usedByUser = await countHeldRedemptions(
            tx,
            intent.discountId,
            intent.userId
          )
          if (usedByUser >= discount.perUserLimit) {
            return { kind: 'discount_exhausted' }
          }
        }
      }

      // Detlio credit (0049): after the discount lock and before the
      // receipt's, under the customer's credit lock (see the lock order in
      // bookings.repository.ts). The balance is read live: credit is never
      // held by an open checkout, so another checkout may have spent it, or
      // it may have run out, while this one was paying.
      let creditDraws: Array<{ lotId: string; paise: number }> = []
      if (creditPaise > 0) {
        const plan = await lockAndPlanCreditDraw(tx, {
          userId: intent.userId,
          amountPaise: creditPaise,
          now: new Date(),
        })
        if (!plan) return { kind: 'credit_exhausted' }
        creditDraws = plan
      }

      // The lines the customer paid against. Read before the booking is
      // written so the two land in the same transaction — a booking whose
      // items failed to copy would show as an empty order.
      const intentItems = await tx
        .select()
        .from(bookingIntentItems)
        .where(eq(bookingIntentItems.intentId, intent.id))
        .orderBy(asc(bookingIntentItems.sortOrder))

      // The money landed now: the garage's deadline to answer is measured
      // from here (0042). Plain reads, after every lock this write takes.
      const paidAt = new Date()
      // A request the garage said yes to (0062) is booked accepted, as a
      // time the garage suggested is: it already agreed to this exact job
      // and time, so there is nothing left for it to answer.
      const respondBy = requestYes ? null : await respondByFor(tx, {
        vendorId: intent.vendorId,
        from: paidAt,
        scheduledAt: intent.scheduledAt,
        windowMins: params.responseWindowMins,
      })

      let ownLinkLost = false
      const values = {
        userId: intent.userId,
        respondBy,
        ...(requestYes && { status: 'confirmed' as const, acceptedAt: paidAt, acceptedBy: requestYes.repliedBy }),
        vendorId: intent.vendorId,
        serviceId: intent.serviceId,
        vehicleId: intent.vehicleId,
        bookingType: intent.bookingType,
        scheduledAt: intent.scheduledAt,
        durationMins: intent.serviceDurationMins,
        subtotalAmount: intent.subtotalAmount,
        travelFee: intent.travelFee,
        roadKm: intent.roadKm,
        convenienceFee: intent.convenienceFee,
        // What the booking costs after any promo: the Razorpay part and the
        // credit part together (amount = subtotal − discount still holds).
        amount: rupees(cashPaise + creditPaise),
        discountAmount: intent.discountAmount,
        discountId: intent.discountId,
        discountCode: intent.discountCode,
        discountFundedBy: intent.discountFundedBy,
        paymentMethod: intent.paymentMethod,
        lat: intent.lat,
        lng: intent.lng,
        address: intent.address,
        ...(intent.bookingType === 'pickup' && {
          pickupCode: params.handoverCodes.pickupCode,
          deliveryCode: params.handoverCodes.deliveryCode,
        }),
        // The fee checkout decided (0087): commission, or a garage's own
        // customer's online payment fee at the rate it was opened at.
        feeKind: intent.feeKind,
        feeRateBps: intent.feeRateBps,
        ownLinkId: intent.ownLinkId,
      }

      // A pay link pays for one booking (bookings.own_link_id is unique). Two
      // checkouts opened on the same link can both be paid: the second to
      // land (it waits here for the first to commit, after every advisory
      // lock above and before the receipt's) is still booked, with normal
      // commission, never refused. Nothing else can conflict on this insert.
      let [booking] = intent.ownLinkId
        ? await tx.insert(bookings).values(values).onConflictDoNothing({ target: bookings.ownLinkId }).returning()
        : await tx.insert(bookings).values(values).returning()
      if (!booking) {
        ;[booking] = await tx
          .insert(bookings)
          .values({ ...values, feeKind: 'commission', feeRateBps: null, ownLinkId: null })
          .returning()
        ownLinkLost = true
      }

      await tx.insert(bookingItems).values(
        intentItems.map((item) => ({
          bookingId: booking.id,
          serviceId: item.serviceId,
          name: item.name,
          amount: item.amount,
          durationMins: item.durationMins,
          sortOrder: item.sortOrder,
          isAddon: item.isAddon,
          category: bookedCategory(item.serviceId),
        }))
      )

      // `paid` from the outset — this row only exists because the money landed.
      // `amount` is only what Razorpay took, so every refund rule only ever
      // sends back money Razorpay holds; the credit part is `credit_amount`
      // and goes back as credit (0049). Paid wholly with credit: 0.00 and no
      // gateway ids (the test-data reset then keeps it as real money). A
      // free wash that covered it all (0062) is the same row with no credit
      // either: 'paid' with 0.00, nothing for any refund to send back, and
      // the garage paid the full subtotal by Detlio (discount_funded_by
      // 'platform', lib/discounts.ts computeVendorPayout).
      await tx.insert(payments).values({
        bookingId: booking.id,
        gateway: 'razorpay',
        gatewayTxnId: params.razorpayPaymentId,
        // The mode of the order it was paid through, carried over.
        gatewayMode: intent.gatewayMode,
        amount: intent.amount,
        creditAmount: intent.creditAmount,
        status: 'paid',
        paidAt,
      })

      // The credit spent, one draw per lot, named by this booking (the
      // chain's first, which is how a cancellation finds it to give back).
      await insertCreditDraws(tx, { userId: intent.userId, bookingId: booking.id, draws: creditDraws })

      if (intent.discountId && intent.discountCode) {
        await tx.insert(discountRedemptions).values({
          discountId: intent.discountId,
          bookingId: booking.id,
          userId: intent.userId,
          code: intent.discountCode,
          discountAmount: intent.discountAmount,
        })
      }

      // The request is now this booking (0062), in the same transaction.
      if (intent.requestId) {
        await tx
          .update(bookingRequests)
          .set({ status: 'converted', bookingId: booking.id, closedAt: paidAt, updatedAt: paidAt })
          .where(and(eq(bookingRequests.id, intent.requestId), eq(bookingRequests.status, 'accepted')))
      }

      await tx
        .update(bookingIntents)
        .set({
          status: 'consumed',
          bookingId: booking.id,
          paymentRef: params.razorpayPaymentId,
        })
        .where(eq(bookingIntents.id, intent.id))

      // The receipt number, last: its counter lock is held until this
      // transaction commits and comes after every other lock (see the lock
      // order in bookings.repository.ts). A new booking is its own chain.
      const receipt = await allocateReceiptNumber(tx, booking.id, paidAt)

      return {
        kind: 'created',
        bookingId: booking.id,
        receipt,
        fee: ownLinkLost ? 'own_link_used' : booking.feeKind,
      }
    })
  },
}
