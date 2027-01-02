import { localDate } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { listBranches } from '../../identity/index.ts'
import type { BranchFacts } from '../domain/checks.ts'

/**
 * One writer of menu content at a time for a company. Menus are changed rarely and by few people, so this is
 * cheap, and it keeps publishing checks, ordering of lists and version checks free of races.
 */
export const lockMenus = (ctx: Ctx) => ctx.lock('catalog.content')

/** Tells open screens everywhere that the menu changed. */
export const menuChanged = (ctx: Ctx, id?: string) =>
  ctx.live('catalog', { ...(id ? { id } : {}), branchId: null })

export const today = (ctx: Ctx) => localDate(ctx.now)

export const blankToNull = (text: string | null | undefined) => text?.trim() || null

export async function openBranches(ctx: Ctx): Promise<BranchFacts[]> {
  return (await listBranches(ctx)).filter((b) => b.status !== 'closed')
}

export async function assertBranches(ctx: Ctx, ids: readonly string[]): Promise<void> {
  const known = new Set((await listBranches(ctx)).map((b) => b.id))
  if (ids.some((id) => !known.has(id))) throw invalid('unknown_branch', 'One of the branches does not exist')
}

export interface PriceChange {
  itemId: string
  optionId?: string | undefined
  itemName: string
  optionName?: string | undefined
  oldFils: number | null
  newFils: number
}

export async function recordPrices(
  ctx: Ctx,
  source: 'edit' | 'bulk' | 'import',
  changes: readonly PriceChange[],
): Promise<void> {
  if (changes.length === 0) return
  await ctx.tx
    .insertInto('catalog.priceChange')
    .values(
      changes.map((c) => ({
        id: ctx.newId(),
        companyId: ctx.companyId,
        itemId: c.itemId,
        optionId: c.optionId ?? null,
        itemName: c.itemName,
        optionName: c.optionName ?? null,
        oldFils: c.oldFils,
        newFils: c.newFils,
        at: ctx.now.toISOString(),
        byName: ctx.actor.name,
        source,
      })),
    )
    .execute()
  await ctx.emit('catalog.prices_changed', { itemIds: [...new Set(changes.map((c) => c.itemId))] })
}
