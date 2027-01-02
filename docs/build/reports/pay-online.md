# Report: paying online

Branch `claude/pay-online`, started from `claude/stage-5`.

**Every payment company below is untried.** No driver was run against its company. Each was written from what could be read of the company's interface, and is tested against a stand-in written from the same sources. That proves the driver is consistent with those sources, not that the company agrees. The owner sees "not yet tried with a real account" for every one.

## What was built

- A registry: one file per company in `payments/infrastructure/gateways/`. It declares names, account fields, addresses, abilities, sources and the driver. No other list of companies exists.
- The settings page builds its form from that. Existing Ziina and Stripe accounts work unchanged.
- "Check connection", in plain words, in both languages.
- A page of ours for companies reached by a posted form or their own script, and an address they send the guest back to.
- A callback that proves nothing only makes the server ask the company. Another currency or amount is never booked.
- A refund is never sent again by itself to a company that might pay twice.
- One contract test every driver runs through (`payments/contract.test.ts`).
- Migration `2133`.
- Added at the lead's request (E24): "Money, Fees and missing money". Agreed fees per company and card, payouts that kept more, money past its day, and a claim letter for each, also for delivery app statements. Migration `2134_payments_fee_check.sql`. 
- The card's scheme, and whether it was issued in the UAE, are kept where a company or card machine tells them (none of it tried for real):
  - from official code or specs: Stripe (online and Terminal), Adyen machines, Telr, Mamo (scheme and area); PayTabs, Network International, HyperPay (scheme only);
  - from search extracts of documents only, check with a real account: noon, Geidea, PayBy (may never appear on its hosted page), MyFatoorah, Checkout.com, Nomod, Tap (scheme only), CCAvenue (scheme only);
  - not told: Ziina, Paymennt, Amazon Payment Services, Tap card machines, and a stand-alone terminal the cashier types into. A fee written for one card covers nothing there.

## The companies

| Company | Heard of by | Same refund twice pays once | Try this first with a real account |
| --- | --- | --- | --- |
| Network International (N-Genius Online) | asking | no | Order states CANCELLED and REFUNDED; order without billing fields |
| Telr | callback, then asking | no | **Order status 2**: Telr's two plugins disagree, so it stays pending. If real sales end there, they are not booked |
| PayTabs | signed callback | no | **What the status query answers before anyone pays.** If it is an error, the payment shows as in doubt after 10 minutes |
| Checkout.com (payment links) | asking | yes | Fields of the payment link read back. The guest gets a button, not an automatic return |
| Tap | callback, then asking | no | **Customer fields.** "Guest" and a made-up address at the venue's host are sent, receipts off |
| MyFatoorah | signed callback, then asking | no | Status spellings and expiry date format |
| CCAvenue UAE | asking | no | **UAE addresses and encryption** come from old or third-party sources. CCAvenue must register the server's IP and web address |
| Amazon Payment Services | signed callback | no | Status codes. The venue enters a customer email, sent for every guest |
| noon payments | callback, then asking | yes | **The sign-in header word** |
| Geidea | signed callback, then asking | no | **Whether AED is accepted**: Geidea's UAE plugin lists SAR, USD and EGP only |
| HyperPay | encrypted callback | no | Whether live accounts require customer and billing fields |
| Nomod | asking | no | Weakest sources: refund request and status values; whether a customer is required |
| Mamo | callback, then asking | no | How its webhook is registered |
| Paymennt | asking | no | **The guest is not sent back after paying**: the page that returns them needs name, email and address |
| PayBy | signed callback | yes | Key file format. The server's IP goes on PayBy's whitelist |
| Stripe, Ziina | signed callback | yes | Were here before; still untried |

The top of each driver file names every endpoint, field and value that could not be confirmed, and its sources with dates. Wallets, pay by link and hold and capture in the declarations are mostly not confirmed; no call uses hold and capture.

## Not built

- **Magnati** and **Mashreq NEOPAY**: no official documentation, library or plugin was found or could be opened. Ask each which online gateway new merchants get. News reports say Magnati has merged with Network International; a lead suggests Mashreq may use CCAvenue. Neither is proven.
- **Foloosi**: its payment opens in a popup our page cannot draw, and no refund call was found.
- PayPal, SadadPay, Ottu, TotalPay, noqodi, Zbooni, Careem Pay: not written; only the first three were looked at briefly. PayPal is said not to take dirhams (not checked).

## What the shared code lacks

- Guests give no name, email or phone to a company. This limits Paymennt and Tap, and may matter for HyperPay and Nomod on live accounts.
- A refund a company accepts and finishes later is recorded as given back when it accepts.
- No webhook is registered by itself; where the company needs it, the owner enters our address.
- Nothing uses the abilities "pay later" or "hold and capture" yet.

## Needed from the owner

- A test account with each company a first customer uses, before guests pay with it.
- Allowing these documentation sites for the project would let somebody check much of the above: docs.geidea.net, docs.noonpayments.com, paymentservices.amazon.com, docs.magnati.com, developer.neopay.ae, www.ccavenue.ae, nomod.com.

## Proof

Run on `claude/pay-online` merged with `claude/stage-5` at abc60474.

```
pnpm fix, typecheck      pass
pnpm build               built
pnpm test                16 failed of 3337; 2 of them were Arabic texts of this package, corrected after the run
pnpm exec playwright test --trace off
                         323 passed, 6 failed; 2 were journeys of this package, corrected and run again: 4 passed
bash deploy/test.sh      All good (image built before the E24 pages)
```

Failing and not from this package:

| Where | What |
| --- | --- |
| `operator/plan-lists`, `help/texts`, `every-page.spec` | The new `settings/ai` page is in no plan list and has no help |
| `security/every-endpoint` | `PUT /purchasing/sending` keeps an answer with a secret for repeated requests |
| `i18n/words.test` | Arabic words in guides, connections, AI settings, card machines and bill QR texts |
| `sync/chaos` | The local database ran out of connections in the full run |
| `identity.spec` | No "Tables" link after a waiter signs in |
| `payments.spec` (Arabic, counted dishes) | The refusal naming the dish is not shown |

## More than one restaurant (added at the lead's request)

The second sweep (`docs/research/06-second-sweep.md`) has no row about franchises or brands, and the checklist already marked 7.17 done. Each point of the request was checked against the code:

| Gap | There already | Built now |
| --- | --- | --- |
| Prices from head office to branches, from a date | yes: head office, price roll-outs | nothing |
| Menus and offers for chosen branches | yes: a menu and a price rule name their branches | nothing. Roll-outs still carry prices only |
| What a branch may change itself | only sold out and portions left | Head office sets per branch how far a price may move and whether dishes may be taken off. The branch changes them at Menu, This branch. Migration 3210 |
| Royalty and marketing fee from sales | yes: franchise terms and monthly fees | nothing. Fees are worked out, not invoiced |
| Comparison of branches | yes: reports by branch, own report grouped by branch | nothing |
| Several brands: own menu | yes | nothing |
| Several brands: own page and QR code | no: one shop page showed all brands | `/order/<branch>?brand=<id>` with the brand's name and dishes; codes and links at Settings, Guest ordering |
| Several brands: own figures | profit by brand | sales report "By brand" |

Not built: a brand's own web address, its own page at the table code or kiosk, and brand figures on bills paid at the till beyond what its dishes give.

Latest full run (merged with stage-5 at b14c737b):

```
pnpm typecheck   pass
pnpm build       built
pnpm test        3628 passed, 1 failed, 1 skipped
pnpm e2e         391 passed, 4 failed
```

Failing, and not from this package: `stock/notice-kinds` (`stock.cold_risk` is not listed); `ordering.spec:946` (the till's new quick buttons); `devices.spec:235`, `:472` and `segments.spec:163` (weighed goods). `devices:235` and `segments:163` were run on a clean stage-5 and fail the same way.

## Search data for the public page

- Built: schema.org data (menu with prices, hours, booking and order links), sitemap, robots, `?lang=ar`. Unit and database tests in `apps/api/src/modules/publicpage`.
- guest-rest serves `/v/<name>` with the data in its head; `e2e/search.spec.ts` checks it in English and Arabic.
- A venue with its own proved web address is named and listed under that address only.
- Full run on 8b8d6761: typecheck and build pass; vitest 3773 passed, 1 skipped; browser tests 438 passed, 1 failed (`first-sale.spec.ts:94`, timed out waiting for "Add branch"; 3 of 3 passes when run again). `deploy/test.sh` was not run again.
- Never tried with a real search engine.
- The four browser tests that failed in the earlier run (ordering, devices, segments) all pass on a clean stage-5 4dd07bb2: 61 of 61 in those three files.

## Fault 261: an old payment page

- A page we serve says the bill is paid or has changed before it takes money; other open pages are closed when the bill closes; money that arrives all the same and finds no room goes back by itself, and the guest is told.
- Behaviour changed on purpose: eight tests that expected "held for a person" or paid on an overtaken practice page now expect the money to go back, or let it arrive from the company.
- Found on the way, in stage-5: the online receipt showed text keys in place of its two-language labels (`pages/guest/order/receipt.tsx`). Fixed.
- A company's own hosted page cannot show "the bill changed"; whether each company really refuses a closed page needs a real account.

## Strict stand-ins

Each stand-in now refuses what its company's public documents or library say it refuses. Rules we only suppose are marked `assumed:` in the file. The shared test runs every driver against: a currency nobody uses, a badly written amount, a refund over what is left after a part, the same payment number opened twice, and an early or repeated callback.

Many documentation sites are blocked by this environment's network, so several rules come from official libraries or search extracts: Stripe, Ziina, Tabby, Tamara, Network International, PayTabs, Telr, Checkout.com, Tap, MyFatoorah, noon, Geidea, Amazon PS, HyperPay, Nomod, Mamo, PayBy.

Two drivers changed: Checkout.com sends a 30-character reference (American Express limit), Paymennt keeps the page time between 15 minutes and 7 days.

### What only a real test account can show

| Company | Open |
| --- | --- |
| Stripe | 30 minute to 24 hour page time; minimum when paid out in another currency |
| Ziina | over-refund and repeated refund number; a refund answered "pending" is booked as given back and could still fail |
| Tabby | whether a phone alone is enough (name, e-mail, address may be needed); phone format; minimum |
| Tamara | what capture needs in `shipping_info`; in-store switched on; in-store link may last 15 minutes, ours 31 |
| Aani (Network) | whether a server may start it; `payerIp`; refunds |
| Network International | minimum; reference length; leaving out address and e-mail; over-refund answer |
| Telr | repeated `ivp_cart`; leaving out billing fields; minimum; refund codes |
| PayTabs | minimum; characters; over-refund answer; query for an unpaid page |
| Checkout.com | minimum; link and action fields; idempotency key on links |
| Tap | minimum; page time; customer fields; `hashstring` formula |
| MyFatoorah | 3-decimal AED; callback address with a query string |
| Amazon PS | resending an unpaid reference; Arabic in the description |
| CCAvenue | whether the UAE platform is this API at all; **our return address is longer than the 100 characters one copy of their document allows** |
| noon | header word `Key` or `Key_Test`; order category; refusal codes |
| Geidea | whether AED is accepted; **session may last 15 minutes, ours 31**; whether refunds need a signature |
| HyperPay | required customer fields; `notificationUrl`; webhook body; declined checkout again |
| Nomod | refund request and answer; minimum; repeated `reference_id` |
| Mamo | webhook signature and retries; payments under AED 2 and refunds under AED 1 are refused by Mamo |
| Paymennt | status spellings; repeated `requestId`; over-refund |
| PayBy | key format; IP list; what a declined card does to the order |
| Magnati, NEOPAY | not built: no public interface found |

### Seen on the way

`e2e/guest-weight.spec.ts` fails on stage-5 b3e7fd11 itself: the guest page is 94,131 bytes, 88,000 allowed (with this branch 94,197).

## Extras E82, E51, E53

- E82 `83c506b9` (dish profit per app), E51 `fdbd0bd7` (treat a friend, migration 3350), E53 `e983b3d8` (office round, migration 3351). Module notes: channels.md, payments.md, ordering.md.
- Left open: treats and rounds have no link from the venue's public page; a round asks no allergies and leaves out set meals and weighed dishes; a treat covers the dish, not a service charge; advertising and riders are not split by dish in E82.
- Full run on 385a1f55 (stage-5 3e304101 merged in): typecheck and build pass; vitest 4185 passed, 3 failed, 1 skipped; browser 541 passed, 4 failed.
- All seven failures also happen on stage-5 d2b36a4f, which has none of the three extras: guest-account (2, the account shows no bookings) and its browser journey (publicpage.spec:84, en and ar), two missing texts `errors.already_came_back` and `errors.note_needed` (ordering), food-law.spec:27, guest-weight (95,116 bytes, 88,000 allowed).
- `deploy/test.sh` was not run on this code.

## After the extras

- Split part kept while its payer changes the tip (`179337095`).
- 7.3.13: payment links offer pay later (`9b396e56c`). 7.8.5: kiosk card journey (`41881c0fa`).
- 7.12.13: a due plan month is asked for by itself (migrations 3352, 3353). 7.11.4: card holds left unbuilt, reason in the checklist.
- Full run on 97f4a8e0a: typecheck and build pass, vitest 4485 passed and 1 skipped, browser 16 failed. The failing specs were run on the stage-5 commit merged there and failed there too.
