import type { Ctx } from '../../../platform/context.ts'
import { listBranches } from '../../identity/index.ts'
import { listItems, visibleBranches } from './items.ts'

/**
 * The licences and permits of the business itself, per branch, with their files. Never a person's paper: staff
 * certificates and health cards are theirs.
 */
export async function branchPapers(ctx: Ctx) {
  const ids = await visibleBranches(ctx)
  const names = new Map((await listBranches(ctx)).map((b) => [b.id, b.name]))
  const items = await listItems(ctx, ids)
  return items
    .filter((i) => i.holder === 'branch' && !i.dismissedReason && i.kind === 'paper')
    .map((i) => ({
      branch: names.get(i.branchId) ?? '',
      title: i.title,
      number: i.number,
      expiresOn: i.expiresOn,
      state: i.state as string,
      fileIds: i.fileIds,
    }))
    .sort((a, b) => a.branch.localeCompare(b.branch) || a.title.en.localeCompare(b.title.en))
}
