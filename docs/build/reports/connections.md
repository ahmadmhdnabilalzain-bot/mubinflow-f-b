# Report: connections package

## What a user can now do

Each restaurant chooses the company and types its own keys. Every driver declares its name, fields (secret or not), abilities, whether it was ever tried, and its source with the date.

| Kind | Can be connected | Listed, with nothing to fill in |
| --- | --- | --- |
| Text messages (Settings, Messages) | Twilio, Unifonic, Infobip, Messente, any https gateway | none |
| E-mail (Purchasing, Orders, sending settings) | any SMTP server, Amazon SES, SendGrid, Mailgun, Postmark, Brevo, any https service | none |
| Delivery apps (Delivery apps, Set up) | Deliverect | Talabat, Deliveroo, Keeta, UrbanPiper (partners only); Careem, noon, Smiles (no public interface) |
| Couriers (Drivers, Courier companies) | Quiqup, Carriyo (books several couriers) | Jeebly, Lyve, Careem, noon Send, Uber Direct |
| Booking sites (Booking rules) | the signed partner channel, as before | Reserve with Google (approved partners only) |

**Nothing was tried with a real account.** Every driver is `confirmed: false` and its form says so. Each is tried against a stand-in: what it sends and where, signatures, refusals, broken answers, silence.

The UAE sender rule for marketing texts (the `AD-` prefix and the hours) was already in place and is unchanged.

For setup's Connections page: `smsCompanies` (inbox), `deliveryCompanies` and `courierCompanies` (channels), `bookingSites` (reservations), `emailCompanies` (platform/mail/registry.ts), each read with `infoOf` from `platform/connectors/connector.ts`. The page itself still shows each connection's state as before.

## Not confirmed: check with the first real account

| Company | What |
| --- | --- |
| Deliverect | Order status path and numbers, order field names, ending a snooze (search summaries only); which signature header |
| Quiqup | Sign-in with the keys in the address (from a community package); response shapes; no rider name comes back |
| Carriyo | Taken from its OpenAPI file; which courier account names a restaurant has |
| Text and e-mail companies | Taken from official SDKs or published packages on 2027-01-02; ZeptoMail is reached through SMTP |
| Unifonic, Messente | See the notes in their files |

## Not done

| Item | Why |
| --- | --- |
| Talabat, Deliveroo, Keeta, UrbanPiper | Interfaces only for partners. The guessed Deliveroo adapter, which nothing could reach, was removed |
| SMSCountry, e& and du gateways | Field names not confirmed, or no developer interface. "Another gateway (https)" covers a gateway that takes this product's shape |
| Delivery reports for text messages | Not asked for here |
| Menu push to delivery apps | No confirmed interface; Deliverect keeps the menu |
| Which app an order from Deliverect came from | One connection is one account here, so commission and payout figures are for all of them together |
| A price asked from a courier | Quiqup publishes none; the contract price is typed in |
| New screens looked at in pictures | Visuals have their own phase; forms use the existing parts |

## Decisions the lead may want to change

- Keys of delivery apps stay in the cloud; keys of couriers stay on the server that books; neither travels by sync.
- E-mail is still one account for the company.
- A Mailgun account sends no attachments here and says so; use its SMTP login for reports.

## Proof

Full run on commit 16abf469 (`claude/stage-5` merged):

```
$ pnpm lint             Checked 2664 files. No fixes applied.
$ pnpm typecheck        (exit 0)
$ pnpm db:types         (no diff)
$ npx vitest run        Test Files 459 passed (459)   Tests 3554 passed (3554)
$ pnpm build            (exit 0)
$ pnpm e2e --trace off  381 passed, 2 failed (21.5m)
$ bash deploy/test.sh mubinflow:operator   All good
```

The two failures were in `e2e/ordering.spec.ts`. With the next `claude/stage-5` merged (edcfafa6):

```
$ pnpm lint             Checked 2761 files. No fixes applied.
$ pnpm typecheck        (exit 0)
$ pnpm db:types         (no diff)
$ pnpm build            (exit 0)
$ pnpm e2e --trace off e2e/ordering.spec.ts e2e/channels.spec.ts e2e/account-forms.spec.ts   38 passed
```

The unit tests, the other browser tests and the deploy test were not run again on edcfafa6.

## Also done here

- A new delivery order now rings with a bar instead of a window over the till (asked by the lead). It never covers a sale or takes the keyboard, and accepting is one tap (`e2e/channels.spec.ts`).
- The chosen period of a report is kept when the report is changed straight after it (a browser test failed under load).
- The payment company journey points at the card company's own form.
- `PUT /purchasing/sending` is kept out of the replay store.

# Next package: Google reviews, telephone assistant, E39

## What a user can now do

- **Google reviews** stand in the feedback list with a prepared answer in the review's language; the shared assistant can write another. A person approves before anything is published. Read and answer only: no reward can be given for a public review (credit needs a guest on the record, and a review has none).
- **An assistant answers the telephone** in Arabic and English and takes table bookings. It says it is a machine, passes to a person on 0 or on request, on any mention of an allergy, and after two answers it cannot read. It asks no model.
- **The owner's assistant on WhatsApp**: a person links their own number from Account with a code, asks about the figures, and changes a price after a yes, with their own rights and the account's limits. Nothing of it is kept with the guests' conversations.

## Never tried with a real account

| What | Check first |
| --- | --- |
| Google reviews | Written from search summaries of the reference (the site is blocked here, and no official library with these methods was found). Google must approve the project first |
| Telephone assistant (Twilio, from its official package) | How well Arabic speech is recognised; whether a UAE number can be had |
| WhatsApp assistant | Meta account, as for the rest of WhatsApp |

## Not done

Changing or cancelling a booking by telephone; other telephone services than Twilio; questions to the assistant understood by a model rather than the report reader's words; the reviews of other sites.

## Proof

On commit 4dd07bb2 (`claude/stage-5` merged):

```
$ pnpm lint             Checked 2874 files. No fixes applied.
$ pnpm typecheck        (exit 0)
$ pnpm db:types         (no diff)
$ npx vitest run        Test Files 495 passed (495)   Tests 3760 passed | 1 skipped
$ pnpm build            (exit 0)
$ pnpm e2e --trace off  436 passed, 1 failed (24.4m)
```

The failure, `e2e/first-sale.spec.ts` "a hotel with three outlets sells its first bill", ran out of its 30 seconds in the full run and passed twice on its own (3 of 3 each time). `bash deploy/test.sh` was run on the commit before the last merge (9e062978): All good.

# Third package: courier choice, camera link, staff contests

## What a user can now do

- **Couriers side by side** for one order, with areas, usual minutes and order of preference; booked by hand or by the venue's rule (cheapest, fastest, preferred). A refusal passes to the next, never dearer than the price shown. The trip's price goes into the order's profit as before.
- **Cameras**: from a cancellation, refund, drawer opening or cash difference, one tap opens the venue's own system at that minute, from an address the owner writes. Own right, every opening logged, no pictures stored or passed on.
- **Staff contests** with a named prize and an end, on sales without VAT or portions of chosen dishes, worked out from the invoices. Alcohol can neither be chosen nor counts.

## Never tried for real

The camera address with a real camera system. Couriers with real accounts (as above). The minutes a courier takes are what the venue writes: no courier publishes a time to ask for.

## Proof

On commit b2bce4e9 (`claude/stage-5` merged):

```
$ pnpm lint             Checked 3035 files. No fixes applied.
$ pnpm typecheck        (exit 0)
$ pnpm db:types         (no diff)
$ npx vitest run        Test Files 540 passed (540)   Tests 3952 passed | 1 skipped
$ pnpm build            (exit 0)
$ pnpm e2e --trace off  506 passed, 3 failed (27.8m)
$ bash deploy/test.sh mubinflow:operator   All good
```

With `claude/stage-5` at 46d4035e merged, one of the three passes. The other two, `e2e/guest-weight.spec.ts` (95,116 bytes against 88,000 allowed) and `e2e/venue-booking.spec.ts` "a guest corrects an allergy and is told what a cancellation gives back", fail the same way on plain `claude/stage-5` at 46d4035e, built apart. They are not from this branch and are not fixed here.

## Take it back (E100), a rule changed (E92), worth a look (E74)

Code: `8391b789` (E100), `e79bf1f1` (E92), `cc536b6ba` (E74), migrations 3282-3284. All three are in stage-5 (joined at `e5df4f98b`).

What a person can do now:

- Activity lists the settings changed in the last day. One press takes the newest change of a setting back, for someone with the right that made it. It refuses where sales, payroll or payments already stand on the change.
- The seller writes a rule notice once (source, start date, emirates, venue kinds). Each branch it concerns sees which screens to check and confirms by name.
- "Worth a look" lists cancellations after the bill, drawers opened without a sale, repeated discounts and refunds with no guest, with room for the person's side.

Not done:

- Take-back covers general settings only. Bill charges, branch details, alert rules and roles live in their own tables and are not covered.
- Rule notices are shown in the cloud only, and are not compared with the values a venue has set.
- Drawer openings are recorded from this change on.

Changed outside my package: `platform/context.ts` and `platform/http.ts` (the right travels with the request, and reversible settings are remembered), the new event `payments.drawer_opened` and its emit in `payments/application/shift.ts`, two missing ordering error texts.

### Proof

Full run on stage-5 `03afec2a` (holds this code): lint and types clean, build and image ok, deploy test "All good", unit and database 4347 passed, 3 failed, 1 skipped, browser 569 passed, 14 failed.

The failing parts run again on stage-5 `20952fd0`: devices, guest account and operator tests 125 of 125, build ok, the failing browser files 145 passed, 5 failed. The whole suite was not run on `20952fd0`.

Still red there, none in code written for this package:

- `guest-weight`: the guest page is over its weight limit.
- `guest-ordering`, two journeys: no "Mojito" button is found.
- `profit-tonight`, en and ar: the card shows rent as AED -210 and no break-even line. The run was dated 2 January, so it may depend on the date. Not checked.

So this is **not** a green branch.
