# Dealroom: the sale folder

`/money/sale-folder` (E87, right `dealroom.manage`, owner only unless given). The reader opens `/sale-folder/:token` without an account.

## What it does

- A folder takes contracts and papers while it is a draft. **Seal** freezes into it: each finished month of the last 36 (sales, food, staff, other, profit, closed or not), the balance at the end of each of three years, the branches, the branch licences with their state, and their files. A SHA-256 fingerprint is kept of the figures and of every file.
- Each reader gets an own link that ends (1 to 180 days) or is closed by hand. Only a hash of the secret is kept, so a link is shown once. Every opening of the folder and of each document is a row only added (`dealroom.opening`).

## Decisions

- Totals only: no guest, supplier, salary or staff paper. Figures come from `sealedBooks` of the ledger, licences from `branchPapers` of compliance (holder `branch` only).
- A sealed folder never changes. New figures need a new folder.
- The record names who the link was made for. It cannot know who really held it.
- Cloud only: no row reaches a venue's server.

## Open

- Nothing is stamped by a third party: the fingerprint shows that a file was not changed since sealing only to somebody who trusts this system.
- Not included: VAT returns, payroll totals per person, menus and recipes.
