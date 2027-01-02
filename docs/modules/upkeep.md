# Upkeep

Keeps a server healthy and tells the owner when it is not. The tools that install, back up and update are in `deploy/`; this module is what the app shows and alerts.

## What it does

| Part | Place |
| --- | --- |
| Rules for each check (pure) | `domain/checks.ts` |
| Reads the status files the tools write, raises alerts, watches venues from the cloud | `application/watch.ts` |
| The page's answer | `application/health.ts`, page Settings, Health |
| Lines from other modules, such as printers | `addHealthCheck` in `index.ts` |

## Decisions

- **The tools write files, the app reads them** (`MF_STATUS_DIR`, one JSON line per event, `StatusLine` in contracts). A backup that fails while the database is down is still reported, and the shell script and the Windows tools need no database access to report.
- `upkeep.run` travels up from a venue with its `branch_id`, so the cloud sees each venue's backups.
- A failure is alerted once a day for as long as it lasts.
- A cloud without `MF_STATUS_DIR` says nothing about its own machine: companies on a shared cloud cannot act on it.

## For other modules

- Devices, delivery apps and the inbox add their lines with `addHealthCheck` (`application/health.ts` in each). Another module does the same, with `addHealthCheck(async (ctx) => [...])`, with texts `check.<key>`, `health.<key>.<code>` and `advice.<key>.<code>` in `locales/upkeep`.
- `openShiftCount(ctx)` (payments) is asked by `node apps/api/src/cli.ts busy` before a new version is put in.

## Remote help

- **Support only looks, with one question it may send.** With the grant under Settings, Subscription, support sees the health page and the file for support. It may also ask to restart a screen or print a test page on a printer (`POST /upkeep/help`, the only write a support session is allowed). Nothing happens until somebody signed in at that branch presses Allow on their own screen, within five minutes (`upkeep.help_request`); for a branch with its own server the question travels there and is carried out there. The venue's activity log and the seller's record both say who asked and who answered. Neither action touches money or records, and no other can be added without a change to the contract (`HelpKind`).
- **File for support** (`GET /upkeep/support-bundle`): health checks, the last runs of the backup and update tools, the last failed requests (route and kind of error, never the message), events not yet done, and hardware states. Names of people are not collected; lines written by tools have addresses, numbers, user folders and quoted text taken out. Another module adds rows with `addBundleSection`, codes and counts only.
- **Restart screen** reaches a screen that still has its line to the server. A computer that hangs altogether has to be switched off and on.
- **Uptime** on `/status` is counted by the server: a row for each minute it ran (`upkeep.beat`). It cannot see a cut line in front of it, does not leave out planned work, and no target is promised.

## Proven on Windows, and not

| Workflow | Where it ran | What that proves |
| --- | --- | --- |
| `Bridge installer` | GitHub's Windows machine (`windows-2022`), pull request #7, January 2027: passed | The bridge's installer compiles, installs, and its smoke test (`deploy/windows/bridge-smoke.ps1`) passes |
| `Installer` (the server) | Waiting in GitHub's queue when this was written | Nothing yet |

Not proven by either: a real venue PC (an ordinary Windows 10 or 11 with its antivirus, its accounts and its printers), real hardware of any kind, and the installers are not signed, so Windows warns before running them.

## Open

- The lines of other modules are shown for the server that answers; the cloud's list of venues shows backups, updates, line and clock only.
- A backup that ran but whose status file is missing counts as not made.

## Restore drill

`deploy/nightly.sh` and `deploy/box/backup.ts` write `<backup>.totals` (`deploy/box/totals.sql`, from the dump's own snapshot) and once a month put the newest backup back beside the running database and compare. The result is a status line of kind `drill`; the health check and the alert follow it. The operator's console asks through `platform/drills.ts`, because upkeep and operator must not import each other both ways.

## The status page

`/status` is for customers and needs no sign-in: the checks (with "Backups made and tried" where this server looks after its own), a bar for each of the last 30 days, what is announced, and the incidents of the last 30 days that are over. It is served by the system it reports on: when the server is down, so is the page. A monitor outside is still needed (`docs/HOSTING.md`).

