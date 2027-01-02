# Devices: printers, drawer, card terminal, scale, customer screen

## What it does

- The **bridge** (`apps/bridge`) is a small Node program, with no packages, on a computer in the venue. Connect it once: Settings, Printers and hardware, Connect a computer, then `node src/main.ts --server <address> --code <code>`. It finds printers, prints over the network (port 9100), USB, serial or the computer's own printer list, opens the drawer, reads the scale and talks to the card terminal.
- Kitchen paper comes from `ordering.tickets_fired` and `ordering.line_voided`: new, change (with what is still to make) and cancelled. Routes are by station, area, order type, and till. A station's "printer" and "backup printer" in the kitchen settings work as a route and a spare when they name a printer here.
- A page that fails goes to the spare printer. Without one it shows on every work screen within seconds, with print again, another printer, print from this screen, or dealt with.
- Customer screen at `/display/<till>`: a second window on the till, or a screen paired as "customer screen".
- Barcode scanner works as a keyboard on the order screen. Weight labels (`/pos/labels`) carry a barcode the till reads back: `21`, five digits of the item's barcode, five digits of grams, check digit.
- A scale label may carry the price instead: the venue names the first two digits of such labels (Settings, Printers and hardware), and the till works the weight out from the dish's price per kilo.
- A till opens without a connection and keeps its open order (`public/sw.js`). Only screens it has already opened while connected are there.

## Installing the bridge

| Computer | How |
| --- | --- |
| Windows 10 or 11 | Double click `MubinFlow-Bridge-Setup-….exe`, type the address and the code. The workflow `Bridge installer` builds it (`deploy/windows/bridge.iss`) |
| Linux with systemd | `sudo ./install.sh --server <address> --code <code>` (`deploy/bridge/install.sh`, from the repository or from `bridge-assemble.ts`'s folder) |

The Windows one is made the way the server's installer is: Inno Setup, its own pinned Node (`versions.json`, fetched by `assemble.ts`), a scheduled task that starts with the computer as *Network Service*, records in `ProgramData`. `deploy/windows/assemble.ts` and `versions.json` are byte for byte those of `claude/installer`.

## Guest buzzers

Add a "Buzzer transmitter" (network, USB, serial, or the test one). The counter screen then asks which buzzer the guest got; it is rung each time the kitchen or bar marks something of that order ready (`application/buzzers.ts`), and can be rung again with `POST /devices/buzzers/ring`. A number handed out again belongs to the newer order. The bridge sends the transmitter the number as one line of text (`apps/bridge/src/pager.ts`): **that is a guess at the simplest make, no real transmitter was tried**, and another make needs that one function changed.

## A till breaks

On the spare, sign in and open Take over a broken till (`/pos/take-over`). Its unsent baskets come over (ordering), and on a till, somebody who takes money also moves what was set up for the broken one: routes of printers, the drawer with its printer, the card terminal and the scale (`application/take-over.ts`). The old device is then disconnected at once (`revokeDevice`): its sign-ins and its device token are refused and its live line is closed, so a till that is found or mended is paired with a new code. It is done from a paired screen. A till asks for the PIN of somebody who may take money, a manager's if that till was taken over in the last ten minutes (`devices.take_over`); the people who connect tills get a notice with who, when and which, and it is in the activity log. A waiter tablet needs no PIN. The cash shift belongs to the person, so it carries on by itself. A screen that faces the guest is pointed at the new till by hand, and a printer on a USB cable of the broken computer itself has to be moved with its bridge.

## Card machines

An amount typed in by hand on a stand-alone machine works with every bank and stays the default (Money, Till settings). To have the till send the amount, each maker is one file in `apps/bridge/src/terminals/makers/`, declaring its fields, abilities and sources. The server reads the declarations, seals what the venue types in and hands it only to the venue's own bridge.

| Maker | State |
| --- | --- |
| Adyen (cloud) | Written from Adyen's OpenAPI files. Sale, stop, ask again, refund. Not tried with a real account |
| Stripe Terminal | Written from Stripe's OpenAPI file. Stripe calls the UAE a private preview: ask Stripe first. Not tried |
| Tap Payments | Written from Tap's Node library (intents sent to a terminal id). UAE availability not confirmed. Not tried |
| Network International, Magnati, Mashreq NEOPAY, Geidea | No public interface for their machines: given under contract. Nothing is built |
| Verifone, Ingenico, PAX | No public specification with the payment messages: from the maker or the acquirer. Nothing is built |
| Worldline | A public terminal API exists, not shown to apply to UAE machines. Nothing is built |
| Nomod | No way to start a payment from another system. Nothing is built |

- A card is charged once for one payment. A lost answer is asked about at once; if the machine cannot tell, it is a payment in doubt, with "Ask the card machine" on the pay screen. Nothing is sent a second time.
- `apps/bridge/test/terminals.test.ts` runs every maker against a stand-in (`test/stand-ins/`): a new maker needs one.
- The drivers can refund where the table says so, but the till does not send refunds to a machine yet: staff refund on the machine. No driver asks for a tip on the machine, voids, or pre-authorises.

## Without hardware

A printer with the connection "Test, no hardware" is a practice printer: its pages count as out at once, are listed on the printers page and can be looked at on screen. The demo restaurant has one for the kitchen and one for the counter. The test card terminal and test scale work through a bridge; the test terminal approves cards nobody has read, so a live system (`NODE_ENV=production`) neither takes it nor uses it.

## Decisions

- The server draws every page as a picture and sends the bridge ready ESC/POS bytes. So Arabic is right on any printer, and the bridge never needs updating when a receipt changes. Text is drawn with sharp (already a dependency) and DejaVu, committed in `infrastructure/fonts`, so it does not depend on the server's fonts.
- The words on paper are read from the screens' `locales` files. The Docker image copies them.
- Jobs live on the branch's server (`'up'` tables), so a venue prints without internet. A bridge connects to the server in charge.
- Printed once: the server queues by a source key, the bridge writes a journal before and after each job. Stopped in the middle means "check the paper", and only a person prints it again, marked COPY.
- A drawer opens only with a reason that goes in the activity log. An old drawer job is never retried.

## For other modules

Payments is joined up. The drawer opens, on the server, when cash is taken (bill or deposit) or given back and on every drawer action (no sale, pay in, pay out, safe drop, banking), each written in the activity log. The receipt prints when a till payment completes a bill; "Print receipt" prints a copy. A card goes to the terminal with `startTerminalPayment` and comes back as the event `devices.terminal_answered`.

From `modules/devices/index.ts`, all with `ctx`:

| Call | Does |
| --- | --- |
| `printReceipt(ctx, { invoiceId \| creditNoteId, tillId?, openDrawer? })` | Queues the receipt. `jobIds: []` means no printer: offer `/print/tax-invoice` |
| `printReport(ctx, { report, key?, tillId? })` | `report` is `PaperReport` from contracts. The same key prints once |
| `openDrawer(ctx, { reason, tillId?, key? })` | The caller checks the permission first |
| `startTerminalPayment(ctx, { attemptId, amountFils, tillId? })` | `null` means no terminal: key it in by hand |
| `hasTerminal(ctx, tillId?)` | Whether an amount can be sent |
| `cancelTerminalPayment`, `askTerminalPayment`, `terminalPayment` `(ctx, attemptId)` | `state`: waiting, approved, declined, cancelled, unsure |

The answer also arrives as the event `devices.terminal_answered`. The bridge only sees a job after the transaction that queued it commits, so payments cannot wait for the answer inside the same use case: start, then react to the event. A late "approved" after "unsure" is announced again.

## Open

- Shift reports (X, Z) are printed from the browser, not yet on the receipt printer (`printReport` is ready for it).
- The automatic receipt cannot be switched off where a receipt printer is set up.
- An online payment prints a receipt only when it was made from the code of a bill.
- Nothing was tried on a real printer, drawer, scale or terminal. Tests use a fake network printer that records bytes. USB, serial, CUPS and the Windows spooler script were never run against hardware; the Windows script was never run at all.
- N-Genius machines: only the mapping of payment states exists. A machine saved as N-Genius earlier is sent nothing.
- The test terminal and test scale need no hardware. Scales are read as text lines at 9600 baud: check the real one.
- Browsers keep the app for offline use only over `https` or on the computer itself. A venue served over plain `http` to other computers has no offline reload until it has a certificate.
- **Nothing of the Windows installer was run on Windows**: not the Inno Setup script, not the PowerShell scripts, not the CI job. What ran here: the assembled program and the Linux script without a service manager (`apps/bridge/test/installer.test.ts`), and the script's Node download. The systemd service was never started.
- Network Service sees printers installed for the whole computer. A printer added for one user only is not visible to the bridge.

Bag labels of takeaway and delivery orders are printed when ordering says a bag is closed (`ordering.bag_packed`), on the label printer, or the receipt printer where there is none.

## Menu boards

- A screen paired as "Menu board" opens `/menu-board`. Boards are set up at Settings, Menu boards (`devices.manage`).
- A board names its sections (none: all), whose prices (eating in as a waiter takes it, or takeaway), wide or upright, English and Arabic side by side or in turn, seconds per page, pictures, and its screens from left to right.
- Prices of the minute, timed offers, sold out and portions gone come from `sellableMenu`. Changes arrive live; timed prices are also asked again every 30 seconds. A venue server does this without internet.
- Screens of one board turn by the clock, so they stay in step and show pages that follow each other.
- Calories show only where the law asks (`menuRules`: Abu Dhabi from 1 June 2027).
- A television hung upright that still sends a wide picture is turned a quarter by the page.
- Open: tried in a browser only, never on a television or stick; the look is plain until the design phase.

## A phone as the spare till (E99)

On Take over a broken till (`/pos/take-over`), a signed-in phone or a waiter's tablet becomes a till by a manager's
PIN: no pairing code (`identity/application/spare-screen.ts`). The broken till's printer routes, drawer, terminal and
unsent baskets come to it, and it is written in `devices.spare`. Unlike taking a till over, the broken one is not
signed out, so this is for a till that is coming back; a lost or stolen one is taken over instead. "The till is back",
again by a manager's PIN, returns what was moved and signs the phone out as a till. The cash shift belongs to the
person and carries on. A customer display and a USB printer on the broken computer are still moved by hand.

