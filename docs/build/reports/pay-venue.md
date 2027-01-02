# Report: paying at the venue (branch claude/pay-venue)

## Built

1. A QR code for one bill at the till, on the customer screen, in the waiter's bill window and on the printed bill. The till closes the bill and prints the receipt by itself. Cases in `docs/modules/payments.md`.
2. A registry of card machine makers with Adyen, Stripe Terminal and Tap Payments, one contract test for all, and asking the machine after a lost answer (`docs/modules/devices.md`).
3. Tabby, Tamara and Aani as drivers beside the venue's card company, on the registry of claude/pay-online.

## Money and self-service gaps of the second sweep (asked by the lead)

| Gap | Already there? | What is built here |
| --- | --- | --- |
| Paying at a self-service screen (kiosk) | No: pay at the counter only | The code of the bill after ordering; the order goes to the kitchen when paid |
| Kiosk with a card machine | No | "Pay by card here" on a tablet that has its own machine. Tried only with the practice machine |
| Customer display with tip and QR | QR: yes (this branch). Tip: no | The guest's screen asks about a tip in both languages and the answer lands on the till |
| Split by seat on a handheld | Yes: the bill window splits by seat on a phone | Nothing |
| Offline card slips taken in later | With a server in the venue, cards are recorded without internet. Without one, the till records them after reconnecting, as an ordinary card payment | Nothing |
| Cash machine or recycler | No | Not built: no maker publishes an interface of its own that may be used without a contract, and dirham support is unconfirmed (`docs/research/12-cash-recyclers.md`). Ask UAE suppliers of Glory, Cashmatic or Cashlogy for both |

## Never tried against the real service

Every card machine maker, Tabby, Tamara and Aani. No live call was made. Each driver says `confirmed: false` and the owner sees "not yet tried".

## Not confirmed

- Research read documentation sites only as search summaries (they are blocked here); the drivers rest on official code and specification files, named with dates in each file.
- Aani: that a server may send Network's request to pay (read from the phone SDK), and its refunds. No Aani code to scan.
- Tabby: which buyer details and venue settings in-store payment needs. Tamara: the fields of its in-store session and capture.
- Adyen: East Asia's live address differs between two of Adyen's files; no Middle East region is listed.

## Could not be built

- Network International, Magnati, Mashreq NEOPAY and Geidea card machines, Verifone, Ingenico, PAX: the interface is not public. Ask each for its ECR specification, the terminal models and how a payment is asked about after a break.
- Nomod and Worldline: no usable interface found.

## Also built (asked by the lead and the security session)

- Splitting at the table in one go: all bills in a row, next bill, tip asked in both languages.
- A connected card machine says how a sale went; a hand answer only after it is lost, with a reason (audit 5, fault 2).
- Security's five findings: an open payment page holds its money until it expires, no split while money is on its way, at most 10 open pages per bill, an old code shows no dishes or receipt, Tap's refused second try is "unsure".

## A busy evening over a bad network

`apps/api/test/busy-evening.test.ts` plays two trading days with cash, card by hand and on a connected machine, the
bill's code (card, Tabby, Aani), pay later, gift cards, deposits, split bills, tips and refunds, while answers to the
till, the bridge and the card machine and messages of the payment company are lost. At the end day reports, drawer,
books, VAT, stock and cards must agree to the fils. `MF_EVENING_SEEDS=100:139` plays other evenings. It found two
faults, both fixed test first: money put in the drawer was booked twice when a lost answer was tapped again, and the
cash rounding of a bill stayed on the books for ever after a refund that left a free dish on it.

## Proof

Last full run, on the merge of stage-5 `a4ce3ac4` (2 January 2027):

```
npx vitest run   Test Files 2 failed | 484 passed (486), Tests 2 failed | 3703 passed | 1 skipped
pnpm build       ok
pnpm e2e         416 passed
```

The two failures were the ledger's month-end accruals on stage-5 at that time. Stage-5 `8955f914` passes them. After
merging `8955f914`: typecheck clean, `db:types` without a change, build ok, and the two tests with all payment, device,
bridge and screen tests: 97 files, 813 passed, 1 skipped. The whole suite and the browser tests were not run again on
that last merge. `deploy/test.sh` last passed on `76589254` ("All good", 24 ok), before the kiosk and tip work.

Screens looked at (English and Arabic): pay screen, code dialog, guest bill page, till settings.

## Tap to Pay

Asked by the lead. No public, checkable way from a web app (`docs/research/11-tap-to-pay.md`). To ask Network International, Magnati and NEOPAY: the questions are at the end of that file.

## Open

- Refunds, voids, tips on the machine and pre-authorisation are not sent from the till.
- The browser journey with a connected card machine covers the sale and the lost answer; "Stop on the card machine" has database tests only.
- Pay later and Aani are only on the page of a bill's code.

## Changes outside payments and devices

- Migration `2302_devices_terminal_makers.sql`: outside the numbers given (2194, 2196 to 2199), because `devices.peripheral` is made at 2300 and an earlier number cannot change it. None of the given numbers is used.
- `apps/bridge`: drivers and a notes file beside its journal.
- `contracts`: optional fields only. `shared/ui/qr.tsx`; the QR drawing moved to `shared/lib`.
- `ordering`: pay-qr endpoint, check links, a share on the guest's bill page.
