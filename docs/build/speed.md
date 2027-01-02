# Speed and load (no module; platform migrations 0010-0019)

Checklist 7.24. Starts from the integration branch. Measure first, change second, measure again, and write the numbers down in
`docs/PERFORMANCE.md` with the machine they were taken on.

- A script `scripts/load.ts` that plays a busy evening against the production build: 30 branches with 15 screens each, orders, kitchen,
  payments, live updates, guests on phones. Report the slowest 5 percent per endpoint, database time, memory, and that nothing was lost or double.
- A company with two years of a busy venue: find slow queries with `explain`, missing indexes, lists without a limit, loading
  one by one. Every list page under 300 ms on the server.
- A venue server is a small PC with 4 processors and 8 GB: prove an evening there, and syncing after a day offline.
- The web app: the first script is about 790 kB. Load texts only for the language in use and pages only when opened. Goal: a guest's page on a
  slow phone shows the menu in under 3 seconds, measured with Playwright and a slowed line.
- Nothing may change what the system does. The existing tests are the proof.
