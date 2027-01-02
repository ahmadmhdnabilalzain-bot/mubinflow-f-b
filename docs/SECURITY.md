# Security

What is worth protecting, who could attack, what stops them, what was found and fixed, and what is still open.
Reviewed on 2 January 2027 against the code of stage 2, and again against stage 4 with everything it joins. Only this code on the reviewer's own machine was tested.
Weaknesses still open are described by their effect, without the way to use them.

## What is worth protecting

| What | Why |
| --- | --- |
| Money records: invoices, payments, refunds, journal, payroll, bank and gateway accounts | Theft, and a tax authority that must be able to trust them |
| Guest data: phone, visits, allergies, consent, messages | Privacy law; an allergy is health data |
| Staff data: passports, visas, pay, bank details, sick notes | The most damaging thing to leak |
| Accounts and PINs of owners and managers | Whoever holds them holds the rest |
| Selling itself | A venue that cannot take orders on a Friday night loses the evening |
| One Company's data from every other Company | The product is shared |

## Who could attack, and what stops them

| Attacker | Has | What stops them |
| --- | --- | --- |
| Stranger on the internet | Public pages | Nothing private without a session. Limits per address on every public address. Passwords of 10 characters or more, guessing counted. Random codes in private links |
| Guest with a table code or the shop | A guest session | Sees only their own visit. Prices come from the menu, never from the request. Only what stands in a section can be ordered. Limits per session, per address, per table and per Branch. A flood of online orders from unproven numbers waits for staff, and stops when too many wait |
| Waiter or cashier | A PIN on a registered till | Permissions checked on the server for every action. A PIN never gives the office rights (money, pay, people, exports). PIN tries counted before they are answered, with a daily end. Sensitive actions need a manager's PIN and are logged |
| Manager or accountant | A password | Nobody gives, takes over or edits more rights than they hold. What all Branches share needs the right in all Branches. The activity log cannot be changed, also not by the server's own database account |
| Former employee | An old password or session | Disabling a person, or changing their password or PIN, ends their sessions at once. A disconnected device ends every session opened on it |
| Another Company | Their own account | Row-level security in PostgreSQL on every table, forced for the server's account, which is neither superuser nor table owner. A test tries every address with another Company's ids |
| Thief of a tablet | A paired device | Without a PIN: the staff list of that Branch and nothing else. PINs are counted. The owner disconnects the device |
| Owner of a hacked venue server | That Company's shared records, its key | Cannot reach another Company. Cannot write the cloud's own records or another Branch's. Files from it are only ever saved, never run. A replaced server can only deliver what it had not sent |
| Somebody else's software | An API key | One Branch, only the rights ticked, 120 requests a minute, every call logged, stopped at once from the settings. The key is kept as a fingerprint |
| Outside webhook | The address | Signature over the raw bytes, compared in constant time; replays change nothing. A payment company that signs nothing is asked about the payment instead |

## If something goes wrong

One page. The same steps are in the product under Settings, **If something goes wrong**, to print and keep.

**A till or tablet is lost or stolen**
1. Settings, Tills and screens: **Disconnect** it. Everyone signed in on it is signed out.
2. Give a new PIN to anyone who may have been watched typing theirs. A new PIN signs them out everywhere.
3. Connect the replacement with a new code.
4. Settings, Activity log: what was done on that screen since it went missing.

**A key or a private link got out**
1. Other software: Settings, Integrations, **Stop key**, make a new one. Webhook: remove the address and add it again.
2. Booking site: Settings, Booking rules, **Replace the secret**.
3. Supplier page: open the supplier, withdraw the link, make a new one.
4. Payment, message or email key: a new one at that company, typed in here, the old one cancelled there.
5. The activity log shows what the key or link did.

**Somebody leaves on bad terms**
1. Settings, People: switch off **Can sign in**. Every session ends; PIN and card stop working.
2. Change what they knew or made: API keys, partners' secrets, supplier links, shared passwords of outside services.
3. Settings, Subscription: **End now**, if they let support look.
4. If they could reach the computer of a venue server, have it set up afresh, and treat the Company's keys as known.
5. Activity log, voids and discounts of their last weeks.

**The server itself** (whoever runs it): restore from the night's backup (`docs/INSTALL.md`). An owner locked out:
`node apps/api/src/cli.ts recover <email>`.

## How the main guards work

- **Company isolation** is in the database. **Branch isolation** is in the code: `scope: 'branch'` endpoints take the Branch
  from the request and check the permission in it; records are looked up with that Branch.
- **`wholeCompany: true`** on an endpoint in `packages/contracts` means it changes or shows what all Branches share.
  `ctx.requireEverywhere` does the same inside a use case where only some of its work is shared.
- **Secrets at rest:** passwords and PINs are scrypt hashes; session and device tokens are stored as SHA-256; allergies, illness details and
  phone numbers of incidents, bank details, two-step secrets and gateway keys are encrypted with the Company's key (AES-256-GCM), which is encrypted with the
  server's `MF_SECRET_KEY`. Card numbers never reach the system.
- **Uploads:** pictures are re-encoded (which removes location data). Only JPEG, PNG, WebP, AVIF and GIF are shown by the
  browser; everything else is sent to be saved, with a sandbox policy. Only menu and company managers publish, only pictures.
  A record that takes a private file calls `protectFile`, which refuses published files and other people's uploads.
- **Addresses typed by users** are called only through `callOutside`: https, public addresses only, no redirects.
- **Spreadsheet files** are written with `csvRow`, so typed text is never run as a formula.
- **Logs** hold no query strings, private-link keys, cookies or tokens.
- **Browser:** scripts only from the server itself, no type guessing, no framing by other sites, cookies `HttpOnly` and `SameSite=Lax`.

## When you add something

- A new endpoint is tried by `apps/api/test/security/every-endpoint.test.ts` without being listed. A route without a contract
  fails that test until it is listed with its guard.
- An endpoint about what all Branches share gets `wholeCompany: true`. A change that is not tied to a Branch and
  does not have it fails `every-endpoint.test.ts` until it is listed there with its reason.
- Anything a venue PC opens or runs (a port, a printer name) is checked by the server and again by the bridge.
- A new table goes through `platform.register_table`. A new secret column ends in `_hash` or `_sealed`.
- A new table that travels between servers: ask whether a venue may write it. Company-wide `'up'` tables are refused from a venue
  unless listed in `sync/infrastructure/tables.ts`.
- A query made while a request already holds its transaction uses `services.side`, never `services.db`.

## Found and fixed

Critical: any Company or all money at risk. High: takes over accounts, money or private data, or stops selling.
Medium: limited harm or needs an inside position. Low: hardening.

| # | What was wrong | How bad | Test in `apps/api` |
| --- | --- | --- | --- |
| 1 | A manager could give themselves or a friend rights they did not hold, take over a colleague's account, or, as manager of one Branch, become manager of all | High | `test/security/accounts` |
| 2 | Many sign-in or PIN attempts at the same moment hung the whole server, and all slipped under the limit | High | `test/security/accounts` |
| 3 | Guessing a manager's PIN got a fresh allowance with each new sign-in; PINs had no daily end | High | `test/security/accounts` |
| 4 | A PIN on a till carried all of that person's office rights | Medium | `test/security/accounts` |
| 5 | Two-step sign-in could be moved to another phone from an open session | Medium | `test/security/accounts` |
| 6 | Rights held in one Branch changed menus, prices, loyalty, the ledger, online payment accounts and more for the whole Company | High | `test/security/every-endpoint` |
| 7 | A file from a venue server could run as a script on the cloud's own site | High | `sync/hostile-server` |
| 8 | A venue server could remove a protected file, a Branch or a record and send it back changed | High | `sync/hostile-server` |
| 9 | A venue server could write pay, bank and gateway records, another Branch's rows, or a payment confirmation | High | `sync/hostile-server` |
| 10 | A disconnected or replaced server kept its open line and could still change shared records | Medium | `sync/hostile-server` |
| 11 | Writing an id differently escaped limits and let the same table be booked twice | High | `test/security/public` |
| 12 | One phone number written differently, or book and cancel in turn, sent messages without end | High | `test/security/public` |
| 13 | Made-up online orders could fill the kitchen | High | `test/security/public` |
| 14 | Made-up guest sessions escaped the limits; the code of the day could be guessed across tables; choices of set menus could be ordered alone | Low | `test/security/public` |
| 15 | Any staff member could publish any file, or take a picture or a colleague's file out of use | Medium | `test/security/files` |
| 16 | Typed text could run as a formula in the accountant's or auditor's spreadsheet | Medium | `packages/core/test/csv` |
| 17 | Private links, searches and phone numbers were written to the server log | Medium | `test/security/files` |
| 18 | Inspection papers, delivery notes and proofs were open to any colleague who had the address | Low | covered by rule 15's guard |
| 19 | Backups were readable by other accounts on the computer | Medium | `deploy/test.sh` |
| 20 | Money could be booked to or from the owner by somebody with rights in one Branch only; payment webhooks had no limit | Low | |
| 21 | Anybody could sign another person's number up for offers | Medium | `guests/privacy` |
| 22 | Incident illness details and phone numbers were readable in the database and the activity log | Medium | `test/security/incidents` |
| 23 | Rights in one Branch showed and changed another's feedback and correction requests; any staff member read the list of accounts; tips could name anybody; work photos were open to colleagues | Low | `test/security/branches` |
| 24 | Two-step sign-in could not be required | Hardening | `test/security/two-step`, `e2e/identity` |
| 25 | A device's address typed in the office could run a command or write any file on the venue computer | High | `test/security/devices` |
| 26 | Practice card terminals, which approve payments nobody made, could be set up on a live server | High | `test/security/devices` |
| 27 | A venue server saying the cloud had lost records could send back what only the cloud writes | High | `sync/hostile-server` |
| 28 | Rights in one Branch brought in files and changed alerts, scheduled reports, library, groups, canteen accounts, payout statements, e-invoicing and other things all Branches share | High | `test/security/company`, `branches`, `every-endpoint` |
| 29 | A manager could change where the keys for sending orders and reading bills go; a saved key followed a new address | High | `test/security/keys` |
| 30 | Support staff of the seller could read health notes and take the books, by pages that were open or an encoded address | High | `test/security/support` |
| 31 | Unpaid online beach bookings and unpaid pay-first orders could be made without end | Medium | `segments/beach-online`, `ordering/guest/guest` |
| 32 | Kitchen staff saw receipts and shift reports; bar staff gave back a held card before payment; night staff saw every guest's number; a bridge's token could try PINs | Medium | `test/security/devices`, `nightlife` |
| 33 | Keys of new public links were written to the log; one person could register alert devices without end | Low | `test/security/files`, `notices` |
| 34 | The keys of bill links, which do not expire, were written to the log | Medium | `test/security/files` |
| 35 | A PIN on a till gave the accounts that pay later: credit limits, charges, money recorded as received | Medium | `test/security/books` |
| 36 | A venue server could change who may pay later and how much; one Branch's rights booked costs and equipment against the owner | Low | `sync/hostile-server`, `test/security/books` |
| 37 | The address that shows a bought gift card's code was written to the log | Medium | `test/security/files` |
| 38 | A booking partner's signing secret was kept in plain text with the record of the request | Medium | `test/security/every-endpoint` |
| 39 | A gift card stayed spendable while a card company took its money back; a PIN could record and close such cases | Medium | `test/security/money` |
| 40 | A gift order could be pointed at another phone through another Branch; one guest could register phones without end | Low | `test/security/money` |
| 41 | A copy of a booking partner's signed change, sent again within five minutes, undid a later change | Low | `reservations/channels` |
| 42 | A date past the year 9999 made a daily report count without end, which any manager could do to the whole server | High | `test/security/reports` |
| 43 | Keys of suppliers' own pages were written to the log | Medium | `test/security/files` |
| 44 | A supplier's link could fill the disk, and shrink a pack behind an unchanged price | Medium | `purchasing/portal` |
| 45 | Rights in one Branch answered a supplier's change to another's order | Medium | `purchasing/portal` |
| 46 | A removed sign-in card left whoever had signed in with it signed in; a PIN could let the seller's support in | Medium | `identity/cards` |
| 47 | Putting a guest on a bill, who then earns on it, was not written down; on a shared cloud the support file held other companies' errors | Low | |
| 48 | Staff could earn cashback as their own guest, and nobody was told of one guest on many bills of one person | Medium | `test/security/loyalty` |
| 49 | Cashback could not be used, and a guest who had some could not be opened: its marker was refused as an id | Fault | `test/security/loyalty` |
| 50 | A manager's yes given from their own screen could be spent on another action than the one asked about | High | `test/security/approvals` |
| 51 | A manager of one Branch could approve an action of another Branch | High | `test/security/approvals` |
| 52 | Someone whose view of past reports was limited could lift the limit on their own account | High | `test/security/approvals` |
| 53 | The limit on past reports did not hold for reads that name the dates in the address itself | Medium | |
| 54 | A hotel package's limit per bill counted again for every charge of the same bill | Medium | `segments/hotel` |
| 55 | Looking up a buyer's details for a value sale was not written down | Low | |
| 56 | A discount code typed on an order was not written down, and did not mark a bill changed after printing | Medium | `test/offer-to-bill` |
| 57 | Cancelled and unpaid orders went on using up a capped offer, so anybody could empty a coupon | Medium | `test/offer-to-bill` |
| 58 | A restore that failed half way could leave unpacked private files in the backup folder | Low | |
| 59 | Renewing a subscription with another sale's payment number showed that card's code, also to a cashier | Critical | `payments/subscriptions` |
| 60 | Pausing and resuming a pass lifted a card company's hold on it | High | `payments/subscriptions` |
| 61 | A payment page the company cannot close was forgotten, and money paid on it later was never recorded | High | `payments/outsider` |
| 62 | A venue server could put its own content on a payment page that the cloud shows | High | `payments/outsider` |
| 63 | Knowing a payment's number was enough to be sent to the guest's private page | High | `payments/outsider` |
| 64 | Anybody could make the server call a payment company, holding a database connection each time | High | `payments/outsider` |
| 65 | With a card machine connected, a cashier could mark a card as paid that the machine had not approved | High | `payments/outsider` |
| 66 | "Paid" without an amount was booked in full | Medium | `payments/outsider` |
| 67 | Test keys on a live system let test cards close real bills | Medium | `payments/outsider` |
| 68 | One company that did not answer could stop the check on all other payments of a branch | Medium | |
| 69 | A key typed with a line break could reach the log, and a redirect was followed with keys | Low | `payments/outsider` |
| 70 | A guest's move to a dearer or prepaid table started no deadline to pay, so the table stayed held unpaid | High | `reservations/layout-booking` |
| 71 | Moving to a dearer table on an event night kept the cheaper table's minimum spend | High | `reservations/layout-booking` |
| 72 | A card machine in its maker's test mode marked real bills paid on a live system | High | `test/security/devices` |
| 73 | A few table holds for any day stopped everybody holding a table, and large parties held several times as much | Medium | `reservations/layout-booking` |
| 74 | With no ceiling set by the seller, a new company could set its own limit on the seller's AI key | Medium | `platform/ai` |
| 75 | One person could take cash to the bank and also confirm it arrived, with somebody else able to check | Medium | `payments/till` |
| 76 | A bill changed after printing did not say on the new paper that the old one no longer counts | Low | `test/offer-to-bill` |
| 77 | A hotel package was billed for dishes ordered outside its hours | Medium | `segments/package-limits` |
| 78 | Nightly pause and resume stretched a month of a plan; a pause now has a shortest length and a limit a year | Medium | `payments/subscriptions` |
| 79 | A till could put the tip of the guest before on the next bill without asking | High | `e2e/devices` |
| 80 | Whoever asked for a remote approval could choose the sum the manager saw | High | `test/security/approvals` |
| 81 | Food paid ahead could be refunded against the venue's refund rule | High | `reservations/order-ahead` |
| 82 | With extra server processes, guest codes, links and gift cards failed on all but one, and restore or update left them selling | Medium | |
| 83 | Made-up numbers could book out a night, and counted against whoever owns them; a code is now asked, and a number not proven never joins a profile somebody holds | Medium | `reservations/layout-booking` |
| 84 | A treat could be tied to money paid for something else, such as a booking deposit, and that money given back | High | `payments/treats` |
| 85 | A private event request sent again rewrote an event the team had already quoted | High | `segments/private-requests` |
| 86 | The booking page sent paid codes to any number, also with online booking off | High | `reservations/strangers` |
| 87 | One booking could cause messages without end, and a link typed as a name was sent on in the venue's name | Medium | `reservations/strangers` |
| 88 | Somebody else's number could be looked up on a closed waiting list, or used to stop its owner booking; forgetting a guest left the "tell me" list | Medium | `reservations/strangers` |
| 89 | A job application could be replaced by anybody who knew the name; job pages ignored the company's plan | Medium | `people/hiring`, `operator/subscriptions` |
| 90 | The seller's support was shown allergies and children's names | Medium | `operator/limits` |
| 91 | A till PIN gave the right to the partners' money | Medium | `ledger/partners` |
| 92 | Anybody signed in could stop managers seeing the questions waiting for their approval | Medium | `identity/approval-requests` |
| 93 | A fine could be booked as paid with any sum, from any money | Medium | `compliance/fines` |
| 94 | Somebody of one Branch saw questions about the company's books and every Branch's app sales | Low | `ledger/questions`, `test/app-to-books` |
| 95 | Floor staff could publish answers to public reviews; any account of the seller could change confirmed translations; oil collection papers were open to anybody with the address | Low | `guests/reviews`, `operator/texts`, `compliance/food-code` |

## Open

Decisions for the owner, and work for other packages.

**Venue servers**
- Whoever controls the computer of a venue server controls the Company's shared records, which include people and their roles.
  So it can reach what those accounts reach, also in the cloud. Treat that computer like a safe. A stronger design would make
  people and roles of office accounts changeable in the cloud only. The design and its price are in
  `docs/build/reports/security.md`.
- In a venue the address is plain http: passwords and PINs can be read by others on the same network. Keep tills and guests on
  separate Wi-Fi until venue servers offer https.
- The venue server holds the Company key, so it can read what is encrypted with it, including payment gateway keys.

**Accounts**
- Two-step sign-in can be required for everybody with office rights (Settings, Company), and is off until somebody switches it
  on. A lost phone then needs a recovery code, or a manager who takes the second step off.
- No email sender is connected to password reset yet, so a real server sends no link. Until then a person gets back in
  with a recovery code, or whoever runs the server does it.
- Once links are sent: asking for a new one ends the one before, so a stranger who knows an address can be a nuisance.
- A session lasts 30 days without an idle limit. A two-step code can be used again within its 90 seconds.
- Somebody can lock a colleague's PIN for a day, or an email address for 15 minutes, by guessing wrongly on purpose. A new
  PIN set in the cloud does not lift the day's lock on a venue server.
- Rights held in one Branch are refused for what all Branches share. Pages that are wholly shared are hidden, others say so
  at the top, but their buttons still show, and some newer pages only say so after the button is pressed.
- Suppliers and their prices are one book for the Company, and a manager of one Branch keeps it.
- A scheduled report's file opens for anyone who may see reports and has its address, not only for who it was sent to.
- A Branch that orders from a central kitchen shows its floor staff the transfer prices.

- The words beside a request for approval (table, bill number) come from the asking screen; the amount, percentage and
  reason shown under them come from the request itself, and the yes holds for that request only.
- The limit on past reports covers the period of a report, not every list that pages back through old sales.



**Paying online and at the table** (found in review, not yet corrected)
- A bill can be paid on a guest's phone and at the till at nearly the same time. The second payment is shown to staff
  as a doubt and has to be given back by hand.
- Saying "declined" at the till frees the bill before the card machine has confirmed the cancel.
- One card machine driver can say "declined" after a lost answer, when it does not know.
- A bill's code from an earlier visit still shows that bill, without letting it be paid.
- Holding a bill by opening payment pages is limited but possible; staff close the pages.
- Most drivers do not compare our own reference in the company's answer. Two companies' test and message formats could
  not be confirmed and need a real account: check them before relying on them.
- With test keys a live system takes no guest's money, so a full trial payment can only be made outside production.

- A table marked "by phone" can still be given to an online booking that did not choose a table.

- Extra server processes are off unless switched on. Rate limits count per process, so they are looser with several.
- A venue's public page name is free for others the moment it is changed, and printed codes still point at it.
- Unpaid online ticket orders under made-up numbers can hold all places for about half an hour. Cancelling a night does
  not refund its online tickets by itself.
- A guest who orders food ahead again before the first payment is confirmed can pay twice; staff see the second as a
  doubt.

- Where no messaging channel is connected no code can be asked: one address is held to a few bookings a day, and a
  stranger with many addresses can still book out a night.

**Guests**
- Leftovers are held for a short while before they are paid, on a number nobody has proven. Somebody determined can keep
  them from real guests for an evening. Asking for a code first would stop it: a decision about friction.
- The "tell me when a table frees up" list and the waiting list ask for no proof of the number either, and can be filled
  with made-up ones. While the waiting list is open it says whether a number is already on it.
- Codes for a guest's own account have one allowance per Branch, so somebody can use it up for an hour at a time.
- The join page sends offers' consent only after a code. Where no messaging channel is connected, no code can be sent and the
  consent stays asked.
- The phone number of an online order is not proven unless the guest enters a code. Orders from unproven numbers are limited,
  so a determined stranger can make staff look at made-up orders, and with 60 waiting unanswered nobody unproven can order
  until staff answer. Somebody who knows a regular's number is treated as that regular. A stranger can also block the code
  of the day for a few hours.

- Ten unpaid online beach bookings with made-up numbers stop online booking of that Branch for about half an hour.
- The check a venue's web server makes before it fetches a certificate has one shared limit, so a flood of made-up
  addresses could delay a real one.

- An API key is a password kept in somebody else's software. Whoever gets it has its rights until it is stopped or ends.
- Checks of a webhook's address happen when it is saved and again at every connection; what the receiver does with the
  news is theirs.


- A waiter can put a friend on a bill that has none, and the friend earns on it; four such bills in a day are reported
  to those who get alerts. Staff are recognised by their phone number only. Somebody who takes payments can spend a
  guest's cashback without proof from the guest.
- Keys of supplier links opened before the logs were cleaned may stand in old logs: make those links anew.
- Taking over the work of a broken till does not disconnect that till: somebody does it under Devices.
- A supplier still sees, as cancelled, an order that was cancelled before it was approved.

**Data**
- A guest's name in an incident is not encrypted, and incidents written before the encryption stay as they were.

**Outside systems**
- No payment, messaging or phone integration has been tried against the real service. 3CX proves itself with a fixed secret and
  Yeastar's messages carry no time, so a captured one could be sent again.

**Dependencies and containers** (checked with `pnpm audit`)
- One moderate and one low advisory in `glob`, used by `@fastify/static` to list our own built files. No user input reaches it.
- The backup container runs as root and knows the database owner's password. CI actions are pinned by version tag, not by commit.
