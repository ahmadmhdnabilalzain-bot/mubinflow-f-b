# Guests and loyalty

`modules/guests`: profiles, consent, allergies, habits of regulars and who has stopped coming, points and stamps, gift cards, passes and store credit, segments, campaigns, feedback, export, erasure and merging.

## How it works

- A guest is found by regular number, phone or name in either script. `findOrCreateGuest` is how other modules get one.
- Allergies are health data: recorded only with the guest's own consent, sealed with the Company's key, seen only with `guests.health`.
- Habits come from invoices and credit notes alone (`invoice_fact`, `credit_fact`) and can be rebuilt at any time.
- Points, stamps and stored value are movements that are only added. A balance is their sum.
- Codes of gift cards are stored as a keyed hash and shown once.
- A card, credit or pass that is paid for is sold at the till (payments). From the back office gift cards and credit are only given away, which is booked as a cost. What expires unused is booked as other income. The account balances equal the sum of all cards (`payments/gift-cards.test.ts`).
- A blocked guest is flagged on orders, bookings and the host stand. The reason stays on the profile.
- The public sign-up page answers the same for a known and a new number. It never shows a regular number or a name.

- Cashback is a second balance, in fils, spent on a bill like a reward. Answering a poor rating can put store credit on the guest's account.
- Campaign email is sent by this module through the company's mail account (`application/email-campaigns.ts`); WhatsApp and SMS by the inbox.

- A coffee or meal plan is sold a month at a time, each month a prepaid pass (`application/subscriptions.ts`), so money, books and VAT on each use are a pass's. Pausing holds the pass and keeps its days; the guest does it from `/meal-plan/<token>`.
- A guest keeps cards in the phone's wallet (`platform/wallet`, `application/wallet.ts`): the member card once the sign-up page has proven the number, a coffee or meal plan from its own page, a gift card from the buyer's page, a booking from its page. The barcode of a member card or plan is the regular number. No card carries a balance.

## The marketing assistant

From one sentence ("quiet Mondays", "new iftar menu") it proposes who, what and when (`domain/assistant.ts`, from words
and the venue's takings, no model needed). The owner sees every name and both texts, takes people out, and approving
makes an ordinary campaign: consent, sending hours, the weekly limit, the do-not-call list and the stop link all hold.
Only the approved can be written to. With a list of 20 or more, one in ten can be left unwritten at random
(`held`), and the campaign then says what was spent per head by both groups over the same seven days; under 30 a group
it says that this may be chance. A language model, where one is set up, only words the message: it is given the
sentence and the offer, never a guest.
- **Bringing a friend** (`application/referrals.ts`), off until the owner puts an amount on it. A member gets their own link after proving their number on the sign-up page. Both get money off (cashback) only for a friend who was new to us, proved their number and paid a bill of the smallest size within 90 days; a refund takes it back. Staff are left out, and a member is rewarded for a limited number of friends a month. The answer of the sign-up page is the same for a known number. Offers are not asked for in exchange.

## A complaint to the end

Three stars or fewer from our own guest is a complaint (`application/complaint-cases.ts`). It is the feedback row itself.
It has a deadline from the start (24 hours, set on the page), one person in charge, and on answering it what it cost:
the credit offered and anything else written down. Where the guest agreed to one message, they are asked some days later
whether it was put right (`/ask/<token>`). "No" opens it again for the same person with a new deadline. Late ones are
told once, by the server of the branch. The first answer of the guest stands.

## The promise book

`application/promises.ts`. A promise is written on a profile or with the answer to a complaint (`guests.promise`, for
managers). Whoever serves the guest sees it in guest search, on the order, on today's regulars and on the profile, in
every branch, and taps "Given". A promise with a last day stops being owed after it. It is not money: what is given away
is rung up as usual. Kept on both sides while the line is down, it can be given twice.

## The first three weeks

`domain/journey.ts`: three visit days within 21 days of the first makes somebody stay. `/guests/first-visits` shows who is
on the way and, of those whose weeks ended in the last twelve weeks, how many came a second and a third time. Switched on
(off by default, both messages written by the owner), the cloud writes once after the first and once after the second
visit to those who have not come, as an ordinary campaign, so consent, hours, limits and results are the campaigns'.
Imported guests are left out. A guest only known by bills from now on counts as new, even if they came before.

## Why they left

On the missing-regulars page a guest who agreed to messages can be sent one question (`why_left`, `/ask/<token>`), at
most once in half a year; staff can write the answer down after a call instead. Reasons are one of eight and counted for
twelve months, once per silence; the first answer of the guest stands. No offer goes with the question: winning back is
the follow-up's and the campaigns' work.

## The family card

`application/family.ts`, on the parent's profile. Children's data is kept as sparingly as possible: a first name or
nickname, month and year of birth (the day if the parent likes) and allergies. No photo, no surname, no school, no sex.
All of it is sealed with the Company's key, none of it is written to the log. Nothing is saved without the parent's yes,
which is a consent like the others (`family`). It is removed when the yes is taken back, when the parent is erased or
forgotten, and when the child turns 18 (nightly). Allergies are seen only with `guests.health`. Nothing is ever sent to or
about a child; a birthday within two weeks is only shown to the staff who serve the family. A child's allergy is shown on
the parent's order; it does not stop a dish, because the family shares the order and nobody knows who eats what.

## With a server in the venue

- Finding, adding and editing guests, allergies, redeeming and gift cards work at the venue without internet. Campaigns, segments, exports, erasure and merging are done in the cloud.
- Every server gets all guests, movements and visits. No table that a venue needs from all Branches has a column called `branch_id`.
- Habits, missing regulars, birthdays, expiry and campaigns are worked out in the cloud only. A venue shows the last figures it received.
- One allergy is one row per guest and allergen, and taking it off is recorded in the row, so additions on both sides survive.
- The same new number on both sides makes one guest. The same regular number drawn twice is put right by the cloud: the younger guest gets a new one.
- The same points or card can be spent on both sides while apart. The balance goes below zero and the owner is told.
  On a venue server with the line down the till says the balance may be old, and one card pays at most the venue's
  limit until it is back (Till settings, 200 AED unless changed, 0 for none).
- Events do not travel. A venue that receives an erased or merged guest announces `guests.erased` or `guests.merged` again, once, so its modules clean their records. The cloud erases again if a venue that did not know yet had changed the profile.

## Open

- Bringing a friend: a referral does not follow a merge of profiles. A member gets the link again by signing up again with the same number. Two people sharing one phone, or a member with a second number, cannot be told apart from a friend.
- Wallet cards are made once and not updated: changing them needs Apple's and Google's update services and the seller's keys (`docs/INSTALL.md`). A member card is offered only where the sign-up code can be sent.
- The guest is attached to an order, not to one seat. Their card code is read by a barcode reader, not by a camera.
- A subscription renews when staff take the money: charging by itself needs a payment company that keeps the card. The guest cannot pay the next month online.
- A card sale prints no receipt. VAT on what expires unused is not charged; ask a tax agent.
- The assistant reads a sentence by its words: one it does not know becomes a message to everyone. It posts nothing
  to social media. No campaign was sent through a real WhatsApp or SMS account.
- WhatsApp sends offers only through a template Meta approved, so the exact words depend on that template.
- Saved segments and campaigns cannot be edited or deleted. A favourite item cannot be chosen as a condition on screen.
- The id of a guest made from a phone number is derived from that number. It stays on an erased profile, so someone with the database could test a number against it.
- A merge does not move points earned at a venue for the old profile after the merge was made.
- Withdrawing allergy consent does not remove an allergy added on the other server while the two were apart.

## Personal data (Federal Decree-Law 45/2021)

- Marketing calls are written down before they are made: 09:00 to 18:00, once a day, two unanswered in seven days, never to a do-not-call number.
- Settings, Personal data: retention periods (off until set), processing record, breach log, breach contact.
- Retention forgets guest profiles and takes names off old bookings. Open: online orders, deliveries and inbox messages keep their names and numbers.

## Public reviews

Google reviews stand in the feedback list (`application/reviews.ts`). Each has a prepared answer in the review's language; the shared assistant can write another from the words and stars alone. Nothing is published until somebody approves it, and the cloud sends it. Keys are in `guests.review_account`, which no venue computer receives. The Google driver (`infrastructure/reviews/companies/google.ts`) was written from search summaries of the reference and never tried: Google has to approve the project first. Public reviews are left out of the average of our own guests.
