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

## Open

- The lines of other modules are shown for the server that answers; the cloud's list of venues shows backups, updates, line and clock only.
- A backup that ran but whose status file is missing counts as not made.
