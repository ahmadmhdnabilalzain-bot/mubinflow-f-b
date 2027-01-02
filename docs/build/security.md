# Security review (whole system; platform migrations 0020-0029)

Checklist 7.24. Work as an attacker with a test database, only against this code on your own machine.

- First write `docs/SECURITY.md`: what is worth protecting, who could attack (guest with a table code, waiter, former employee, other
  company, thief of a tablet, owner of a hacked venue server, outside webhook), and what stops each one.
- Then try each one. Cover: company and branch isolation for every endpoint and table (generate the test from the list of endpoints, so that new ones
  are covered by themselves), permissions, approval by PIN, sessions and devices, sign-up and password reset, guessing and flooding,
  uploads and files, addresses written by users, webhooks, sync protocol, exports with formulas, printed pages with names, logs without
  personal data, secrets at rest, headers and content policy, dependencies, containers.
- Each finding: a failing test first, then the fix, then its line in the document with how bad it was. Known limits are written down honestly.
- Open points known already: whoever controls a venue server can change shared records; an open line of a removed server is not closed at once.
