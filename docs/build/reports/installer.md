# Installing and keeping a venue's own server healthy

## 1. Branch

`claude/installer`, from `claude/stage-2`, which is merged again (up to `01e52dd`). Last code commit `adc9211`; this report is the commit after it.

## 2. What a user can now do

- Install a venue server on a Windows mini-PC with one installer (**built, not yet run on Windows**, see 4), or on Linux with `./install.sh`.
- Open Settings, Health: database, disk, clock, backup, restore test, copy away, line to the cloud, new versions, https, each in plain words with what to do. In the cloud the same page shows every venue server.
- Be told when a backup, restore test, copy or update failed, or no good backup for a day: in the venue and in the cloud.
- Have every nightly backup put back as a test and copied, encrypted, to a USB drive or network folder.
- Take over on a new computer from that copy and the recovery key, or from the cloud.
- Restore the cloud while venues are live: each venue sends back what it holds.
- Get new versions at night, never while a till has an open shift, with the old version and database coming back if the new one does not start.
- Give phones a safe https address with a free DuckDNS name or an own domain.

How and why: `docs/INSTALL.md`, `docs/modules/upkeep.md`, `docs/modules/sync.md`.

## 3. Proof

On the final code (the commits after this run change only `deploy/*.sh` and documents; `deploy/test.sh` was run again after them):

```
pnpm lint        Checked 1029 files in 601ms. No fixes applied.
pnpm typecheck   tsc -p packages/core && … && tsc -p .   (no errors)
pnpm db:types    Wrote apps/api/src/platform/db-types.ts   (git status: no diff)
npx vitest run   Test Files  95 passed (95)      Tests  850 passed (850)
pnpm build       ✓ built in 886ms
pnpm e2e         81 passed (5.0m)
deploy/test.sh   All good   (install, backup tried and copied, drive unplugged, restore, new computer from the
                 copy, update that cannot prepare the database, update that does not start, open shift, update from a file)
```

The Windows program without its two runtimes was assembled with `deploy/windows/assemble.ts` and installed on Linux from that folder: its database was created, it served the screens, made a backup and put it back as a test. `deploy/box` tests do install, nightly round, update, rollback and recovery on a real PostgreSQL. The health page was looked at with `pnpm shots` in both languages, desktop and phone.

## 4. Not done, or not proven

- **The Windows installer has never been compiled or run.** `.github/workflows/installer.yml` runs only for pull requests, `main` or by hand. Unproven until it does: `setup.iss` (needs Inno Setup 6.3 or newer), `install.ps1`, `launch.ps1`, `stop.ps1`, `task.ps1`, `smoke.ps1` (PowerShell syntax checked only), PostgreSQL and the app under the Network Service account.
- **The PostgreSQL download for Windows is not verified and has no pinned checksum.** This session could not reach `get.enterprisedb.com`. Check the address in `deploy/windows/versions.json` and put the sum the first build prints into `postgresSha256`. The Node download was checked against nodejs.org's sums.
- **The installer is not code-signed**, so Windows SmartScreen warns. That needs a bought certificate.
- **https was not tried against Let's Encrypt, DuckDNS or Cloudflare** (no access). It is tested against a stand-in authority that checks each signature and the DNS record, with openssl checking and signing the request.
- **Printers are not on the health page:** there is no printing module on this branch. `addHealthCheck` is there for it.
- **Access from outside** is the existing relay through the cloud. A venue without a cloud is reached inside only; tunnel services are described, not built.
- On Windows, shutting down the computer ends the processes without a clean stop; PostgreSQL recovers by itself.
- Old version folders are not removed on Windows.
- On Linux, a drive plugged in again is only seen after a restart; `update.sh` is run by a person, not at night by itself; compose changes need the new `deploy` folder copied over.
- A cloud restore cannot bring back what was entered in the cloud itself after the backup, and records deleted after it reappear.
- Earlier audit items for this area: E2 (offline install) and E3 (update without way back) are fixed.

## 5. Changes outside my folder, and exports

- New module `upkeep` (contracts, API, page, texts, e2e), migration `2550_upkeep_core.sql`, permission `upkeep.view` (manager).
- `sync`: migration `2551_upkeep_recover.sql` (`platform.sync_peer.recover_id`); endpoints `/sync/node/recover` and `/recovered`; optional fields `recovers`, `holds`, `recover`, `forgotten`, and the cloud's `clock` in hello; `copyRows(…, writtenBy?)`.
  Exports: `venueLink(services): Promise<CloudLink>`, `linkedBranch(ctx): Promise<LinkedBranch | null>`, `venueServers(ctx): Promise<VenueServerInfo[]>`.
- `payments`: `openShiftCount(ctx): Promise<number>`.
- `upkeep` exports `addHealthCheck(check: (ctx: Ctx) => Promise<HealthCheck[]>)`.
- `platform/db.ts`: **a fault fixed** — a database restart stopped the server with an unhandled connection error.
- `platform/config.ts`: `MF_STATUS_DIR`. `cli.ts`: new command `busy`; `restored` now asks venues to send back their records.
- `apps/web` servers page: says when the cloud no longer knows this server.
- `guests/two-servers.test.ts`: **a chance failure fixed**. A random guest number such as 1230 also matched the test's phone numbers; it now compares who holds the number.
- Config: `vitest.config.ts` (project `box`), `tsconfig.json`, `playwright.config.ts` (status folder for the cloud), `.dockerignore`, `apps/api/test/harness.ts` and `two-servers.ts` (`statusDir`).
- No new npm dependencies. The Windows installer carries Node and PostgreSQL, and is made with Inno Setup.

## 6. For the lead

- Open a pull request (or start the `Installer` workflow by hand) to get the Windows part proven, then try the installer on a real mini-PC with a phone and a USB drive.
- Decide who buys a code-signing certificate and, if wanted, a domain for the venues' https names.
- The CI job "Install, back up, restore and update" now does more and takes longer.
- `docs/CHECKLIST.md` rows 7.24.4, 7.24.5, 7.24.8 are out of date after this branch.
