# Guests and loyalty

`modules/guests`: profiles, consent, allergies, habits of regulars and who has stopped coming, points and stamps, gift cards, passes and store credit, segments, campaigns, feedback, export, erasure and merging.

## How it works

- A guest is found by regular number, phone or name in either script. `findOrCreateGuest` is how other modules get one.
- Allergies are health data: recorded only with the guest's own consent, sealed with the Company's key, seen only with `guests.health`.
- Habits come from invoices and credit notes alone (`invoice_fact`, `credit_fact`) and can be rebuilt at any time.
- Points, stamps and stored value are movements that are only added. A balance is their sum.
- Codes of gift cards are stored as a keyed hash and shown once.
- The public sign-up page answers the same for a known and a new number. It never shows a regular number or a name.

## With a server in the venue

- Finding, adding and editing guests, allergies, redeeming and gift cards work at the venue without internet. Campaigns, segments, exports, erasure and merging are done in the cloud.
- Every server gets all guests, movements and visits. No table that a venue needs from all Branches has a column called `branch_id`.
- Habits, missing regulars, birthdays, expiry and campaigns are worked out in the cloud only. A venue shows the last figures it received.
- One allergy is one row per guest and allergen, and taking it off is recorded in the row, so additions on both sides survive.
- The same new number on both sides makes one guest. The same regular number drawn twice is put right by the cloud: the younger guest gets a new one.
- The same points or card can be spent on both sides while apart. The balance goes below zero and the owner is told.
- Events do not travel. A venue that receives an erased or merged guest announces `guests.erased` or `guests.merged` again, once, so its modules clean their records. The cloud erases again if a venue that did not know yet had changed the profile.

## Open

- The guest is not yet attached to a seat, a tab or a kitchen ticket (ordering). No lookup by QR code.
- Sending messages, selling gift cards with payment, cashback and recovery offers belong to later packages.
- Saved segments and campaigns cannot be edited or deleted. A favourite item cannot be chosen as a condition on screen.
- The id of a guest made from a phone number is derived from that number. It stays on an erased profile, so someone with the database could test a number against it.
- A merge does not move points earned at a venue for the old profile after the merge was made.
- Withdrawing allergy consent does not remove an allergy added on the other server while the two were apart.
