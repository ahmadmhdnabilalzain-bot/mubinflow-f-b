# Report: paying at the venue (branch claude/pay-venue)

## Built

1. A QR code for one bill at the till, on the customer screen, in the waiter's bill window and on the printed bill. The till closes the bill and prints the receipt by itself. Cases in `docs/modules/payments.md`.
2. A registry of card machine makers with Adyen, Stripe Terminal and Tap Payments, one contract test for all, and asking the machine after a lost answer (`docs/modules/devices.md`).
3. Tabby, Tamara and Aani as drivers beside the venue's card company, on the registry of claude/pay-online.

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

## Tap to Pay

Asked by the lead. No public, checkable way from a web app (`docs/research/11-tap-to-pay.md`). To ask Network International, Magnati and NEOPAY: the questions are at the end of that file.

## Open

- Refunds, voids, tips on the machine and pre-authorisation are not sent from the till.
- Pay later and Aani are only on the page of a bill's code.

## Changes outside payments and devices

- Migration `2302_devices_terminal_makers.sql`: outside the numbers given (2194, 2196 to 2199), because `devices.peripheral` is made at 2300 and an earlier number cannot change it. None of the given numbers is used.
- `apps/bridge`: drivers and a notes file beside its journal.
- `contracts`: optional fields only. `shared/ui/qr.tsx`; the QR drawing moved to `shared/lib`.
- `ordering`: pay-qr endpoint, check links, a share on the guest's bill page.
