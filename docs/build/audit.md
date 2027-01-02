# Is everything there? The checklist against the code (no module, writes only documents)

`docs/research/03-competitors-and-feature-checklist.md` section 7 has 298 items. `docs/PLAN.md` section 2 has 27 requests of the customer, section 3
the authorities, section 4 the venue types.

- Go through every single one and look in the code, tests and screens: is it there, does it work from the screen to the database, is it
  proven by a test? Run what you are unsure of in the browser as the person who would use it.
- Packages still being built have their own branches, listed in `docs/HANDOVER.md`: look there too and say "on branch …".
- Write `docs/CHECKLIST.md`: one line per item with state (`done`, `partly`, `missing`, `being built`), the proof (file and test, or page), and what is missing.
  Nothing is done without naming its proof. Count them per chapter at the top.
- Then the ten most important gaps for a venue that wants to open tomorrow, in order, each with why.
- List contradictions between the texts, the glossary and the screens, and every place where a screen promises something that does not exist.
- Do not fix anything. Small and clear faults you meet go into the report with how to repeat them.
