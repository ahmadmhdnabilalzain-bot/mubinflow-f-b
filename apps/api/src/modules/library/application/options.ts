import type { LibraryAddition, LibraryGroupPlan, OptionGroup } from '@mubinflow/contracts'
import type { LibraryDish, LibraryGroup } from '@mubinflow/dish-library'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { listGroups, saveGroup } from '../../catalog/index.ts'
import { groupsFor, optionFacts } from '../domain/plan.ts'

/** The venue's groups that came from the library and are still in use. */
async function heldGroups(ctx: Ctx): Promise<Map<string, OptionGroup>> {
  const rows = await ctx.tx.selectFrom('library.optionGroup').select(['groupKey', 'groupId']).execute()
  const active = new Map((await listGroups(ctx)).map((g) => [g.id, g]))
  return new Map(
    rows.flatMap((r) => {
      const group = active.get(r.groupId)
      return group ? [[r.groupKey, group] as const] : []
    }),
  )
}

export async function planGroups(ctx: Ctx, dishes: readonly LibraryDish[]) {
  const held = await heldGroups(ctx)
  const wanted = groupsFor(dishes)
  const plans: LibraryGroupPlan[] = wanted.map(({ group, dishKeys }) => {
    const own = held.get(group.key)
    return {
      key: group.key,
      kind: group.kind,
      name: group.name,
      nameAr: group.nameAr,
      dishKeys,
      existing: Boolean(own),
      options: own
        ? own.options.map((o) => ({
            key: o.id,
            name: o.name,
            nameAr: o.nameAr ?? '',
            priceFils: o.priceFils,
          }))
        : group.options.map(({ key, name, nameAr, priceFils }) => ({ key, name, nameAr, priceFils })),
    }
  })
  return { plans, fresh: wanted.filter((w) => !held.has(w.group.key)).map((w) => w.group) }
}

export interface MadeGroup {
  group: LibraryGroup
  /** The venue's option id for each library option. */
  optionIds: Map<string, string>
}

/**
 * The venue's group for each library group the dishes need: the one it already has, else a new one with the prices the
 * person left. Someone who may not change prices gets only the groups that cost nothing extra.
 */
export async function ensureGroups(
  ctx: Ctx,
  dishes: readonly LibraryDish[],
  answers: z.output<typeof LibraryAddition>['groups'],
) {
  const held = await heldGroups(ctx)
  const answered = new Map(answers.map((a) => [a.key, a]))
  const ids = new Map<string, string>()
  const made: MadeGroup[] = []
  for (const { group } of groupsFor(dishes)) {
    const answer = answered.get(group.key)
    if (answer?.include === false) continue
    const own = held.get(group.key)
    if (own) {
      ids.set(group.key, own.id)
      continue
    }
    const options = group.options.map((o) => ({ ...o, priceFils: answer?.prices[o.key] ?? o.priceFils }))
    if (!ctx.can('catalog.manage_prices') && options.some((o) => o.priceFils > 0)) continue
    const id = ctx.newId()
    const optionIds = new Map(options.map((o) => [o.key, ctx.newId()]))
    await saveGroup(ctx, id, {
      kind: group.kind,
      name: group.name,
      nameAr: group.nameAr,
      min: group.kind === 'extra' || group.kind === 'remove' ? 0 : 1,
      max: group.max,
      options: options.map((o) => ({
        id: optionIds.get(o.key) as string,
        name: o.name,
        nameAr: o.nameAr,
        priceFils: o.priceFils,
        isDefault: o.isDefault,
        maxQty: 1,
        removesAllergens: [...o.removesAllergens],
        removesTag: o.removesTag,
        ...optionFacts(group.kind, o),
      })),
    })
    await ctx.tx
      .insertInto('library.optionGroup')
      .values({
        id: sql<string>`platform.stable_id('library.group', ${ctx.companyId}::text, ${group.key}::text)`,
        companyId: ctx.companyId,
        groupKey: group.key,
        groupId: id,
      })
      // lockMenus is held, and a group somebody archived is replaced by the new one.
      .onConflict((c) => c.columns(['companyId', 'groupKey']).doUpdateSet({ groupId: id }))
      .execute()
    ids.set(group.key, id)
    made.push({ group, optionIds })
  }
  return { ids, made }
}
