# Installing and keeping a venue's own server healthy (folder `deploy`, migrations 2550-2599)

Checklist 7.24, request 22 in `docs/PLAN.md`. Exists: `deploy/` (Docker, compose, install, backup, restore, update), `docs/INSTALL.md`,
`docs/modules/sync.md`.

- Windows mini-PC: one installer a shop owner can start with a double click. Choose the simplest safe way (a service with Node and
  PostgreSQL, or Docker through WSL), explain the choice, and build it in CI on a Windows runner as an artifact. Publish nothing.
- https inside the venue, because phones refuse the camera and installing without it. Find the way that needs no warning on guests' and
  staff phones, compare the choices in writing, and build the one that works without buying anything, with a better one as an option.
- Backups: the owner is told when one failed or is older than a day, in the app and in the cloud. A copy away from the machine. A
  restore is tried automatically and its result shown.
- Restoring the cloud while venues are live must lose nothing that a venue still has. Write the steps and prove them with a test.
- Updates outside service hours with a way back, never while a till has an open shift. A new version and an old venue understand each other.
- Another machine takes over after a failure: swap a dead server for a new one in few steps, a test for it.
- A health page in the venue: disk, clock, database, backup, line to the cloud, printers, in plain words with what to do.
- Access from outside without opening router ports: explain the choices, build the safe default.
