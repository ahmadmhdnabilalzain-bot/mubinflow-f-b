# Installing and keeping a venue's own server healthy

## Sixth round: trust at many venues

| Asked | State |
| --- | --- |
| Several processes with the no-stop update | Done: `deploy/hosting/test.sh` sells from four tills through the front door while a new version goes in, with none and with two extra processes, and fails on one refused sale or a book that differs. In CI's install job (not yet run there) |
| Restore drill | Done: `./drill.sh` and `cli.ts drill`, monthly by itself; totals counted from the dump's own snapshot; dated report; Settings, Health and the operator's console show the last good one |
| A venue server dies | Rehearsed (`scripts/venue-replace.ts`), one page with our own screens: `docs/guides/venue-server-replacement.md` and `.ar.md` |
| Status page | Backups in order, a bar for each of 30 days, problems of the last 30 days now over |

**A fault the new drill found.** Every update refused about three sales: a process on its way out answered 503 to what
arrived on open connections. My earlier drill only read pages and could not see it. Fixed (`return503OnClosing: false`).

**Minutes** for a replaced venue server, in containers on one machine, a script typing: program loaded 7 s, installed
14 s, copied 6 s for a new company and 100 s for the demo restaurant (1,632 invoices), 118 s in all from the computer
gone to a sale on the new one. No mini-PC, no person, no Windows installer.

**Proof**, on `cb6d5cac`: `claude/installer` with `claude/stage-5` at `3e304101` merged. This report is the only change
after it.

```
pnpm lint                     No fixes applied
pnpm typecheck                no errors
pnpm db:types                 no diff
pnpm test                     4 failed | 4180 passed | 1 skipped
pnpm build                    built
pnpm e2e                      5 failed | 538 passed (29.5m)
MF_E2E_HANDHELD=1 handheld    4 passed
deploy/test.sh                All good (with the restore drill, and a forged figure caught)
deploy/hosting/test.sh        479 sold, 0 refused, 479 invoices and payments (one process)
deploy/hosting/test.sh .. 2   474 sold, 0 refused, 474 invoices and payments (two extra)
```

**Not green, so not done by the project's rule. All nine fail on an untouched checkout of `3e304101` too:**

- `guest-account.test` (2), `plan-lists.test` (five new endpoints in no plan list), `texts.test` (two `ordering` errors
  without words).
- `food-law` pork sign, `guest-weight`, `publicpage` (English and Arabic).
- `channels` "payout statement": unsteady, two rows match "Talabat" before the tab changes. Failed 2 of 5 here and 3 of
  8 on the base.

**Not done, or not proven:** nothing on a cloud, a mini-PC or Windows (the drill's Windows code ran on Linux against a
real PostgreSQL). The status page is served by what it reports on, so a monitor outside is still needed. The Arabic
guide and texts are mine and unreviewed. The update drill does not cover venue servers reached through the cloud.

**Outside my folder:** `app.ts` (closing), `platform/drills.ts`, operator (drills card, status page, past notices),
contracts `operator` and `upkeep`, `.github/workflows/ci.yml`. Migration 3250.

## Fifth round: take-over by PIN, support's two buttons, hosting, phones, fridge alarm

| Asked | State |
| --- | --- |
| Take-over of a till | Done: the PIN of somebody who takes money, a question naming the device signed out, a notice to managers (who, when, which device); a second take-over within ten minutes needs a manager (`ordering/take-over.test.ts`) |
| Support "restart" and "test print" | Done: only support asks, only inside an allowed window, the venue's screen asks again, both logs written, five minutes to answer (`operator/support.test.ts`, `upkeep/two-servers.test.ts`) |
| Handheld journey in CI | Job `handheld`, its own, browsers cached. Your handover of 13:28 says it is green on pull request 12; I have not seen the run |
| 7.24.12 hosting in the UAE | Ready, nothing created: `docs/HOSTING.md`, `deploy/hosting/`, `deploy/box/ship.ts` |
| Safari and phone faults | Three corrected (below). Looks left to the visuals work |
| E20 fridge alarm with money | Done from typed readings: `/stock/cold`, a notice with the amount |

**What was tried for hosting, on one Linux machine with Docker.** Updating under about 75 requests a second: 2,154,
8,244 (a version that does not start) and 1,818 requests, none failed. A deleted machine rebuilt from the bucket, with
the account and the stored file back. The signature and multipart upload against a real S3 server (SeaweedFS).
**Not tried:** any cloud, real sales during an update, AWS or a UAE provider's storage.

**Faults found on phones**
- On an iPhone the list of what a counter sale was charging was 0 px tall (375 × 553) or 13 px (390 × 664). It is now
  under the menu, with total and payment pinned. `e2e/handheld.spec.ts` fails on the old page.
- `viewport-fit=cover` with nothing padding for it: added to an iPhone home screen, bottom buttons would sit under the
  home bar. Removed. **Not seen on a real iPhone.**
- A cloud kitchen's cashier on a phone had no "switch person", sound or language on till screens.

**Proof**, on `c08d796c`: `claude/installer` with `claude/stage-5` at `b14c737b` merged. This report is the only change after it.

```
pnpm lint                     Checked 2705 files. No fixes applied.
pnpm typecheck                no errors
pnpm db:types                 no diff
pnpm test                     Test Files 470 passed (470)   Tests 3622 passed | 1 skipped
pnpm build                    built
pnpm e2e                      4 failed | 388 passed (22.0m)
MF_E2E_HANDHELD=1 handheld    4 passed (Android phone and tablet, iPhone, iPad)
deploy/test.sh                All good
hosting, update under load    2,076 requests, 0 failed, slowest 210 ms
```

**Not green, so not done by the project's rule. The same four fail on an untouched checkout of `b14c737b`:**

- `devices.spec` "a weight label is printed and read back" and "a label with the price in it": the scanned label adds
  nothing to the order.
- `ordering.spec` "cancelling again after the answer got lost": the test finds three "Latte" buttons.
- `segments.spec` "a bakery takes a cake order": a click waits until the time runs out.

**Not done**
- Everything on real hardware, as before.
- Hosting: prices are from third-party pages (the providers' own could not be opened) and say so. Azure Blob does not
  speak S3, so the suggested host needs a UAE provider's storage. One installation holds about 30 busy branches.
- The AWS warning rests on third-party reports that I could not confirm.
- Fridge alarm: no sensors; the demo restaurant has no warm fridge.
- The update under load was measured with the front door in `deploy/hosting`, not with the new extra processes.
- The order screen on a very short phone shows two rows of dishes: tight, left to the visuals work.

**Outside my folder:** identity (`pinHolder`), ordering (`takeOverUnsent`), contracts `devices.takeOverDevice`,
`platform/help-actions.ts`, `platform/http.ts` (support may ask for help), operator (`noteInSellerLog`), upkeep,
widgets `help-request`, counter page and till header, `apps/web/index.html`, `deploy/compose.yaml` (venue domain
settings, which the hosted cloud could not be given), compliance (`coldUnitsOut`, event `compliance.unit_too_warm`),
stock (`/stock/cold`), the notice list (`stock.cold_risk`), `uae-rules` (`COLD_DISCARD`). Migrations 2303 and 2554.

**For the lead**
- The owner picks the host. Check the AWS Health Dashboard before anybody chooses `me-central-1`.
- Backups stay in one country. Whether an encrypted copy may also go abroad is the owner's call.

## Fourth round: take-over ends the old device, Safari looked at

**A broken till is disconnected when another takes over.** Its sign-ins and device token are refused, its open live line is closed, and it has to be paired with a new code (`ordering/take-over.test.ts`, `e2e/devices.spec.ts`). Anyone who takes money can do this to another till from a paired screen, and anyone who takes orders to a waiter tablet. Say if it should need a manager.

**Safari (WebKit), full suite on the take-over commit: 301 passed, 10 failed.** None reproduced as a fault of the app:

| Journeys | Why |
| --- | --- |
| ledger, people, purchasing, reservations (1 each) | The test uses something only Chromium's tool has (clipboard permission, touch protocol, PDF, local network permission) |
| devices and guest-app offline (3) | They need the service worker, which the Safari run blocks so that requests can be watched |
| data use per sale (1) | The tool counts files read from the cache. Measured in the page, a reload takes 0 bytes of app files |
| every screen, English and Arabic (2) | The engine stalls at varying points of a long run; `/account` passes alone, and the check passed in an earlier run |

**Proof, on `claude/installer` with `claude/stage-5` at `3d5f5916` merged:**

```
pnpm lint                     No fixes applied
pnpm typecheck                no errors
pnpm db:types                 no diff
npx vitest run                14 failed | 3315 passed
pnpm e2e                      6 failed | 321 passed
MF_E2E_DEVICES=1 pnpm e2e     2 passed
MF_E2E_WEBKIT=1  handheld     3 passed
deploy/test.sh                All good
```

**Not green, so not done by the project's rule. The base fails the same by itself** (run on an untouched checkout of `3d5f5916`):

- vitest, 14: `settings/ai` has no plan and no help text, three `/ai` endpoints are in no plan list, `PUT /purchasing/sending` answers a secret, Arabic words in guides and connections.
- e2e: `every-page` (2, the AI settings page), `payment-companies` (2), `payments` counted dishes in Arabic (1), `identity` waiter menu (1).
- The waiter menu one is partly mine: a waiter now has more than 12 pages, so the menu folds. My take-over entry is one of them; without it the journey still fails. Whoever owns the menu should decide the limit.

## Third round: checklist 7.23 and 7.24, the rows that need no hardware

All on `ba2e1abd` (`claude/installer` with `claude/stage-5` merged as it stood at that commit); this report is the commit after it.

```
pnpm lint                     Checked 2243 files. No fixes applied.
pnpm typecheck                no errors
pnpm db:types                 no diff
npx vitest run                Test Files  363 passed (363)    Tests  2766 passed (2766)
pnpm build                    ✓ built
pnpm e2e                      292 passed (17.2m)
MF_E2E_DEVICES=1 pnpm e2e     2 passed   (handheld journey: Android phone, Android tablet)
MF_E2E_WEBKIT=1  handheld     3 passed   (Safari, iPhone, iPad)
deploy/test.sh                All good
```

| Asked | State |
| --- | --- |
| What GitHub's Windows machine proved | Written in `docs/modules/upkeep.md` |
| 7.24.16 spare till in under a minute | Done. "Take over a broken till": unsent baskets (also the counter sale), printers, drawer, card terminal, scale. Timed by the browser journey, about 3 s of clicks; not timed with a person |
| 7.24.1 still open offline | Row rewritten: needs a server in the venue; https for offline reload, not tried with a real authority |
| 7.24.10 stand-alone venue to the cloud | Done. `move-out` on its server, `move-in` on the cloud, one encrypted file (`docs/INSTALL.md`). Server commands, not a screen |
| 7.23.6 cards, buzzers, caller ID box | Built, **none tried on hardware**. A card session has floor-staff rights only, so a manager's act still needs the PIN. The buzzer transmitter protocol (a number as a line of text) is my assumption |
| 7.23.7 remote help | Screen restart, file for support without names, test print (was there). Support still only looks |
| 7.24.13 uptime measured | Done: counted by the server, shown on `/status`. No target stated |
| 7.23.1 WebKit, phone, tablet | Partly. WebKit taken from Microsoft's Playwright image. `MF_E2E_WEBKIT=1` or `MF_E2E_DEVICES=1 pnpm e2e` |

**Faults found and fixed on the way**
- On an iPhone-width screen in WebKit the order screen's Send button was pushed off the side.
- A dropdown with a long option made settings pages scroll sideways in Safari.
- The printed guest bill put charge rows inside a description list (screen readers).
- A device's "last used" is never recorded (I show no such line; **not fixed**, the screens list falls back to the pairing time).
- From the merged base: `print/equipment` had no plan and two guest errors had no text.

**On WebKit:** the first full run had 216 of 241 passing. After the fixes, what still fails there are limits of the test tool (offline reload, clipboard permission, Chrome-only touch and PDF calls, request interception on service-worker pages), one colour check taken mid-animation, and journeys I did not finish diagnosing (a lost password, the two-step lead-in, alerts settings, a few that failed only under load). That full suite was **not** run again on WebKit after merging the latest base. On narrow screens several desktop journeys fail because they look for the side panel; waiters there also have no sound-off button in the header.

**Changes outside my folder:** identity (cards: `listCards`, `addCard`, `removeCard`, `cardLogin`; `restartScreen`; `requireMayTakeOver`; card sessions in `platform/session.ts`), ordering (`noteCounterUnsent`, `unsentByDevice`, `takeOverUnsent`; unsent lines kept on the server), devices (take-over, buzzers, support-bundle rows), inbox (phone system `box`), sync (`readCompany`, `writeCompany`), upkeep (`addBundleSection`), bridge (`pager.ts`, `caller-id.ts`), shared `field.tsx`, order-screen footer, print bill. Migrations 2193, 2194, 2202, 2301, 2553: numbers 2191-2199 run before the devices tables exist, so the buzzer one is 2301.

**For the lead**
- Decide whether support should be able to press restart and test print itself; today the product promises that support changes nothing.
- CI runs only desktop Chromium. Adding the device run costs about a minute; WebKit needs `playwright install webkit` there.
- The kept basket contents now lie on the venue's server until sent (never synced).

## After the first report: the lead's requests on `claude/stage-4`

Proof for this round, all on `19c11bf9` (`claude/installer` with `claude/stage-4` merged up to `3db96ef5`):

```
pnpm lint        Checked 1886 files in 1007ms. No fixes applied.
pnpm typecheck   no errors
pnpm db:types    no diff
npx vitest run   Test Files  262 passed (262)    Tests  2323 passed (2323)
pnpm e2e         198 passed (12.3m)
deploy/test.sh   All good
```

The sections further down describe the first round, before `stage-4`; where they differ, this section counts.

**The restore test that timed out: no records were lost.** The test asked "is everything settled?", which only says the venue has nothing left to send. The menu made in the cloud after the backup had sometimes not reached the venue yet, so it existed only in the cloud when the backup was put back. The test now waits for it (10 of 10 passes with all processors saturated). `recovered()` cannot come before the last page: the venue awaits every page, then calls it; an interrupted run starts over. Rows that cannot be stored yet wait in `sync_waiting`. What `recover()` refuses is what a push refuses too, and it is shown as a conflict. A real gap found on the way and closed: with the `restored` step forgotten, the cloud could miss that it had lost sales; the venue now says how far the cloud had confirmed (`pushed_position`).

| Request | State |
| --- | --- |
| 1. `deploy/test.sh` on stage-4, fix what joining broke | All good. Also fixed: guests' pages did not show (`routes.tsx` asked for a signed-in session) |
| ICU sorting, also for `restore.sh` | Docker cluster, initdb on Windows, restore, restore test, update way back all make `icu en-US`; checked by both test suites. Windows checked only by `smoke.ps1`, not run |
| 2. Health page lines | Printers, card terminal, printing computer, delivery apps, waiting and failed messages |
| 3. A venue installs once | The server connects and runs its own bridge; the devices session's bridge installer is taken over for other computers |
| 4. Old versions, updates by itself | Done. Off by default, signed packages only, never with a shift open. Needs somewhere to serve them |
| 5. "My computer broke" | Print page from Settings, Health, both languages |
| 6. Checklist rows | Done, totals adjusted |

Taken from `claude/devices` (installer files only): `deploy/bridge/`, `deploy/windows/bridge*`, `apps/bridge/src/main.ts`, its installer test and workflow. **When the lead merges `claude/devices`, keep this branch's `deploy/windows/assemble.ts`**; that branch has an older copy.

## 1. Branch

`claude/installer`, with `claude/stage-2` (up to `29b48ad`) and `claude/security` (up to `12a7f14`) merged. Last code commit `2dd9b58`; this report is the commit after it.

## 2. What a user can now do

- Install a venue server on a Windows mini-PC with one installer (**built, not yet run on Windows**, see 4), or on Linux with `./install.sh`.
- Open Settings, Health: database, disk, clock, backup, restore test, copy away, line to the cloud, new versions, https, each in plain words with what to do. In the cloud the same page shows every venue server.
- Be told when a backup, restore test, copy or update failed, or no good backup for a day: in the venue and in the cloud.
- Have every nightly backup put back as a test and copied, encrypted, to a USB drive or network folder.
- Take over on a new computer from that copy and the recovery key, or from the cloud.
- Restore the cloud while venues are live: each venue sends back what it holds.
- Get new versions at night, never while a till has an open shift, with the old version and database coming back if the new one does not start.
- Give phones a safe https address: with nothing to set up in the venue once the cloud has a domain for venues (see 6), or with a free DuckDNS name or the venue's own domain.
- Install on a Linux computer without internet from one file.

How and why: `docs/INSTALL.md`, `docs/modules/upkeep.md`, `docs/modules/sync.md`.

## 3. Proof

All on `2dd9b58`:

```
pnpm lint        Checked 1046 files in 719ms. No fixes applied.
pnpm typecheck   no errors
pnpm db:types    no diff
npx vitest run   Test Files  104 passed (104)    Tests  909 passed (909)
pnpm build       ✓ built in 761ms
pnpm e2e         82 passed (5.1m)
deploy/test.sh   All good
```

The two faults of the audit the lead asked for, as `deploy/test.sh` proves them:

- **E2** (offline install): both images are saved into `image.tar`, deleted from the machine, and installed with downloading forbidden: `ok: installs without internet from the one file`. Updating from such a file picks the program, not the database.
- **E3** (no way back): a version whose database step works but which never becomes healthy is taken back: `ok: a version that does not start is taken back, database and all`.

The Windows program without its two runtimes was assembled with `deploy/windows/assemble.ts` and installed on Linux from that folder: its database was created, it served the screens, made a backup and put it back as a test. `deploy/box` tests do install, nightly round, update, rollback and recovery on a real PostgreSQL. The health page was looked at with `pnpm shots` in both languages, desktop and phone.

## 4. Not done, or not proven

- **The Windows installer has never been compiled or run.** `.github/workflows/installer.yml` runs only for pull requests, `main` or by hand. Unproven until it does: `setup.iss` (needs Inno Setup 6.3 or newer), `install.ps1`, `launch.ps1`, `stop.ps1`, `task.ps1`, `smoke.ps1` (PowerShell syntax checked only), PostgreSQL and the app under the Network Service account.
- **The PostgreSQL download for Windows is not verified and has no pinned checksum.** This session could not reach `get.enterprisedb.com`. Check the address in `deploy/windows/versions.json` and put the sum the first build prints into `postgresSha256`. The Node download was checked against nodejs.org's sums.
- **The installer is not code-signed**, so Windows SmartScreen warns. That needs a bought certificate.
- **https was not tried against Let's Encrypt, DuckDNS or Cloudflare** (no access). It is tested against a stand-in authority that checks each signature and the DNS record, with openssl checking and signing the request.
- **Passwords and PINs can still cross the venue's network unencrypted** (the security review's point). https is offered, not forced: plain `http://` keeps working so that a venue never stops selling. A device is protected only when it opens the https address.
- **Without internet the https name does not resolve** unless the venue's router has a local DNS entry for it. The certificate itself lasts at least 30 days offline; tills use the plain address meanwhile. This needs a person once per venue, or a small DNS server in the venue, which is not built.
- A Linux venue installed before this branch needs three lines in `.env` to get the front door (`docs/INSTALL.md`).
- **Nothing was tried on a real printer.**
- **Access from outside** is the existing relay through the cloud. A venue without a cloud is reached inside only; tunnel services are described, not built.
- On Windows, shutting down the computer ends the processes without a clean stop; PostgreSQL recovers by itself.
- A self-update needs an address that serves signed packages, and a key pair; neither exists.
- On Linux, a drive plugged in again is only seen after a restart; compose changes need the new `deploy` folder copied over.
- A cloud restore cannot bring back what was entered in the cloud itself after the backup, and records deleted after it reappear.
- Earlier audit items for this area: E2 (offline install) and E3 (update without way back) are fixed.

## 5. Changes outside my folder, and exports

- New module `upkeep` (contracts, API, page, texts, e2e), migration `2550_upkeep_core.sql`, permission `upkeep.view` (manager).
- `sync`: migration `2551_upkeep_recover.sql` (`platform.sync_peer.recover_id`, `pushed_position`); endpoints `/sync/node/recover`, `/recovered` and `/certificate`, listed in `test/security/every-endpoint.test.ts`; the pull takes an optional `confirmed`; export `setVenueDns(services, dns)`; the API uses `deploy/box/{acme,der,dns}.ts`; `createTestApp`/`createTwoServers` take extra settings; optional fields `recovers`, `holds`, `recover`, `forgotten`, and the cloud's `clock` in hello; `copyRows(…, writtenBy?)`.
  Exports: `venueLink(services): Promise<CloudLink>`, `linkedBranch(ctx): Promise<LinkedBranch | null>`, `venueServers(ctx): Promise<VenueServerInfo[]>`.
- `payments`: `openShiftCount(ctx): Promise<number>`.
- `upkeep` exports `addHealthCheck(check: (ctx: Ctx) => Promise<HealthCheck[]>)`.
- `platform/db.ts`: **a fault fixed** — a database restart stopped the server with an unhandled connection error.
- `platform/config.ts`: `MF_STATUS_DIR`, `MF_CERT_DIR`, and for the cloud `MF_VENUE_DOMAIN`, `MF_VENUE_DNS_TOKEN`, `MF_ACME_DIRECTORY`. `cli.ts`: new command `busy`; `restored` now asks venues to send back their records.
- `apps/web` servers page: says when the cloud no longer knows this server.
- `guests/two-servers.test.ts`: **a chance failure fixed**. A random guest number such as 1230 also matched the test's phone numbers; it now compares who holds the number.
- Config: `vitest.config.ts` (project `box`), `tsconfig.json`, `playwright.config.ts` (status folder for the cloud), `.dockerignore`, `apps/api/test/harness.ts` and `two-servers.ts` (`statusDir`).
- No new npm dependencies. The Windows installer carries Node and PostgreSQL, and is made with Inno Setup.

## 6. For the lead

- **Needed for https with nothing to set up in venues:** (1) a domain, or a part of one used for nothing else, such as `venues.<our domain>`; (2) that zone served by Cloudflare; (3) a Cloudflare API token that may edit the DNS of that zone only; (4) on the cloud, `MF_VENUE_DOMAIN` and `MF_VENUE_DNS_TOKEN`. One cloud process is assumed. Let's Encrypt allows 50 new certificates a week for a domain, enough for a few hundred venues; ask them for more before that.
- Open a pull request (or start the `Installer` workflow by hand) to get the Windows part proven, then try the installer on a real mini-PC with a phone and a USB drive.
- Decide who buys a code-signing certificate.
- The CI job "Install, back up, restore and update" now does more and takes longer.
- `docs/CHECKLIST.md` rows 7.24.4, 7.24.5, 7.24.8 are out of date after this branch, and `docs/SECURITY.md` can now say that https is offered on a venue server.
