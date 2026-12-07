import { describe, expect, test } from 'bun:test'
import { bannedPhraseIn } from './copy-rules.js'
import {
  acceptWithin,
  customerAccepted,
  customerBeforePhotos,
  customerComplaint,
  customerCompleted,
  customerDayBefore,
  customerDeclined,
  customerGarageCancelled,
  customerExtraWorkRequested,
  customerHourBefore,
  customerNotAcceptedInTime,
  customerPickupStep,
  customerRefund,
  customerReportReward,
  customerRecommendedGarageJoined,
  customerReferralCredit,
  customerRepairQuoteAnswered,
  customerRewardNudge,
  customerRewardVoucher,
  customerServiceReminder,
  customerSlotOpened,
  customerTimesSuggested,
  garageCustomerCancelled,
  garageEnquiryBooked,
  garageEnquiryFollowUp,
  garageEnquiryGiven,
  garageEnquiryMessage,
  garageEnquiryNudge,
  garageExtraWorkDeclined,
  garageExtraWorkPaid,
  garageNewBooking,
  garageNewRepairQuote,
  garageNotAcceptedInTime,
  garageProposalChosen,
  garageProposalDeclined,
  garageRescheduled,
  garageRespondSoon,
  garageRingAgain,
  garageClaimToAnswer,
  garageClaimApproved,
  garageClaimDecided,
  garageRedoBooked,
  customerClaimDecided,
  customerAreaNews,
  customerRequestAccepted,
  customerRequestForwarded,
  customerRequestLapsed,
  customerRequestCancelledByDetlio,
  customerRequestWithdrawn,
  customerRequestNoGarage,
  garageNewRequest,
  garageRequestBooked,
  testMessage,
} from './push-messages.js'
import type { PushMessage } from './push.js'
import { DEFAULT_REWARDS_SETTINGS, expiringNudge, oneAwayNudge, washDueNudge } from './rewards.js'
import { garageJoinedPushWords, referralCreditPushWords } from './area-signups.js'

const IST = (iso: string) => new Date(`${iso}+05:30`)

// A booking row as the services load it: the customer's details are on it,
// and must never reach a notification.
const booking = {
  id: 'b0000000-0000-4000-8000-000000002401',
  userId: 'u0000000-0000-4000-8000-000000002402',
  vendorId: 'v0000000-0000-4000-8000-000000002403',
  scheduledAt: IST('2026-10-17T10:00:00'),
  bookingType: 'dropin',
  status: 'pending',
  respondBy: IST('2026-10-16T18:30:00'),
  vendor: { businessName: 'Marina Auto Spa', phone: '9840012345' },
  items: [{ name: 'Exterior Wash' }, { name: 'Interior Vacuum' }],
  user: { name: 'Karthik Raman', phone: '9876543210', email: 'karthik@example.com' },
  vehicle: { make: 'Hyundai', model: 'i20', licensePlate: 'TN09AB1234' },
  address: '12, Gandhi Street, Adyar',
  pickupCode: '4821',
  deliveryCode: '9174',
  notes: 'Gate code 7788, call before coming',
  cancellationReason: 'My father is unwell',
}

const PERSONAL = [
  'Karthik',
  'Raman',
  '9876543210',
  'karthik@example.com',
  'TN09AB1234',
  'Hyundai',
  'Gandhi Street',
  'Adyar',
  '4821',
  '9174',
  'Gate code',
  '7788',
  'unwell',
  '9840012345',
]

const NOW = IST('2026-10-16T18:00:00')

// A slot alert as the re-check reads it (0047): who set it is on the row,
// and never reaches the notification.
const slotAlert = {
  id: 'a0000000-0000-4000-8000-000000002701',
  userId: booking.userId,
  vendorId: booking.vendorId,
  date: '2026-10-17',
  bookingType: 'doorstep',
  serviceIds: ['s0000000-0000-4000-8000-000000002720', 's0000000-0000-4000-8000-000000002721'],
}

// A request row as the service loads it (0062): the customer's address and
// car are on it and never reach a notification.
const request = {
  id: 'q0000000-0000-4000-8000-000000004401',
  rootRequestId: null,
  userId: booking.userId,
  bookingType: 'doorstep',
  items: [{ name: 'Premium Car Wash' }],
  windowLabel: 'Tomorrow 9–12',
  address: booking.address,
  vehicle: booking.vehicle,
}

const ALL: Array<[string, PushMessage]> = [
  ['garage enquiry follow-up', garageEnquiryFollowUp('e2e00000-0000-4000-8000-000000008501')],
  ['garage enquiry given', garageEnquiryGiven('e2e00000-0000-4000-8000-000000008501')],
  ['garage enquiry message (new, Instagram)', garageEnquiryMessage('e2e00000-0000-4000-8000-000000008501', 'instagram', true)],
  ['garage enquiry message (more, WhatsApp)', garageEnquiryMessage('e2e00000-0000-4000-8000-000000008501', 'whatsapp', false)],
  ['garage enquiry nudge', garageEnquiryNudge('e2e00000-0000-4000-8000-000000008501', 'instagram')],
  ['garage enquiry booked', garageEnquiryBooked('e2e00000-0000-4000-8000-000000008501', IST('2026-10-17T10:00:00'), NOW)],
  ['garage request booked', garageRequestBooked({ ...booking, status: 'confirmed' })],
  ['garage new request', garageNewRequest(request, '3.9 km beyond your 5 km', IST('2026-10-16T20:00:00'), NOW)],
  ['customer request accepted', customerRequestAccepted(request, 'Marina Auto Spa', IST('2026-10-17T10:00:00'), IST('2026-10-16T20:00:00'), NOW)],
  ['customer request pickup accepted', customerRequestAccepted({ ...request, bookingType: 'pickup' }, 'Marina Auto Spa', IST('2026-10-17T10:00:00'), IST('2026-10-16T20:00:00'), NOW)],
  ['customer request forwarded', customerRequestForwarded(request, 'Marina Auto Spa', 'Point to Point')],
  ['customer request no garage', customerRequestNoGarage(request)],
  ['customer request lapsed', customerRequestLapsed(request, 'Marina Auto Spa')],
  ['customer request cancelled by Detlio', customerRequestCancelledByDetlio(request, 'Marina Auto Spa')],
  ['customer request withdrawn by the garage', customerRequestWithdrawn(request, 'Marina Auto Spa')],
  ['customer area launch', customerAreaNews('launch', 's1', { title: 'Detlio is now in Velachery', body: '3 garages near you. Your free wash is ready.' })],
  ['garage new booking', garageNewBooking(booking, NOW, 30)],
  ['garage ring again', garageRingAgain(booking, NOW, 30)],
  ['garage respond soon', garageRespondSoon(booking, IST('2026-10-16T18:20:00'))],
  ['garage proposal chosen', garageProposalChosen({ ...booking, status: 'confirmed' })],
  ['garage proposal declined', garageProposalDeclined(booking)],
  ['garage extra work paid', garageExtraWorkPaid(booking, '500.00')],
  ['garage extra work declined', garageExtraWorkDeclined(booking, '500.00')],
  ['garage customer cancelled', garageCustomerCancelled(booking)],
  ['garage rescheduled', garageRescheduled(booking, IST('2026-10-17T09:00:00'), NOW, 30)],
  ['garage not accepted in time', garageNotAcceptedInTime(booking)],
  ['customer accepted', customerAccepted(booking)],
  ['customer declined', customerDeclined(booking, '799.00')],
  ['customer garage cancelled', customerGarageCancelled({ ...booking, status: 'cancelled' }, '799.00')],
  ['customer times suggested', customerTimesSuggested(booking, [IST('2026-10-17T11:00:00'), IST('2026-10-17T12:30:00')])],
  ['customer extra work', customerExtraWorkRequested(booking, '500.00')],
  ['customer picked up', customerPickupStep({ ...booking, bookingType: 'pickup' }, 'picked_up')],
  ['customer out for delivery', customerPickupStep({ ...booking, bookingType: 'pickup' }, 'out_for_delivery')],
  ['customer completed', customerCompleted(booking)],
  ['customer before photos', customerBeforePhotos(booking)],
  ['customer completed with after photos', customerCompleted(booking, { afterPhotos: true })],
  ['customer refund started', customerRefund(booking, '799.00', true)],
  ['customer refund recorded', customerRefund(booking, '799.00', false)],
  ['customer complaint ack', customerComplaint({ id: 'c1', number: 123 }, 'acknowledged')],
  ['customer complaint resolved', customerComplaint({ id: 'c1', number: 123 }, 'resolved')],
  ['customer not accepted', customerNotAcceptedInTime(booking)],
  ['customer not accepted, free wash', customerNotAcceptedInTime(booking, { nothingPaid: true })],
  ['customer day before', customerDayBefore({ ...booking, status: 'confirmed' }, NOW)],
  ['customer hour before', customerHourBefore({ ...booking, status: 'confirmed' }, IST('2026-10-17T09:00:00'))],
  ['customer service reminder', customerServiceReminder({
    id: 'r0000000-0000-4000-8000-000000002601', vehicleId: 'c0000000-0000-4000-8000-000000002602',
    kind: 'maintenance_wash', vendorName: booking.vendor.businessName,
  })],
  ['customer slot opened', customerSlotOpened(slotAlert, 'Marina Auto Spa', IST('2026-10-17T10:30:00'), NOW)],
  ['customer report reward', customerReportReward({ id: 'r1' }, '100.00')],
  // Bring your garage (21 Nov 2026): the garage's business name and the amount, nothing else.
  ['customer recommended garage joined', customerRecommendedGarageJoined({ id: 'rec1', vendorId: 'v1' }, garageJoinedPushWords('Marina Auto Spa'), false)],
  ['customer recommended garage joined, listed', customerRecommendedGarageJoined({ id: 'rec1', vendorId: 'v1' }, garageJoinedPushWords('Marina Auto Spa'), true)],
  ['customer referral credit', customerReferralCredit({ id: 'rec1' }, referralCreditPushWords('Marina Auto Spa', 500))],
  // Free redo claims (0051): never what anyone typed about it.
  ['garage claim to answer', garageClaimToAnswer(booking, 'g0000000-0000-4000-8000-000000003101', IST('2026-10-17T12:00:00'))],
  ['garage claim approved (no photos)', garageClaimApproved(booking, 'g1', 'no_photos')],
  ['garage claim approved (timed out)', garageClaimApproved(booking, 'g1', 'timed_out')],
  ['garage claim approved (Detlio)', garageClaimApproved(booking, 'g1', 'detlio')],
  ['garage claim refund instead', garageClaimDecided(booking, 'g1', 'refund')],
  ['garage claim not approved', garageClaimDecided(booking, 'g1', 'reject')],
  ['garage redo booked', garageRedoBooked({ ...booking, status: 'confirmed' }, NOW)],
  ['customer redo approved', customerClaimDecided(booking, 'redo')],
  ['customer redo refund', customerClaimDecided(booking, 'refund')],
  ['customer redo not approved', customerClaimDecided(booking, 'reject')],
  ['customer reward voucher', customerRewardVoucher({ id: 'v1', kind: 'shine', amount: '299.00' })],
  ['customer reward voucher (invite)', customerRewardVoucher({ id: 'v2', kind: 'referral', amount: '100.00' })],
  ['customer reward nudge', customerRewardNudge({ kind: 'wash_due', subjectKey: 'car:2026-10-01', words: washDueNudge(3, DEFAULT_REWARDS_SETTINGS) })],
  ['customer reward nudge (one away)', customerRewardNudge({ kind: 'one_away', subjectKey: 's1', words: oneAwayNudge(299) })],
  ['customer reward nudge (expiring)', customerRewardNudge({ kind: 'expiring', subjectKey: 'voucher:v1', words: expiringNudge('voucher', { amount: 299, lastDay: '2026-10-24' }) })],
  // Repair & bodywork quotes (0075): nothing the customer typed, no car, no place.
  ['garage new repair quote', garageNewRepairQuote({ id: 'q0000000-0000-4000-8000-000000007501', respondBy: IST('2026-10-16T20:00:00') }, NOW)],
  ['customer repair quote', customerRepairQuoteAnswered({ id: 'r0000000-0000-4000-8000-000000007502' }, { id: 'q1' }, 'Marina Auto Spa', { canDo: true, priceFrom: 4000, priceTo: 5500 })],
  ['customer repair quote declined', customerRepairQuoteAnswered({ id: 'r0000000-0000-4000-8000-000000007502' }, { id: 'q2' }, 'Marina Auto Spa', { canDo: false })],
  ['customer test', testMessage('customer')],
  ['garage test', testMessage('garage')],
]

describe('no notification carries personal data', () => {
  for (const [name, message] of ALL) {
    test(name, () => {
      const text = [message.title, message.body, message.url, message.tag].join(' | ')
      for (const word of PERSONAL) expect(text).not.toContain(word)
      // Opens a page of the app it came from, never another site.
      expect(message.url.startsWith('/')).toBe(true)
      expect(message.url.startsWith('//')).toBe(false)
      // Passes the brand's copy rules, like every customer-facing line.
      expect(bannedPhraseIn(`${message.title} ${message.body}`)).toBeNull()
      expect(message.title.length).toBeGreaterThan(0)
      expect(message.ttlSeconds).toBeGreaterThanOrEqual(60)
    })
  }
})

describe('garage', () => {
  test('a new booking: service, time, type and how long to accept, urgently', () => {
    const message = garageNewBooking({ ...booking, respondBy: IST('2026-10-16T18:15:00') }, NOW, 15)
    expect(message.title).toBe('New booking · Exterior Wash + 1 more')
    expect(message.body).toBe('Sat 17 Oct, 10 AM · At garage — accept within 15 min')
    expect(message.url).toBe(`/bookings?tab=incoming#job-${booking.id}`)
    expect(message.urgency).toBe('high')
    // Not worth delivering after the slot has started.
    expect(message.ttlSeconds).toBeLessThanOrEqual((booking.scheduledAt.getTime() - NOW.getTime()) / 1000)
  })

  test('a deadline further off than the window names the time, as the job card does', () => {
    expect(acceptWithin(IST('2026-10-16T20:00:00'), 30, NOW)).toBe('accept by 8 PM')
    expect(acceptWithin(IST('2026-10-17T09:30:00'), 30, NOW)).toBe('accept by Sat 17 Oct, 9:30 AM')
    expect(acceptWithin(IST('2026-10-16T18:00:30'), 30, NOW)).toBe('accept within 1 min')
    expect(acceptWithin(null, 30, NOW)).toBeNull()
    expect(acceptWithin(IST('2026-10-16T17:00:00'), 30, NOW)).toBeNull()
    expect(garageNewBooking({ ...booking, respondBy: null }, NOW, 30).body).toContain('open Detlio to accept')
  })

  test('the 5-minute nudge counts what is left', () => {
    const message = garageRespondSoon(booking, IST('2026-10-16T18:25:00'))
    expect(message.title).toBe("Accept within 5 min or it's cancelled")
    expect(garageRespondSoon({ ...booking, respondBy: null }, NOW).title).toBe("Accept within 5 min or it's cancelled")
    expect(message.urgency).toBe('high')
  })

  test('a booking waiting for an answer rings the garage app: new, nudged, moved back to pending', () => {
    expect(garageNewBooking(booking, NOW, 30).ring).toBe(true)
    expect(garageRespondSoon(booking, IST('2026-10-16T18:20:00')).ring).toBe(true)
    expect(garageRescheduled({ ...booking, status: 'pending' }, IST('2026-10-17T09:00:00'), NOW, 30).ring).toBe(true)
    expect(garageRescheduled({ ...booking, status: 'confirmed' }, IST('2026-10-17T09:00:00'), NOW, 30).ring).toBeUndefined()
    expect(garageCustomerCancelled(booking).ring).toBeUndefined()
  })

  test('the re-ring says the new booking again with the time left now, and is not kept past a minute and a half', () => {
    const respondBy = IST('2026-10-16T18:30:00')
    const again = garageRingAgain({ ...booking, respondBy }, IST('2026-10-16T18:18:00'), 30)
    expect(again.title).toBe('New booking · Exterior Wash + 1 more')
    expect(again.body).toBe('Sat 17 Oct, 10 AM · At garage — accept within 12 min')
    expect(again.tag).toBe(`booking:${booking.id}`)
    expect(again.ring).toBe(true)
    expect(again.urgency).toBe('high')
    expect(again.ttlSeconds).toBe(90)
  })

  test('a reschedule back to pending asks for an answer; an accepted one does not', () => {
    const pending = garageRescheduled({ ...booking, status: 'pending' }, IST('2026-10-17T09:00:00'), NOW, 30)
    expect(pending.body).toContain('was Sat 17 Oct, 9 AM')
    expect(pending.body).toContain('accept within 30 min')
    expect(pending.url).toContain('tab=incoming')
    const confirmed = garageRescheduled({ ...booking, status: 'confirmed' }, IST('2026-10-17T09:00:00'), NOW, 30)
    expect(confirmed.body).not.toContain('accept')
    expect(confirmed.url).toContain('tab=upcoming')
  })
})

describe('customer: the same words as Updates', () => {
  test('accepted', () => {
    const message = customerAccepted(booking)
    expect(message.title).toBe('Marina Auto Spa accepted your booking')
    expect(message.body).toBe('Exterior Wash + 1 more · Sat 17 Oct, 10 AM')
    expect(message.url).toBe(`/bookings/${booking.id}`)
  })

  test('declined says the refund due only when there is one', () => {
    expect(customerDeclined(booking, '799.00').body).toBe('Sat 17 Oct, 10 AM. Refund due: ₹799')
    expect(customerDeclined(booking, null).body).toBe('Sat 17 Oct, 10 AM')
    // 0066: a booking the garage had accepted, then cancelled.
    expect(customerGarageCancelled(booking, '799.00').title).toBe('Marina Auto Spa cancelled your booking')
    expect(customerGarageCancelled(booking, null).body).toBe('Sat 17 Oct, 10 AM')
  })

  test('extra work names the amount, never the garage’s description', () => {
    const message = customerExtraWorkRequested(booking, '500.00')
    expect(message.title).toBe('Marina Auto Spa asks for extra work: ₹500')
  })

  test('completed asks for a rating; pickup & drop says the car is back', () => {
    expect(customerCompleted(booking).body).toBe('How was it? Rate your wash at Marina Auto Spa')
    expect(customerCompleted({ ...booking, bookingType: 'pickup' }).title).toBe('Your car is back')
  })

  test('job photos (0045): before photos when the work starts, after photos with completion', () => {
    const before = customerBeforePhotos(booking)
    expect(before.title).toBe("Your car's before photos are in")
    expect(before.body).toBe('Marina Auto Spa has started work. See them on your booking.')
    expect(before.url).toBe(`/bookings/${booking.id}`)
    expect(before.category).toBe('booking_update')
    expect(customerCompleted(booking, { afterPhotos: true }).title).toBe('Your car is done — see the after photos')
    expect(customerCompleted({ ...booking, bookingType: 'pickup' }, { afterPhotos: true }).title).toBe(
      'Your car is back — see the after photos'
    )
    // One notification at completion, whichever it is.
    expect(customerCompleted(booking, { afterPhotos: true }).tag).toBe(customerCompleted(booking).tag)
  })

  test('complaints open My complaints, by number only', () => {
    const message = customerComplaint({ id: 'c1', number: 123 }, 'resolved')
    expect(message.title).toBe('Complaint C-000123 resolved — see our answer')
    expect(message.url).toBe('/profile#my-complaints')
  })

  test('reminders are reminders, for the Reminders switch', () => {
    const dayBefore = customerDayBefore(booking, NOW)
    expect(dayBefore.title).toBe('Your booking is tomorrow')
    expect(dayBefore.body).toBe('Marina Auto Spa · 10 AM')
    expect(dayBefore.category).toBe('reminder')
    const hourBefore = customerHourBefore({ ...booking, bookingType: 'pickup' }, IST('2026-10-17T09:00:00'))
    expect(hourBefore.body).toBe('Marina Auto Spa collects your car at 10 AM')
    expect(hourBefore.category).toBe('reminder')
    // An hour before, it is no use once the slot has started.
    expect(hourBefore.ttlSeconds).toBe(3600)
    expect(customerHourBefore({ ...booking, bookingType: 'doorstep' }, NOW).body).toBe('Marina Auto Spa comes to you at 10 AM')
  })

  test('every booking message is booking news, for the Booking updates switch', () => {
    for (const [name, message] of ALL) {
      if (name.includes('day before') || name.includes('hour before') || name.includes('test')) continue
      if (name.includes('service reminder')) continue
      // Detlio Rewards (0050) only; a bypass report's ₹100 credit (0052) is booking news.
      if (name.startsWith('customer reward ')) continue
      // An area's news (0062) is a reminder; requests are booking news.
      if (name.startsWith('customer area ')) continue
      // A recommended garage joining is area news too; its credit landing is booking news, like a report's.
      if (name.startsWith('customer recommended garage joined')) continue
      expect(message.category).toBe('booking_update')
    }
  })

  test('an area’s news (0062) is a reminder; a request’s yes is urgent and opens the requests page', () => {
    for (const [name, message] of ALL) {
      if (name.startsWith('customer area ')) expect(message.category).toBe('reminder')
    }
    const yes = customerRequestAccepted(request, 'Marina Auto Spa', IST('2026-10-17T10:00:00'), IST('2026-10-16T20:00:00'), NOW)
    expect(yes.title).toBe('Marina Auto Spa can come!')
    expect(yes.body).toBe('Sat 17 Oct, 10 AM. Confirm and pay by 8 PM to keep it.')
    expect(yes.urgency).toBe('high')
    expect(yes.url).toBe('/requests')
    expect(garageNewRequest(request, '3.9 km beyond your 5 km', IST('2026-10-16T20:00:00'), NOW).body).toBe(
      'Tomorrow 9–12 · 3.9 km beyond your 5 km — answer by 8 PM'
    )
  })

  test('rewards (0050) are reminders, for the Reminders switch, and open the app', () => {
    for (const [name, message] of ALL) {
      if (!name.startsWith('customer reward ')) continue
      expect(message.category).toBe('reminder')
    }
    const voucher = customerRewardVoucher({ id: 'v1', kind: 'shine', amount: '399.00' })
    expect(voucher.title).toBe('Your Shine Card is full')
    expect(voucher.body).toBe('₹399 off your next booking is ready.')
    expect(voucher.url).toBe('/profile/rewards')
    const nudge = customerRewardNudge({ kind: 'wash_due', subjectKey: 'x', words: washDueNudge(3, DEFAULT_REWARDS_SETTINGS) })
    expect(nudge.title).toBe("Your car's due a wash")
    expect(nudge.body).toBe('This one earns stamp 4 of 5.')
    expect(nudge.url).toBe('/garages')
  })

  test('a coating or detailing follow-up is a reminder, opens the car, and never names it', () => {
    const message = customerServiceReminder({
      id: 'r1', vehicleId: 'car-1', kind: 'coating_check', vendorName: 'Marina Auto Spa',
    })
    expect(message.title).toBe('Coating check-up')
    expect(message.body).toBe('12 months since your coating at Marina Auto Spa. Book it in Detlio.')
    expect(message.category).toBe('reminder')
    expect(message.url).toBe('/profile/cars/car-1')
    expect(message.tag).toBe('service_reminder:r1')
  })
})

describe('slot alerts (0047)', () => {
  test("a freed time: the garage, the day and the time; checkout opens on that day, in that mode", () => {
    const message = customerSlotOpened(slotAlert, 'Marina Auto Spa', IST('2026-10-17T10:30:00'), NOW)
    expect(message.title).toBe('A slot opened at Marina Auto Spa')
    expect(message.body).toBe('Sat 17 Oct — 10:30 AM. Book before it goes.')
    expect(message.url).toBe(
      `/book/${slotAlert.vendorId}?service=${slotAlert.serviceIds.join('%2C')}&date=2026-10-17&mode=doorstep`
    )
    expect(message.tag).toBe(`slot_alert:${slotAlert.id}`)
    // The Booking updates switch, and wanted now: someone else may take it.
    expect(message.category).toBe('booking_update')
    expect(message.urgency).toBe('high')
    expect(message.ttlSeconds).toBeLessThanOrEqual((IST('2026-10-17T10:30:00').getTime() - NOW.getTime()) / 1000)
  })

  test('at the garage is the default and is not spelled out', () => {
    const message = customerSlotOpened({ ...slotAlert, bookingType: 'dropin' }, 'Marina Auto Spa', IST('2026-10-17T10:30:00'), NOW)
    expect(message.url).not.toContain('mode=')
  })
})

describe('free redo claims (0051)', () => {
  test("the garage's claim to answer says by when, and that silence approves it", () => {
    const message = garageClaimToAnswer(booking, 'claim-1', IST('2026-10-17T12:00:00'))
    expect(message.title).toBe('Redo claim to answer · Exterior Wash + 1 more')
    expect(message.body).toBe('Answer by Sat 17 Oct, 12 PM. No answer means a free redo.')
    expect(message.url).toBe('/guarantee#claim-claim-1')
    expect(message.urgency).toBe('high')
  })

  test('the free redo booked shows on the garage job list at ₹0', () => {
    const message = garageRedoBooked({ ...booking, status: 'confirmed' }, NOW)
    expect(message.body).toContain('₹0')
    expect(message.url).toBe(`/bookings?tab=upcoming#job-${booking.id}`)
  })

  test("the customer's decisions open the booking", () => {
    expect(customerClaimDecided(booking, 'redo')).toMatchObject({
      title: 'Free redo approved',
      body: 'Pick a time at Marina Auto Spa.',
      url: `/bookings/${booking.id}`,
    })
    expect(customerClaimDecided(booking, 'reject').body).toBe('See why on your booking.')
  })
})

describe('a free wash that was not accepted in time (0062)', () => {
  test('promises no refund: nothing was charged, the free wash is back', () => {
    const body = customerNotAcceptedInTime(booking, { nothingPaid: true }).body
    expect(body).toContain('Nothing was charged')
    expect(body).not.toContain('refund')
  })
})

describe('repair & bodywork quotes (0075)', () => {
  test('the garage is told to watch the video and by when; the customer gets the estimate', () => {
    const asked = garageNewRepairQuote({ id: 'q1', respondBy: IST('2026-10-16T20:00:00') }, NOW)
    expect(asked.title).toBe('New repair quote request')
    expect(asked.body).toBe('Watch the video and answer by 8 PM')
    expect(asked.url).toBe('/requests#repair-q1')
    expect(asked.urgency).toBe('high')
    const quoted = customerRepairQuoteAnswered({ id: 'r1' }, { id: 'q1' }, 'Marina Auto Spa', { canDo: true, priceFrom: 4000, priceTo: 5500 })
    expect(quoted.title).toBe('Marina Auto Spa sent a quote')
    expect(quoted.body).toBe('₹4,000–5,500 estimate. See it and book a visit; nothing to pay.')
    expect(quoted.url).toBe('/repair-quotes/r1')
    expect(customerRepairQuoteAnswered({ id: 'r1' }, { id: 'q2' }, 'Marina Auto Spa', { canDo: false }).title).toBe(
      "Marina Auto Spa can't do this repair"
    )
  })
})

describe('customer: bring your garage', () => {
  test('a recommended garage joined: its name, the ₹500 rule, the Reminders switch', () => {
    const message = customerRecommendedGarageJoined({ id: 'rec1', vendorId: 'v1' }, garageJoinedPushWords('Marina Auto Spa'), true)
    expect(message.title).toBe('Marina Auto Spa joined Detlio thanks to you')
    expect(message.body).toBe('Book them once to get ₹500.')
    expect(message.url).toBe('/garage/v1')
    expect(message.category).toBe('reminder')
    // Not listed yet (a garage that just signed up): the list, not a page customers can't open.
    expect(customerRecommendedGarageJoined({ id: 'rec1', vendorId: 'v1' }, garageJoinedPushWords('X'), false).url).toBe('/garages')
  })

  test('the credit landed: the amount and the garage, to Detlio credit', () => {
    const message = customerReferralCredit({ id: 'rec1' }, referralCreditPushWords('Marina Auto Spa', 500))
    expect(message.title).toBe('₹500 credit added')
    expect(message.body).toBe('Marina Auto Spa joined Detlio and you booked them. Thanks for bringing them in!')
    expect(message.url).toBe('/profile/credit')
    expect(message.tag).toBe('referral-credit:rec1')
  })
})
