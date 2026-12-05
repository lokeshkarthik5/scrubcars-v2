'use client'

import { use, useCallback, useEffect, useLayoutEffect, useRef, useState, Suspense } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  IconAlertCircle,
  IconArrowUpRight,
  IconCheck,
  IconChevronRight,
  IconClock,
  IconLoader2,
  IconLock,
  IconMapPin,
  IconPercentage,
  IconPlus,
  IconRefresh,
  IconShieldCheck,
  IconX,
} from '@tabler/icons-react'
import { toast } from 'react-toastify'
import { useQueryClient } from '@tanstack/react-query'
import { MainAction } from '@/components/main-action'
import { isHomeHubEnabled } from '@/lib/home-hub'
import { LEGAL_PATHS } from '@/lib/legal/routes'
import { currentMarketingContext, trackPurchase } from '@/lib/meta-pixel'
import {
  PaymentReceivedPanel,
  paymentReceivedText,
} from '@/components/payment-received-panel'
import {
  LocationPicker,
  type PickedLocation,
} from '@repo/ui/features/location-picker'
import { AppShell } from '@repo/ui/sc/app-shell'
import { ScButton } from '@repo/ui/sc/button'
import { ScInput } from '@repo/ui/sc/input'
import { ErrorState } from '@repo/ui/sc/empty-state'
import { ScSheet } from '@repo/ui/sc/modal'
import { Notice } from '@repo/ui/sc/notice'
import { OutsideCityLine, useGarageTownLine } from '@repo/ui/features/outside-city'
import { hasStarScore, mainGoogleRating } from '@repo/core/ratings'
import { DetlioMark, GoogleMapsText, GoogleMark } from '@repo/ui/sc/rating-marks'
import { useGuaranteeConfig } from '@repo/core/api/hooks/use-guarantee'
import { GUARANTEE_BADGE, GUARANTEE_SUMMARY } from '@repo/core/guarantee'
import { WhenPicker } from '@/components/checkout/when-picker'
import { PageHeader } from '@/components/ui/page-header'
import { formatClock } from '@repo/core/format'
import { money } from '@/lib/money'
import { serviceApproxNote, servicePriceText } from '@/lib/price'
import { bookingCarId } from '@/lib/booking-car'
import { linkedCarId } from '@repo/core/rescue'
import { guaranteeCovers } from '@/lib/guarantee-cover'
import { SlotAlertAsk } from '@/components/slot-alerts/slot-alert-ask'
import { slotKeys, useAvailableSlots } from '@repo/core/api/hooks/use-slots'
import { ScSwitch } from '@repo/ui/sc/switch'
import { Odometer } from '@repo/ui/finish/odometer'
import { RedLight } from '@repo/ui/finish/red-light'
import { replay } from '@repo/ui/finish/motion'
import { ModeSwitch } from '@/components/mode-switch'
import { NumberPlate } from '@/components/moments/number-plate'
import {
  claimPicks,
  markPicksForBack,
  morphNavigate,
  picksRemembered,
} from '@/lib/view-transition'
import type { AppliedDiscount } from '@repo/core/api/discounts'
import {
  errorMessage,
  useValidateDiscount,
} from '@repo/core/api/hooks/use-discounts'
import { useMyRequest } from '@repo/core/api/hooks/use-booking-requests'
import { useAreaStatus } from '@repo/core/api/hooks/use-area'
import { istClock, istStartLabel } from '@repo/core/booking-requests'
import {
  createBookingIntent,
  getBookingIntentStatus,
  verifyPayment,
} from '@repo/core/api/payments'
import {
  confirmPayment,
  intentPollResult,
  realClock,
} from '@repo/core/payment-confirmation'
import {
  createAddress,
  createVehicle,
  getAddresses,
  updateAddress,
  updateProfile,
} from '@repo/core/api/users'
import {
  clearBookingDraft,
  draftSlotStillAhead,
  readBookingDraft,
  writeBookingDraft,
  type DraftAddress,
  type DraftCar,
} from '@repo/core/booking-draft'
import {
  CheckoutSignInCard,
  useCheckoutSignIn,
} from '@/components/checkout/checkout-sign-in'
import { GuestCarForm, draftCarReady } from '@/components/checkout/guest-car'
import { ApiError } from '@repo/core/api/client'
import { amountBucket } from '@repo/core/analytics-events'
import { track } from '@repo/core/analytics'
import { CHECKOUT_GARAGE_STALE_MS, garageQuery } from '@repo/core/api/hooks/use-vendors'
import { pickRequestedServices, unofferedMode } from '@repo/core/book-again'
import { getVendor } from '@repo/core/api/vendors'
import {
  openRazorpayCheckout,
  RazorpayReportedError,
} from '@repo/core/razorpay'
import { useUserStore } from '@repo/core/stores/user-store'
import { useAuthStore } from '@repo/core/stores/auth-store'
import { fill, msg, useT, useTn } from '@repo/core/i18n'
import {
  isLastingRefusal,
  livePendingCheckout,
  pendingCodeFor,
  usePendingCheckoutStore,
} from '@repo/core/stores/pending-checkout-store'
import { invalidateHome } from '@repo/core/api/hooks/use-home'
import {
  invalidateRewards,
  rewardsEnabled,
  useRewardsConfig,
  useRewardsSummary,
} from '@repo/core/api/hooks/use-rewards'
import {
  invalidateCoupons,
  useMyCoupons,
} from '@repo/core/api/hooks/use-coupons'
import { couponsForCheckout } from '@/lib/coupons'
import { rewardRupees } from '@repo/core/rewards'
import {
  giftsEnabled,
  invalidateGiftData,
  useGiftsConfig,
  useMyCredit,
} from '@repo/core/api/hooks/use-gifts'
import { checkoutCreditSplit } from '@/lib/gifts'
import { useNow } from '@repo/core/hooks/use-now'
import {
  BOOKING_TYPE_LABELS,
  bookingTypeParam,
  offeredBookingTypes,
  parseBookingType,
  resolveBookingType,
  noticeSentence,
} from '@repo/core/booking-types'
import {
  PICKUP_RESPONSIBILITY_LINE,
  insidePickupReach,
  pickupFeeLabel,
} from '@repo/core/pickup'
import { usePickupFeeConfig } from '@repo/core/api/hooks/use-pickup-fee'
import {
  CONVENIENCE_FEE_LABEL,
  PICKUP_FEE_FULL_LINE,
  PICKUP_FEE_REFUND_LINE,
  pickupLineLabel,
} from '@repo/core/pickup-fee'
import { addressPickupFee } from '@repo/core/pickup-fee-customer'
import type { Address, BookingType, Service, Vendor } from '@repo/core/types'
import { isNoFeeInspection, resolveServiceAmount } from '@repo/core/pricing'
import { checkoutAgreement } from '@repo/core/inspection-booking'
import { Figures } from '@repo/ui/sc/figures'
import { TierChip } from '@repo/ui/features/tier-medal'
import { VEHICLE_TIERS } from '@repo/core/vehicles'
import { knownDurationTotal } from '@repo/core/service-duration'
import { addOnsAfterRemoving, jobSummary } from '@repo/core/add-ons'
import type { AddOn } from '@repo/core/api/add-ons'
import { AddOnMark } from '@repo/ui/sc/add-on-mark'
import { CheckoutAddOns } from '@/components/checkout/checkout-add-ons'
import {
  APP_TIMEZONE,
  cn,
  formatDuration,
} from '@repo/core/utils'

// Sheets closed on arrival are loaded after the page, not with it: they are
// out of the first load's JavaScript, and on the page well before anyone can
// tap what opens them. Client-only, since closed they render nothing anyway.
const AddCarSheet = dynamic(
  () => import('@repo/ui/features/add-car-sheet').then((m) => m.AddCarSheet),
  { ssr: false }
)
const AddAddressSheet = dynamic(
  () => import('@/components/add-address-sheet').then((m) => m.AddAddressSheet),
  { ssr: false }
)

/**
 * What checkout can still be waiting on, in the order the page asks for it.
 * `address` and `pin` are for doorstep and pickup & drop; `outside` is a
 * pickup address the garage does not collect from; `unpriced` is a service
 * the garage has not priced for the chosen car, which only shows once a car
 * is picked.
 */
type CheckoutStep =
  | 'slot'
  | 'car'
  | 'address'
  | 'pin'
  | 'outside'
  | 'unpriced'
  | 'signin'
  | 'name'

/**
 * A guest's car and address (0062), kept on the phone until they sign in,
 * stand in the selection under these ids until they are saved to the account
 * at Pay. Never sent to the API as ids.
 */
const DRAFT_CAR = 'draft-car'
const DRAFT_ADDRESS = 'draft-address'

/** The IST day (YYYY-MM-DD) of an ISO time, for opening the picker on it. */
function istDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: APP_TIMEZONE })
}

/** "a doorstep visit", as the mode-withdrawn notice ends its sentence. */
const BOOKED_AS: Record<BookingType, string> = {
  dropin: msg('at the garage'),
  doorstep: msg('a doorstep visit'),
  pickup: msg('pickup & drop'),
}

function BookContent({ vendorId }: { vendorId: string }) {
  const t = useT()
  const tn = useTn()
  const router = useRouter()
  const searchParams = useSearchParams()
  // Comma-separated, in the order they were added on the garage page.
  const serviceIdsParam = searchParams.get('service')
  // The add-ons picked with them (0068), when a draft is resumed.
  const addOnIdsParam = searchParams.get('addons')
  // At garage, Doorstep or Pickup & drop, as chosen on home or the garage
  // page. Absent means no choice was made, which checkout takes as At garage.
  const modeParam = searchParams.get('mode')
  // The saved address to open on, from Book again on a doorstep or pickup &
  // drop booking. Used only if it is still one of the customer's addresses.
  const addressParam = searchParams.get('address')
  // An offer code from Home: a garage's own offer rides in the link
  // (/garage/:id?code= passes it on); a Detlio-wide one, and the car picked
  // on Home, come from the pending-checkout store.
  const codeParam = searchParams.get('code')?.trim().toUpperCase() || null
  // The day to open the picker on: a slot alert's notification (0047) links
  // here with the day a time opened.
  const dateParam = searchParams.get('date')
  // A time picked on a garage card's "Next free" row (customer UI round,
  // Nov 2026): checkout opens on its day with it chosen, as long as it is
  // still ahead, and lets it go with the usual toast if it has been taken.
  const slotParam = searchParams.get('slot')
  // The car a link names: the rescue's time (other-garages-card.tsx) opens
  // on the cancelled booking's car, the one its "Same job" price was for,
  // whatever the default car is. Used while it is still one of theirs.
  const carParam = searchParams.get('car')
  // Customer reach (0062): "Confirm & pay" on a request the garage accepted
  // opens checkout on it. Its car, address and time are the garage's yes,
  // shown fixed; its travel fee is a line of its own; the server books it
  // only if it is still accepted and exactly this.
  const requestParam = searchParams.get('request')
  // A garage's pay link to its own customer (0087): signed by the API, passed
  // through untouched at payment. It changes only what Detlio charges the
  // garage (an online payment fee instead of commission), never the price;
  // a stale or tampered one is just a normal booking.
  const ownLinkParam = searchParams.get('own')?.trim() || null
  // Signed in, or a guest (customer reach, 0062): a guest chooses everything
  // here and signs in inside the page at "Confirm". AppProvider renders this
  // page only once the session is known, so this is settled on first render.
  const authUser = useAuthStore((s) => s.user)
  const isGuest = !authUser
  const myRequest = useMyRequest(requestParam && authUser ? requestParam : null)
  const acceptedRequest =
    myRequest.data && myRequest.data.state === 'accepted' && myRequest.data.garage.id === vendorId
      ? myRequest.data
      : null
  const requestMode = acceptedRequest !== null
  const travelFee = acceptedRequest?.travelFee ?? 0
  // A booking started here before on this phone (this garage, the last day):
  // its time, car and address come back (@repo/core/booking-draft). Read
  // once, on arrival.
  const [restored] = useState(() => {
    const draft = readBookingDraft()
    return draft && draft.vendorId === vendorId ? draft : null
  })
  // The guest's car and address, until they are saved to the account at Pay.
  const [draftCar, setDraftCar] = useState<DraftCar | null>(
    () => restored?.car ?? null
  )
  const [draftAddress, setDraftAddress] = useState<DraftAddress | null>(
    () => restored?.address ?? null
  )
  // Whether this checkout keeps a draft on the phone: it began signed out,
  // or continues one. A signed-in customer's ordinary checkout does not.
  const [keepsDraft] = useState(() => isGuest || restored !== null)
  const vehicles = useUserStore((s) => s.vehicles)
  const addresses = useUserStore((s) => s.addresses)
  const profile = useUserStore((s) => s.profile)
  const fetchVehicles = useUserStore((s) => s.fetchVehicles)
  const fetchAddresses = useUserStore((s) => s.fetchAddresses)
  const fetchProfile = useUserStore((s) => s.fetchProfile)

  const [vendor, setVendor] = useState<Vendor | null>(null)
  // The garage page's line once more above Pay, only for a garage outside
  // the customer's city (0070).
  const townLine = useGarageTownLine(vendor)
  const [selectedServices, setSelectedServices] = useState<Service[]>([])
  // The garage's add-ons, and those picked: services stay `selectedServices`,
  // so nothing that means "a service" can count an add-on (0068).
  const [garageAddOns, setGarageAddOns] = useState<AddOn[]>([])
  const [pickedAddOnIds, setPickedAddOnIds] = useState<string[]>([])
  // Each of the garage's services' category, by id: a package's members are
  // looked up here to tell whether the Guarantee covers it.
  const [categoryById, setCategoryById] = useState<Record<string, string>>({})
  // Detlio Guarantee (0051): the checkout badge shows only while it is on.
  const guaranteeOn = useGuaranteeConfig().data?.enabled === true
  // Set when the link asked for services the garage no longer sells (Book
  // again on an old booking, a tab left open), so the page can say why the
  // cart is shorter than what was asked for.
  const [servicesDropped, setServicesDropped] = useState(false)
  // Why the garage's services could not be loaded: it is not listed any more
  // (the API's 404), or the request failed. Either beats a checkout that sits
  // empty with nothing to book.
  const [loadProblem, setLoadProblem] = useState<'gone' | 'failed' | null>(null)
  // Bumped by Retry to load the garage again.
  const [loadAttempt, setLoadAttempt] = useState(0)
  // Read once, on arrival, like the draft: the card's time wins over one
  // left from an earlier visit, being the newer choice.
  const [linkedSlot] = useState<string | null>(() => {
    const at = slotParam ? Date.parse(slotParam) : Number.NaN
    return Number.isFinite(at) && at > Date.now() ? new Date(at).toISOString() : null
  })
  const [pickedSlot, setSelectedSlot] = useState<string | null>(
    () => linkedSlot ?? draftSlotStillAhead(restored?.slot ?? null, Date.now())
  )
  // An accepted request's start (0062) is the garage's yes, never picked here.
  const selectedSlot = acceptedRequest?.acceptedStartAt ?? pickedSlot
  // The picker opens on a continued booking's day, so its time shows chosen.
  const [restoredDay] = useState(() =>
    selectedSlot ? istDay(selectedSlot) : null
  )
  const queryClient = useQueryClient()
  const [pickedVehicle, setPickedVehicle] = useState<string | null>(null)
  const [pickedAddress, setPickedAddress] = useState<string | null>(null)
  // Set while an address saved without a pin is being given one, inline.
  const [pinningAddress, setPinningAddress] = useState(false)
  // Addresses the server said this garage does not collect from
  // (OUTSIDE_PICKUP_RADIUS), whatever the early check below thought.
  const [refusedAddressIds, setRefusedAddressIds] = useState<string[]>([])
  const [chosenType, setChosenType] = useState<BookingType | null>(() =>
    parseBookingType(modeParam)
  )
  const [loading, setLoading] = useState(false)
  const bookingLockRef = useRef(false)
  // Set the moment Razorpay reports the money taken, and never cleared: from
  // then on this screen confirms that payment and cannot start another. The
  // ref is what the Pay handler checks, so no render timing can let a second
  // tap through; the state is what the footer draws.
  const paidRef = useRef(false)
  const [paid, setPaid] = useState<{
    paymentId: string
    /** confirming → (booked, and gone) | unconfirmed | failed */
    phase: 'confirming' | 'unconfirmed' | 'failed'
    refundMessage?: string
  } | null>(null)

  // Where the bottom button takes the customer when a step is still missing.
  // Headings rather than whole sections, so focus lands on something with a
  // name; the slot picker owns its headings, so its wrapper stands in.
  const slotStepRef = useRef<HTMLElement>(null)
  const carStepRef = useRef<HTMLHeadingElement>(null)
  const addressStepRef = useRef<HTMLHeadingElement>(null)
  const pinStepRef = useRef<HTMLParagraphElement>(null)
  const summaryStepRef = useRef<HTMLHeadingElement>(null)
  const signInStepRef = useRef<HTMLHeadingElement>(null)

  // What is typed vs what is actually applied. Kept apart so a keystroke never
  // re-queries — only pressing Apply does.
  const [promoInput, setPromoInput] = useState('')
  // The coupon field starts closed — a row to tap, not a form to ignore.
  const [promoOpen, setPromoOpen] = useState(false)
  const [addCarOpen, setAddCarOpen] = useState(false)
  const [addAddressOpen, setAddAddressOpen] = useState(false)
  // Stored with the exact cart and vehicle it was validated against. Those
  // decide the subtotal, so a code checked against one basket says nothing
  // about another — removing a service can drop the total below the code's
  // minimum. See `appliedDiscount` below.
  const [appliedPromo, setAppliedPromo] = useState<{
    discount: AppliedDiscount
    serviceKey: string
    vehicleId: string
  } | null>(null)
  // The request lifecycle (pending, error) is the mutation's; `appliedPromo`
  // above is ours, because "which code did the customer commit to" is client
  // state, not a server response.
  const applyPromo = useValidateDiscount()
  // Detlio credit (0049): on by default whenever there is some to use. The
  // row only exists while gifts are on and the balance is above zero.
  const [creditSwitchOn, setCreditSwitchOn] = useState(true)

  // Sign-in inside checkout (0062): the number, the code and, for a new
  // number, a name. Opened early by "Have an account? Sign in", or shown at
  // "Confirm" once everything else is chosen.
  const signIn = useCheckoutSignIn()
  const [signInOpen, setSignInOpen] = useState(false)
  // Saving the guest's car and address to the account, before paying.
  const [savingDraft, setSavingDraft] = useState(false)
  // Signed in on this page: the card then says so, and offers "Use saved".
  const [signedInHere, setSignedInHere] = useState(false)
  // The name an account without one gives here (needsName).
  const [profileName, setProfileName] = useState('')
  // Saved once each, so a second Pay after a failed one never makes a second car.
  const savedDraftCarId = useRef<string | null>(null)
  const savedDraftAddressId = useRef<string | null>(null)
  // Held from Pay's first tap until its save (and code check) is done.
  const savingDraftRef = useRef(false)
  // Set from Verify until what follows it (reading the account, paying) is
  // done: Pay waits, so the guest's car is never saved twice.
  const finishingSignInRef = useRef(false)
  const [finishingSignIn, setFinishingSignIn] = useState(false)

  // What Home handed over (@repo/core/stores/pending-checkout-store): only
  // this account's, only while the offer still runs, and only a code that can
  // work at this garage. Read, never trusted: the code is validated like a
  // typed one.
  const userId = useAuthStore((s) => s.user?.id)
  const giftsConfig = useGiftsConfig()
  const giftsOn = giftsEnabled(giftsConfig.data)
  const myCredit = useMyCredit(giftsOn && !!userId)
  // Detlio Rewards (0050): the customer's vouchers, offered as one tap under
  // the coupon row. A voucher is a promo code that only they can use; it goes
  // through the same check and booking write as any code.
  const rewardsConfig = useRewardsConfig()
  const rewardsSummary = useRewardsSummary(
    rewardsEnabled(rewardsConfig.data) && !!userId
  )
  const rewardVouchers = (rewardsSummary.data?.vouchers ?? []).filter(
    (v) => v.code
  )
  // Printed coupons (0056): the customer's ready coupon vouchers, offered
  // the same way, whether or not Rewards is on.
  const myCoupons = couponsForCheckout(useMyCoupons(!!userId).data)
  // A zone's free wash (0062), ready since its launch: one tap, the same
  // check as a typed code (car washes only, the server decides).
  const freeWashes = (useAreaStatus({ enabled: !!userId }).data?.signups ?? [])
    .map((signup) => (signup.freeWashReady ? { area: signup.zone.name, ...signup.freeWashReady } : null))
    .filter((wash): wash is { area: string; code: string; amount: number; endsAt: string } => wash !== null)
  const pending = usePendingCheckoutStore((s) => s.pending)
  const forgetPendingCode = usePendingCheckoutStore((s) => s.forgetCode)
  const clearPending = usePendingCheckoutStore((s) => s.clear)
  const now = useNow()
  const livePending = livePendingCheckout(pending, { userId, now })
  // Set by Remove, or by the customer applying a code of their own: from then
  // on Home's code stays out of this checkout.
  const [offerDropped, setOfferDropped] = useState(false)
  // A code from the store that the server refused for good (expired, used
  // up): forgotten there, so the next garage's checkout does not bring it
  // back, but still named here until the customer removes it, so the reason
  // stays on the page rather than vanishing with the store's copy.
  const [refusedOffer, setRefusedOffer] = useState<string | null>(null)
  const offerCode = offerDropped
    ? null
    : (codeParam ?? pendingCodeFor(livePending, vendorId) ?? refusedOffer)
  // The cart, car and code Home's code was last checked against, so it is
  // checked once per change and never twice for the same one.
  const offerCheckedFor = useRef<string | null>(null)

  useEffect(() => {
    // A run overtaken by the next one (the link changed, Retry, or Strict
    // Mode's second pass in development) must not write its answer over the
    // newer one, nor redirect the customer a second time.
    let cancelled = false
    // The garage page's own query (the garage, its services and its
    // packages, fetched together): from the cache when Book Now was tapped on
    // it under a minute ago, so checkout opens at once on the catalogue the
    // customer picked from, and fetched otherwise. Packages come with the
    // plain services because a package is a bookable line like any other,
    // and `/services` deliberately excludes them. Without them, a customer
    // who added a package on the garage page arrived here with nothing
    // selected.
    // Taken as current for five minutes here (speed fix 10), so checkout
    // opens at once from a garage page the customer has been reading.
    queryClient.fetchQuery({ ...garageQuery(vendorId), staleTime: CHECKOUT_GARAGE_STALE_MS }).then(
      (garage) => {
        if (cancelled) return
        // Not listed (a 404 on any of the three): the garage page's answer.
        if (garage === null) {
          setVendor(null)
          setLoadProblem('gone')
          return
        }
        setVendor(garage.vendor)
        setGarageAddOns(garage.addOns)
        setPickedAddOnIds((addOnIdsParam?.split(',') ?? []).filter((id) => garage.addOns.some((a) => a.id === id)))
        setCategoryById(
          Object.fromEntries(
            garage.services.map((service) => [service.id, service.category])
          )
        )
        const svcs = garage.services
        const catalogue: Service[] = [...garage.services, ...garage.packages]

        // Resolved in the order the ids arrived, not the order the catalogue
        // came back in: that order is the customer's, and it is what the
        // summary and the booking's line items preserve. Only services the
        // garage still sells: a withdrawn one is not in the catalogue.
        const { requested, picked } = pickRequestedServices(
          serviceIdsParam,
          catalogue
        )

        // Everything asked for has been withdrawn. Standing another service
        // in for it would book something the customer never chose, so they
        // pick again from what the garage sells now. The garage page says why
        // (`withdrawn`), on the page rather than in a toast that could close
        // before the page it is about has even loaded.
        if (requested.length > 0 && picked.length === 0) {
          const next = new URLSearchParams({ withdrawn: '1' })
          const mode = parseBookingType(modeParam)
          const modeQuery = mode ? bookingTypeParam(mode) : null
          if (modeQuery) next.set('mode', modeQuery)
          router.replace(`/garage/${vendorId}?${next.toString()}`)
          return
        }

        setServicesDropped(picked.length < requested.length)
        // Landing here with no service at all (a shared link) still has to
        // book something, so the first service stands in — as it did when
        // this screen only ever handled one.
        setSelectedServices(picked.length > 0 ? picked : svcs.slice(0, 1))
      },
      (error: unknown) => {
        if (cancelled) return
        setLoadProblem(
          error instanceof ApiError && error.status === 404 ? 'gone' : 'failed'
        )
      }
    )
    return () => {
      cancelled = true
    }
  }, [vendorId, serviceIdsParam, addOnIdsParam, modeParam, router, loadAttempt, queryClient])

  // The account's cars, addresses and name, once there is an account: on
  // arrival when signed in, or as soon as a guest signs in here. A guest has
  // none to read, and asking would sign them out (a 401 ends the session).
  const signedIn = !isGuest
  useEffect(() => {
    if (!signedIn) return
    void fetchVehicles().catch(() => undefined)
    void fetchAddresses().catch(() => undefined)
    void fetchProfile().catch(() => undefined)
  }, [signedIn, fetchVehicles, fetchAddresses, fetchProfile])

  // The car is picked for the customer (F1): the one they had on screen on
  // Home when they tapped Book a wash or an offer (if it is still saved),
  // else their default car, else their only car. A tap on another car
  // changes it.
  //
  // Derived rather than written back by an effect, for the same reason
  // `appliedDiscount` below is: there is no render where the selection is
  // still empty, and nothing has to re-fire when the car list arrives.
  // The shared rule (lib/booking-car.ts), the same one the garage page
  // priced with, so the price quoted there is the price charged here.
  //
  // A guest's car (0062), once it has its names, is the selection
  // (DRAFT_CAR); after sign-in it stays chosen until they tap a saved one
  // ("Use saved"), and is saved to the account at Pay.
  const carDraftReady = draftCarReady(draftCar)
  const selectedVehicle = isGuest
    ? carDraftReady
      ? DRAFT_CAR
      : null
    : (acceptedRequest?.vehicleId ??
      pickedVehicle ??
      linkedCarId(vehicles, carParam) ??
      (carDraftReady
        ? DRAFT_CAR
        : bookingCarId(vehicles, livePending?.vehicleId)))
  /** The selected car as the API knows it: null while it is the guest's draft. */
  const savedVehicleId = selectedVehicle === DRAFT_CAR ? null : selectedVehicle
  const selectedVehicleRecord = vehicles.find((v) => v.id === savedVehicleId)
  const selectedVehicleLabel = selectedVehicleRecord
    ? `${selectedVehicleRecord.make} ${selectedVehicleRecord.model}`.trim()
    : null

  // Derived rather than set when the garage loads, for the same reason the car
  // is: the choice carried in from the garage page stands unless this garage
  // cannot do it, and there is no render where the toggle shows the wrong one.
  // An accepted request's mode (0062) is the one the garage said yes to.
  // Ask for pickup (0079) may be a yes from a garage that doesn't list
  // pickup at all: the yes is the mode, whatever the garage lists.
  const bookingType = acceptedRequest ? acceptedRequest.bookingType : resolveBookingType(chosenType, vendor)
  // The mode asked for, when this garage no longer offers it: Book again on
  // a doorstep job at a garage that has since stopped travelling, or one that
  // stopped collecting while the customer was here (PICKUP_NOT_OFFERED).
  // Checkout books the mode the garage does offer, and says so up top.
  const modeWithdrawn = requestMode ? null : unofferedMode(chosenType, vendor)
  // The switch, when the garage offers more than one mode.
  const modeOptions = vendor
    ? offeredBookingTypes(vendor).map((value) => ({
        value,
        label: t(BOOKING_TYPE_LABELS[value]),
      }))
    : []

  // Checkout opened with something in the cart: once per visit to this page.
  const checkoutSeen = useRef(false)
  const serviceCount = selectedServices.length
  useEffect(() => {
    if (checkoutSeen.current || !vendor || serviceCount === 0) return
    checkoutSeen.current = true
    track('checkout_start', { vendorId, mode: bookingType, serviceCount })
  }, [vendor, vendorId, bookingType, serviceCount])

  // A time picked (not the picker letting one go). Stable, since the picker
  // lists it among its effect's dependencies.
  const pickSlot = useCallback(
    (scheduledAt: string | null) => {
      setSelectedSlot(scheduledAt)
      if (scheduledAt) track('slot_select', { vendorId, mode: bookingType })
    },
    [vendorId, bookingType]
  )
  const pickAddress = (addressId: string) => {
    setPickedAddress(addressId)
    track('address_select', { vendorId, mode: bookingType })
  }

  // Doorstep and pickup & drop. Unlike the car, the default *is* preselected:
  // the customer chose it as "where I am" in their profile, so re-asking adds
  // a step without adding a decision. Book again's address comes first, then
  // the default, then the only address when there is one.
  const isPickup = bookingType === 'pickup'
  const usesAddress = bookingType === 'doorstep' || isPickup
  const linkedAddress = addresses.some((a) => a.id === addressParam)
    ? addressParam
    : null
  // A guest's address (0062) stands in as DRAFT_ADDRESS, as their car does.
  const draftAddressRecord: Address | null = draftAddress
    ? {
        id: DRAFT_ADDRESS,
        label: draftAddress.label,
        address: draftAddress.address,
        pincode: '',
        lat: draftAddress.lat,
        lng: draftAddress.lng,
        isDefault: false,
      }
    : null
  const selectedAddress = !usesAddress
    ? null
    : isGuest
      ? draftAddress
        ? DRAFT_ADDRESS
        : null
      : (acceptedRequest?.addressId ??
        pickedAddress ??
        (draftAddress ? DRAFT_ADDRESS : null) ??
        linkedAddress ??
        addresses.find((a) => a.isDefault)?.id ??
        (addresses.length === 1 ? addresses[0].id : null))
  const selectedAddressRecord =
    selectedAddress === DRAFT_ADDRESS
      ? draftAddressRecord
      : (addresses.find((a) => a.id === selectedAddress) ?? null)
  // What the address step lists: the guest's own (0062), then, signed in,
  // the account's saved ones.
  const addressOptions: Address[] = [
    ...(draftAddressRecord ? [draftAddressRecord] : []),
    ...(isGuest ? [] : addresses),
  ]
  // The server refuses a doorstep booking against an address with no
  // coordinates (ADDRESS_LOCATION_REQUIRED) — it cannot check the garage's
  // travel radius without them — so the pin is asked for here rather than
  // letting checkout fail.
  //
  // 0,0 counts as no pin. Profile setup used to save it whenever location was
  // refused, and the server takes it as a real point in the Gulf of Guinea, so
  // those addresses failed the radius check at payment instead of being asked
  // for a pin here. Setup no longer writes it; this catches the ones it did.
  const addressNeedsPin =
    selectedAddressRecord != null &&
    (selectedAddressRecord.lat == null ||
      selectedAddressRecord.lng == null ||
      (selectedAddressRecord.lat === 0 && selectedAddressRecord.lng === 0))
  // Pickup & drop: whether the garage collects from an address. The early
  // check is straight-line km against the garage's pickup radius, so the
  // customer hears it at the address step rather than after Pay; the server
  // (OUTSIDE_PICKUP_RADIUS) has the last word, and an address it refused
  // stays refused here.
  const outsidePickup = (address: (typeof addresses)[number]) =>
    isPickup &&
    vendor != null &&
    (refusedAddressIds.includes(address.id) ||
      // 0,0 is no pin (see addressNeedsPin), not a point in the sea.
      (!(address.lat === 0 && address.lng === 0) &&
        insidePickupReach(vendor, address) === false))
  // An accepted request is outside the garage's own reach by design: the
  // garage said yes to it (the server checks the request instead).
  const addressOutside =
    !requestMode &&
    selectedAddressRecord != null &&
    !addressNeedsPin &&
    outsidePickup(selectedAddressRecord)
  // The way forward when this garage cannot collect: another mode it offers.
  const otherMode = vendor
    ? (offeredBookingTypes(vendor).find((type) => type !== 'pickup') ?? null)
    : null
  const outsideAdvice = otherMode
    ? t("This garage doesn't pick up from this address. Try another address or choose {mode}.", {
        mode: t(BOOKING_TYPE_LABELS[otherMode]),
      })
    : t("This garage doesn't pick up from this address. Try another address.")
  /**
   * Why a doorstep or pickup & drop booking cannot be paid for yet, if it
   * cannot.
   *
   * Named rather than a boolean because the CTA has to say which it is — the
   * bottom bar is always on screen, so an unexplained dead button is the one
   * outcome worse than no button at all. Same shape as `unpricedForVehicle`
   * below, which already disables and explains.
   */
  const addressBlocker: 'address' | 'pin' | 'outside' | null = !usesAddress
    ? null
    : selectedAddress == null
      ? 'address'
      : addressNeedsPin
        ? 'pin'
        : addressOutside
          ? 'outside'
          : null
  const addressReady = addressBlocker === null

  // Identifies the exact cart a code was validated against. Removing a service
  // changes it, which retires the code — the total it was checked against no
  // longer exists.
  // A request confirms exactly what the garage accepted: no add-ons (0068).
  const pickedAddOns = requestMode
    ? []
    : garageAddOns.filter((addOn) => pickedAddOnIds.includes(addOn.id))
  // Add-on lines travel in `serviceIds`, services first: price, code and
  // slot checks all read the whole job, and the server marks them by the row.
  const serviceIds = [
    ...selectedServices.map((service) => service.id),
    ...pickedAddOns.map((addOn) => addOn.id),
  ]
  const serviceKey = serviceIds.join(',')

  // Derived rather than cleared in an effect: if the customer changes the
  // services or the car, the applied code is simply not the applied code any
  // more. There is no render in between where a stale discount could be shown
  // or submitted.
  const appliedDiscount =
    appliedPromo &&
    appliedPromo.serviceKey === serviceKey &&
    appliedPromo.vehicleId === selectedVehicle
      ? appliedPromo.discount
      : null
  // A reward voucher applied shows by its name, not its code.
  const appliedReward = appliedDiscount
    ? rewardVouchers.find(
        (v) => v.code?.toUpperCase() === appliedDiscount.code.toUpperCase()
      )
    : undefined
  const appliedCoupon = appliedDiscount
    ? myCoupons.find(
        (c) => c.code.toUpperCase() === appliedDiscount.code.toUpperCase()
      )
    : undefined

  // The guest's body type prices the booking as soon as it is chosen,
  // before the car has its names.
  const selectedVehicleType =
    isGuest || selectedVehicle === DRAFT_CAR
      ? draftCar?.vehicleType
      : vehicles.find((v) => v.id === selectedVehicle)?.vehicleType
  // The tier drives the price for per-vehicle services, so the summary names
  // it — using the same labels the vendor priced against ("SUV / MUV", not "suv").
  const vehicleTierLabel = VEHICLE_TIERS.find(
    (tier) => tier.value === selectedVehicleType
  )?.label
  const vehicleTierWords = vehicleTierLabel ? t(vehicleTierLabel) : null

  // One priced line per service, in the customer's order. `amount` is null for
  // a per-vehicle service the garage has not priced for this car — the server
  // refuses such a booking rather than billing another tier's rate, so the
  // line is shown but the payment is blocked below.
  const lines = [...selectedServices, ...pickedAddOns].map((service) => ({
    service,
    amount: resolveServiceAmount(service, selectedVehicleType),
  }))
  const lineCount = lines.length
  /** "Foam wash + 2 add-ons" on one line. */
  const bookingSummary = jobSummary([
    ...selectedServices,
    ...pickedAddOns.map((addOn) => ({ name: addOn.name, isAddon: true })),
  ])

  const unpricedLines =
    selectedVehicleType != null
      ? lines.filter((line) => line.amount == null)
      : []
  const unpricedForVehicle = unpricedLines.length > 0

  /**
   * The first thing still missing before the customer can pay, or null when
   * nothing is.
   *
   * The bottom bar is on screen the whole time, so it names this step and
   * tapping it scrolls there. It used to read "Pay Now" from the first second,
   * disabled and faded, with nothing to say what it was waiting for.
   */
  // A guest's last step is signing in, inside the page (0062); an account
  // with no name yet (signed up, setup left half done) gives one here.
  const needsName = !isGuest && authUser?.name === 'User'
  const nextStep: CheckoutStep | null = !selectedSlot
    ? 'slot'
    : !selectedVehicle
      ? 'car'
      : (addressBlocker ??
        (unpricedForVehicle
          ? 'unpriced'
          : isGuest
            ? 'signin'
            : needsName && profileName.trim().length === 0
              ? 'name'
              : null))

  const stepLabels: Record<CheckoutStep, string> = {
    slot: t('Pick a time'),
    // "Choose" only when there is something to choose between; the step
    // itself says "Add a car" when the customer has none.
    car: vehicles.length === 0 ? t('Add your car') : t('Choose your car'),
    address: addressOptions.length === 0 ? t('Add your address') : t('Choose an address'),
    pin: t('Pin your address on the map'),
    outside: t('Choose another address'),
    unpriced: t('Remove the unpriced service'),
    signin:
      signIn.phase === 'phone'
        ? t('Enter your number to pay')
        : signIn.readyToVerify
          ? t('Tap Verify and pay above')
          : t('Enter the code we sent'),
    name: t('Add your name'),
  }

  // Scrolls to the step and puts focus on it, so a keyboard or screen-reader
  // user arrives there too. `preventScroll` keeps the focus call from cutting
  // the smooth scroll short with a jump; the step's scroll-margin keeps its
  // heading clear of the sticky top bar.
  const goToStep = (step: CheckoutStep) => {
    const target = {
      slot: slotStepRef,
      car: carStepRef,
      address: addressStepRef,
      pin: pinStepRef,
      outside: addressStepRef,
      unpriced: summaryStepRef,
      signin: signInStepRef,
      name: signInStepRef,
    }[step].current
    if (!target) return

    const reduceMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches
    target.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'start',
    })
    target.focus({ preventScroll: true })
    // Once there, the step nudges, so the eye finds what the button named
    // (§6). The section it heads, or the step itself.
    const nudged: HTMLElement = target.closest('section') ?? target
    window.setTimeout(
      () => {
        nudged.classList.remove('bk-nudge')
        void nudged.offsetWidth
        nudged.classList.add('bk-nudge')
      },
      reduceMotion ? 0 : 380
    )
  }

  // The picker let go of the chosen time (it ran out of notice, or the
  // customer switched to doorstep, which needs more): say so and go back to it.
  // The card's time, checked against the day's free times once they are in
  // (the picker's own query, so no extra request): still free, it stays
  // chosen; taken since, it is let go with the toast a taken time always gets.
  const linkedSlotDay = linkedSlot ? istDay(linkedSlot) : null
  const linkedSlotTimes = useAvailableSlots({
    vendorId,
    serviceIds: linkedSlot ? serviceIds : [],
    date: linkedSlotDay,
    bookingType,
  })
  const [linkedSlotChecked, setLinkedSlotChecked] = useState(false)
  const [linkedSlotTaken, setLinkedSlotTaken] = useState(false)
  // Settled during render, once, as the picker settles its own day.
  if (linkedSlot && !linkedSlotChecked && linkedSlotTimes.isSuccess) {
    setLinkedSlotChecked(true)
    if (pickedSlot === linkedSlot && !linkedSlotTimes.data.slots.some((slot) => slot.time === linkedSlot)) {
      setSelectedSlot(null)
      setLinkedSlotTaken(true)
    }
  }
  useEffect(() => {
    if (linkedSlotTaken) toast.error(t('That time was just taken; pick another.'))
  }, [linkedSlotTaken, t])

  const handleSlotLapse = (scheduledAt: string) => {
    const label = formatClock(scheduledAt)
    toast.info(
      t('{time} is now too soon to book. {notice} Pick another time.', {
        time: label,
        notice: noticeSentence(bookingType),
      })
    )
    goToStep('slot')
  }

  // The pre-discount total. Summed in paise so the arithmetic never runs
  // through a float — the same rule the server applies.
  const subtotal = unpricedForVehicle
    ? null
    : lines.reduce(
        (total, line) => total + Math.round((line.amount ?? 0) * 100),
        0
      ) / 100
  // On inspection with no fee (0073), and nothing else priced: nothing to
  // pay now. The server books it with no payment at all, and refuses a code
  // on it (nothing for one to come off), so no code is offered or sent.
  const nothingPriced =
    subtotal === 0 && selectedServices.some(isNoFeeInspection)

  // The pickup fee (0079): the garage's live fee for the address, worked out
  // with the server's own maths (pickup-fee-maths.ts), never more than the
  // services; an accepted request's fee is its travelFee instead. Locked on
  // the booking when it is written, so this is only what the screen says.
  const pickupTrip =
    isPickup && !requestMode && vendor && selectedAddressRecord && !addressNeedsPin
      ? addressPickupFee(vendor.pickupFee, vendor, selectedAddressRecord, subtotal)
      : null
  const pickupFee = isPickup ? (requestMode ? travelFee : (pickupTrip?.fee ?? 0)) : 0
  const pickupRoadKm = requestMode ? (acceptedRequest?.roadKm ?? null) : (pickupTrip?.roadKm ?? null)
  // Detlio's convenience fee (0079): only while admin set it above ₹0, and
  // never on a booking with nothing else to pay (convenienceFeeFor).
  const pickupFeeConfig = usePickupFeeConfig()
  const servicesCharge = appliedDiscount ? Number(appliedDiscount.finalAmount) : subtotal
  const convenienceFee =
    servicesCharge != null && servicesCharge + travelFee + (requestMode ? 0 : pickupFee) > 0
      ? (pickupFeeConfig.data?.convenienceFee ?? 0)
      : 0

  // What the customer will actually be charged. The server recomputes this at
  // booking time; this is only what the button says.
  // An accepted request's travel fee (0062) and the pickup fee (0079) are
  // added after any code: a code never comes off them.
  const fees = travelFee + (requestMode ? 0 : pickupFee) + convenienceFee
  const payableAmount = appliedDiscount
    ? Math.round((Number(appliedDiscount.finalAmount) + fees) * 100) / 100
    : subtotal == null
      ? null
      : Math.round((subtotal + fees) * 100) / 100

  // Detlio credit comes off after any promo code. The server decides how
  // much (creditToUse, mirrored by checkoutCreditSplit): all of it when the
  // balance covers the booking, and otherwise never leaving Razorpay under
  // ₹1. This is only what the summary and the button say.
  const creditBalance = giftsOn ? Number(myCredit.data?.balance ?? 0) : 0
  const creditSplit =
    creditBalance > 0 && payableAmount != null && payableAmount > 0
      ? checkoutCreditSplit(payableAmount, creditBalance)
      : null
  const creditOffered = creditSplit !== null && creditSplit.credit > 0
  const creditApplied = creditOffered && creditSwitchOn
  const toPay = creditApplied ? creditSplit.toPay : payableAmount
  // A zone's free wash that covers the whole price (0062): free means free.
  // The server books it with no payment at all; nothing opens Razorpay.
  const freeBooking = toPay === 0 && !creditApplied
  // …and a no-fee inspection, booked the same way: "Pay after inspection".
  const inspectionBooking = freeBooking && nothingPriced

  // Null when a service has no duration set (0064): no total is shown.
  const servicesDuration = knownDurationTotal(selectedServices)
  const totalDuration =
    servicesDuration === null
      ? null
      : pickedAddOns.reduce((total, addOn) => total + addOn.extraMins, servicesDuration)

  const canApplyPromo =
    promoInput.trim().length >= 3 &&
    selectedServices.length > 0 &&
    savedVehicleId != null &&
    !unpricedForVehicle &&
    !nothingPriced

  /** One tap on a reward voucher: applied exactly like a typed code. */
  const handleApplyReward = (code: string) => {
    if (
      selectedServices.length === 0 ||
      savedVehicleId == null ||
      unpricedForVehicle ||
      nothingPriced ||
      applyPromo.isPending
    )
      return
    const vehicleId = savedVehicleId
    applyPromo.mutate(
      { code, vendorId, serviceIds, vehicleId },
      {
        onSuccess: (applied) => {
          setAppliedPromo({ discount: applied, serviceKey, vehicleId })
          if (offerCode && applied.code !== offerCode) setOfferDropped(true)
        },
        onError: (error) => {
          setAppliedPromo(null)
          toast.error(
            error instanceof Error
              ? error.message
              : t("This can't be used on this booking.")
          )
        },
      }
    )
  }

  const handleApplyPromo = () => {
    if (!canApplyPromo || applyPromo.isPending) return

    const vehicleId = savedVehicleId!

    applyPromo.mutate(
      { code: promoInput.trim(), vendorId, serviceIds, vehicleId },
      {
        onSuccess: (applied) => {
          setAppliedPromo({ discount: applied, serviceKey, vehicleId })
          setPromoOpen(false)
          // The customer's own code replaces the one Home brought.
          if (offerCode && applied.code !== offerCode) setOfferDropped(true)
        },
        onError: () => setAppliedPromo(null),
      }
    )
  }

  // Home's offer code applies itself once there is a cart and a car to price
  // it against, and is checked again whenever either changes, until the
  // customer taps Remove. A code checked against one basket says nothing
  // about another (a minimum order, a garage's own code), so it is never
  // carried over unchecked; and when the server refuses it, the coupon row
  // says why (`offerProblem` below) rather than the saving quietly vanishing.
  const offerCheckKey =
    offerCode &&
    selectedServices.length > 0 &&
    savedVehicleId &&
    !unpricedForVehicle &&
    !nothingPriced
      ? `${offerCode}|${serviceKey}|${savedVehicleId}`
      : null
  useEffect(() => {
    if (!offerCode || !offerCheckKey || !savedVehicleId) return
    if (offerCheckedFor.current === offerCheckKey) return
    offerCheckedFor.current = offerCheckKey
    const vehicleId = savedVehicleId
    const key = serviceIds.join(',')
    const code = offerCode
    applyPromo.mutate(
      { code, vendorId, serviceIds, vehicleId },
      {
        onSuccess: (applied) =>
          setAppliedPromo({ discount: applied, serviceKey: key, vehicleId }),
        onError: (error) => {
          setAppliedPromo(null)
          if (error instanceof ApiError && isLastingRefusal(error.code)) {
            setRefusedOffer(code)
            forgetPendingCode()
          }
        },
      }
    )
    // `serviceIds` and `applyPromo` change identity every render; the key
    // already says everything that matters about them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offerCheckKey, offerCode, savedVehicleId, vendorId])

  // "Best for you" (F1): the customer's biggest reward voucher, applied for
  // them once there is a cart and a car to price it against, and checked
  // again when either changes. Never over a code from Home or one they
  // applied themselves, and never again once they remove it. A refusal is
  // silent: it was a suggestion, not something they asked for.
  const bestVoucher = rewardVouchers.reduce<
    (typeof rewardVouchers)[number] | null
  >(
    (best, voucher) =>
      !best || Number(voucher.amount) > Number(best.amount) ? voucher : best,
    null
  )
  const [suggestionDropped, setSuggestionDropped] = useState(false)
  const [suggestedCode, setSuggestedCode] = useState<string | null>(null)
  const suggestionCheckedFor = useRef<string | null>(null)
  const suggestionKey =
    bestVoucher?.code &&
    !offerCode &&
    !suggestionDropped &&
    !appliedDiscount &&
    selectedServices.length > 0 &&
    savedVehicleId &&
    !unpricedForVehicle &&
    !nothingPriced
      ? `${bestVoucher.code}|${serviceKey}|${savedVehicleId}`
      : null
  useEffect(() => {
    if (
      !suggestionKey ||
      !bestVoucher?.code ||
      !savedVehicleId ||
      applyPromo.isPending
    )
      return
    if (suggestionCheckedFor.current === suggestionKey) return
    suggestionCheckedFor.current = suggestionKey
    const vehicleId = savedVehicleId
    const key = serviceIds.join(',')
    const code = bestVoucher.code
    applyPromo.mutate(
      { code, vendorId, serviceIds, vehicleId },
      {
        onSuccess: (applied) => {
          setAppliedPromo({ discount: applied, serviceKey: key, vehicleId })
          setSuggestedCode(applied.code)
        },
        // A suggestion the server refused is not the customer's error: the
        // Coupons sheet must not show it for a code they never typed.
        onError: () => applyPromo.reset(),
      }
    )
    // As with Home's code above: the key says everything that matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestionKey, applyPromo.isPending])

  // Removing a line from the summary rather than going back a screen. The last
  // one cannot be removed: an empty booking is not a state this page has.
  // An add-on's line comes off here too. The cross on a service counts
  // services only, and were the last one ever to go, its add-ons go with it:
  // checkout can't hold add-ons alone.
  const removeService = (serviceId: string) => {
    if (pickedAddOnIds.includes(serviceId)) {
      setPickedAddOnIds((current) => current.filter((id) => id !== serviceId))
      return
    }
    const left = selectedServices.filter((service) => service.id !== serviceId)
    if (selectedServices.length <= 1) return
    setSelectedServices(left)
    setPickedAddOnIds((current) => addOnsAfterRemoving(current, left.length))
  }

  const toggleAddOn = (addOnId: string) =>
    setPickedAddOnIds((current) =>
      current.includes(addOnId) ? current.filter((id) => id !== addOnId) : [...current, addOnId]
    )

  const handleRemovePromo = () => {
    // A suggested reward goes for this checkout: Remove means "not this".
    setSuggestionDropped(true)
    setSuggestedCode(null)
    // A code from Home goes for good: not re-applied on the next change here,
    // nor at the next garage.
    if (offerCode) {
      setOfferDropped(true)
      forgetPendingCode()
      // And off the link, so a reload or a shared link does not bring it back.
      if (codeParam) {
        const next = new URLSearchParams(searchParams.toString())
        next.delete('code')
        router.replace(`/book/${vendorId}?${next.toString()}`, {
          scroll: false,
        })
      }
    }
    setAppliedPromo(null)
    setPromoInput('')
    applyPromo.reset()
    // Back to the resting row rather than an empty open form; trying another
    // code is one tap away.
    setPromoOpen(false)
  }

  // Derived the same way `appliedDiscount` is, and for the same reason: the
  // failure belongs to the service/vehicle it was submitted against, so
  // changing either retires the message without an imperative reset. The
  // server's wording is the customer-facing reason — "This code has expired",
  // "needs a booking of ₹500 or more" — so it is shown verbatim.
  const promoError =
    applyPromo.error &&
    applyPromo.variables?.serviceIds.join(',') === serviceKey &&
    applyPromo.variables?.vehicleId === selectedVehicle
      ? errorMessage(applyPromo.error, t("This code isn't valid."))
      : ''

  // Home's code, refused for this cart and car: said on the coupon row itself,
  // with the server's own reason, since the customer never typed it and the
  // sheet that shows typed codes' errors is closed.
  const offerChecking =
    !!offerCode &&
    applyPromo.isPending &&
    applyPromo.variables?.code === offerCode
  const offerProblem =
    offerCode &&
    !appliedDiscount &&
    !offerChecking &&
    applyPromo.variables?.code === offerCode
      ? promoError
      : ''

  // An address saved without a pin is normal — only doorstep and pickup &
  // drop need one. Rather
  // than sending the customer to their profile (which would lose the slot and
  // any applied code), the pin is dropped here and saved onto the address.
  const handlePinAddress = async (picked: PickedLocation) => {
    if (!selectedAddress) return
    setPinningAddress(true)
    try {
      const saved = await updateAddress(selectedAddress, {
        lat: picked.lat,
        lng: picked.lng,
        geoSource: picked.source,
      })
      useUserStore.setState((state) => ({
        addresses: state.addresses.map((a) => (a.id === saved.id ? saved : a)),
      }))
      toast.success(t('Location saved'))
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('Could not save that location')
      )
    } finally {
      setPinningAddress(false)
    }
  }

  /**
   * Opens the payment. `chosen` is what Pay settled on when a guest's car or
   * address was just saved to the account (or a code checked against it):
   * this render's state still names the drafts, so the saved ids are passed
   * in rather than read from it.
   */
  const handleConfirm = async (chosen?: {
    vehicleId: string
    addressId: string | null
    discountCode?: string
    customer?: { name?: string; phone?: string }
  }) => {
    if (paidRef.current || bookingLockRef.current || loading) return
    // A code still being checked would otherwise be left off a fast Pay.
    if (applyPromo.isPending) return
    const vehicleId = chosen?.vehicleId ?? savedVehicleId
    const addressId = chosen ? chosen.addressId : selectedAddress
    // Nothing priced (a no-fee inspection, 0073): no code to send.
    const discountCode = nothingPriced
      ? undefined
      : chosen
        ? chosen.discountCode
        : appliedDiscount?.code
    if (selectedServices.length === 0 || !selectedSlot || !vehicleId) return
    if (!addressReady) return
    bookingLockRef.current = true
    setLoading(true)
    // The price as a band, never the amount.
    track('pay_click', {
      vendorId,
      mode: bookingType,
      serviceCount: selectedServices.length,
      amountBucket:
        payableAmount === null ? undefined : amountBucket(payableAmount),
    })
    try {
      // Nothing is booked yet. The intent is priced and validated server-side,
      // but it holds no slot, no promo code and no claim on the car — so a
      // customer who closes the sheet below leaves the garage none the wiser.
      // verifyPayment is what turns it into a booking.
      const order = await createBookingIntent({
        vendorId,
        serviceIds,
        scheduledAt: selectedSlot,
        bookingType,
        vehicleId,
        paymentMethod: 'online',
        // Only ever sent for doorstep and pickup & drop; drop-in has nowhere
        // to travel to.
        addressId: addressId ?? undefined,
        discountCode,
        // Only said while gifts are on; the server ignores it otherwise.
        useCredit: giftsOn ? creditApplied : undefined,
        // The accepted request this confirms (0062).
        requestId: acceptedRequest?.id,
        // The pickup fee this screen shows (0079): the server refuses, before
        // any charge, if the garage's fee changed since.
        pickupFee: pickupTrip ? pickupTrip.fee : undefined,
        // The garage's own pay link this checkout came from (0087).
        ownLink: ownLinkParam ?? undefined,
      })

      // Detlio credit covered all of it (0049): there is no payment sheet,
      // and the booking already exists. Same way out as a paid checkout.
      // A free wash that covered it all (0062) is booked the same way, with
      // nothing paid.
      if ((order.paidWithCredit || order.free) && order.bookingId) {
        paidRef.current = true
        track('pay_success', {
          vendorId,
          mode: bookingType,
          serviceCount: selectedServices.length,
        })
        void invalidateHome(queryClient)
        void invalidateGiftData(queryClient)
        void invalidateRewards(queryClient)
        void invalidateCoupons(queryClient)
        clearPending()
        clearBookingDraft()
        router.push(`/bookings/${order.bookingId}?celebrate=1`)
        return
      }
      if (!order.orderId) {
        throw new Error(t('Could not start the payment. Please try again.'))
      }

      await openRazorpayCheckout({
        // The order Razorpay takes: the price after any promo and credit.
        order: {
          orderId: order.orderId,
          amount: order.amount,
          currency: order.currency,
          keyId: order.keyId ?? '',
        },
        description: `${bookingSummary} at ${vendor?.name ?? 'the garage'}`,
        customer: chosen?.customer ?? {
          name: profile?.name,
          phone: profile?.phone,
        },
        onSuccess: async (response) => {
          const paymentId = response.razorpay_payment_id
          paidRef.current = true
          setPaid({ paymentId, phase: 'confirming' })

          // Retries a dropped confirm, then watches for the booking the
          // webhook writes on its own. Never throws, and never ends in Pay.
          const outcome = await confirmPayment({
            verify: () => {
              // Only with marketing consent: the API then reports the paid
              // booking to Meta itself (Conversions API). Left out otherwise.
              const marketing = currentMarketingContext()
              return verifyPayment({
                intentId: order.intentId,
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: paymentId,
                razorpaySignature: response.razorpay_signature,
                ...(marketing ? { marketing } : {}),
              })
            },
            poll: async () =>
              intentPollResult(await getBookingIntentStatus(order.intentId)),
            ...realClock,
          })

          // Home's bill, tiles and bell all move with a new booking, and
          // the credit with a booking that used some.
          void invalidateHome(queryClient)
          if (creditApplied) void invalidateGiftData(queryClient)
          // A reward voucher used on it leaves Your rewards (0050), a coupon Your coupons (0056).
          void invalidateRewards(queryClient)
          void invalidateCoupons(queryClient)
          if (outcome.kind === 'booked') {
            // Statistics → Behaviour's "paid".
            track('pay_success', {
              vendorId,
              mode: bookingType,
              serviceCount: selectedServices.length,
              amountBucket: amountBucket(order.amount / 100),
            })
            // Meta's Purchase (marketing consent only): what Razorpay took,
            // in rupees, under the event id the API's report shares.
            void trackPurchase({
              bookingId: outcome.bookingId,
              rupeesPaid: order.amount / 100,
              numItems: selectedServices.length,
            })
            // The offer and car Home handed over have done their job, and
            // so has a booking kept on the phone (0062).
            clearPending()
            clearBookingDraft()
            // ?celebrate=1 triggers the success burst on arrival; the booking
            // page strips it once played.
            router.push(`/bookings/${outcome.bookingId}?celebrate=1`)
          } else if (outcome.kind === 'failed') {
            track('pay_failed', { vendorId, mode: bookingType })
            setPaid({
              paymentId,
              phase: 'failed',
              refundMessage: outcome.message,
            })
          } else {
            setPaid({ paymentId, phase: 'unconfirmed' })
          }
        },
        onDismiss: () => {
          toast.info(t('Payment cancelled. Nothing was booked.'))
        },
        onFailure: (message) => {
          // Razorpay refused the payment (a declined card, a failed UPI).
          track('pay_failed', { vendorId, mode: bookingType })
          toast.error(message)
        },
      })
    } catch (error) {
      // A code can lapse between Apply and Pay — someone else took the last
      // use, or it expired. Drop it so the retry goes through at full price.
      if (error instanceof ApiError && error.code?.startsWith('DISCOUNT_')) {
        setAppliedPromo(null)
        toast.error(error.message)
      } else if (
        error instanceof ApiError &&
        (error.code === 'SLOT_TOO_SOON' ||
          error.code === 'INVALID_SCHEDULED_AT' ||
          error.code === 'SLOT_FULL' ||
          error.code === 'GARAGE_CLOSED_THAT_DAY')
      ) {
        // The chosen time ran out of notice, was booked up by someone else, or
        // the garage marked the day a holiday, all before Pay (nothing was
        // charged: the server refuses before any payment order exists). Clear
        // it, fetch fresh times, and take the customer back to choose again;
        // everything else they chose stays.
        setSelectedSlot(null)
        void queryClient.invalidateQueries({ queryKey: slotKeys.all })
        toast.error(
          error.code === 'SLOT_TOO_SOON' && isPickup
            ? t('That time is too soon now. {notice} Pick a later time.', {
                notice: noticeSentence('pickup'),
              })
            : error.code === 'SLOT_FULL'
              ? t('That time was just taken; pick another.')
              : error.message
        )
        goToStep('slot')
      } else if (
        error instanceof ApiError &&
        error.code === 'PICKUP_FEE_CHANGED'
      ) {
        // The garage's pickup fee changed since this page loaded (0079):
        // nothing was charged. Fetch the garage again so the lines and the
        // total show the new fee before the customer pays.
        toast.error(error.message)
        void getVendor(vendorId).then((v) => v && setVendor(v))
      } else if (
        error instanceof ApiError &&
        error.code === 'PICKUP_NOT_OFFERED'
      ) {
        // The garage switched pickup & drop off since this page loaded.
        // Reloading it moves the switch to a mode it still offers, and the
        // notice at the top says so; nothing was charged.
        toast.error(
          otherMode
            ? t('This garage has stopped offering pickup & drop. You can book {mode} instead, or pick another garage.', {
                mode: t(BOOKED_AS[otherMode]),
              })
            : t('This garage has stopped offering pickup & drop. Pick another garage.')
        )
        void getVendor(vendorId).then((v) => v && setVendor(v))
      } else if (
        error instanceof ApiError &&
        error.code === 'OUTSIDE_PICKUP_RADIUS'
      ) {
        if (addressId) {
          setRefusedAddressIds((current) => [
            ...new Set([...current, addressId]),
          ])
        }
        toast.error(outsideAdvice)
        goToStep('address')
      } else if (
        error instanceof ApiError &&
        error.code === 'ADDRESS_REQUIRED'
      ) {
        toast.error(
          isPickup
            ? t('Choose the address we should collect your car from.')
            : t('Choose the address we should come to.')
        )
        goToStep('address')
      } else if (
        error instanceof ApiError &&
        error.code === 'ADDRESS_LOCATION_REQUIRED'
      ) {
        // The saved copy here thought it had a pin. Fetch the addresses
        // again, so the pin step shows for the one that has none.
        toast.error(
          isPickup
            ? t('Pin your address on the map so the garage can find your car.')
            : t('Pin your address on the map so the garage can find you.')
        )
        void getAddresses()
          .then((fresh) => {
            useUserStore.setState({ addresses: fresh })
            requestAnimationFrame(() => goToStep('pin'))
          })
          .catch(() => undefined)
      } else if (
        error instanceof ApiError &&
        error.code?.startsWith('CREDIT_')
      ) {
        // The credit moved since this page read it (spent on another
        // booking, or ran out). Nothing was charged; read it again so the
        // row shows what is there now.
        void invalidateGiftData(queryClient)
        toast.error(error.message)
      } else if (
        !(error instanceof RazorpayReportedError) &&
        error instanceof Error
      ) {
        // Anything the sheet already reported — a dismissal, a declined card —
        // has been shown once already.
        toast.error(error.message)
      }
    } finally {
      bookingLockRef.current = false
      setLoading(false)
    }
  }

  /**
   * Saves what a guest entered to the account they just signed in to (0062),
   * through the ordinary vehicle and address APIs, before any booking is
   * made: the car when it is still the one chosen, the address likewise, and
   * the name an account without one gave here. Each is saved once (a second
   * Pay after a failed one reuses it). Null when something could not be
   * saved: the reason is shown, and nothing is paid.
   */
  const saveDraftItems = async (): Promise<{
    vehicleId: string
    addressId: string | null
    carSaved: boolean
  } | null> => {
    setSavingDraft(true)
    try {
      if (needsName && profileName.trim()) {
        const profileNow = await updateProfile({ name: profileName.trim() })
        useAuthStore.setState((st) => ({
          user: st.user ? { ...st.user, name: profileNow.name } : st.user,
        }))
        useUserStore.setState((st) => ({
          profile: st.profile ? { ...st.profile, name: profileNow.name } : st.profile,
        }))
      }

      let vehicleId = savedVehicleId
      let carSaved = false
      if (selectedVehicle === DRAFT_CAR && draftCar) {
        if (!savedDraftCarId.current) {
          const created = await createVehicle({
            make: draftCar.make.trim(),
            model: draftCar.model.trim(),
            vehicleType: draftCar.vehicleType,
            // Their first car is their default, as in the add-car sheet.
            isDefault: useUserStore.getState().vehicles.length === 0,
          })
          useUserStore.setState((st) => ({ vehicles: [...st.vehicles, created] }))
          savedDraftCarId.current = created.id
        }
        vehicleId = savedDraftCarId.current
        carSaved = true
      }

      let addressId = usesAddress ? selectedAddress : null
      if (usesAddress && selectedAddress === DRAFT_ADDRESS && draftAddress) {
        if (!savedDraftAddressId.current) {
          const created = await createAddress({
            label: draftAddress.label,
            address: draftAddress.address,
            city: draftAddress.city,
            lat: draftAddress.lat,
            lng: draftAddress.lng,
            geoSource: draftAddress.geoSource,
            isDefault: useUserStore.getState().addresses.length === 0,
          })
          useUserStore.setState((st) => ({ addresses: [...st.addresses, created] }))
          savedDraftAddressId.current = created.id
        }
        addressId = savedDraftAddressId.current
      }

      if (!vehicleId) return null
      // From here the page shows the saved car and address as chosen, and
      // the drafts are gone from the phone (the rest of the draft stays
      // until the booking is paid).
      if (carSaved) {
        setPickedVehicle(vehicleId)
        setDraftCar(null)
      }
      if (addressId && addressId === savedDraftAddressId.current) {
        setPickedAddress(addressId)
        setDraftAddress(null)
      }
      return { vehicleId, addressId, carSaved }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("Couldn't save your car and address. Try again.")
      )
      return null
    } finally {
      setSavingDraft(false)
    }
  }

  /**
   * A code from a link or Home (`?code=`) checked against a car that was
   * only just saved: the code is applied when it still works for this
   * booking. When it does not, nothing is paid: the guest was told "checked
   * when you pay", so the total they are about to pay has changed, and the
   * coupon row now says why. The next Pay goes on without it.
   */
  const checkOfferFor = async (
    vehicleId: string
  ): Promise<{ code?: string } | null> => {
    if (!offerCode) return {}
    // Claimed first, so the page's own check of Home's code (the effect
    // above, which the saved car wakes up) does not ask a second time.
    const key = `${offerCode}|${serviceKey}|${vehicleId}`
    offerCheckedFor.current = key
    const code = offerCode
    try {
      const applied = await applyPromo.mutateAsync({
        code,
        vendorId,
        serviceIds,
        vehicleId,
      })
      setAppliedPromo({ discount: applied, serviceKey, vehicleId })
      return { code: applied.code }
    } catch (error) {
      setAppliedPromo(null)
      if (error instanceof ApiError && isLastingRefusal(error.code)) {
        // As the page's own check does: kept named here, forgotten in Home's store.
        setRefusedOffer(code)
        forgetPendingCode()
      } else {
        // A failed request, not an answer: the page's own check asks again.
        offerCheckedFor.current = null
      }
      toast.error(
        t("{code} doesn't apply to this booking. Check the total, then tap Pay.", { code })
      )
      return null
    }
  }

  /**
   * Pay, signed in: a guest's car and address are saved first (and a link's
   * code checked against the saved car), then the payment opens as it always
   * did.
   */
  const handlePay = async (
    customer?: { name?: string; phone?: string },
    fromVerify = false
  ) => {
    if (paidRef.current || bookingLockRef.current || loading || savingDraft) return
    if (finishingSignInRef.current && !fromVerify) return
    // A second tap landing before the first one's state has rendered: one
    // save of the car and address, never two.
    if (savingDraftRef.current) return
    if (applyPromo.isPending) return
    const pendingDrafts =
      selectedVehicle === DRAFT_CAR ||
      selectedAddress === DRAFT_ADDRESS ||
      (needsName && profileName.trim().length > 0)
    if (!pendingDrafts) {
      await handleConfirm()
      return
    }
    savingDraftRef.current = true
    try {
      const saved = await saveDraftItems()
      if (!saved) return
      let discountCode = appliedDiscount?.code
      if (!discountCode && saved.carSaved && !nothingPriced) {
        const offer = await checkOfferFor(saved.vehicleId)
        if (!offer) return
        discountCode = offer.code
      }
      await handleConfirm({
        vehicleId: saved.vehicleId,
        addressId: saved.addressId,
        discountCode,
        customer,
      })
    } finally {
      savingDraftRef.current = false
    }
  }

  /**
   * The card's Verify: the sign-in (the same session /verify-otp sets). A
   * new account goes straight on to pay when this was "Confirm" (everything
   * else chosen): it has nothing saved to choose from, and no credit or
   * vouchers. A returning account stops here, signed in, so the page can
   * show what is theirs: "Use saved" for their cars and addresses, and their
   * credit and vouchers, before they tap Pay.
   */
  const handleVerify = async () => {
    if (finishingSignInRef.current) return
    const payAfter = nextStep === 'signin'
    finishingSignInRef.current = true
    setFinishingSignIn(true)
    try {
      const ok = await signIn.verify()
      if (!ok) return
      setSignedInHere(true)
      setSignInOpen(false)
      const user = useAuthStore.getState().user
      if (!payAfter || !signIn.isNew) {
        requestAnimationFrame(() => goToStep('signin'))
        return
      }
      // Razorpay's sheet is filled with the number just verified, and the
      // name the new account gave.
      await handlePay(
        { name: signIn.name.trim() || user?.name, phone: signIn.phone },
        true
      )
    } finally {
      finishingSignInRef.current = false
      setFinishingSignIn(false)
    }
  }

  // A guest's booking is kept on the phone as it is chosen (0062), for
  // "Continue your booking" on the landing page and Home. Removed once paid.
  useEffect(() => {
    if (!keepsDraft || !vendor || selectedServices.length === 0) return
    writeBookingDraft({
      vendorId,
      vendorName: vendor.name,
      serviceIds: selectedServices.map((service) => service.id),
      addOnIds: pickedAddOnIds,
      mode: bookingType,
      slot: selectedSlot,
      car: draftCar,
      address: draftAddress,
      savedAt: Date.now(),
    })
  }, [
    keepsDraft,
    vendor,
    vendorId,
    selectedServices,
    pickedAddOnIds,
    bookingType,
    selectedSlot,
    draftCar,
    draftAddress,
  ])

  // The bottom bar grows with what it has to say (the total, the promises
  // above Pay, a town line); the page leaves exactly that much room under
  // the last section, plus a little air.
  const barRef = useRef<HTMLDivElement>(null)
  const [barHeight, setBarHeight] = useState(176)
  useEffect(() => {
    const bar = barRef.current
    if (!bar || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setBarHeight(bar.offsetHeight))
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])

  // The whole page, which the garage page's booking bar grew into; Back
  // folds it into that bar again when the garage page is where it came from
  // (its picks were kept for this, lib/view-transition.ts), and is the plain
  // Back otherwise.
  const pageRef = useRef<HTMLDivElement>(null)
  // Opened by Book now just now: the picks are kept on this visit's history
  // entry, the one after that garage page, so only this visit folds back.
  useEffect(() => claimPicks(vendorId), [vendorId])
  const goBack = () => {
    if (!picksRemembered(vendorId)) {
      router.back()
      return
    }
    markPicksForBack(vendorId)
    morphNavigate({
      name: 'vt-booking',
      direction: 'back',
      from: pageRef.current,
      to: () => document.querySelector<HTMLElement>('[data-fly-target]'),
      navigate: () => router.back(),
    })
  }

  // The moment nothing is missing, the grey button becomes the solid red
  // Pay and pops once (§6). Before paint, so the pop starts with the colour.
  const ctaRef = useRef<HTMLDivElement>(null)
  const wasReady = useRef(false)
  const ready = !nextStep && !paid
  useLayoutEffect(() => {
    if (ready && !wasReady.current) replay(ctaRef.current, 'data-pop')
    wasReady.current = ready
  }, [ready])

  // Checked after every hook above, which must run on every render.
  if (loadProblem) {
    return (
      <AppShell className="gap-4 pt-0">
        <PageHeader title={t('Book your wash')} />
        {loadProblem === 'gone' ? (
          // The garage page's own words for a garage that is not listed:
          // unverified, archived, or never was.
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="text-t3 text-text-secondary">
              {t("This garage isn't taking bookings on Detlio.")}
            </p>
            <Link
              href="/garages"
              className="flex min-h-11 items-center px-3 text-t3 font-medium text-text-primary underline underline-offset-2"
            >
              {t('Find another garage')}
            </Link>
          </div>
        ) : (
          <ErrorState
            message={t("Couldn't load this garage. Check your connection.")}
            onRetry={() => {
              setLoadProblem(null)
              setLoadAttempt((n) => n + 1)
            }}
          />
        )}
      </AppShell>
    )
  }

  const selectedCar =
    selectedVehicle === DRAFT_CAR && draftCar
      ? { model: draftCar.model.trim() }
      : (vehicles.find((v) => v.id === selectedVehicle) ?? null)
  // The server's rule (lib/guarantee-cover.ts): only when every line is a
  // wash or detailing, or a package made only of those.
  const guaranteeApplies =
    guaranteeOn &&
    guaranteeCovers(selectedServices, (serviceId) => categoryById[serviceId])
  // Applied for the customer (F1) and still standing.
  const suggestionApplied =
    !!appliedReward && appliedReward.code === suggestedCode
  // Google's rating while it is this garage's main one (21 Nov 2026).
  const bookGoogle = vendor ? mainGoogleRating(vendor) : null

  return (
    // The booking page is one box the garage page's booking bar grows into
    // (lib/view-transition.ts), and folds back into on Back.
    <div
      ref={pageRef}
      data-vt-booking=""
      className="mx-auto flex min-h-dvh w-full max-w-[428px] flex-col bg-brand-black"
    >
      <main className="flex flex-1 flex-col gap-6 px-4">
      {/* Sticky, not fixed: it keeps its place in the flow. Full-bleed via
          -mx-4 against the page's px-4, and glass so rows scroll under it.
          Below the cookie bar while that is up (--consent-bar). */}
      <PageHeader
        title={t('Book your wash')}
        onBack={goBack}
        className="gp-top sticky top-(--consent-bar) z-30 -mx-4 px-4"
        solid
      />

      {/* A returning customer can sign in first and use their saved car and
          addresses (0062); everyone else signs in at the end, at Pay. */}
      {isGuest && !signInOpen && nextStep !== 'signin' && (
        <p className="-mt-3 text-t4 text-text-secondary">
          {t('Have an account?')}{' '}
          <button
            type="button"
            onClick={() => {
              setSignInOpen(true)
              requestAnimationFrame(() => goToStep('signin'))
            }}
            className="min-h-11 font-medium text-text-primary underline underline-offset-2"
          >
            {t('Sign in')}
          </button>
        </p>
      )}

      {/* The garage page says this where Book now would be; a customer can
          still land here from Book again or an old link. Neutral: there is
          nothing here for the customer to fix. The server refuses the
          booking either way (GARAGE_PAUSED). */}
      {vendor?.bookingsPaused && (
        <Notice
          role="status"
          tone="neutral"
          title={t('Not taking bookings right now')}
        >
          {vendor.bookingsPausedReason ||
            t('This garage has paused new bookings. Check back later, or pick another garage.')}
        </Notice>
      )}

      {modeWithdrawn && (
        <Notice
          role="status"
          tone="neutral"
          title={t("{mode} isn't offered here now", { mode: t(BOOKING_TYPE_LABELS[modeWithdrawn]) })}
        >
          {t('This booking will be {mode}.', { mode: t(BOOKED_AS[bookingType]) })}
        </Notice>
      )}

      {servicesDropped && (
        <Notice
          role="status"
          tone="neutral"
          title={t('Some services are no longer offered')}
        >
          {t("This garage has stopped offering some of the services you picked, so they've been left out.")}
        </Notice>
      )}

      {/* What is being booked, where, and for how much: the price is for the
          customer's own car from the first second (F1, F7), and the garage's
          rating and tier medal (0063) ride along (F4). Each line can be removed
          here, so dropping one never means going back a screen and losing
          the time and any code. The list card's edge (§6). */}
      {vendor && selectedServices.length > 0 && (
        <section aria-label={t('Your booking')} className="fx-edge rounded-[22px] p-4">
          <div className="flex items-start justify-between gap-2.5 border-b border-white/[0.07] pb-3">
            <div className="min-w-0">
              <h2
                ref={summaryStepRef}
                tabIndex={-1}
                className="min-w-0 scroll-mt-20 text-t2 font-semibold text-text-primary outline-none"
              >
                {vendor.name}
              </h2>
              <p className="mt-[3px] flex flex-wrap items-center gap-x-1.5 gap-y-1 text-t4 font-medium text-[#8E8E98]">
                {/* The garage's main rating, as on its card and page: Google's
                    while a linked garage has fewer than 5 counted Detlio
                    reviews (21 Nov 2026), else Detlio's own (the d. mark). */}
                {bookGoogle ? (
                  <span className="inline-flex items-center gap-1 text-text-primary">
                    <GoogleMark size={13} />
                    <span className="font-numeric">{bookGoogle.rating.toFixed(1)}</span>
                    <span className="text-dim">
                      (<span className="font-numeric">{bookGoogle.reviewCount}</span>)
                    </span>
                    <GoogleMapsText className="ml-0.5" />
                  </span>
                ) : hasStarScore(vendor) ? (
                  <span className="inline-flex items-baseline gap-1 text-text-primary">
                    <DetlioMark size={14} rating={vendor.rating} />
                    <span aria-hidden="true" className="font-numeric">{vendor.rating.toFixed(1)}</span>
                    <span aria-hidden="true" className="text-dim">
                      (<span className="font-numeric">{vendor.reviewCount}</span>)
                    </span>
                    <span className="sr-only">
                      {t('stars from {reviewCount} reviews', { reviewCount: vendor.reviewCount })}
                    </span>
                  </span>
                ) : (
                  <span>{t('New on Detlio')}</span>
                )}
                {[vendor.area, vendor.distanceKm != null ? vendor.distance : null]
                  .filter(Boolean)
                  .map((part) => (
                    <span key={part as string}>· {part}</span>
                  ))}
              </p>
            </div>
            {vendor.tier && <TierChip tier={vendor.tier} />}
          </div>

          <div className="mt-1 flex flex-col">
            {lines.map(({ service, amount }) => (
              <div
                key={service.id}
                className="flex items-start justify-between gap-3 py-[9px] text-t3 font-medium"
              >
                <span className="flex min-w-0 items-start gap-2">
                  {/* Counts services only: the only service has no cross, so
                      the customer can't end up with add-ons alone. */}
                  {(selectedServices.length > 1 || pickedAddOnIds.includes(service.id)) && (
                    <button
                      type="button"
                      onClick={() => removeService(service.id)}
                      aria-label={t('Remove {name}', { name: service.name })}
                      // 44pt tall to the thumb, drawn as a small tile.
                      className="-my-2.5 -ml-2.5 flex size-11 shrink-0 items-center justify-center text-[#A8A8B2] transition-colors hover:text-text-primary"
                    >
                      <span className="grid size-[22px] place-items-center rounded-[7px] bg-[#202027]">
                        <IconX size={12} aria-hidden="true" />
                      </span>
                    </button>
                  )}
                  <span className="min-w-0 text-text-primary">
                    {service.name}
                    {pickedAddOnIds.includes(service.id) && <AddOnMark className="ml-1.5" />}
                    {vehicleTierLabel &&
                      service.pricingType === 'per_vehicle' && (
                        <span className="text-text-muted">
                          {' '}
                          · {vehicleTierWords}
                        </span>
                      )}
                    {/* An inspection fee's approx price (0073). */}
                    {serviceApproxNote(service) && (
                      <span className="block text-t5 text-text-muted">
                        {serviceApproxNote(service)}
                      </span>
                    )}
                  </span>
                </span>
                {/* Not priced is a problem, so it is amber like every other
                    error: red would read as something to tap. */}
                <span
                  className={cn(
                    'font-numeric font-semibold',
                    // No fee (0073) is words: they wrap, right-aligned, a
                    // size down, so they never run over the service name.
                    isNoFeeInspection(service)
                      ? 'max-w-[45%] text-right text-t4 leading-snug'
                      : 'shrink-0',
                    amount == null && selectedVehicleType != null
                      ? 'text-error'
                      : 'text-text-primary'
                  )}
                >
                  {amount == null && selectedVehicleType != null ? (
                    t('Not priced')
                  ) : (
                    <Figures
                      text={servicePriceText(service, selectedVehicleType)}
                    />
                  )}
                </span>
              </div>
            ))}
            <p className="mt-1 flex items-center gap-1.5 text-t5 font-medium text-[#A8A8B2]">
              <IconClock size={12} aria-hidden className="shrink-0" />
              <span>
                {totalDuration !== null && (
                  <>
                    <span className="font-numeric">
                      {formatDuration(totalDuration)}
                    </span>{' '}
                    ·{' '}
                  </>
                )}
                {t(BOOKING_TYPE_LABELS[bookingType])}
              </span>
            </p>
          </div>
        </section>
      )}

      {/* Confirming a request the garage accepted (0062): what it said yes
          to, fixed, with the time left to confirm. */}
      {acceptedRequest && acceptedRequest.acceptedStartAt && acceptedRequest.confirmBy && (
        <section
          aria-labelledby="checkout-request"
          className="flex flex-col gap-2 rounded-[18px] border border-[#1F5A3A] bg-[#0E2418] p-4"
          data-checkout-request=""
        >
          <p className="text-over font-semibold uppercase text-success">
            {t('Accepted request')}
          </p>
          <h2 id="checkout-request" className="text-t2 font-semibold text-text-primary">
            {acceptedRequest.bookingType === 'pickup'
              ? t('{name} will collect your car {when}', {
                  name: acceptedRequest.garage.name,
                  when: istStartLabel(acceptedRequest.acceptedStartAt),
                })
              : t('{name} will come {when}', {
                  name: acceptedRequest.garage.name,
                  when: istStartLabel(acceptedRequest.acceptedStartAt),
                })}
          </h2>
          <p className="text-t4 text-text-secondary" data-clarity-mask="true">
            {selectedVehicleLabel ? `${selectedVehicleLabel} · ` : ''}
            {selectedAddressRecord?.label || selectedAddressRecord?.address || ''}
          </p>
          <p className="text-t4 text-success">
            {t('Held for you until {istClock}. The car, address and time are what the garage said yes to.', { istClock: istClock(acceptedRequest.confirmBy) })}
          </p>
        </section>
      )}
      {requestParam && authUser && myRequest.data && !acceptedRequest && (
        <Notice tone="neutral" title={t('This request is no longer open')}>
          {fill(t('It was answered, cancelled or ran out of time. {part}'), { part: <Link href="/requests" className="underline">
            {t('See your requests')}
          </Link> })}
        </Notice>
      )}

      {/* At garage, Doorstep or Pickup & drop: the graphite switch, only
          when the garage offers more than one. */}
      {!requestMode && modeOptions.length > 1 && (
        <section aria-labelledby="checkout-mode">
          <h2 id="checkout-mode" className="sr-only">
            {t('Service type')}
          </h2>
          <ModeSwitch
            modes={modeOptions.map((option) => option.value)}
            value={bookingType}
            onChange={setChosenType}
            track={false}
          />
          {isPickup && (
            <p className="mx-0.5 mt-2.5 text-t5 font-medium leading-relaxed text-[#8E8E98]">
              {t('{value} collects your car from your address, works on it at the garage and brings it back.', { value: vendor?.name ?? t('The garage') })}
            </p>
          )}
        </section>
      )}

      {/* Doorstep and pickup & drop: where to come (or collect the car from),
          picked from the customer's saved addresses so the server can check
          it against the garage's travel or pickup radius. Two-line tiles
          with the red light on the chosen one. */}
      {usesAddress && !requestMode && (
        <section>
          <h2
            ref={addressStepRef}
            tabIndex={-1}
            className="mb-2.5 scroll-mt-20 text-t2 font-semibold text-text-primary outline-none"
          >
            {isPickup
              ? t('Where should we collect your car?')
              : t('Where should we come?')}
          </h2>
          {isPickup && addressOptions.length > 0 && (
            <p className="-mt-1 mb-2.5 text-t5 font-medium text-[#8E8E98]">
              {t('The garage brings your car back to the same address.')}
            </p>
          )}
          {addressOptions.length === 0 ? (
            <div className="flex flex-col items-start gap-2 rounded-[22px] border border-warning/40 bg-warning-muted/20 p-4">
              <p className="text-t3 text-text-primary">
                {t('Add an address to continue')}
              </p>
              <p className="text-t4 text-text-secondary">
                {isPickup
                  ? t('Pickup & drop needs the address your car is collected from.')
                  : t('Doorstep service needs somewhere to go.')}
              </p>
              {/* In place, as with cars: sign-up no longer asks for an
                  address, so this is where a new customer gives one. */}
              <button
                type="button"
                onClick={() => setAddAddressOpen(true)}
                className="fx-raised fx-press mt-1 inline-flex h-11 items-center gap-1.5 rounded-[14px] px-4 text-t4 font-semibold text-text-primary"
              >
                <IconPlus size={15} aria-hidden className="text-[#ff4d66]" /> {t('Add an address')}
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {addressOptions.map((a) => {
                const on = selectedAddress === a.id
                return (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => pickAddress(a.id)}
                    className="bk-opt flex min-h-14 items-center gap-3 rounded-[18px] px-3.5 py-2.5 text-left"
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-[12px] bg-[#22222A] text-[#C8C8D0]">
                      <IconMapPin size={17} aria-hidden />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-[14px] font-semibold text-text-primary">
                        {a.label}
                        {a.id === DRAFT_ADDRESS && !isGuest && (
                          <span className="font-medium text-text-muted"> {t('· new')}</span>
                        )}
                      </span>
                      <span
                        className="truncate text-t5 font-medium text-[#8E8E98]"
                        data-clarity-mask="true"
                      >
                        {a.address}
                      </span>
                      {/* Said on every address it applies to, so the customer
                          can see which of theirs would work before tapping. */}
                      {outsidePickup(a) && (
                        <span className="mt-0.5 block text-t4 text-error">
                          {t("Outside this garage's pickup area")}
                        </span>
                      )}
                    </span>
                    <RedLight state={on ? 'on' : 'off'} className="absolute bottom-[5px] left-1/2 -ml-2.5" />
                  </button>
                )
              })}

              {addressOutside && (
                <div
                  role="status"
                  className="flex flex-col gap-2 rounded-[18px] border border-warning/40 bg-warning-muted/20 p-4"
                >
                  <p className="text-t3 text-text-primary">
                    {t("This garage doesn't pick up from this address")}
                  </p>
                  <p className="text-t4 text-text-secondary">
                    {otherMode
                      ? t('Try another address, or book {mode} instead.', { mode: t(BOOKED_AS[otherMode]) })
                      : t('Try another address.')}
                  </p>
                  {otherMode && (
                    <button
                      type="button"
                      onClick={() => setChosenType(otherMode)}
                      className="fx-raised fx-press mt-1 inline-flex h-11 items-center self-start rounded-[14px] px-4 text-t4 font-semibold text-text-primary"
                    >
                      {t('Choose {mode}', { mode: t(BOOKING_TYPE_LABELS[otherMode]) })}
                    </button>
                  )}
                </div>
              )}

              {addressNeedsPin && (
                <div className="flex flex-col gap-2 rounded-[18px] border border-warning/40 bg-warning-muted/20 p-4">
                  <p
                    ref={pinStepRef}
                    tabIndex={-1}
                    className="scroll-mt-20 text-t3 text-text-primary outline-none"
                  >
                    {t('Pin the exact spot')}
                  </p>
                  <p className="text-t4 text-text-secondary">
                    {isPickup
                      ? t('We need it to check this garage collects from you, and so the driver finds your car.')
                      : t('We need it to check this garage travels to you.')}
                    {pinningAddress ? ` ${t('Saving...')}` : ''}
                  </p>
                  <LocationPicker showSearch onChange={handlePinAddress} />
                </div>
              )}

              <button
                type="button"
                onClick={() => setAddAddressOpen(true)}
                className="flex min-h-11 items-center justify-center gap-1.5 rounded-[14px] border border-dashed border-white/[0.18] text-t4 font-semibold text-[#C8C8D0] transition-colors hover:text-text-primary"
              >
                {isGuest ? (
                  t('Change address')
                ) : (
                  <>
                    <IconPlus size={15} aria-hidden className="text-[#ff4d66]" /> {t('Add another address')}
                  </>
                )}
              </button>
            </div>
          )}
        </section>
      )}

      {/* The earliest day with a free time is already picked, so the times
          show at once (F1); morning first. */}
      <section
        ref={slotStepRef}
        tabIndex={-1}
        aria-label={t('Date and time')}
        className="scroll-mt-20 outline-none"
        hidden={requestMode}
      >
        {!requestMode && (
        <WhenPicker
          autoPick
          vendorId={vendorId}
          serviceIds={serviceIds}
          value={selectedSlot}
          onChange={pickSlot}
          bookingType={bookingType}
          onLapse={handleSlotLapse}
          initialDate={dateParam ?? restoredDay}
          // A day with nothing left: "Notify me if a slot opens" (0047).
          renderDayExtra={(state) => (
            <SlotAlertAsk
              state={state}
              vendorId={vendorId}
              serviceIds={serviceIds}
              bookingType={bookingType}
            />
          )}
        />
        )}
      </section>

      {/* The car, already picked (F1): the default one, or the one on Home.
          Two-line tiles with the red light, the plate as it looks. */}
      <section hidden={requestMode}>
        <h2
          ref={carStepRef}
          tabIndex={-1}
          className="mb-2.5 scroll-mt-20 text-t2 font-semibold text-text-primary outline-none"
        >
          {t('Car')}
        </h2>
        {isGuest ? (
          // A guest (0062): the body type sets the price; the names follow.
          // Kept on the phone until they sign in at Pay.
          <GuestCarForm
            car={draftCar}
            onChange={(car) => {
              setDraftCar(car)
              setPickedVehicle(null)
            }}
          />
        ) : vehicles.length === 0 && !carDraftReady ? (
          <div className="flex flex-col items-start gap-2 rounded-[22px] border border-warning/40 bg-warning-muted/20 p-4">
            <p className="text-t3 text-text-primary">
              {t('Add a car to continue')}
            </p>
            <p className="text-t4 text-text-secondary">
              {t("We need to know which car we're washing — pricing can differ by type.")}
            </p>
            <button
              type="button"
              onClick={() => setAddCarOpen(true)}
              className="fx-raised fx-press mt-1 inline-flex h-11 items-center gap-1.5 rounded-[14px] px-4 text-t4 font-semibold text-text-primary"
            >
              <IconPlus size={15} aria-hidden className="text-[#ff4d66]" /> {t('Add a car')}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {/* The car entered before signing in (0062), saved at Pay while
                it stays chosen; tapping a saved car instead is "Use saved". */}
            {carDraftReady && draftCar && (
              <button
                type="button"
                aria-pressed={selectedVehicle === DRAFT_CAR}
                onClick={() => setPickedVehicle(DRAFT_CAR)}
                className="bk-opt flex min-h-14 min-w-0 flex-col justify-center gap-0.5 rounded-[18px] px-3.5 pb-3 pt-2.5 text-left"
              >
                <span className="truncate text-[14px] font-semibold text-text-primary">
                  {draftCar.make.trim()} {draftCar.model.trim()}
                </span>
                <span className="truncate text-t5 font-medium text-[#8E8E98]">
                  {t('{label} · new', { label: t(VEHICLE_TIERS.find((tier) => tier.value === draftCar.vehicleType)?.label ?? '') })}
                </span>
                <RedLight
                  state={selectedVehicle === DRAFT_CAR ? 'on' : 'off'}
                  className="absolute bottom-[5px] left-1/2 -ml-2.5"
                />
              </button>
            )}
            {vehicles.map((v) => {
              const on = selectedVehicle === v.id
              return (
                <button
                  key={v.id}
                  type="button"
                  // The red light, as chosen things have; red as a button
                  // here is Pay's.
                  aria-pressed={on}
                  onClick={() => setPickedVehicle(v.id)}
                  className="bk-opt flex min-h-14 min-w-0 flex-col justify-center gap-1 rounded-[18px] px-3.5 pb-3 pt-2.5 text-left"
                >
                  <span className="truncate text-[14px] font-semibold text-text-primary">
                    {v.make} {v.model}
                  </span>
                  {v.plate ? (
                    <NumberPlate plate={v.plate} size="sm" />
                  ) : (
                    <span className="truncate text-t5 font-medium text-[#8E8E98]">
                      {t(VEHICLE_TIERS.find((tier) => tier.value === v.vehicleType)?.label ?? '')}
                    </span>
                  )}
                  <RedLight state={on ? 'on' : 'off'} className="absolute bottom-[5px] left-1/2 -ml-2.5" />
                </button>
              )
            })}
            {/* In place, not a link to /profile: leaving the page would
                discard the time and any applied code. */}
            <button
              type="button"
              onClick={() => setAddCarOpen(true)}
              className="flex min-h-14 items-center justify-center gap-1.5 rounded-[18px] border border-dashed border-white/[0.18] text-t4 font-semibold text-[#C8C8D0] transition-colors hover:text-text-primary"
            >
              <IconPlus size={15} aria-hidden className="text-[#ff4d66]" /> {t('Add another car')}
            </button>
          </div>
        )}
      </section>

      {/* The add-ons, with the red-light Add (0068). */}
      {vendor && selectedServices.length > 0 && !requestMode && garageAddOns.length > 0 && (
        <CheckoutAddOns
          addOns={garageAddOns}
          picked={pickedAddOnIds}
          vehicleType={selectedVehicleType ?? undefined}
          onToggle={toggleAddOn}
        />
      )}

      {/* Savings: the best reward already applied (F1), codes, and Detlio
          credit. Shown once there is a car to price against, or credit to
          use (the credit switch shows for a car still being typed too, since
          credit is applied without one). Green offer chips: red on checkout
          is Pay's alone. */}
      {selectedServices.length > 0 &&
        (savedVehicleId || creditOffered) &&
        !unpricedForVehicle &&
        !nothingPriced && (
          <section aria-labelledby="checkout-savings" className="flex flex-col gap-2">
            <h2
              id="checkout-savings"
              className="mb-0.5 text-t2 font-semibold text-text-primary"
            >
              {t('Savings')}
            </h2>
            {/* Codes need a saved car to price against (the server's check). */}
            {savedVehicleId && (appliedDiscount ? (
              <div className="fx-raised flex min-h-14 items-center justify-between gap-3 rounded-[18px] pl-2 pr-2">
                <span className="flex min-w-0 items-center gap-3">
                  <span className="bk-coupon-tile grid size-10 shrink-0 place-items-center rounded-[12px]">
                    <IconPercentage size={18} aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-semibold text-text-primary">
                      {suggestionApplied && appliedReward
                        ? t('Best for you: {label}', { label: appliedReward.label })
                        : appliedReward
                          ? t('{label} applied', { label: appliedReward.label })
                          : appliedCoupon
                            ? t('Coupon applied: {title}', { title: appliedCoupon.title })
                            : freeWashes.some((w) => w.code.toUpperCase() === appliedDiscount.code.toUpperCase())
                              ? t('Free wash applied')
                              : t('{label} applied', { label: appliedDiscount.code })}
                    </span>
                    <span className="block text-t5 font-medium text-success">
                      {fill(t('Saves {money}'), { money: <span className="font-numeric">
                        {money(appliedDiscount.discountAmount)}
                      </span> })}
                      {suggestionApplied ? ` · ${t('applied')}` : ''}
                    </span>
                  </span>
                </span>
                {/* Neutral: red on checkout is kept for Pay. */}
                <button
                  type="button"
                  onClick={handleRemovePromo}
                  className="min-h-11 shrink-0 px-2 text-t4 font-semibold text-text-primary"
                >
                  {t('Remove')}
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setPromoOpen(true)}
                  className="fx-raised fx-press flex min-h-14 w-full items-center justify-between gap-3 rounded-[18px] pl-2 pr-4"
                >
                  <span className="flex items-center gap-3">
                    <span className="bk-coupon-tile grid size-10 place-items-center rounded-[12px]">
                      <IconPercentage size={18} aria-hidden />
                    </span>
                    <span className="text-[14px] font-semibold text-text-primary">
                      {t('Coupons and offers')}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-0.5 text-t4 font-medium text-[#8E8E98]">
                    {offerChecking ? t('Checking {code}…', { code: offerCode }) : t('Apply')}
                    <IconChevronRight size={15} aria-hidden />
                  </span>
                </button>
                {/* The code from Home did not survive a change of car or
                  services: said in the server's words, amber, with Remove
                  beside it since the customer never typed it. */}
                {offerProblem && (
                  <div className="flex items-center justify-between gap-3">
                    <p
                      role="status"
                      className="flex items-start gap-1.5 text-t4 text-error"
                    >
                      <IconAlertCircle
                        size={15}
                        className="mt-px shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        {t("{offerCode} doesn't apply to this booking. {offerProblem}", { offerCode: offerCode ?? '', offerProblem: offerProblem ?? '' })}
                      </span>
                    </p>
                    <button
                      type="button"
                      onClick={handleRemovePromo}
                      aria-label={t('Remove {name}', { name: offerCode ?? '' })}
                      className="-mr-2 min-h-11 shrink-0 px-2 text-t4 text-text-primary"
                    >
                      {t('Remove')}
                    </button>
                  </div>
                )}
                {/* Detlio Rewards (0050) and printed coupons (0056): one tap,
                  the same check as a typed code. */}
                {(rewardVouchers.length > 0 || myCoupons.length > 0 || freeWashes.length > 0) && (
                  <div className="flex flex-wrap gap-2">
                    {freeWashes.map((wash) => (
                      <button
                        key={wash.code}
                        type="button"
                        disabled={applyPromo.isPending}
                        onClick={() => handleApplyReward(wash.code)}
                        className="bk-offer-chip flex min-h-11 items-center rounded-[12px] px-3 text-t5 font-semibold disabled:opacity-50"
                      >
                        {t('Free wash · up to ₹{amount}', { amount: wash.amount })}
                      </button>
                    ))}
                    {rewardVouchers.slice(0, 4).map((voucher) => (
                      <button
                        key={voucher.id}
                        type="button"
                        disabled={applyPromo.isPending}
                        onClick={() => handleApplyReward(voucher.code!)}
                        className="bk-offer-chip flex min-h-11 items-center gap-1.5 rounded-[12px] px-3 text-t5 font-semibold disabled:opacity-50"
                      >
                        <span className="font-numeric">
                          {t('{rewardRupees} off', { rewardRupees: rewardRupees(voucher.amount) })}
                        </span>
                        <span>· {voucher.label}</span>
                      </button>
                    ))}
                    {myCoupons.slice(0, 4).map((coupon) => (
                      <button
                        key={coupon.id}
                        type="button"
                        disabled={applyPromo.isPending}
                        onClick={() => handleApplyReward(coupon.code)}
                        className="bk-offer-chip flex min-h-11 items-center rounded-[12px] px-3 text-t5 font-semibold disabled:opacity-50"
                      >
                        {coupon.title}
                      </button>
                    ))}
                  </div>
                )}
              </>
            ))}
            {/* Detlio credit (0049): a switch, on by default. */}
            {creditOffered && (
              <div className="flex min-h-14 items-center justify-between gap-3 rounded-[18px] border border-white/[0.07] bg-[#111114] px-3.5 py-2.5">
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[14px] font-semibold text-text-primary">
                    {fill(t('Use {money} Detlio credit'), { money: <span className="font-numeric">
                      {money(creditSplit.credit)}
                    </span> })}
                  </span>
                </span>
                <ScSwitch
                  label={t('Use Detlio credit')}
                  checked={creditSwitchOn}
                  disabled={loading}
                  onChange={setCreditSwitchOn}
                  className="-mr-2"
                />
              </div>
            )}
          </section>
        )}

      {/* The price, worked out in full: the customer should see the sum
          that produced what they are about to pay. */}
      {selectedServices.length > 0 && (
        <section
          aria-labelledby="checkout-price"
          className="flex flex-col gap-3"
        >
          <h2 id="checkout-price" className="sr-only">
            {t('Price')}
          </h2>
          <div className="fx-edge flex flex-col rounded-[22px] px-4 pb-4 pt-1.5 text-t4 font-medium">
            {/* Only once there is more than one line to add up. */}
            {lineCount > 1 && (
              <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] py-2.5">
                <span className="text-[#C8C8D0]">{t('Subtotal')}</span>
                <span className="font-numeric font-semibold text-text-primary">
                  {subtotal == null || !selectedVehicle ? '—' : money(subtotal)}
                </span>
              </div>
            )}
            {/* Pickup & drop's own line (0079): the fee and the road km,
                or Free. An accepted request's fee shows here too. */}
            {isPickup && (
              <div
                className="flex items-start justify-between gap-3 border-b border-white/[0.06] py-2.5"
                data-pickup-fee-line=""
              >
                <span className="min-w-0 text-[#C8C8D0]">
                  <span className="block">{pickupLineLabel(pickupRoadKm)}</span>
                  {selectedAddressRecord && (
                    <span
                      className="block truncate text-t5 text-text-muted"
                      data-clarity-mask="true"
                    >
                      {t('From and back to {address}', { address: selectedAddressRecord.address })}
                    </span>
                  )}
                </span>
                {pickupFee > 0 ? (
                  <span className="shrink-0 font-numeric font-semibold text-text-primary">{money(pickupFee)}</span>
                ) : (
                  <span className="shrink-0 text-success">{pickupFeeLabel(0)}</span>
                )}
              </div>
            )}
            {/* Detlio's own fee (0079): only while admin set it above ₹0. */}
            {convenienceFee > 0 && (
              <div
                className="flex items-center justify-between gap-3 border-b border-white/[0.06] py-2.5"
                data-convenience-fee-line=""
              >
                <span className="text-[#C8C8D0]">{t(CONVENIENCE_FEE_LABEL)}</span>
                <span className="font-numeric font-semibold text-text-primary">{money(convenienceFee)}</span>
              </div>
            )}
            {/* An accepted request's travel fee (0062): its own line (a
                pickup's is the pickup line above). */}
            {travelFee > 0 && !isPickup && (
              <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] py-2.5">
                <span className="text-[#C8C8D0]">{t('Travel fee')}</span>
                <span className="font-numeric font-semibold text-text-primary">{money(travelFee)}</span>
              </div>
            )}
            {appliedDiscount && (
              <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] py-2.5 text-[#4ADE80]">
                <span className="min-w-0 truncate">
                  {t('Discount ({code})', { code: appliedDiscount.code })}
                </span>
                <span className="shrink-0 font-numeric font-semibold">
                  −{money(appliedDiscount.discountAmount)}
                </span>
              </div>
            )}
            {creditApplied && (
              <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] py-2.5 text-[#4ADE80]">
                <span>{t('Detlio credit')}</span>
                <span className="shrink-0 font-numeric font-semibold">
                  −{money(creditSplit.credit)}
                </span>
              </div>
            )}
            <div className="flex items-baseline justify-between gap-3 pt-3.5">
              <span className="text-t3 font-semibold text-text-primary">
                {inspectionBooking ? t('Pay after inspection') : t('To pay')}
              </span>
              <span className="text-[26px] font-semibold leading-none tracking-[-0.02em] text-text-primary">
                {toPay == null || !selectedVehicle ? (
                  <span className="font-numeric">—</span>
                ) : (
                  <Odometer value={money(toPay)} numeric={toPay} />
                )}
              </span>
            </div>
          </div>

          {/* The fee is the whole price for pickup (0079). */}
          {isPickup && pickupFee > 0 && (
            <p className="flex items-start gap-1.5 text-t4 leading-relaxed text-text-primary">
              <IconCheck size={16} className="mt-px shrink-0 text-success" aria-hidden="true" />
              <span>{t(PICKUP_FEE_FULL_LINE)}</span>
            </p>
          )}

          {/* Before paying, on purpose (owner decision): who has the car
              while it is away. */}
          {isPickup && (
            <p className="flex items-start gap-1.5 text-t4 leading-relaxed text-text-primary">
              <IconShieldCheck
                size={16}
                className="mt-px shrink-0 text-text-secondary"
                aria-hidden="true"
              />
              <span>{t(PICKUP_RESPONSIBILITY_LINE)}</span>
            </p>
          )}

          {/* An inspection fee is not the whole price: how the rest is
              charged, before anyone pays the fee. */}
          {selectedServices.some(
            (service) => service.pricingType === 'on_inspection'
          ) && (
            <p className="text-t4 leading-relaxed text-text-secondary">
              {/* Every inspection line without a fee (0073): nothing now. */}
              {selectedServices.every(
                (service) =>
                  service.pricingType !== 'on_inspection' ||
                  isNoFeeInspection(service)
              )
                ? t('No inspection fee. After seeing your car the garage sends the price in the app, and you pay it here.')
                : t('You pay the inspection fee now. If the work costs more, the garage sends the final bill in the app and you pay the rest here.')}
            </p>
          )}

          {/* Mirrors what the server enforces: CANCELLATION_CUTOFF_MS and
              MAX_RESCHEDULES in bookings.service.ts, and the no-show rule ops
              applies (markNoShow). */}
          <p className="text-t5 font-medium leading-normal text-[#8E8E98]">
            {fill(t("{part} Cancel any time until the garage accepts. Once it has, cancel or reschedule up to 2 hours before your slot. You can reschedule up to 2 times; each new time goes back to the garage to accept, and if it can't take it, the booking is cancelled. If you don't turn up for an accepted booking, it isn't refunded."), { part: <span className="text-[#C8C8D0]">{t('Cancellation policy:')}</span> })}
            {isPickup &&
              ` ${t('Once the garage has collected your car, the booking can’t be cancelled or moved in the app.')}`}
            {isPickup && ` ${t(PICKUP_FEE_REFUND_LINE)}`}
          </p>

          {/* Coupons, rewards and credit belong to an account, so they show
              once the car is saved to one (0062). A code from a link is
              checked then, before paying. */}
          {selectedVehicle && !savedVehicleId && (
            <p className="text-t4 leading-relaxed text-text-secondary">
              {offerCode
                ? t('Code {code} is checked when you pay.', { code: offerCode })
                : t('Have a coupon? You can apply it once you’re signed in.')}
            </p>
          )}
        </section>
      )}

      {/* Sign in inside checkout (0062): at "Confirm", once everything else
          is chosen, or early from "Have an account? Sign in". */}
      {isGuest && (signInOpen || nextStep === 'signin') && (
        <CheckoutSignInCard
          signIn={signIn}
          headingRef={signInStepRef}
          busy={savingDraft || loading || finishingSignIn}
          onVerify={() => void handleVerify()}
          // "and pay" only for a new number, which goes straight on to pay;
          // a returning one stops after Verify to see what is theirs
          // (handleVerify), so its button must not promise a payment.
          verifyLabel={
            nextStep === 'signin' && signIn.isNew && toPay != null && toPay > 0 ? (
              fill(t('Verify and pay {amount}'), { amount: <span className="font-numeric">{money(toPay)}</span> })
            ) : nextStep === 'signin' ? (
              t('Verify and continue')
            ) : (
              t('Verify')
            )
          }
        />
      )}

      {/* Signed in: the account's name when it has none yet, and "Use
          saved" while what was entered before signing in is still chosen. */}
      {!isGuest && (needsName || signedInHere) && (
        <section aria-labelledby="checkout-signed-in" className="hub-card flex flex-col gap-3 p-5">
          <h2
            id="checkout-signed-in"
            ref={signInStepRef}
            tabIndex={-1}
            className="scroll-mt-20 text-t2 font-semibold text-text-primary outline-none"
          >
            {needsName ? (
              t('Your name')
            ) : authUser?.name && authUser.name !== 'User' ? (
              <>
                {t('Signed in as')}{' '}
                {/* A name: hidden from Clarity, like every name on screen. */}
                <span data-clarity-mask="true">{authUser.name}</span>
              </>
            ) : (
              t('Signed in')
            )}
          </h2>
          {needsName && (
            <ScInput
              data-clarity-mask="true"
              id="checkout-profile-name"
              label={t('Your name (for the garage)')}
              placeholder={t('Your name')}
              autoComplete="name"
              autoCapitalize="words"
              maxLength={255}
              value={profileName}
              onChange={(event) => setProfileName(event.target.value)}
            />
          )}
          {selectedVehicle === DRAFT_CAR && vehicles.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-t4 text-text-secondary">
                {t("We'll save the car you entered. Or use a saved one:")}
              </p>
              <div className="flex flex-wrap gap-2">
                {vehicles.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setPickedVehicle(v.id)}
                    className="fx-raised fx-press flex min-h-11 items-center rounded-[12px] px-3.5 text-t4 font-medium text-text-primary"
                  >
                    {t('Use saved: {make} {model}', { make: v.make, model: v.model })}
                  </button>
                ))}
              </div>
            </div>
          )}
          {selectedAddress === DRAFT_ADDRESS && addresses.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-t4 text-text-secondary">
                {t("We'll save the address you entered. Or use a saved one:")}
              </p>
              <div className="flex flex-wrap gap-2">
                {addresses.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => pickAddress(a.id)}
                    className="fx-raised fx-press flex min-h-11 items-center rounded-[12px] px-3.5 text-t4 font-medium text-text-primary"
                  >
                    {t('Use saved: {label}', { label: a.label })}
                  </button>
                ))}
              </div>
            </div>
          )}
          {!needsName && selectedVehicle !== DRAFT_CAR && selectedAddress !== DRAFT_ADDRESS && (
            <p className="text-t4 text-text-secondary">
              {t("You're signed in. Pay below to send your booking to the garage.")}
            </p>
          )}
        </section>
      )}

      {/* Room under the last section for the fixed bar, whatever it holds. */}
      <div
        aria-hidden
        className="shrink-0"
        style={{ height: `calc(${barHeight}px + env(safe-area-inset-bottom))` }}
      />

      <AddCarSheet
        open={addCarOpen}
        onClose={() => setAddCarOpen(false)}
        onAdded={(vehicle) => setPickedVehicle(vehicle.id)}
        hero={isHomeHubEnabled()}
      />

      <AddAddressSheet
        open={addAddressOpen}
        onClose={() => setAddAddressOpen(false)}
        onAdded={(address) => pickAddress(address.id)}
        pickup={isPickup}
        // A guest's address stays on the phone until they sign in (0062).
        onSaveLocal={
          isGuest
            ? (address) => {
                setDraftAddress(address)
                setRefusedAddressIds((ids) => ids.filter((id) => id !== DRAFT_ADDRESS))
                track('address_select', { vendorId, mode: bookingType })
              }
            : undefined
        }
      />

      {/* Coupon entry as a sheet: the summary never reflows under the
          customer, and the field gets room plus a keyboard. */}
      <ScSheet
        open={promoOpen}
        onClose={() => setPromoOpen(false)}
        dismissible={!applyPromo.isPending}
        aria-label={t('Coupons and offers')}
        className="px-[18px]"
      >
        <h2 className="text-t2 font-semibold text-text-primary">
          {t('Coupons and offers')}
        </h2>

        <div className="fx-recessed mt-4 flex items-center gap-2 rounded-[14px] px-3.5">
          <input
            id="promo-code"
            aria-label={t('Coupon code')}
            aria-invalid={promoError ? true : undefined}
            aria-describedby={promoError ? 'promo-code-error' : undefined}
            autoFocus
            autoCapitalize="characters"
            autoComplete="off"
            placeholder={t('Enter coupon code')}
            value={promoInput}
            onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === 'Enter' && handleApplyPromo()}
            className="min-w-0 flex-1 bg-transparent py-3.5 text-t3 font-medium uppercase text-text-primary outline-none placeholder:normal-case placeholder:text-[#8E8E98]"
          />
          {/* White, not red: the sheet's action is a text action (F5). */}
          <button
            type="button"
            disabled={!canApplyPromo || applyPromo.isPending}
            onClick={handleApplyPromo}
            className="-mr-1 min-h-11 shrink-0 px-2 text-t3 font-semibold text-text-primary transition-colors disabled:text-text-muted"
          >
            {applyPromo.isPending ? t('Checking…') : t('Apply')}
          </button>
        </div>

        {/* Amber with an icon, never red. Kept a single <p>: the e2e page
            object finds the message as the sheet's one paragraph that is not
            the static hint below. */}
        {promoError && (
          <p
            id="promo-code-error"
            role="alert"
            className="mt-2 flex items-start gap-1.5 text-t4 text-error"
          >
            <IconAlertCircle
              size={15}
              className="mt-px shrink-0"
              aria-hidden="true"
            />
            {promoError}
          </p>
        )}

        <p className="mt-4 text-t4 text-text-muted">
          {t('Have a code from Detlio? Enter it above to see your savings before you pay.')}
        </p>
      </ScSheet>
      </main>

      <div
        ref={barRef}
        className="bk-bar fixed bottom-0 left-1/2 z-40 w-full max-w-[428px] -translate-x-1/2 rounded-t-[24px] px-4 pt-3 pb-[calc(1rem_+_env(safe-area-inset-bottom))]"
      >
        {/* Says each step after payment out loud. On the page from the first
            render and only its text changes, so it is announced. */}
        <p role="status" className="sr-only">
          {paid?.phase === 'confirming'
            ? t('Payment received. Confirming your booking.')
            : paid
              ? paymentReceivedText(
                  paid.paymentId,
                  paid.phase === 'failed' ? paid.refundMessage : undefined
                )
              : ''}
        </p>
        {paid && paid.phase !== 'confirming' ? (
          // Paid, and no booking to show yet (or one that could not be made).
          // Pay is gone from this screen for good.
          <PaymentReceivedPanel
            paymentId={paid.paymentId}
            refundMessage={
              paid.phase === 'failed' ? paid.refundMessage : undefined
            }
          />
        ) : paid ? (
          // Graphite with a spinner, not the red button: red means "this pays".
          <ScButton
            disabled
            className="bk-cta-wait flex h-[52px] items-center justify-center gap-2 rounded-[16px] py-0 text-t4 font-semibold disabled:cursor-wait disabled:opacity-100"
          >
            <IconLoader2
              size={16}
              className="shrink-0 animate-spin"
              aria-hidden="true"
            />
            {t('Payment received — confirming your booking…')}
          </ScButton>
        ) : (
          <>
            {/* The running total from the first second (F1): what, for which
                car, and how much. */}
            {selectedServices.length > 0 && (
              <div className="mb-2.5 flex items-baseline justify-between gap-3 text-t5 font-medium">
                <span className="min-w-0 truncate text-[#A8A8B2]">
                  {bookingSummary}
                  {selectedCar ? ` · ${selectedCar.model}` : ''}
                </span>
                {subtotal != null && selectedVehicle && (
                  <span className="shrink-0 text-[#A8A8B2]">
                    {inspectionBooking
                      ? t('Pay after inspection')
                      : toPay != null && toPay !== subtotal
                        ? t('To pay')
                        : t('Total')}{' '}
                    <span className="font-numeric text-t3 font-semibold text-text-primary">
                      {money(toPay ?? subtotal)}
                    </span>
                  </span>
                )}
              </div>
            )}
            {/* Two promises right above Pay, where people hesitate (F4). */}
            {!nextStep && (
              <ul className="mb-2.5 flex flex-col items-center gap-1 text-t5 font-medium text-[#C8C8D0]">
                {guaranteeApplies && (
                  // Short, beside Pay; the full promise is on the claim screen.
                  <li
                    className="flex items-center gap-1.5"
                    title={`${t(GUARANTEE_BADGE)} — ${t(GUARANTEE_SUMMARY)}`}
                  >
                    <IconShieldCheck
                      size={13}
                      aria-hidden
                      className="shrink-0 text-[#4ADE80]"
                    />
                    {t("Free redo within 48 hours if you're not happy")}
                  </li>
                )}
                <li className="flex items-center gap-1.5">
                  <IconRefresh
                    size={13}
                    aria-hidden
                    className="shrink-0 text-[#4ADE80]"
                  />
                  {t('Free cancel until the garage accepts')}
                </li>
              </ul>
            )}
            {/* Said once more right above Pay, for a garage in another town:
                a fact, never a step. */}
            {townLine && (
              <OutsideCityLine
                id="checkout-outside-city"
                text={townLine}
                className="mb-2 justify-center text-center"
              />
            )}
            {/* Grey while a step is missing, naming it; a tap scrolls there
                and nudges it. Once nothing is missing it is the solid red
                Pay, which pops once as it arrives. */}
            <div ref={ctaRef} className="bk-cta">
            <MainAction
              // Disabled only while a payment is opening. Before that it is
              // never a dead end: it names what is missing and goes there.
              disabled={loading || savingDraft || finishingSignIn}
              aria-describedby={
                townLine
                  ? 'checkout-outside-city checkout-cta-hint'
                  : 'checkout-cta-hint'
              }
              onClick={
                nextStep ? () => goToStep(nextStep) : () => void handlePay()
              }
              className={cn(
                // At least 52px, growing to two lines rather than spilling
                // when a step's name is long (Tamil).
                'h-auto min-h-[52px] rounded-[16px] py-1.5 text-center text-t3 leading-tight font-semibold',
                // Grey until the booking is ready, so red only ever means
                // "this pays" (F5's "not ready yet").
                nextStep && 'bk-cta-wait hover:bg-transparent',
                loading && 'disabled:cursor-wait disabled:opacity-100'
              )}
              hero={!nextStep}
              heroClassName={cn(
                'h-[52px] rounded-[16px] text-t3 font-semibold',
                loading && 'disabled:cursor-wait disabled:opacity-100'
              )}
              heroIcon={
                !loading && (
                  <IconArrowUpRight size={16} stroke={1.8} aria-hidden />
                )
              }
            >
              {loading ? (
                t('Processing payment...')
              ) : savingDraft ? (
                t('Saving your car…')
              ) : !nextStep && applyPromo.isPending ? (
                // Pay waits for the code being checked (see handleConfirm).
                t('Checking…')
              ) : nextStep ? (
                stepLabels[nextStep]
              ) : toPay == null ? (
                t('Confirm booking')
              ) : inspectionBooking ? (
                t('Book now')
              ) : freeBooking ? (
                t('Book your free wash')
              ) : toPay === 0 ? (
                t('Book with credit')
              ) : (
                <>
                  {fill(t('Pay {money}'), { money: <span className="font-numeric">{money(toPay)}</span> })}
                </>
              )}
            </MainAction>
            </div>
            <p
              id="checkout-cta-hint"
              className="mx-1 mt-2.5 text-center text-t5 font-medium leading-snug text-text-muted"
            >
              {nextStep === 'address' ? (
                addressOptions.length === 0 ? (
                  isPickup ? (
                    t('Add the address we should collect your car from.')
                  ) : (
                    t('Add the address we should come to.')
                  )
                ) : isPickup ? (
                  t('Pick the address we should collect your car from.')
                ) : (
                  t('Pick the address we should come to.')
                )
              ) : nextStep === 'pin' ? (
                isPickup ? (
                  t('We need the exact spot to check this garage collects from you.')
                ) : (
                  t('We need the exact spot to check this garage travels to you.')
                )
              ) : nextStep === 'outside' ? (
                outsideAdvice
              ) : nextStep === 'signin' ? (
                t('Sign in with your number to pay. No password: we text you a code.')
              ) : nextStep === 'name' ? (
                t('The garage sees your name on your booking.')
              ) : nextStep === 'unpriced' ? (
                tn(
                  unpricedLines.length,
                  '{names} is not priced for your vehicle type. Remove it, pick another car, or contact the garage.',
                  '{names} are not priced for your vehicle type. Remove them, pick another car, or contact the garage.',
                  { names: unpricedLines.map((line) => line.service.name).join(', ') }
                )
              ) : nextStep ? (
                t('You pay now. Your booking is confirmed once the garage accepts it.')
              ) : inspectionBooking ? (
                t('Nothing to pay now. After inspecting your car the garage sends the price in the app, and you pay it here. Your booking is confirmed once the garage accepts it.')
              ) : freeBooking ? (
                t('Your free wash covers it: nothing to pay. Your booking is confirmed once the garage accepts it.')
              ) : toPay === 0 ? (
                t('Paid with your Detlio credit. Your booking is confirmed once the garage accepts it.')
              ) : (
                // Who takes the money, said where people hesitate (F4).
                <>
                  <IconLock
                    size={12}
                    aria-hidden
                    className="mr-1 inline align-[-1px]"
                  />
                  {t('Secure payment by Razorpay · UPI, cards, net banking. Your booking is confirmed once the garage accepts it.')}
                </>
              )}
            </p>
            {/* Beside Pay, as Razorpay and the E-Commerce Rules expect. New
                tabs, so the time, car and code picked here are still here. */}
            <p className="mt-1 text-center text-t5 text-text-muted">
              {/* Nothing paid (a no-fee inspection, a free wash, credit): "By booking". */}
              {fill(checkoutAgreement(toPay, 'web'), { part: <a
                href={LEGAL_PATHS.terms}
                target="_blank"
                rel="noopener"
                className="inline-flex min-h-6 items-center underline underline-offset-2 hover:text-text-primary"
              >
                {t('Terms')}
              </a>, part2: <a
                href={LEGAL_PATHS.refunds}
                target="_blank"
                rel="noopener"
                className="inline-flex min-h-6 items-center underline underline-offset-2 hover:text-text-primary"
              >
                {t('Cancellation & Refund Policy')}
              </a> })}
            </p>
          </>
        )}
      </div>
    </div>
  )
}

export default function BookPage({
  params,
}: {
  params: Promise<{ vendorId: string }>
}) {
  const { vendorId } = use(params)
  return (
    <Suspense>
      <BookContent vendorId={vendorId} />
    </Suspense>
  )
}
