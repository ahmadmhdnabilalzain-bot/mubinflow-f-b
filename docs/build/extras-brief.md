# For a session that builds extras

You build a part of the hundred extras in `docs/EXTRAS.md`. The numbers that are yours, your branch and your range of migration numbers are in your first message. Read `CLAUDE.md`, `docs/ARCHITECTURE.md`, `GLOSSARY.md` and the page of each module you touch in `docs/modules/` first.

1. **Look before you build.** Search the code for what is there: several extras are half built under another name. Extend it, never make a second way to the same figure or action. If an extra is there already, prove it, say so and go on.
2. **One extra after the other**, each finished: rule in `packages/core` or `domain`, database test written first, screen in English and Arabic on phone and desk, a browser journey, a page in the help of the module, its line in `docs/EXTRAS.md` set to `done (branch)`. Small commits, pushed after each.
3. **Function first.** The look comes in its own phase at the end. Use the parts in `@/shared/ui` and make no new style. No picture is ever drawn by code.
4. **Limits that stand:** a venue works without internet; figures are counted once; who may see names of staff or guests has the right for it; messages to guests only with their yes; prices never rise in secret; no alcohol in delivery; law figures carry a source. Something that costs money or needs an outside account gets a stand-in and a line on what is missing, and is refused in production until then.
5. **Budgets:** the guest's page stays under 88,000 bytes (load your part when it is opened), and statement budgets in `apps/api/test/statement-budget.test.ts` stay. New pages go into `packages/contracts/src/operator/features.ts`, in one list, once. Handlers of arriving rows use `onArrival`.
6. **Work with the others.** About thirty sessions build at the same time. Merge `origin/claude/stage-5` often and always before you report. Do not reformat or move what is not yours. Push only your own branch, never force. Need something in another's part: tell the lead.
7. **Report to the lead** after each finished extra, in a few lines: hash, what an owner can do now, what ran (numbers of passed and failed, copied from the output), what is not proven. "Done" without numbers does not count. A failed check is reported as failed.
8. Use sub-agents of the same model if it helps, at most three at a time; you answer for their work.
