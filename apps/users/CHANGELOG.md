# Changelog — web

Customer, vendor and admin front end. Versioned independently of the API; see
`server/CHANGELOG.md` for that side.

The version lives in `web/package.json`. `next.config.ts` inlines it at build
time as `NEXT_PUBLIC_APP_VERSION`, and the app prints it to the browser console
on load, so a bug report can name the build it came from. Bump the version and
add a section here in the same commit.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
Dates before 0.2.0 come from the git history and summarise commits rather than
reconstructing every change in them.

## [Unreleased]

- A service video in the details sheet starts on its own. If the browser blocks sound, it starts muted and the sound button turns it on.

- **Back keeps the At garage / Doorstep / Pickup tab.** Choosing Doorstep or
  Pickup on the garage list now writes `?mode=` into the URL in place (no new
  history step), as the garage page already did, so Back from a garage lands
  on the same tab instead of At garage. The customer app does the same with
  the route's `mode` on the list and the garage page. The query helper is
  `searchWithMode` in `@repo/core/booking-types`.
- **A garage has 15 minutes to accept**, down from 30 (API, set by
  `GARAGE_RESPONSE_MINUTES`). The screens read the window from the booking,
  so nothing changed here.

- **Offers come first on Home, in white.** Up to three offers now sit at the
  top of Home, after anything the customer must act on (a bill, extra work)
  and above the rate card, the car and Book a wash, as the white tickets the
  admin's "Preview on Home" already showed (owner, 24 Nov 2026; F2 had them
  below the car, dark). Same in the customer app, where the ticket is white
  in both Light and Dark.

- **Delete your account, on the web** (`/delete-account`). A public, static,
  indexable page the app stores link to: how a customer deletes their
  account in the app, what is deleted and kept, what to finish first, how to
  ask us when the app is not to hand, and how garage staff and owners do it.
  Linked from both footers and the Privacy Policy. Outside the legal pages'
  draft switch on purpose (`LegalDoc.standing`: no noindex, no "not yet in
  force" banner); the text is still in the lawyer's Markdown copy.

- **Trust & look** (API 0063). Bronze / Silver / Gold medals replace the
  "Documents verified" shield and the "Detlio Certified" seal: one medal on
  cards, the garage page ("What this means" lists every standard), checkout
  and the Service History certificate; "Certified only" is "Silver & above"
  (hidden while Detlio shows neither). The garage portal gets "Your tier" on
  Home (each missing step with a link), a banner while an agreement version
  waits, and `/agreement` (Read (PDF), "I agree to the terms", Confirm).
  Admin: Settings → Tiers (a switch per tier) and Garage agreement (publish
  a versioned PDF), the edit page's Tier tab (tier, steps, acceptances, "Hide
  this garage's medal") above Gold (Certify is "Award Gold"), and "Verified
  by Detlio" is "Show to customers" everywhere. Garages and services without
  photos get a designed cover, a monogram and category icons; nothing says
  "Sample" any more; a description's "- " points show as "What's included".
  Terms §16 describes the medals.

- **Customer reach** (API 0062). Part 1: the landing page is the app, area
  chips, never-empty lists, guest checkout. Part 2: "Request a visit" /
  "Request a pickup" on garages just outside their area (a sheet with
  services, a time window and the address; nothing paid), Your requests
  (`/requests`: the clock, Confirm & pay, what next when nobody could), the
  garage portal's Requests inbox (travel fee, start time, Accept / Can't)
  and Home badge, checkout confirming an accepted request with the travel
  fee as its own line, the free-wash card and sheet for an area with no
  garage (× back after 7 days, 3 times; "Notify me" once 50 are taken),
  Recommend a garage, Home's live status (launch banner once, requests,
  free wash ready, on the list), the free wash as a checkout chip, the
  travel fee on the booking, receipt and Earnings. Fix: the Detlio credit
  switch shows for a returning account still using the car it typed.

- **Tracking: consent, Meta Pixel, Clarity, behaviour funnel** (API 0061).
  One cookie question for analytics and marketing ("Allow" writes
  `detlio_consent=all`; the first banner's `marketing` keeps the Pixel only
  and is asked again). The Meta Pixel and Conversions API Purchase share a
  hashed event id (`purchase_` + SHA-256 of the booking id), the Pixel
  stays off booking, car and invite pages, and Meta never gets a query
  string: every request to facebook.com (the Pixel's and Chrome's
  attribution trigger) has its page and referrer addresses cut to origin +
  path, and a path holding a code or a booking's id cut before it
  (`lib/meta-request-shield.ts`, `metaPageAddress`), so checkout's promo
  code and saved address id, and a gift's code in a referrer, stay with
  us. The cookie bar steps out of sight while a sheet or dialog is open,
  which it would otherwise draw over. Microsoft Clarity
  (`NEXT_PUBLIC_CLARITY_ID`, only after Allow) with a "step" tag per usage
  event, and phone, code, name, address, plate, coupon/gift codes and
  free-text boxes masked (`data-clarity-mask`). New usage events for the
  landing → paid steps, the visit's source on `app_open`, the sign-in
  joining the visit, and `?team-device=1` for the team's own browsers.
  Admin: Statistics → Behaviour (funnel by visits, last step before leaving,
  Source / Device / 7 or 30 days, "Open recordings in Clarity"). Privacy
  Policy: a Clarity section, cookie rows, the Pixel's pages and hashed id.

- **Customer UX round (audit F1–F14, approved mockups).** Checkout ("Book your wash") opens on the earliest day with a free time, morning first, with the default car (or the one on Home) chosen and the total in the bottom bar from the start, so Home → Pay is six taps; the garage's rating and Detlio Certified ride along, the best reward voucher is applied for the customer ("Best for you"), and two promises plus "Secure payment by Razorpay" sit above Pay. Booking pages lead with the status in plain words and a thin four-step bar, then what needs the customer, the rating first on a finished job with Book again as the one red button, details and contact as short rows (Call the garage during the contact window), and Cancel as an amber text action. The bookings list names the car, says what a booking needs ("Approve extra work · ₹650", red hairline) and when the garage answers. Home: the must-act card in full with one red pill, the car switched by tapping its name, the Shine Card labelled, the offer a dark ticket below the car, nothing cut off, and "Good morning" instead of the emoji. The floating nav has labels. Rupees have Indian commas everywhere, times read "9:00 am", "vendor" is "garage", headings are in sentence case, every chip is 44pt, the drawn service art loses its "Sample" badge, an empty garage list offers a way on, Wrapped without a year opens the latest one, and cards use Home's surface on every screen.

- The red button's shine now finishes within 5 seconds (two 1.3 s sweeps, 0.4 s in; the animation ends at 4.8 s), inside WCAG 2.2.2's limit for moving content.
- Rewards and gifts design review fixes: Invite a friend's Share and Copy link (and the Birthday Save and scratch card Try again buttons) keep the icon and label on one centred row; Home's Shine Card stars sit clear of Book a wash; a challenge reads "3 washes win"; every ₹ amount on the rewards screens is grouped ("₹1,500"); dates say "Sep", not "Sept"; "since Oct 2026" stays on one line; a scratch card scratched earlier still says when to use its prize; the gift link's "shown only now" warning is an amber notice; and Wrapped's privacy note fits on the first screen.

### Added

- **The Detlio Garage** (API 0057): the album at Profile → Detlio Rewards
  → Garage (40 supercar cards in 8 rows of 5: collected cards as their
  licensed photo with the number and name, missing ones blurred and
  darkened, progress, rarity filter, the odds in plain words, a card's sheet
  with Share to Instagram as a Story or Post), the pull reveal (a 3D flip
  with a burst in the rarity's colour, a gold one for a Legendary, a fade
  under reduced motion) on the booking page and as a sheet on Home and the
  album, a Garage card under a scratch card, and Admin → Rewards → Garage
  (settings, series, cards from the photo pool, uploads for a future series,
  figures, CSV) plus "Detlio Garage cards" as a challenge reward. Every card
  says "Cars shown for illustration only. Not affiliated with any car maker."

- **Printed coupons with QR codes** (API 0056). Customer: `/c/<code>`, the
  page a coupon's QR opens (the offer and every condition, "Add to my
  Detlio"; signed out it signs in or up and adds it on return; then "Book a
  wash" takes it to checkout), Profile → Coupons ("Have a coupon?" with a
  code box and Scan, which reads the QR with the camera where the browser
  has `BarcodeDetector`; the coupons added, with Use now), and "Your
  coupons" chips at checkout. No Meta Pixel on the coupon page; usage
  events `coupon_scan` and `coupon_redeem`. Admin: Discounts → Coupons
  (batches with printed / scanned / added / bookings / new customers /
  cost, the same added up by where they were given out, New batch, a
  batch's page with Print sheet — A4, 10 a page with cut lines and a QR
  each, saved as a PDF from the print window — Codes CSV, who added them
  with CSV, Void a code, Void batch). `qrcode-generator` 2.0.4 pinned in
  admin as in users.

- **Badges, challenges and Detlio Wrapped** (API 0054, only while rewards
  are live). Rewards page: the live challenges with a silver progress bar
  ("1 of 3 — 4 days left"), the badge cabinet (earned in colour, locked ones
  grey with how to earn and how far), and, from 1 December, "Your Detlio
  Wrapped". A sheet celebrates each new badge once (Home and the Rewards
  page; a push opens it). Home: the most pressing challenge as a line under
  the rewards line, not a card. Profile: the badge count. Wrapped
  (`/profile/rewards/wrapped`): 5–7 story cards; each shares as a 1080×1920
  image drawn on the phone (Web Share, or a download), with the first name
  (a switch hides it), garage names and "Book on detlio.com" only. All
  motion stops under prefers-reduced-motion. Admin → Rewards gains
  Achievements (badges on/off, bonus stamps, counts), Challenges (create,
  publish, edit, end; participants, winners, cost; results CSV) and Wrapped
  (made, told, opened, shared; any customer's preview).

- **Detlio Service History certificate** (API 0053). A car's history page
  links to "Service history certificate" (`/profile/cars/<id>/certificate`):
  an A4 record on white paper with the Detlio wordmark and seal, the car
  (make, model, colour, body type, masked registration), every completed job
  through Detlio newest first (date, garage with its Certified or Documents
  verified mark, services, whether photos were taken), totals, a certificate
  number and issue date. "Print / Save as PDF", and a share panel: Share
  link (optional expiry: 7, 30 or 90 days), a QR code and short link printed
  on the certificate, Share / Copy link, how often it was opened, Stop
  sharing and New link. "Include before/after photos" is off by default and
  shows a number-plate warning before it goes on. The public page
  (`/verify/<token>`, signed out, server-rendered, not indexed, no referrer,
  no Meta Pixel) says "Genuine Detlio record" and shows the same summary
  without the owner's details, or "This certificate is no longer shared".
  Admin: a "Service history certificates" card on Statistics → Overview.
  New dependency: `qrcode-generator` 2.0.4 (users app, no dependencies).

- **"Did the garage ask you to book directly?"** (API 0052). Customer app: a
  booking from the garage's acceptance until 30 days after completion shows
  a quiet line under Help ("Did the garage ask you to book directly?"), and
  Help gains the same question; both open a sheet with what happened (five
  chips) and an optional note, saying the garage is never told who reported
  it and, while Detlio credit is on, "If we confirm it, we add ₹100 to your
  Detlio credit (once per garage)". Once sent, the booking page says where
  the report stands; a confirmed reward is an Updates row ("Thanks — ₹100
  added to your Detlio credit", opening Detlio credit) and a push. Garage
  portal: Home ends with "Asking Detlio customers to book directly breaks
  your agreement and can lead to suspension." Admin: a Bypass reports page
  (header nav "Bypass"; linked from Complaints on a phone) with New /
  Confirmed / Dismissed, each report's garage (with its strikes), booking,
  customer, what happened and note, and Confirm / Dismiss with a typed
  name; a Customer drop-off page (regulars who went quiet, per garage and
  one by one, linked to the garage and the customer's last booking there);
  a strike line on the garage card (red at 2+) and a strikes card on the
  garage page; "Report rewards" on Gifts. The Detlio Certified sheet gains
  "Has not been found asking customers to book or pay outside Detlio in the
  last 180 days." Lawyer notes on the garage agreement's non-solicitation
  clause: `apps/users/lib/legal/bypass-reports.ts` (not public copy).

- **Contact windows: phone numbers only around the job** (API: no
  migration; owner decision, 18 Oct 2026, no chat or masked calling).
  Customer app: the booking's Help sheet offers the garage's Call and
  WhatsApp only from 2 hours before the booking until an hour after the job
  is done; otherwise it says "The garage's number shows 2 hours before your
  booking." (or "…is hidden after your booking.") above the Detlio team's
  Call and WhatsApp, which are always there. The address and Directions are
  unchanged. Garage portal: a job card always names the customer; Call and
  WhatsApp show inside the window (now also for the hour after completion),
  otherwise "Customer's number shows 2 hours before the job." (or "…is hidden
  after the job.") with "Need to reach the customer? Contact Detlio support"
  (WhatsApp, booking reference typed in); a doorstep or pickup address stays
  on the card. The "passed without being accepted" line no longer says to
  call the customer. Help centre, Terms, Privacy and Service delivery say the
  window (`apps/users/lib/legal/contact-window.ts`, with a lawyer note:
  Detlio support is the channel outside it).

- **Detlio Guarantee: a free redo within 48 hours, behind the API's
  `GUARANTEE_ENABLED` (default off; every entry point hidden while off).**
  - Customer app: on a completed wash or detailing inside its 48 hours, the
    booking page offers "Not happy? Detlio Guarantee — free redo", opening
    `/bookings/[id]/guarantee`: what is wrong (from a list), at least two
    photos taken with the camera (metadata stripped in the browser), and the
    garage's before and after photos alongside. Then the claim's status in
    plain words (waiting for the garage, with Detlio, redo booked for …,
    refund approved, not approved and why) and, once approved, a picker of
    the garage's free times within 7 days to book the ₹0 redo. A redo
    booking says "Free redo" and has no receipt. Checkout shows "Covered by
    Detlio Guarantee" for washes and detailing; Help has a draft answer
    (shown only while it is on); Updates has five new rows (`redo_*`).
    Lawyer notes (never public copy) in `lib/legal/guarantee.ts`, in the
    Terms' cancellations section.
  - Garage portal: a Home card and `/guarantee` (owner seat): each claim with
    the customer's photos beside the garage's before/after, the 12-hour
    countdown, Accept and Dispute (with a note); "Free redo · ₹0" on the job
    card.
  - Admin: **Redo claims** (`/guarantee`, in the header while on): Needs
    decision / Open / Closed, overdue highlighted, the customer's history and
    flags (first booking, claims often, claims left); a claim's page with both
    sides' photos and Decide (redo, refund instead, not approved) with a
    typed name. The garage card says "N redo claims in 90 days"; the booking
    detail badges a free redo and a refund instead.
- **Detlio Rewards** (API 0050, shown only while the API says rewards are
  live; hidden while off or loading). Home: the Shine Card's stars under the
  car (a new stamp pops in once) and one line under it ("2 more washes to
  your reward", the level, a scratch card or voucher waiting) — not a card,
  so Home's two-card rule holds. Profile → Detlio Rewards
  (`/profile/rewards`): the lifetime line ("You've saved ₹X with Detlio
  Rewards · N washes · since …"), the Shine Card, scratch cards (scratch
  with a finger, or Reveal), vouchers with their codes, the level with
  "N more to reach / keep" and the ladder of what each level unlocks, the
  monthly streak, an optional birthday, Invite a friend and the history.
  The booking page shows the job's scratch card once completed; checkout
  offers "Your rewards" under the coupon row (one voucher, applied like a
  code); `/invite/<code>` is the invite page. Silver, never red; every
  animation stops under prefers-reduced-motion. Garage portal: a Diamond or
  Detlio Icon customer's level name on the job card. Admin: Rewards
  (Overview with a CSV, Customers with a timeline and Adjust, Settings).

- **Gift a wash: Detlio gifts and Detlio credit** (API 0049, shown only
  while the API has `GIFTS_ENABLED` on; every entry point is hidden while it
  is off or its config is loading, and a gift page opened directly says
  "Gifts aren't available yet"). Customer app: Profile gains "Detlio credit"
  (with the balance) and "Gift a wash". Gift a wash (`/profile/gifts/new`):
  ₹500, ₹1,000, ₹2,000 or another whole amount from ₹300 to ₹5,000, the
  person's name, an optional message and one of three cards (Shine,
  Midnight, Fresh), paid through Razorpay; then a share screen with the
  link, Share, Copy link, WhatsApp, and a printable card with the code.
  Gifts you sent (`/profile/gifts`): each gift's state and its purchase
  evidence ("Gift G-000123 · paid ₹1,000 on … · Razorpay payment pay_…"),
  with "Get the link", or "Get a new link" (any link shared before stops
  working). The gift page (`/gift/<code>`, signed in or not, no referrer,
  not indexed): the card, "₹X Detlio gift for <name>", who it is from, the
  message, "Use by <date>" and "Redeem on Detlio" (sign-in first when
  signed out), which adds it to the customer's credit. Detlio credit
  (`/profile/credit`): balance, next expiry, what expires within 30 days,
  the history, and "Have a gift code?". Checkout: "Use ₹X Detlio credit"
  (a switch, on by default) after any coupon, with "Detlio credit −₹X" and
  "To pay ₹Y"; credit that covers it all books at once ("Book with
  credit", no payment sheet). Bookings: "Paid with Detlio credit ₹X"; a
  cancellation's refund line says the credit part separately ("₹X back in
  your Detlio credit") and the bank's 5–7 working days only about the part
  paid online; the receipt splits "Paid at booking" into Detlio credit and
  Online (Razorpay). The Meta Pixel stays off pages whose address holds a
  gift code, and usage events record `/gift/:code`. Admin: a Gifts page
  (header nav, only while gifts are on) with the outstanding liability,
  sold / redeemed / not yet redeemed / expiring / credit balance tiles, the
  gifts list by state (`?show=`) with buyer, redeemer, Razorpay payment,
  Test/Fake tags and "Cancel gift" (name and reason), and Customer credit
  (find by phone, top balances, the ledger, "Adjust credit" with a reason,
  recorded in the audit log); a booking's payment shows "Paid with Detlio
  credit ₹X".

- **Detlio Certified** (API 0048). Customer app: a "Detlio Certified" seal
  on the garage page with "What this means" (the standards in plain words,
  in a sheet, before and after photos on 90% of jobs included), the seal after the name on garage cards (in place of the
  Documents verified shield, which it includes; still one row on a 360px
  card), and a "Certified only" chip first in the garage list's chip row
  (filtered on the server, so sorting and paging hold). Garage portal: a
  "Detlio Certified" card on Home for the owner seat: certified (and, if
  falling short, the date to put it right by) or how many standards it
  meets, each with its own figure against the target, and Detlio's check.
  Admin: a Certification tab on the garage edit page (standards met or
  not, quality-check history and "Record a check", Certify and Revoke, each
  saved on its own) and "Certified" / "Eligible, not yet certified" chips
  and a card line on the garage list.

- **"Notify me if a slot opens"** (API 0047). Checkout: on a day that is
  all booked, a card under the times with the part of the day (Any time,
  Morning, Afternoon, Evening) and "Notify me"; on a day with times left, a
  quiet "None of these suit you?" line for the parts that have none. Once
  set it says it is waiting, with Stop waiting. The garage page shows the
  days waited on there; Profile → Slot alerts lists them all (while any
  wait). A time that opens shows in Updates (and as a notification when
  they are on), opening checkout on that day: `?date=` now opens the slot
  picker on it. The shared `SlotPicker` gains `initialDate` and
  `renderDayExtra`.

- **Car history and coating/detailing reminders** (API 0046). Profile → a
  car (and the new history disc beside the pencil on Home's car) opens its
  history: every completed job newest first, a moved booking once, with the
  garage, services, amount paid and links to the booking, its receipt and
  its before & after photos; washes and spend this year; a filter by
  service; "N cancelled bookings aren't listed" with a link to My bookings;
  and an empty state. The car's next follow-up (a maintenance wash 3 months
  and a coating check 12 months after a coating, another detailing 6 months
  after a detailing) shows there with Book (the search for that service,
  with the car chosen), Remind me in 2 weeks and Dismiss; on Home as a soft
  card when no other card wants the place; and in Updates on its due date.
  The booking page's job photos gain a `#job-photos` anchor.

- **Job photo standards** (API 0045). Garage portal: each job's before and
  after photos are a guided checklist (Front, Back, Left side, Right side,
  Interior; a tap opens the back camera; extras under More), with the
  customer's own photos read-only beneath; while the standard is on,
  Mark in progress waits for 2 before photos and Mark completed (pickup &
  drop: Out for delivery and Delivered) for 2 after photos, with the words
  beside the disabled button ("Add 2 before photos to start."). Customer
  app: "Your car's condition" on the booking page, up to 4 photos before
  the work starts and 4 for a day after it is done, from the same angles,
  re-encoded in the browser first. After completion the booking page, the
  portal's Completed card and admin show a before/after slider of matching
  angles. Admin: the booking's photos with angle, who and when, the
  standard, and "Waive photos for this booking" (typed name and reason);
  complaints about damage or the quality of the work show the booking's
  photos; garage cards show photo compliance over the last 90 days.

- **Free browser notifications** (API 0044, shown only once the API has its
  VAPID keys). Customer app: Profile → Notifications, with "Notifications
  on this device" (asks the browser, then subscribes), two account switches
  ("Booking updates", "Reminders", both on), "Send me a test notification",
  and on an iPhone tab the Home Screen steps (iOS 16.4+). Garage portal:
  Settings → Notifications (owners and operators alike) and a dismissible
  "Turn on new-booking alerts" banner on Home and Bookings until this device
  is on; a new web app manifest and Home Screen icon so the portal can be
  installed. Both apps get a minimal `/sw.js` that only shows a
  notification and opens its page on tap (no offline cache, no fetch
  handler), registered only when notifications are turned on. A
  notification opens its booking (customer) or its job in the right tab of
  Bookings (`/bookings?tab=…#job-…`, portal). Signing out of either app
  removes that browser's subscription. Admin: an Alerts page (header nav;
  Statistics links to it on a phone) saying whether Telegram is set up,
  with "Send test alert".

- **Garage documents and the "Documents verified" badge.** Garage portal:
  Settings → Documents (owner only, shown once the server has its private
  documents bucket): each document with what to upload ("Cover the first 8
  digits of an Aadhaar number" on Owner ID), its status, the reason when
  rejected, upload or replace (one or two files, photos re-encoded to drop
  location data, PDFs as they are, 10 MB each), a five-minute View link,
  and "3 of 4 required approved". Admin: a garage's edit page gains a
  Documents tab (open each file, Approve or Reject with a reason, upload on
  the garage's behalf and approve at once), and the garage list a
  "Documents to review" chip and card link. Customer app: a small shield
  after the name on garage cards (labelled "Documents verified" for screen
  readers) and a "Documents verified" badge on the garage page, once the
  four required documents are approved.

- **A garage has 30 minutes to accept** (API 0042, behind
  `AUTO_CANCEL_UNANSWERED`). Garage portal: each pending job card counts
  down ("Accept within 12 min", amber in the last five; "Accept by 9:30 am"
  while the clock waits for opening time); once it runs out with the switch
  on, "Not accepted in time — cancelled and refunded" replaces the buttons,
  and the Cancelled tab says the same. Customer app: a paid booking waiting
  for its garage says "Waiting for <garage> to accept — by 10:42 am" (and,
  only while the switch is on, that it is cancelled and refunded otherwise);
  after an auto-cancel, "<Garage> didn't accept in time. Your full refund is
  on its way (5–7 working days)." and **Book another garage**: up to three
  nearby garages for the same booking type and kind of job, each opening
  with that booking type chosen, and See all garages. Admin: an "Accept by"
  badge on pending bookings, "Not accepted in time" on the list, the detail
  (with the deadline in the timeline) and per garage under Statistics →
  Breakdown.

- **The garage suggests another time; extra work approved and paid in the
  app.** Customer app: when a garage can't do a booking's time it can offer
  up to three others. Home's must-act card ("Can't do 10:00 AM — pick
  another time", answer by …) and an Updates row lead to the booking page,
  where the times are buttons: picking one moves the booking there,
  confirmed straight away; "None of these work — cancel for a full refund"
  cancels it. A time taken meanwhile says so and drops out. Extra work the
  garage asks for mid-job (what, photos, price, note) is a Home card
  ("Extra work to approve · Review ₹X"), an Updates row and a section on
  the booking page with "Approve & pay ₹X" (Razorpay, the final bill's
  confirm flow) or Decline; answered ones stay listed. The receipt lists
  paid extra work and its refunds. Garage portal: "Suggest another time"
  beside Accept and Reject (a day and up to three of the garage's own free
  times for that job, an optional note), then what was offered, until
  when, and Withdraw times; "Ask for extra work" on accepted and in-progress
  jobs (what, price, up to three photos, note), each request with its
  state ("Waiting for customer", "Approved & paid — go ahead") and
  Withdraw while unpaid; Mark completed waits while one is unanswered;
  inspection jobs are told to use the final bill. Admin: booking detail
  shows suggested times and how they ended, and extra work with its money
  and Razorpay ids; refunds name extra work.

- **Complaints that came by phone or WhatsApp, and answers in Updates.**
  Admin: Complaints has **Log a complaint** (customer's phone, looked up as
  it is typed: "Karthik's account" or "No account with this number" with a
  name field; how it came: phone, WhatsApp, email, in person or other;
  what it is about; what they said; an optional booking reference, looked
  up too; when it was received, now or up to 7 days back; your name,
  remembered on this device like the Bin's). It gets a C-number and opens
  its page. Cards and the detail say how each came ("By phone · logged by
  Ravi") and when it was received; the clock runs from then. Customer app:
  a complaint logged for their number is in My complaints ("You told us by
  phone"), dated when it was received; when the team acknowledges,
  resolves or closes one, Updates says so ("Complaint C-000123 resolved —
  see our answer"), opening My complaints. A resolved one is also a Home
  card for a week while unread, but only in Rate your wash's place when
  that is free, so Home never has more than two cards above the car.
- **Saved garages.** A heart on the garage list's cards, search results and
  the garage page (top right of the photo, where the old unsaved heart
  was): white when saved, it changes at once and goes back if the save
  fails (with the reason at 50 saved). Signed out, it asks to sign in and
  comes back to the garage with it saved. Profile → **Saved garages** lists
  them as the list's cards, newest first; a paused one says "Not taking
  bookings right now", and the heart there removes it. No "Your garages"
  row on Home: Home's order is fixed by the owner's card rules.

- **Booking funnel analytics, first-party.** The customer app records a
  few steps of each visit (app opened, Home, the garage list, a search's
  category and length, the map, a garage's page, a service added, checkout
  started, a slot or address picked, Pay pressed, a review or complaint
  sent, Help or Contact opened) through `@repo/core/analytics`: batched,
  sent to our own API with `navigator.sendBeacon` every few seconds and
  when the page is hidden, a random visit id in sessionStorage, nothing at
  all with Do Not Track or Global Privacy Control, never throwing. On in
  the Production build only (`NEXT_PUBLIC_ANALYTICS`, set by
  `next.config.ts` from `VERCEL_ENV`). No personal data, no search text,
  no cookies. Admin's Statistics gains a **Funnel** tab (last 7, 30 or 90
  days; all booking types or one): the steps from a visit to a paid
  booking with each step's conversion and the biggest drop highlighted,
  returning customers within 30 and 60 days and new against repeat
  bookings per week (from bookings), garages by views against bookings,
  categories browsed and devices, with a note while the period reaches
  back before the first event. Start pilot clean gains a "Usage events"
  row with its own tick, and the CSV a line for it. The privacy policy's
  reviewer notes describe what is collected; its public text is unchanged.

- **Help centre (`/help`, draft).** A searchable page of short answers in
  six groups: Booking, Payments & refunds, Pickup & drop, Doorstep, Account
  & privacy, Complaints (32 questions), ending with "Still need help?":
  call or WhatsApp the team, Contact us, Raise a complaint. Open to anyone,
  signed in or not; each answer has an anchor (`/help#cancel`). Linked from
  Profile (Support → Help centre), a booking's Help sheet ("Common
  questions: Help centre") and the Contact page. All the words are in
  `components/help/content.ts`, with the booking, pickup, refund and
  complaint figures read from `@repo/core` so they follow the code. While
  `HELP_DRAFT` is true (it is) the page says "Draft: these answers are
  waiting for sign-off" and is not indexed.

- **Earnings and Payouts.** Garage portal: Earnings now opens on "Due now"
  (or "You owe Detlio") and "Paid this month", lists each booking that
  earned money in the chosen dates (30 days, this month, last month or two
  dates) with its price, Detlio's or the garage's promo, refunds, Detlio's
  commission ("8% · ₹40", or "Free — booking 12 of your first 25"), the
  garage's share, cash it collected, and Due or Paid with the payout's
  reference, plus the payouts made, and downloads it as CSV. Owners only,
  as before. Admin: a Payouts page (header nav, and from Refunds on a
  phone) lists every garage owed money, oldest first, flagged past 24
  hours, with a CSV; each garage's page shows where to pay (copyable), the
  bookings due, Record payout (the amount is what is due; UTR or UPI id,
  time, note, your name) and the payout history, with statement and
  payout CSVs. The garage edit page gains Payout details (account name,
  number, IFSC, UPI id), saved on their own. Start pilot clean's counts
  can say "N garage payouts". The CSV helpers moved to `@repo/core/csv`.
- **Help centre (`/help`, draft).** A searchable page of short answers in
  six groups: Booking, Payments & refunds, Pickup & drop, Doorstep, Account
  & privacy, Complaints (32 questions), ending with "Still need help?":
  call or WhatsApp the team, Contact us, Raise a complaint. Open to anyone,
  signed in or not; each answer has an anchor (`/help#cancel`). Linked from
  Profile (Support → Help centre), a booking's Help sheet ("Common
  questions: Help centre") and the Contact page. All the words are in
  `components/help/content.ts`, with the booking, pickup, refund and
  complaint figures read from `@repo/core` so they follow the code. While
  `HELP_DRAFT` is true (it is) the page says "Draft: these answers are
  waiting for sign-off" and is not indexed.


- **Refund now in admin.** Each row on Refunds owed (and a booking's Refund
  section) has "Refund now…" beside "Mark refunded…" when there is a
  Razorpay payment to refund. Its sheet shows the customer, the booking or
  checkout, what is owed and the payment, takes an amount (everything owed
  to start with, can be lowered, never above it) and says "Refunds take 5–7
  working days to reach the customer." The refund goes through Razorpay and
  the row moves to Done. Mark refunded stays for refunds done in the
  dashboard. Customer app: while such a refund is on its way, the booking
  page says "Refund of ₹X started on <date>. It reaches your account in 5–7
  working days." When part had already gone back before it, that comes
  first: "Refunded ₹Y so far. A further refund of ₹X started on <date>. …"

- **Pickup & drop, part 2 of 2 (customer app).** The garage list, the map
  and a garage's page have a third mode, "Pickup & drop" (the 3-way switch
  drops its icons below 400px wide so it fits a 360px phone), offered on a
  garage's page only when that garage collects; an empty list says "No
  garages pick up near you yet — try At garage or Doorstep." `?mode=pickup`
  is now carried from Home, the list, the map and the garage page into
  checkout. Checkout asks "Where should we collect your car?" from the
  saved addresses (add one or pin one in place, as for doorstep), marks an
  address outside the garage's pickup area and offers its other mode, and
  takes the 3 hours' notice; the summary has "Pickup & drop · Free" with
  the address and "The garage is responsible for your car from pickup
  until it's returned." before Pay. Each refusal at Pay has its own line
  and next step (garage stopped collecting, address needed, pin needed,
  outside the area, too soon). The booking page shows "Collected from and
  returned to" with the address, a timeline Booked → Picked up → At garage
  → Being worked on → Out for delivery → Delivered with times, and a code
  card: "Give this code to the garage when they collect your car:" with
  the pickup code, then the delivery code until the car is back. Once the
  car is collected, Reschedule and Cancel give way to "Your car is with the
  garage" and Get help. Home's Next booking tile names the step ("Car
  collected", "On its way back"); Updates has "<garage> collected your
  car", "Your car is at <garage>", "Your car is on its way back" and "Your
  car is back". My bookings shows "Pickup & drop · <step>"; Book again (and
  doorstep's) keeps the mode and opens on the same saved address.

- **Pickup & drop, part 1 of 2 (garage portal and admin).** Garage
  portal: Settings → Hours has a Pickup & drop switch; turning it on asks
  for the distance (empty is 10 km from the pin) and the owner's tick "We
  are responsible for the customer's car from pickup until it is
  returned", and then says "Pickup within 8 km" with the date it was
  accepted. A pickup job card has a "Pickup & drop" badge, the address to
  collect from and return to with Open in Maps and the customer's phone,
  and one button for the step it waits for: Picked up (with the customer's
  4-digit pickup code) → At garage → Mark in progress → Out for delivery →
  Delivered (with the delivery code), with the tries left after a wrong
  code and Detlio's number once locked. Before photos are suggested at
  pickup. Admin: a Pickup & drop card on Add vendor and on the edit page
  (saves on its own; turning it on needs "The garage has agreed to this
  (signed agreement)"); the garage card's line says "Pickup & drop"; the
  checklist warns about pickup with no pin or no agreement. Bookings show
  the type everywhere ("Pickup & drop"), the pickup address, the latest
  handover step on the list, every step in the timeline, and "Confirm
  picked up…" / "Confirm delivered…" for a customer who cannot give the
  code. Customer app: no visible change yet; the type is labelled
  everywhere it could appear.

- **Complaints with a number and a 24-hour clock.** Customer app: a
  booking's Help sheet ends with "Make a complaint · Raise a complaint",
  which opens a short sheet (what it is about, as chips; what happened;
  Submit) with the booking and garage attached; the Contact page has the
  same entry for complaints not about a booking (signed out, a "Sign in to
  raise a complaint" link beside the phone, WhatsApp and email). Once sent:
  "Complaint C-000123 received — we'll get back to you within 24 hours."
  Profile has My complaints: number, status (Received, Being looked into,
  Resolved, Closed), date, what it was about, their words, and "Our answer"
  once resolved. The legal pages' 24 hours and 7 days now come from
  `@repo/core/complaints`, the clock's own numbers. Admin: a Complaints tab
  (header and phone bar) with Open · Overdue · Resolved · All chips and
  counts, overdue cards in amber with which promise was missed, and a
  detail page with the customer, booking link, garage, their words, the
  two due times, Acknowledge, Resolve (with the note the customer reads),
  Close (optionally saying why) and an internal note. Start pilot clean
  lists a cutoff run's complaints as one ticked row, and its CSV says what
  happened to them.
- **Admin: the garage Bin.** The garage list's chips end with Bin (n);
  garages in the Bin are in no other chip or count ("Bin = off the app.
  Restore it, or delete it forever."). A card's ⋯ holds Archive and Move to
  Bin (the trash button is gone). Move to bin opens a sheet that says what
  happens (off the app for customers and its team; upcoming bookings
  cancelled by Detlio, paid ones owed on Refunds; everything else kept),
  lists the bookings it will cancel and which are paid, and takes an
  optional reason and your name. A Bin card shows when it was binned, by
  whom and why, "N bookings will be deleted with it" in amber, and Restore
  and Delete forever. Delete forever is a sheet listing what goes (bookings;
  logo, photos and service pictures; services, prices, hours and team
  logins) and what is kept for the accounts (payments, refunds and receipt
  numbers, real money only), with your name and the garage's name typed out
  before its red-outlined button wakes. A binned garage's edit page opens
  read-only with a banner and Restore. The Bookings garage filter leaves the
  Bin out.

- **Admin: add a garage from a poster, photo, PDF or Tally export.** Add
  garage now opens on "Import from a form or poster": "Upload photo or PDF"
  (up to 5; HEIC is refused with how to convert it; photos are shrunk to
  2000 px in the browser before upload), "Upload Tally responses (CSV)"
  (several garages in the file → pick one next), and "Fill in by hand" for
  the usual form (`/vendors/new?by=hand`). The photo button is hidden when
  the API has no OpenAI key. The review screen ("Check the details") shows
  the photo, "Filled in / To check / To fill in" counts, and the new-garage
  form filled in, stacked on one page, with amber "Check this" (and why)
  and "Not found — fill in" under the fields and service rows that need a
  person. The owner phone is always to check, and says whose Detlio account
  it already belongs to, if any. Create stays off until the required fields
  are in ("Fill in the 3 missing fields to create"), and an imported garage
  is always saved as Pending and not verified (no stage controls; "Saved as
  Pending — nothing goes live until you verify"). The form is now
  `apps/admin/components/garage-form.tsx`, shared by both ways in; the
  review rules are `apps/admin/lib/garage-import.ts` (unit-tested). Nothing
  read is kept: a reload starts again. `PageHeader` takes `onBack` for a
  step back within a page.
- **Privacy policy (draft): garage onboarding documents.** Section 12 says a
  garage's onboarding form, poster or price list may be processed by
  service providers, including an AI provider outside India (OpenAI), to set
  up its listing, that Detlio does not keep the files, and that the AI
  provider may keep them for a short period under its own terms and does
  not train on them; OpenAI joins the provider table and section 6's list
  of providers outside India. A reviewer note asks the lawyer about the
  basis, the line for the Tally form and that sentence's wording.

- **Admin: garage list filters with counts, and a "what's missing"
  checklist per garage.** The list (now titled Garages, "Add garage") has one
  row of chips that scrolls sideways on a phone: All · Live · Active ·
  Pending · Suspended · Archived, each with its count, counted over the full
  list (All is every garage, so the stages add up to it). It opens on Live;
  the chip is kept in `?show=`, so Back from a garage returns to it. Two
  short lines under the chips say what the chosen one means ("Live =
  customers can find it", "Active = approved by Detlio, even if paused";
  Pending, Suspended and Archived have their own). Live is the server's
  `live` flag, the customer lists' own rule. Each card is calmer: the name,
  "Has N bookings" (or "No bookings yet") quietly beside it — or, for a
  garage customers can't find, why not ("Pending", "Not verified",
  "Paused") — the city and how it books ("At the garage · Doorstep 8 km",
  "Doorstep only · 10 km default"), and one readiness line: "Ready" with a
  quiet tick, "Ready · 2 optional: logo, photos" in grey, or "1 blocking ·
  2 to fix" ("1 to fix: map pin" when nothing blocks) in amber. Tapping the
  line opens the checklist grouped Blocking / Fix / Optional; each row
  opens the edit page on the tab where it is fixed
  (`/vendors/<id>/edit?tab=services&back=/vendors?show=pending`), as do
  Edit and "Set location before verifying" (on Location). The Owner,
  Location and Services cells are gone from the card; Verify, Edit,
  Archive/Restore and Delete are unchanged. After any change on the edit
  page (Save changes, the pin, logo and photos, pause, Hide / Show again,
  How customers book) and after Verify, Archive and Restore, the garage list
  is marked stale, so Back shows it as it is now. Add garage returns to All,
  where the new garage is first. `FilterChip` takes an optional `count`
  (named "Live 12"). Rules in `apps/admin/lib/vendor-list.ts`, unit-tested.
- **Admin: easier garage editing.** On the edit page, a "How customers book"
  card sits above the tabs: At the garage / Doorstep / Both, with a one-line
  hint, saved the moment it is tapped (a quiet "Saved" tick; arrow keys wait
  for the last pick, so passing over Doorstep never switches drop-in off),
  "Travels up to [ ] km" (1–30, decimals allowed as in the garage app;
  optional: "Empty means 10 km.", true once #42 is in, so this merges after
  it) saved when the box is left, and a line saying what customers can book
  ("At the garage · Doorstep within 8 km", "…within 10 km (default)", or
  "Doorstep within the area the garage drew" when the garage drew one, which
  the radius then doesn't touch), with an amber note when the garage isn't
  live yet (not Active and verified), when bookings are paused or when
  nothing is switched on. With nothing picked, the choice can still be
  reached with Tab (`ScSegmented` gives the first option the tab stop, so
  every segmented control does the same). The Drop-in and Doorstep
  checkboxes and the doorstep radius are gone from Operations and from Save
  changes, so nothing is saved twice; "Pickup & drop" stays there, marked
  optional. Add vendor has the same card as an ordinary field, sent with
  Create. Save changes is now a bar along
  the bottom while something is unsaved ("Unsaved changes in Operations and
  Services", Discard, the one red Save changes, off with the reason when a
  field or a service row is not ready, e.g. "1 service needs a price
  (Services)"); a dot marks each changed tab (amber where the problem is);
  leaving with changes asks first — a reload, closing the tab, the panel's
  links, and Back (the browser's button, Android's back, the iPhone's edge
  swipe); saving stays on the garage with a "Saved" toast, so new services
  can take photos straight away. If the reload after a save fails, Save waits
  ("Saved. Reload the page to keep editing.") rather than add new services a
  second time. Discard also puts the map's pin back. `?tab=` opens a tab
  and is kept in the address as tabs change; `?back=` sets the back arrow
  (garage-list paths only). The services editor, shared by both pages, is one
  compact row per service, grouped "Wash and standard" and "Detailing": name,
  a duration pill (30/45/60/90/120 min or Other…), Hatch/Sedan/SUV prices, or
  one price for "Same for all cars" and the fee for "After inspection"; the ⋯
  opens description, category, pricing, "Photos and video" and Hide service. New rows are
  priced by car type. A category change that moves a row to the other group
  follows it there and says so. "Add from template" offers ten ready-made
  services the garage doesn't have yet (Foam wash, Body wash, Full wash,
  Interior cleaning, Ceramic coating, Polishing, Engine bay cleaning,
  Underbody wash, Headlight restoration, Bike wash;
  `@repo/core/service-templates`), filled in but for
  the prices, which the row then asks for; Interior cleaning sits with the
  washes, as in the mockup. With an OpenAI key set on the API, "Write with
  AI" in a row's description ("Rewrite with AI" over existing text, with an
  Undo) and "Fill all empty descriptions" (one row at a time, with progress,
  stopping at the first error) draft the text; it is saved with Save changes
  like typed text, and Save and Discard wait while it is being written.
  Opening another tab stops it, and what had not arrived is dropped.
  Packages are still the garage app's to edit.

- **Garages outside Chennai say so** (owner decision, 2026-10-16), from the
  API's new `outsideServiceCity` (set past 50 km from the Chennai centre).
  Calm, not alarming: a graphite chip with an amber map pin, never red, and
  plain words from `@repo/core/service-city` (unit-tested), drawn by
  `@repo/ui/features/outside-city`. The garage card on the list, Home's list,
  search and the homepage's garage strip: "Outside Chennai · Sivakasi" (just
  "Outside Chennai" when the garage's city field says Chennai). The map's card
  strip: the same chip in place of the town (city mode already leaves such
  garages off; the map now reads its centre and reach from the shared
  `SERVICE_CITY`, and `DEFAULT_CENTER` is that centre). The garage page, under
  the town: "This garage is in Sivakasi, about 485 km from Chennai." ("This
  garage is in Sivakasi." for an unpinned garage, which has no distance; "This
  garage is outside Chennai." when its city field says Chennai, so the page
  never sets a figure against its own "Chennai" label). Checkout, right above
  Pay: "This garage is in Sivakasi, not Chennai.", and Pay's accessible
  description starts with it, so a screen reader that jumps to the button
  hears it too. It never blocks: Pay and every step work as for any garage.
  Admin's garage list shows the chip under the garage's name with "485 km out"
  (no km when unpinned), which also gives away a Chennai garage pinned in the
  wrong place.
- **Admin: hidden services can be shown again.** The garage editor's
  Services tab has a collapsed "Hidden services (N)" list — each with its
  name, its price ("₹600–₹900 by car size · no SUV price" names a size with
  no price) and Show again, which puts it back on the garage page and in the
  editor straight away. A saved service's Remove is now Hide, which asks
  first ("Customers won't see it; you can show it again from Hidden
  services.") and also saves straight away; a service inside a package says
  it can't be hidden and why, on its row. A card never saved still has
  Remove. Hidden is never deleted. A hidden service with a car size unpriced
  says so before Show again ("SUV customers can't book this until it has an
  SUV price."); once shown, its row is scrolled to and focus lands on the
  missing price. Hide and Show again say what they did in a status line and
  move focus to where the service went (the Hidden services toggle, or the
  restored row). Save changes waits while a Hide or Show again is saving, and
  they wait for a save, so a save can't carry a list from before the switch.
  A garage with every service hidden says so instead of "No services added
  yet." and opens the hidden list. Admin runs `bun test` now
  (`apps/admin/lib/service-rows.test.ts`, `vendor-delete.test.ts`).

- **Service photos and videos.** On the garage page each service card has a
  64px picture: the video's poster with its length ("▶ 0:45"), else the
  first photo, else a drawn sample tagged "Sample". The details sheet opens
  with the video (poster first, plays only on tap, no autoplay; HLS, with
  hls.js loaded on the first Play where the browser needs it; progress,
  pause, sound and full screen) or the first photo at 16:9, then the photos;
  tapping a photo opens it full screen (swipe, "2 / 4", the garage and the
  service). The garage's own media are tagged "From <garage>", AI pictures
  and the drawn samples "Sample image" ("No photos from this garage yet").
  The description is held to two lines with "More".
- **Garage app: "Photos and video"** on every service and package, replacing
  the old image row: the privacy tick first ("Before adding: no number plates
  or faces can be read, or the owner agreed"), three photo slots and one video
  slot ("up to 60 sec", checked on the phone before uploading), the upload's
  progress, "Processing…", Ready with Replace / Remove, or a plain error.
- **Admin: the same block** in each saved service's ⋯ in the garage
  editor's compact services editor (`components/service-media-panel.tsx`),
  in place of its old photo row, so a service's photos and video are in one
  place, plus "Make a picture with AI": describe it, pick one of
  two ("Generate again · ₹8"), "Use this picture".

- **Admin: Statistics** (`/statistics`, a sixth tab in the menu and the phone's
  bottom bar). Filters in one row: Last 7 / 30 / 90 days, This month, Last
  month (Last 30 days by default), every garage or one, and on Overview
  "Compare with previous 30 days" (on by default). Overview: six tiles with
  how each moved (Bookings, Collected after refunds, Detlio commission,
  Average booking, Checkout → paid, Cancellations; amber when it moved the
  wrong way, grey for commission and cancellations while the period runs to
  today, as its latest jobs have not played out), "Bookings per day" against
  the period before and "Collected per week" (part weeks dimmer; past seven
  bars only the first, last and highest carry an amount), then the Pilot
  numbers card, moved here from Vendors, with its "Revenue" now "Collected,
  less refunds owed" and a line saying it covers every garage over its own 7
  or 30 days, not the filters. Breakdown: the funnel with where people
  dropped off (paid bookings not yet marked done are "not marked done yet",
  not "upcoming"), garages by money collected (top 5, "Show all"), service
  types, busiest hours by slot, and "Download CSV". Commission: the rule in
  plain words (reporting only: payouts are unchanged), the month's
  commission, and garages "Commission active" or in their free period ("18
  of 25 free bookings used"). A "too long" timeout is shown at once, never
  retried. Each tab ends with "How we count". Charts are recharts 3.10.1
  (admin only, loaded with the first chart), each with a text summary for
  screen readers.
- **Admin: Start pilot clean** (`/data-reset`), shown in the menu (and linked
  from Bookings on a phone) only while the API has `ADMIN_DATA_RESET` on.
  Three steps: Scope (everything before a cutoff in India time, or only
  bookings marked Test, as a list with a box per booking; real money is
  greyed out with "Real payment — kept"), Dry run (the counts in plain words,
  the receipt plan, and a required "Download list (CSV)"), Confirm (your
  name, "I have a database backup from today", the typed phrase, and the one
  red button), then what was done. Old payments are checked with Razorpay
  as the dry run pages through them. A tap anywhere on a row ticks it; "Load
  again" keeps what was unticked; "Tick all" stops at what one run deletes
  and says how many wait; the CSV lists every row in scope, deleted, kept or
  unticked. Back and closing the dialog are held while the delete runs.
- **Admin: the "Test" mark on a booking.** A "Mark as test" switch on the
  booking page, a "Test" badge and a "Test bookings" filter on the list, and
  a "Test-mode payment" badge where the payment's mode is recorded. While the
  reset is on, a marked booking's page offers "Delete test booking…", the
  same dry run and confirmation for that booking alone.

- **The new Home hub and Updates (behind `NEXT_PUBLIC_HOME_HUB`).** With the
  flag `on`, `/home` is the hub (`components/home/`); with it off, as in
  production until the owner signs off a preview on live data, `/home` is the
  garage list exactly as before. One read, `GET /users/me/home` (TanStack
  Query, 30 s fresh, refetched on focus, `@repo/core/api/hooks/use-home`),
  top to bottom: "Hey 👋" and the first name (the first word longer than one
  letter not ending in "." — "R. Karthik" is Karthik), the avatar initial and
  a bell whose red dot is also in its name ("Updates, new"); one must-act
  card when one applies (a final bill to pay, with Pay ₹X as the screen's one
  red button and Book a wash outlined; or the garage shut on a booking's day,
  with Change time only while the booking can still be moved and the garage
  is not paused, and Get help); the offers, up to three V2 coupons
  (`@repo/ui/home/offer-coupon`) in a swipeable carousel with ×; "Rate your
  wash" below them only when nothing is must-act (a star opens the booking's
  own rating form with that many chosen, × hides it for good); the car hero
  (several cars swipe with dots and the tiles follow, pencil to the profile's
  cars, `carImageFor` gives every type the approved cut-out for now, "Add
  your car" with no car) and the red Book a wash with its intro shine (two
  sweeps, then still; none under reduced motion); the wash tile (one step a
  day up to 14, then one per two or three days so a 21- or 30-day bar stays
  readable, "8 days ago", due/overdue/booked from the server, a tap picks 7, 10,
  14, 21 or 30 days); the tile beside it (Next booking with a team notice
  about it as one line, "Pay to hold your slot" for an unpaid booking,
  Before & after, Book again priced for the car and preselecting that car at
  checkout, "Pick a service" when the garage no longer sells the last job's,
  or nothing booked); Updates (the pinned notice, the newest two rows, See
  all); nearby garages (the location prompt only when no location was sent;
  hidden when the count failed); the car-care tip, last, hidden until
  tomorrow on this phone. The floating pill
  nav (Home, Map, +, Bookings, Profile), app-wide (next entry); + opens
  `/garages`. A signed-out visitor on the hub goes to `/garages`; the
  `?welcome=1` toast stays. A change of location keeps the Home on screen
  while the new one loads. The booking page reads Home's `?then=` and
  `?rate=` once and takes them off the URL, so Back or a reload does not
  reopen a sheet.
- **The hub's look on the rest of the app (behind `NEXT_PUBLIC_HOME_HUB`).**
  With the flag off nothing below is drawn and every screen is exactly as
  before (unit-tested: `components/customer-shell.test.tsx`,
  `components/main-action.test.tsx`).
  - **The floating pill nav on every customer screen with a nav** —
    Bookings and a booking, Profile, `/garages`, `/search`, Home — and on the
    map, which had none: Home, Map, the white + (New booking, to
    `/garages`), Bookings, Profile. The customer screens render
    `CustomerShell` (`components/customer-shell.tsx`), which hands AppShell
    the pill (`floatingNav`, new in `@repo/ui`) and pads the page by
    `FLOATING_NAV_CLEARANCE` (112pt plus the home indicator) so the last
    control scrolls clear of it; the pill's scrim fades content out beneath
    it (not on the map, where it would only hide streets, and the map's
    cards sit above the pill). Vendor and admin bars are untouched. Each item
    is a 44pt target with `aria-current` when lit. Which one is lit is
    `lib/hub-nav.ts`: each tab on its own route and the screens under it (a
    booking lights Bookings). On `/garages`, the spec's "none or Home"
    depends on who is looking: nothing for a signed-in customer, whose Home is
    the hub (a lit Home there would point a screen reader at the wrong page),
    and Home for a visitor, whom `/home` sends to the list, so it is their
    Home and the tab they tapped lights. The + is an action and never lights.
    On `/search` nothing is lit (a step off the list, not a place of its own,
    owner decision D9). This settles the open question of `/garages` having
    no lit tab. The flat bar's `garagesUnderHome` switch is gone: with the hub
    on, customers never see that bar.
  - **The red hero pill on a screen's one main action**, with its two-sweep
    shine (none under reduced motion or while disabled): the garage page's
    Book Now, checkout's Pay ₹X (or Confirm booking) once nothing is left to
    pick — while a step is missing it stays graphite, so the shine plays
    when Pay first appears — a final bill's Pay ₹X on the booking page,
    Save car in the add-car sheet (`hero`, new on `AddCarSheet`) and Save
    address in checkout's add-address sheet, its sibling. One component,
    `components/main-action.tsx`: the hero pill with the ↗ when the flag is
    on, the old ScButton with the old classes when it is off. The shine plays
    once per visit (`useHeroShine`, new in `@repo/ui`, and
    `.cta-hero-rested`): Pay enabled again after a closed payment sheet,
    Save car once the form is valid again, or Pay coming back after a step
    was reopened does not sweep again. Secondary actions stay outlined, and
    the garage page's Add buttons are a graphite outline, so Book Now is the
    page's only red.
  - **The hub's large light titles** (34pt Inter 300, `HUB_TITLE_CLASS` and
    `TopBar large` in `@repo/ui`, which Updates now uses too) on Bookings and
    Profile. The map has no title; everything else keeps its own.
  - Tests: `lib/hub-nav.test.ts`, the two component tests above, and
    `cta.test.ts` now also pins the pill's white label, the shine's two
    finite sweeps, that it is off under reduced motion and when disabled,
    and that a spent shine stays spent. @p0 `specs/users/hub-look.spec.ts`:
    the pill on `/bookings`, a booking, `/profile` and `/map` with the right
    item lit and none on `/garages` and `/search` for a customer (Home for a
    visitor on `/garages`, `garages.spec.ts`), + to `/garages`, 44pt items,
    the page clearing the pill, the 34pt titles; exactly one hero on the
    garage page and at checkout (none before a service or a time is picked),
    the Add buttons not red, Save car and Save address, the shine not
    replaying when Save car is enabled again, off under reduced motion, and
    the final bill's Pay. The accessibility suite's brand-red debt check now
    opens a service's details first, since the Add buttons it measured are
    no longer red with the flag on.
- **`/updates`** (the bell): To do (bills, closed days, ratings), the team's
  pinned notice, then Today, This week and Earlier with unread dots, in IST
  whatever the phone's zone. Opening it moves the read marker to the server's
  own `now`, so the bell goes quiet; Mark all read takes the dots off. 404
  with the flag off; customers only.
- **Offers apply themselves at checkout.** Tapping an offer remembers the code
  and the car on screen (`@repo/core/stores/pending-checkout-store`: this
  account's only, for a day at most, never past the offer's end; cleared on a
  booking, on Remove and on sign-out). A garage's own offer opens its page
  with `?code=`, which the page passes on to checkout; a Detlio-wide one opens
  `/garages`. A customer with no car adds one first, in place. Checkout
  preselects the car picked on Home (if still saved), applies the code once
  the services and car are known, checks it again whenever either changes,
  and if it no longer applies says so on the coupon row in the server's words
  rather than dropping it quietly, with Remove beside the message. Remove is
  for good, off the link too. A code the server refuses for good (expired,
  used up, already used) is also forgotten on the device, so the next
  garage's checkout does not bring it back.
  Home, Updates and the bell are refreshed after a booking, a payment, a bill
  paid, a cancellation, a reschedule, a review and car changes on the profile.
- `ScButton` variant `hero` and the `hub-card` surface in `@repo/ui`
  (`globals.css`, with the card tokens and `--gradient-cta`); the gradient's
  stops are `CTA_GRADIENT` in `@repo/core/cta`, whose test checks white text
  clears 4.5:1 on the lightest stop (#E4002B) and that the stylesheet uses
  exactly those stops. Inter now loads its optical-size axis, so large titles
  wrap as in the approved mockups. The privacy draft lists the Updates read
  marker and the ×s (deleted with the account), the wash interval, and the
  two new local-storage keys (`legal-docs.test.ts` checks all three).
- Tests: `packages/core` `home-display.test.ts` (greeting, offer small print,
  wash line and bar, IST times and grouping), `pending-checkout-store.test.ts`,
  `car-images.test.ts`, `cta.test.ts`, `book-again.test.ts`
  (`bookAgainPathFor`). @p0 `specs/users/home.spec.ts` (offer first; offer to
  checkout with the code applied, re-checked after a change, gone after
  Remove; bill above the offer with Pay the one red button; Change time;
  wash due and overdue per car and the interval sheet; a new customer's Add
  your car; a booking notice on the tile and leading Updates; notice and
  offer ×s that hold; Book again; signed out to `/garages`; the welcome
  toast; a Home code that no longer fits the cart, said and removable) and
  `updates.spec.ts` (bell to Updates and back with no dot; Mark all read;
  Rate your wash ×), on three new seed customers of their own
  (`homeScreenWash`, `homeBell`, `homeTile`) beside home-api's. The flag is
  `on` in `apps/e2e/.env.e2e` and CI's build; `garages.spec.ts`,
  `homepage.spec.ts`, `auth.spec.ts`, `smoke.spec.ts` and the accessibility
  scan (now `/home` and `/updates` too, waiting for their data rather than
  the skeleton) follow.
- **The garage list at `/garages`.** The list that has been Home (mode
  switch, search, category chips, sort, the infinite list) now also lives at
  `/garages`, with its own title ("Garages · Detlio"), description and
  canonical URL. Nothing about it looks or works differently. `/home` renders
  the same component (`components/garages/garage-list-screen.tsx`), so the
  two cannot drift while the new Home is built; the Home tab stays lit on
  both, and tapping it on `/garages` stays on `/garages` (a lit tab links to
  the route that lit it), so a customer's mode, category and sort survive the
  tap as they did on `/home`. `/garages` names the site's share image in its
  own `openGraph` and `twitter` (with the large card): a page's own objects
  replace the root's, and the image files only attach at the root, so a
  shared `/garages` link would otherwise show no picture. `lib/home-hub.ts`
  adds `isHomeHubEnabled()`, true only when `NEXT_PUBLIC_HOME_HUB` is exactly
  `on`; nothing reads it yet, and it is off in production, in
  `apps/e2e/.env.e2e` and in CI's build (declared in `turbo.json` so a change
  rebuilds). Unit-tested in `lib/home-hub.test.ts`; the @p0 spec
  `specs/users/garages.spec.ts` checks a guest can browse `/garages` (share
  image and large card included), "Find another garage" opens it, the lit
  Home tab there keeps the customer on `/garages`, and `/home` still shows the
  same list with the flag off. The accessibility scan, the narrow-phone check
  and the smoke spec cover `/garages`.
- **Legal pages (drafts for legal review).** `/terms`, `/privacy`,
  `/refund-policy`, `/service-delivery` and `/contact`: public, statically
  rendered, readable at 390px (tables become stacked cards), printable black
  on white, each with its own title, description and canonical URL on
  detlio.com. The text is plain data in `lib/legal/<page>.ts`, rendered by
  `components/legal/legal-page.tsx`; the format and its helpers
  (placeholders, reviewer notes, Markdown export with lower-roman numbered
  lists, as on the page) are `lib/legal/doc-format.ts`, unit-tested — in this
  app until a second app (the Partner Terms) needs it. Every business detail (name, address,
  phone, email, grievance officer, support hours, courts, retention, the
  effective date) is in one file, `lib/legal/details.ts`; an unconfirmed one
  is `null` and prints as a visible "[to be confirmed: …]". Every booking
  figure the pages print (notice, the 2-hour cutoff, reschedules, days
  ahead, checkout lifetime, job-photo limits, the final-bill window, the
  refund wording, the receipt line) is imported from `@repo/core`; the ones
  the server enforces on its own (`MAX_RESCHEDULES`, `CHECKOUT_MINUTES`,
  `PHOTO_EDIT_WINDOW_DAYS`, new in core) are mirrors, commented on both
  sides. The refund policy quotes the booking page's owed-refund line from
  `customerRefundLine` itself, and a test checks every "section N"
  reference reaches the section it means. `LEGAL_DRAFT` (true for now)
  shows a "Draft for legal review — not yet in force" banner and sets robots
  noindex; reviewer notes render only under `next dev`, never in a build
  (they describe open product gaps), and are always in the Markdown export.
  Do not merge to main while `LEGAL_DRAFT` is true.
  `bun scripts/export-legal.ts <out.md>` writes all five pages, with every
  placeholder and reviewer note listed up front, as one Markdown file for the
  lawyer. The pages render for anyone, signed in or not, with no redirect
  (`AppProvider`'s new `document` route access).
- **Links to the legal pages.** The homepage footer has a Legal column with
  all five and "Detlio is a brand of ScrubCars, a sole proprietorship of
  <proprietor>, <address>" above the copyright (E-Commerce Rules rule 4(2)),
  from the same source as the pages; its support email now comes from
  `lib/legal/details.ts`. The sign-in screen reads "By continuing, you agree
  to our Terms. Our Privacy Policy explains how we use your data." with real
  links (they were plain text), opening in a new tab so the number typed is
  kept. Checkout says "By paying you agree to the
  Terms and the Cancellation & Refund Policy" under Pay, both opening in a new
  tab so the slot, car and promo picked are kept. Profile has a Legal group
  with the five links. The partner portal's sign-in links only the Privacy
  Policy, on detlio.com: the customer Terms are not a garage's agreement.
- **Tests.** `lib/legal/legal-docs.test.ts` (the app's first unit tests,
  `bun test`) checks the five pages as data; the @p0 e2e spec
  `specs/users/legal-pages.spec.ts` checks they load, carry the address and
  email, the draft banner and noindex, do not scroll sideways at 390px, and
  that the footer, sign-in, checkout and Profile links reach them, and that a
  production build renders no reviewer note. The partner-portal privacy link
  is checked in `specs/vendors/login.spec.ts`. The accessibility scan covers
  the five pages.

- **My bookings: Upcoming and Past.** Two tabs: Upcoming (requested,
  confirmed, in progress) soonest first, and Past (completed, cancelled,
  declined, no-shows) most recent first, both by the real start time. The
  tab is in the URL (`/bookings?tab=past`), so Back from a booking returns to
  it. The old half of a reschedule is in neither: the new booking carries the
  payment. Each tab says when it is empty ("No upcoming bookings" with Find
  garages; "No past bookings yet"), the list shows a placeholder until it has
  loaded instead of "No bookings yet", and a failed load says so with Retry.
  The cards, the Refunded badge and the struck price are as before. Which tab
  a status goes in is one exhaustive switch in `@repo/core/my-bookings`,
  unit-tested.
- **Book again.** A booking that is over has a "Book again" button on its
  page (secondary, not red) and a small "Book again" link on its card under
  Past. It opens checkout at the same garage with the same services, in the
  same order, and the same At garage / Doorstep choice; nothing else carries
  over. A service the garage has stopped offering is left out and checkout
  says "Some services are no longer offered"; if none are left, the garage
  page opens to pick from and says why on the page. If the garage no longer
  offers the old booking's mode (a doorstep job at a garage that has stopped
  travelling), checkout says so up top ("Doorstep isn't offered here now")
  rather than quietly booking the other. The card is no longer one big link:
  its own link is stretched over it, so Book again is not a link inside a
  link; its name starts "Book again", as on screen.
- **Search by service.** Search finds a garage by any service it sells, not
  just its name or area, and the card says which ("Offers Ceramic Coating")
  when the name did not match. The box is labelled "Search garages or
  services" for screen readers as well as in the placeholder.
- **App icon, manifest and share image.** A "D." monogram (the wordmark's
  white D and red period, on graphite) as the favicon, the app icon and the
  iPhone home-screen icon; a web app manifest (`/manifest.webmanifest`: Detlio, opens on
  `/home`, standalone, graphite, 192 and 512 icons plus a maskable one); and
  a 1200×630 share image (the wordmark over "Care without compromise.") for
  WhatsApp and other link previews, with `metadataBase` set to detlio.com so
  its URL is absolute. The homepage's share image is now this one rather than
  the car photo.

- **Payment receipts.** A booking whose payment went through has a "View
  receipt" button on its page (secondary, not red). The receipt
  (`/bookings/[id]/receipt`) is a white, A4-friendly page that reads the same
  on a phone: the booking, the services and amounts, any discount, the
  Razorpay payment id, a paid final bill, refunds as minus lines, the net paid,
  and "This is a payment receipt, not a tax invoice." with the support number.
  Its number reads `DTL/26-27/000123` (consecutive within the financial
  year); the saved PDF is named "Detlio receipt DTL-26-27-000123", since a
  file name cannot hold a slash. "Download PDF" opens the print screen, with
  a line on how to save a PDF on Android and on iPhone, and an amber notice
  when an in-app browser opens no print screen. "Share" sends the page link
  (or copies it); the link only opens for the signed-in customer, which the
  page says. Printing shows only the receipt, black on white with A4 margins.
  If the receipt's number cannot be issued yet, the page says so in the
  server's words with a "Try again" button, rather than suggesting the
  receipt is not the customer's.
- **Refunds owed and done (admin).** A Refunds page (Owed / Done): each refund
  with the amount owed, how long it has been owed (amber after two days), the
  customer with tap-to-call, the Razorpay payment id with copy, and why; "Mark
  refunded…" records it with the Razorpay refund id (checked to start
  rfnd_), or as refunded outside Razorpay with how, the amount (all of it to
  start with; less for a part refund) and a note. A booking's page has the
  same in a Refund section, the bookings list flags "Refund owed ₹X" /
  "Refunded", the CSV gains both, and the pilot card shows refunds owed and
  refunded.
- **Refunds, for the customer.** A cancelled paid booking says "Our team will
  refund your payment to your original payment method within 5–7 working
  days", then "Refunded ₹X on <date>. It can take 5–7 working days to show in
  your account." once the team records it ("Refunded ₹X of ₹Y on <date>" for
  a part refund, with no promise about the rest). Never on the customer's own
  no-show. The bookings list tags a refunded booking "Refunded". A refund on a
  booking that is still on (a payment on a final bill the garage replaced)
  names the earlier final bill. A late payment's "Your payment will be
  refunded." reason is dropped beside the refund line, and the cancel
  confirmation now says the same 5–7 working days instead of "not automatic
  yet".
- **Admin refunds, smaller fixes.** Refunds is in the phone bottom nav. The
  "Mark refunded…" dialog follows the latest figures after a refusal and says
  when they moved; focus lands on the list after recording. The final bill
  section says owed / refunded / kept from the same refund rules instead of
  "Refund it in Razorpay". The no-show dialog says the garage is paid its share
  on a customer no-show and earns nothing on its own.
- **Garage earnings** list a customer no-show the garage is paid for, labelled
  "Customer no-show".


- **Final bill for inspection jobs.** After inspecting the car the garage
  raises the final bill on the job card ("Raise final bill": lines with
  amounts, a live total, what the customer already paid and the balance, and
  an optional note; a first bill starts from the services booked), and can
  replace it until it is paid. The customer sees it
  on their booking — lines, total, "Paid at booking" (with any discount kept
  and shown), "To pay" — and pays the
  balance with a red "Pay ₹Z", with the same no-double-payment handling as Pay
  Now; or reads "Nothing more to pay" when the work came to no more than the
  fee. The page keeps checking a finished inspection job for its bill for
  three days, and keeps a "will be refunded" outcome on screen if the garage
  replaced the bill mid-payment. Checkout and the service details sheet say how inspection pricing
  works, and the homepage FAQ answers it.
- **Job records.** The customer's progress steps show when each happened;
  the garage's job card says "Accepted 9:15 am · Started 10:42 am"; the admin
  timeline shows the times. Garages can add optional before and after photos
  to a job (shrunk to a 1600px JPEG on the phone before upload; removing one
  is done from the full-size view and asks first); customers see
  them once the work starts, admin on the booking.
- **Admin**: a "Bill due ₹Z" badge on bookings with an unpaid final bill, the
  bill and its Razorpay ids on the booking, and the median time from payment
  to the garage accepting on the pilot numbers card.

- **Holidays and pausing in the garage portal**: Settings has a Time off tab
  to add or remove holidays (warning when bookings are already on that day)
  and a "Pause new bookings" switch with an optional reason; Home shows a
  banner while paused. Settings → Hours asks how many cars the garage can work
  on at once and the most jobs in a day.
- **Customers see it**: the slot picker greys out holidays like weekly off
  days and says when a day is fully booked ("All times on this day are booked.
  Pick another day.") or the garage is paused; the garage page says "Closed
  today" on a holiday and "Not taking bookings right now" in place of Book
  Now while paused.
- **Admin vendor page** shows the real per-day hours, the paused state and
  upcoming holidays, and can pause or resume a garage.
- **Rescheduling** offers the times around the booking being moved (its own
  bay no longer counts against it), and a paused garage's reschedule sheet
  says the booking stays as it is or can be cancelled.
- **Garage portal**: the pause reason sits above the switch and can be updated
  while paused; Home's banners open Settings on the right tab; turning
  doorstep on without a radius asks for one next to the switch; Settings still
  loads if holidays can't be read.

- **Pilot numbers** on the admin landing page (Vendors): checkouts started,
  paid, accepted, completed and the rates between them; revenue; paid with no
  booking (refunds to do); cancellations by whose call; no-shows; the top five
  garages by paid bookings — for the last 7 or 30 days. Below the page title
  and Add vendor, with a full-size 7 / 30 day switch. Time from payment to
  the garage accepting is not shown: bookings do not record when they were
  accepted yet.
- **Crash screens** in all three apps (`error.tsx`, `global-error.tsx`,
  `not-found.tsx`): a plain message, Try again, a way home, and in the
  customer app Call / WhatsApp for support. They report to Sentry when it is
  on.
- **Crash reporting with Sentry** (`@sentry/nextjs`), off unless
  `NEXT_PUBLIC_SENTRY_DSN` is set for the build. No traces, no user details,
  cookies, headers or bodies, and phone numbers and 6-digit codes scrubbed from
  everything sent. No auth token or source-map upload: builds never call
  Sentry. Setup in `apps/*/lib/monitoring.ts` and `instrumentation*.ts`;
  shared settings in `@repo/core/monitoring`.

- **Admin bookings.** Search by reference, phone or name; filter by status,
  garage and dates; refreshes every 30 seconds; a "Waiting" badge on pending
  bookings, amber from 30 minutes; tap-to-call for the garage and customer;
  copy the Razorpay payment id; export the rows on screen as CSV. Each booking
  opens a detail page with a timeline, Cancel booking (on behalf of the
  customer, the garage or Detlio, with a reason), Mark no-show (after the
  start time, with what it means for the money), and internal notes.

### Changed

- **Accessibility pass before the app (customer app, garage portal, admin).**
  Every control a thumb uses is at least 44 × 44 px: the garage page's back
  button and heart (were 36), the slot picker's times, calendar days and
  month arrows, the review stars, the sort sheet's ×, the map's buttons,
  Profile's Add / Set default / bin, checkout's coupon Apply and Remove, the
  coupon card's ×, the bottom bar's tabs; chips, the category and filter
  rows, Map and Sort keep their look and get an invisible 44px touch area
  (`tap-target` in globals.css). Keyboard: a white focus ring on every
  control (it was the browser's thin blue line, invisible on the dark
  canvas); every sheet now takes focus when it opens, keeps Tab inside and
  gives focus back on close, as dialogs already did; the garage page's tabs
  move with the arrow keys and name their panel; a "Skip to content" link
  on the homepage and the legal pages. Names: the sign-in phone field, the
  six code boxes ("Digit 1 of 6"), the garage page's search, the coupon
  field, the review box, the map picker's two fields and the garage
  portal's reject reason say what they are without the placeholder;
  sign-in, code, coupon and complaint errors are read with their field.
  Text: nothing a customer reads is below 11px any more (badges, the bottom
  bar, the slot picker's day names and "More", review dates, "Sample" on
  service pictures, the map's badge); Home's tiles, Updates' header and the
  date chips grow with larger text instead of clipping it. Contrast: the
  garage and admin "New" badge's red text is a step lighter
  (`--color-accent-text` #F45A66, 4.1:1 → 5.2:1 on a card), and the filter
  chips' counts went from 4.4:1 and 3.9:1 to 5.2:1 and 5.1:1. Pinch-zoom
  works on Android again: the layouts no longer cap zoom at 1×; iOS keeps
  the cap (it only stops Safari zooming into form fields there). On the
  garage list, a long location line ("Location blocked — enable in browser
  settings") no longer makes the page scroll sideways on a 360px phone.
- **Faster first load.** The map page no longer loads MapLibre before it
  needs it (a type import pulled it in): 444 kB → 194 kB of JavaScript
  (compressed) on first load. /home no longer carries both of its screens
  (the hub and the garage list): only the one the build shows is fetched,
  alongside the session check (217 kB → 172 kB first load). Closed sheets
  (add a car, add an address, a booking's Help) load after the page instead
  of with it. Checkout opens on the garage page's cached
  garage and services when Book Now was tapped there in the last minute,
  instead of fetching all three again, and a garage's reviews are kept five
  minutes, so Back to a garage shows them at once. The Meta Pixel loads
  once the page is idle rather than straight after hydration. Garage
  photos are served as AVIF where the browser takes it, and the garage
  page's cover asks for a picture the width of the phone, not 428px.

- **Garage contact details only after booking.** The garage page's data
  (`GET /vendors/:id`) no longer has the garage's phone, WhatsApp, email or
  street address; the screens never showed them there. A booking's Help
  sheet (Call / WhatsApp the garage) and Directions keep reading them from
  the customer's own booking, as before. Directions now also opens the
  garage's own Google Maps link when it has no pin (only a real Google
  Maps link; anything else falls back to the address).
- **"Rate your wash" asks "How was your wash at <garage>?"** with the car
  and "Rate it" under it, for 14 days after the job (was 72 hours), on Home
  and in Updates' To do. The stars and × work as before.

- **Legal pages: the owner's details of 16 Oct 2026.** The Grievance Officer
  is Raga, Operations Manager; support hours read "6 am to 1 am IST, every
  day"; and the proprietor's name is no longer printed (the owner's choice):
  the pages say "a sole proprietorship" with no name and no placeholder,
  behind `BUSINESS.printProprietorName` in `lib/legal/details.ts`, which the
  lawyer can turn back on. `LAST_UPDATED` is 16 October 2026. The pages stay
  in draft (`LEGAL_DRAFT`) until the lawyer signs off.

- **The garage list, Home and the map show every garage within 50 km**
  (owner decision, 2026-10-16), nearest first, from the API's new `radiusKm`
  (`appliedRadiusKm` is deprecated and only read as a fallback from an older
  API). The list says so above the cards: "Garages within 50 km of you,
  nearest first" (no ", nearest first" on another sort), or "No garages
  within 50 km of you yet." when only garages without a pin are listed;
  "Other garages — location not set yet" now heads a list of only those too.
  Empty, with a location: "No garages within 50 km of you yet."; without one:
  "No garages found." The "Nothing within 10 km — showing…" line is gone, and
  the "Nearby Garages" heading stays. A typed search has no radius.
- **Home's Nearby card**: "12 garages" / "Within 50 km · nearest 2.3 km"
  (under 1 km in metres, "400 m"). With none: "No garages within 50 km yet" /
  "See all garages", opening the garage list rather than an empty map.
- **The map opens on the customer's whole 50 km.** With a location it lists
  the nearest 50 within 50 km without waiting for the map ("nearby" mode, no
  `bbox`), and frames the customer and every pin once per location, with
  room for the controls on top and the card strip below (`fitPadding` in
  `lib/map-view.ts`). Without a location ("city" mode) it shows every pinned
  garage within 50 km of the city centre, nearest the centre first, and frames
  them all once, so the suburbs are on the opening map; garages in other towns
  are left off, as for a Chennai customer. "Search this area" (after a real pan) and
  "Centre on my location" (back to nearby, framed again) work as before; the
  app's own camera moves never offer "Search this area". Copy: "Showing the
  nearest 50." and, with none, "No garages within 50 km of you yet." with
  "See all garages".
- **Clearer pins.** Each shows the garage's short name (14 characters) over
  its starting price, white on the dark map, with a tail on the spot and a
  44 px target; the chosen garage's pin turns red and sits above the rest.
  Pins that would overlap become a count bubble that zooms in when tapped
  (grouped in `lib/map-view.ts`, unit-tested, rather than with MapLibre's
  GeoJSON clustering, which would make the pins wait on the tile server's
  style). The overlap test is the widest pin (132 px), and the fit leaves
  half a pin at each side, so no name runs off the screen edge. A bubble
  whose garages are too close to split (one street, one complex) brings the
  next one's card up on each tap instead of doing nothing. Tapping a pin
  brings its card to the middle without moving the map; tapping a card at
  the side picks it (its pin turns red), panning just far enough to show its
  pin when that is off screen, and tapping the chosen card opens the garage.
  The customer is drawn as "You", in "Search this area" too. Choosing a pin
  keeps keyboard and screen-reader focus on it, and the controls and cards
  come before the pins in focus order.
- **Doorstep travel radius is optional** in the garage portal and admin: the
  inputs read "Default 10 km", onboarding no longer insists on a distance
  (one given must still be 1–30 km), and Settings turns doorstep on without
  asking for one first. The coverage editor says the default 10 km applies
  until an area is drawn. Emptying a saved radius in Settings now clears it
  (the field shows what was saved), and a doorstep garage with no pin is
  told, under the switch and by the radius, that customers can't find it for
  doorstep jobs until it is pinned.
- **Admin garage forms never leave a service out of a save.** A service with
  a name but no complete price used to be dropped from the save without a
  word, and on the edit screen the server then hid it from customers. Now
  the row is marked in amber with what it needs ("Add the SUV price", "Add a
  name and the price") and Save changes (Create vendor on the add screen)
  stays off, saying why under the button on every tab ("2 services need a
  price — see the Services tab."), until each row is fixed or removed. Only
  an empty card that was never typed into is left out. Switching a row from
  Flat to Per vehicle fills the three sizes with the flat price; back to
  Flat takes the cheapest size. The rules are in `apps/admin/lib/service-rows.ts`.
- **Admin garages list: a refused action is shown on that garage's card.**
  A failed verify, archive or delete printed one line above the first card,
  so for an older garage (the list is newest first) a refused delete seemed
  to do nothing. The message now sits under the card's own buttons, is
  announced and is scrolled into view. A garage that has been booked says
  "Has N bookings" beside its delete button (the two wrap together, right-
  aligned). Pressing delete on it no longer asks to confirm a delete that
  would be refused: the card says why straight away, in words that fit its
  status — archive it if it is live, and no "archive it" loop if it already
  is (`apps/admin/lib/vendor-delete.ts`). A garage with no bookings gets a
  confirm about the delete alone.
- **Home's car is a picture of its body type.** `carImageFor` in
  `@repo/core/car-images` now gives a hatchback, a sedan and an SUV each its
  own picture (`public/cars/car-<type>-1200.webp` and `-2400.webp`); "SUV /
  MUV" is one tier, so MUV owners see the SUV. An unknown or missing type
  (and `constructor`) still gets the owner's own picture, `car-default.webp`,
  as does "Add your car". The three are free Pexels photos with badges,
  wheel logos and plates removed, recoloured and cut out to match; where each
  came from, its licence and the edits are in `public/cars/SOURCES.md`, which
  also says a brand or model name must never be shown with them. The sedan
  and SUV are side views; the hatchback, which the owner chose, is a front
  three-quarter view, mirrored to face the same way, with its front tyre on
  the shared line. The owner approved all three on 12 October 2026, and
  `CAR_PICTURES_BY_TYPE = false` in
  `packages/core/src/car-images.ts` puts the single picture back on every
  car, drawn exactly as before. The new pictures are a plain `<img>` with a
  1200/2400 `srcset` and a `sizes` that matches the hero (94% of the card,
  352px at most, so a phone fetches the 1200), with their width and height
  so nothing moves when they load. They share one canvas with the tyres on
  one line, and the hero places them by that line (`.car-hero__car--body-type`
  in `globals.css`), so every type, the taller SUV included, stands where the
  approved car stands (217pt down the hero, 201pt when short). A picture that
  fails to load falls back to the owner's, and then to an empty stage. Tests:
  `car-images.test.ts` (each tier, the srcset and sizes, the fallback for
  unknown types, the switch off, every file present); @p0 `home.spec.ts`
  reads the switch from `car-images.ts` and, with it on, checks the sedan and
  SUV files themselves are what loaded (not the fallback) and stand on the
  same line, measured inside the card's border; with it off, that both cars
  show the owner's picture. The six pictures and `SOURCES.md` are new files:
  commit the whole `public/cars/` folder with this change.
- **Privacy Policy draft: the Meta Pixel and matched offers.** Says what the
  Meta Pixel (`components/meta-pixel.tsx`, on every page through
  `app/layout.tsx`) does: Meta's code on every customer page, signed in or
  not, a page view on each page and each in-app navigation, sending the page
  address (which, on checkout, names the garage, the services picked, a
  doorstep visit and a code, and on a booking's pages its id and whether it
  was just paid, has a bill to pay or the star tapped on Home), the previous
  page, IP address, browser and device details and Meta's cookies to Meta
  Platforms, outside India, to measure and improve Detlio's ads; the `_fbp`
  and `_fbc` cookies in the storage table (`_fbc` after any Facebook or
  Instagram link carrying Meta's click ID, not only our ads); Meta in the
  data table, where data goes and retention. Every sentence that said Detlio
  uses no advertising or analytics trackers, or that nothing is used for
  marketing, is gone. New section 2 subsection "Offers on Home" lists what
  `HOME_OFFER_TARGETING` can match on (no bookings yet, booked that garage,
  near it by the location Home is sent, wash due or overdue from bookings and
  the car's interval, car size), that it only decides who sees an offer, that
  it starts only when this text takes effect (until then offers are not
  matched, though a car, a × or a used-up code still hides some), and that a
  customer can ask us for general offers only. The car, wash-interval,
  bookings and location rows say the same; the "Rate your wash" × is kept
  with its booking. Reviewer notes: consent before the pixel loads and Meta's
  role (processor or its own fiduciary); loading it only on public pages (not
  done here), with `?celebrate=1`, `?then=pay` and `?rate=N` as what it sends
  today; Meta's notice requirement, now met; Events Manager's automatic
  advanced matching; the lawful basis for matching; and that there is no
  per-customer opt-out yet. Terms section 16 and the privacy text say how
  Home orders offers, including that, once matching is on, Detlio's own codes
  come after booked and nearby garages' but before every other garage's
  (`offerTier`). Last updated 12 October 2026; `LEGAL_DRAFT` stays true.
  `legal-docs.test.ts` checks the pixel is still mounted and sends only page
  views as the policy says, that its cookies, every audience and the
  questions are declared, that the page address is spelled out (services,
  doorstep, just paid, rating), that both pages give the whole offer order,
  and that no page claims no tracking.
- **Links to the garage list open `/garages`.** The map's List, "Find
  another garage" on the garage page and checkout, the legal pages' "Book a
  service", and the homepage's "Book a service", "See all garages" and "Book
  on the web today". What still opens `/home`: the Home tab, signing in and
  profile setup (`?welcome=1`), the signed-in hint on the homepage, the app's
  `start_url` and the end of the welcome slides — those mean "the app",
  not "the list". `/search` is unchanged. The specs that looked at the list
  on `/home` (discovery, the stale-hint test, the failing-API test) now look
  at `/garages`.
- **Checkout** says "Not taking bookings right now" (with the garage's
  reason, in grey like the garage page's notice) at the top for a paused
  garage, instead of only once a date is picked, and "This garage isn't taking bookings on Detlio." for one that is
  no longer listed, instead of an empty page. A link whose services are all
  withdrawn no longer books the garage's first service in their place.
- **The garage page's favourite heart is gone.** It was not saved anywhere,
  so it reset on reload.

- **Garage onboarding** asks "How do customers get serviced?" — at the
  garage, or also at the customer's up to a distance (1–30 km) — instead of
  a pickup question that switched doorstep on with no distance.
- **Home's Reject** on an incoming booking asks "Reject this booking?" first,
  like the Bookings page.
- **Admin delete** of a garage with bookings shows the server's "Archive it
  instead" message rather than a generic failure.

- **No double payments.** Once Razorpay reports a payment, checkout and the
  booking page's Pay Now switch to "Payment received — confirming your
  booking…" and never offer Pay for it again. A confirm lost to the network
  or a server error is retried (after 1, 3 and 6 seconds); after that the page
  watches for up to a minute for the booking the Razorpay webhook writes. If
  it still cannot say, it shows the payment id with WhatsApp and My bookings
  instead of a Pay button; if the payment could not become a booking, the
  refund message. The waiting state is graphite with a spinner, not a red
  button; each step is announced to screen readers and focus moves to the
  panel. The WhatsApp message fits the case (missing booking, booking not yet
  shown as paid, or refund), and the Pay Now page drops the panel once the
  booking shows as paid. Rules in `@repo/core/payment-confirmation`,
  unit-tested.
- **Login code screen.** Counts down to the code's real expiry from the
  server (3 minutes; it showed 5), then says "Code expired — resend". Resend
  opens after 30 seconds instead of only after expiry. When the server says to
  wait, the login and verify screens count down to the moment on the Send /
  Resend button, and the amber message is said once rather than re-read to
  screen readers every second; when the SMS
  provider fails, the customer is told to try again in a minute or WhatsApp
  support. A refused send no longer falls through to the sign-up path (which
  answered a rate limit with "already registered").
- **Garages that fail to load** on home and search now say "Couldn't load
  garages. Check your connection." with Retry, instead of "No garages found
  nearby". The garage page says "Couldn't load this garage. Check your
  connection." with Retry instead of "Loading…" for ever, and says when a
  garage is not listed.
- **Admin loads Space Grotesk**, so `font-numeric` figures there use the
  brand's numeric face instead of falling back to Inter.

- **Booking timing rules.** Slots need an hour's notice at the garage and 3 for
  doorstep: the picker says so, drops times that run out while it is open, and
  explains an empty evening ("No times left on this day…") instead of calling
  it too long for the day. Checkout sends the booking type with the slot
  request and, if a time lapses before Pay, clears it and returns to the slot
  step.
- **Cancelling and rescheduling.** A booking the garage has not accepted can be
  cancelled any time. Once accepted, cancel and reschedule close 2 hours before
  the slot, and the booking page now shows that instead of offering a control
  the server refuses. A reschedule goes back to Requested until the garage
  accepts the new time, and the copy says so.
- **Garage portal.** A pending job whose time has passed shows Decline only,
  with why; a moved job says the customer chose a new time; refused actions
  show the server's message and refresh the list.
- **Cancellations by Detlio and no-shows.** The customer's booking page says
  "Cancelled by Detlio" (and at whose request), or explains a no-show: a
  customer no-show isn't refunded, a garage no-show is. The garage's cancelled
  tab names both. Checkout's cancellation policy and the FAQ now say that a
  missed accepted booking isn't refunded.

### Security

- **Photos lose their location before they upload.** Every image upload —
  customer avatar, garage logo and gallery (portal and admin), service
  photos (portal and admin) — is decoded and re-encoded in the browser by
  `stripImageMetadata` (`packages/core/src/image-upload.ts`), which drops
  EXIF (GPS, camera, time), keeps the photo the right way up, keeps the
  type (JPEG/WebP at 0.9) and caps the long edge at 2560px. A file the
  browser cannot read or write back as the same type (WebP in Safari) goes
  up as it was rather than being refused. Job photos were already
  re-encoded by the portal's `resizeForUpload`, which now shares the same
  decoder. Videos are untouched. Photos already in storage are not
  rewritten.

## [0.3.0] — 2026-08-28

Location, a map, and one tab component instead of six.

### Added

- **Location-aware browsing.** A persisted `location-store` with a resolution
  ladder (explicit choice → live GPS → saved address → last known → city
  default). Coordinates are rounded to ~110 m before they leave the device —
  finer than any sort needs, and enough to keep the server's geocode cache warm.
  Nothing here ever blocks the list: a declined prompt costs distances, not
  results.
- **A permission drawer that explains before the browser asks.** The browser's
  prompt gives no reason and offers no second chance — a denial is sticky — so
  the cost of asking cold is losing distance sorting for that person more or
  less permanently. Three concrete reasons, "Not now" with a seven-day cooldown,
  and a separate state for when the browser has already blocked it, where a
  button that silently does nothing would be a lie.
- **Real distances on garage cards**, and a "Nearest First" sort that is disabled
  with a reason rather than hidden when location is unknown.
- **A map picker for garage locations** — search, then drag the pin, then
  reverse-geocode it. Search-only and GPS-only both fail *silently*: small
  garages are absent from every POI dataset, and owners often onboard from home.
  A garage coordinate is entered once and then poisons every distance sort
  forever if it is wrong, so it is worth showing on a map. Wired into vendor
  onboarding, vendor settings, and both admin vendor forms.
- **Airbnb-style map browse** at `/map` — the map is the filter. Panning changes
  the query via a bounding box, markers are price pills, and the marker and card
  strip drive each other: tapping a pin brings its card up, swiping the cards
  moves the map. Re-searching is an explicit button, not automatic; auto-search
  reshuffles results under a thumb that was only looking around.
- **Infinite scroll** on the home feed and search, on a shared
  `useVendorSearch` hook (TanStack `useInfiniteQuery`) now backing all three
  listing surfaces. Search text is debounced — it was issuing a paged query per
  keystroke.
- **Paste a Google Maps link, or raw coordinates, to place a pin.** Business-name
  search finds only about a third of small garages, but owners can already find
  their own garage on Google — this lets them hand that over instead. Raw
  `13.0043, 80.2554` is parsed client-side, with no link to expand and no
  geocoder to get it wrong.
- **Warnings, not validation, on pasted links.** A place-share link, a directions
  link, or one that resolves to a different city than the form says all place the
  pin anyway and explain what happened. The pin stays the source of truth and is
  visible on the map, so being told beats being blocked. The city check earns its
  keep: one vendor's link points to Rajapalayam, ~450 km from the Chennai address
  on their record, which nothing else would have caught.
- **Vendor coverage-area editor**, for garages whose travel area a plain radius
  gets wrong.
- **Admin coverage map** showing where doorstep demand exists with no garage
  nearby.
- **Driving time** on the garage page, degrading silently to the straight-line
  distance when unavailable.
- Basemap tiles from OpenFreeMap — no key, no registration, no request limit —
  behind an env var so switching to MapTiler or Carto is config, not code.

### Changed

- **One tab language, not two.** Six hand-rolled copies of tab markup across five
  files rendered in two different looks. Now `ScSegmented` for switches that
  filter one visible list (bookings, earnings, At Garage/Doorstep) and
  `components/ui/tabs` for real panels (vendor settings, admin vendor forms).
  The split is not pedantry: Radix tabs advertise `aria-controls` for a panel
  that will appear, which the filters do not have, so those are a `radiogroup`
  with arrow-key navigation.
- The selected tab carries the brand colour as an **accent** — a red hairline and
  label on a raised surface — rather than a solid fill, which at four tabs
  competes with the red active item in the bottom nav directly below it.
- **Vendor settings and both admin vendor forms are tabbed**, four panels each,
  instead of one long scroll.
- Sorting and filtering moved to the server; `lib/sort-vendors.ts` is gone.
- Customer addresses and vendor onboarding no longer submit a hardcoded Chennai
  coordinate for every row.

### Fixed

- **The address dropdown reopened after picking a suggestion.** Selecting one
  writes its label into the input, which is indistinguishable from typing, so the
  debounced search fired for the chosen text and repopulated the list over a
  location already settled on. It also now dismisses on an outside tap or
  Escape — it floats over the map, so reaching past it to drop a pin landed on a
  suggestion instead.
- **Picking a suggestion left city and pincode blank.** Autocomplete predictions
  carry no address components; the picker now asks the point, which is the same
  cached call a pin drop already makes.
- **"Search this area" was unclickable.** It sits inside the
  `pointer-events-none` map chrome and was missing `pointer-events-auto`, so
  every tap fell through to the map.
- **"Use my current location" did not move the map.** Updating the location store
  feeds the distance sort, but the map's centre is a construction option MapLibre
  reads once. It now flies there and re-queries, so you do not land somewhere new
  still looking at the previous area's garages.
- **A slow basemap froze the whole map screen.** Bounds reporting was gated on
  mapcn's `isLoaded`, which waits for the *style* to download from a
  donation-funded host with no SLA — leaving "Looking in this area…" forever with
  working data one call away. `getBounds()` needs no network, so results now load
  even when the basemap does not.
- **The map left a dead strip along one edge.** MapLibre sizes its canvas once
  and only re-measures on *window* resize; a `ResizeObserver` now keeps it
  matched to its container.
- **A confirmed pin could never be un-stuck.** `geoConfirmedAt` was only ever
  written when a vendor was *verified*, and verification cannot run twice — so
  every already-verified garage read "Unconfirmed pin" forever with no way to
  change it. Admins can now confirm a pin explicitly, and moving one confirms it
  implicitly. Re-saving unchanged coordinates deliberately does not, so editing a
  phone number cannot silently assert the location was checked.
- **The result card's top ring was shaved off.** Setting `overflow-x` to anything
  but `visible` makes the computed `overflow-y` `auto` too, so the scroll strip
  clipped vertically — and a `ring`/`shadow` paints outside the border box.
- **Maps rendered in the wrong theme.** mapcn falls back to `prefers-color-scheme`
  when given no `theme`, so a light-mode OS got a near-white basemap inside this
  permanently dark app. Every map now pins the app's theme explicitly.
- mapcn and shadcn ship styles against `bg-background`, `text-muted-foreground`
  and friends, none of which this theme defines — both were remapped to the app's
  own tokens rather than adding alias tokens and keeping two vocabularies.

## [0.2.0] — 2026-08-27

### Added

- **Promo codes at checkout.** Coupon entry in a sheet, a payment summary that
  spells out the line item, the discount and the amount to pay, and the discount
  on the booking receipt and bookings list.
- **Admin Discounts section** — list, create, edit, activate/deactivate and
  delete, with search and lifecycle filters (active / scheduled / expired /
  inactive), usage counts, and a guard rail nudging for usage limits on deep
  discounts. Delete is hidden once a code has been redeemed, mirroring the API.
- **Add a car without leaving checkout**, via a sheet. The previous flow linked
  out to the profile screen, which discarded the in-progress booking — the date,
  time and any applied code are page state and did not survive the trip.
- **TanStack Query**, with a per-session client, no retries on 4xx, and
  hierarchical query keys. Used by the discount screens and the slot picker; the
  rest of the app still uses the Zustand stores.
- Skeletons for the date row and time grid while slots load.
- A cancellation policy note under the order summary, stating what the API
  actually enforces: a two-hour cutoff and at most two reschedules.
- This changelog, and the version console log described above.

### Changed

- **Checkout is a sequence, not a wall.** Date → time → car → summary, each step
  appearing once the previous one is answered. The price moved below the car
  picker, because for a per-vehicle service the car *is* the price.
- Every overlay is a bottom sheet. Service details was a centred dialog; the
  slot picker's calendar was a hand-rolled centred box with no Escape handling,
  scroll lock or animation.
- Vendor earnings read the server-computed `vendorPayoutAmount` rather than the
  charged amount, so a platform-funded discount doesn't silently dock the garage.
- The booking page's top bar is sticky.
- A car is auto-selected only when the customer has exactly one, so the summary
  step isn't skipped for customers who have a choice to make.

### Fixed

- The slot picker flashed "No slots available on this date" before its request
  resolved — an empty-by-default array rendered as a definitive answer. Loading
  is a real state now.
- The booking page's bottom padding cleared the fixed Pay bar by less than the
  bar's height, so the order summary was permanently clipped and unreachable.

## [0.1.0] — 2026-08-18

- Customer app: search and filtering, garage pages, booking with online
  prepayment, booking history, and a profile with cars and addresses.
- Vendor panel: onboarding, services, packages, per-service images, photos,
  earnings and reviews.
- Admin panel: vendor CRUD, verification, archiving, service and media
  management, and a bookings view.
- Rescheduling from the booking detail screen (2026-08-10).
- A shared `sc` design system across all three panels (2026-08-13).
- Fixed: signed-out admins redirect to login, and dynamic `/vendors/:id/edit`
  rewrites correctly on the admin subdomain (2026-08-09).
