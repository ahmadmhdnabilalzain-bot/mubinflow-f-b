import type { Allergen, GroupInput, OptionGroup, OptionGroupKind } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { keepingLiveMenusLawful } from './checks.ts'
import { blankToNull, lockMenus, menuChanged, type PriceChange, recordPrices } from './shared.ts'

export async function listGroups(ctx: Ctx): Promise<OptionGroup[]> {
  const { tx } = ctx
  const groups = await tx
    .selectFrom('catalog.optionGroup')
    .selectAll()
    .where('status', '=', 'active')
    .orderBy('name')
    .orderBy('createdAt')
    .execute()
  const options = await tx
    .selectFrom('catalog.option')
    .selectAll()
    .where('status', '=', 'active')
    .orderBy('position')
    .execute()
  const used = await tx
    .selectFrom('catalog.itemOptionGroup as l')
    .innerJoin('catalog.item as i', 'i.id', 'l.itemId')
    .select(({ fn }) => ['l.groupId', fn.countAll<number>().as('count')])
    .where('i.status', '=', 'active')
    .groupBy('l.groupId')
    .execute()
  const optionsOf = Map.groupBy(options, (o) => o.groupId)
  return groups.map((g) => ({
    id: g.id,
    kind: g.kind as OptionGroupKind,
    name: g.name,
    nameAr: g.nameAr,
    min: g.minChoices,
    max: g.maxChoices,
    allergensChecked: g.allergensChecked,
    onMenu: g.onMenu,
    spice: g.spice,
    usedBy: Number(used.find((u) => u.groupId === g.id)?.count ?? 0),
    options: (optionsOf.get(g.id) ?? []).map((o) => ({
      id: o.id,
      name: o.name,
      nameAr: o.nameAr,
      priceFils: o.priceFils,
      isDefault: o.isDefault,
      maxQty: o.maxQty,
      addsAllergens: o.addsAllergens as Allergen[],
      removesAllergens: o.removesAllergens as Allergen[],
      removesTag: o.removesTag,
      calories: o.calories,
      followGroupId: o.followGroupId,
    })),
  }))
}

/** How many may be picked follows from the kind, except for choices. */
function limits(input: z.output<typeof GroupInput>): { minChoices: number; maxChoices: number } {
  const count = input.options.length
  if (input.kind === 'size') return { minChoices: 1, maxChoices: 1 }
  if (input.kind === 'remove') return { minChoices: 0, maxChoices: count }
  if (input.kind === 'extra') return { minChoices: 0, maxChoices: input.max }
  const most = input.options.reduce((sum, o) => sum + o.maxQty, 0)
  return { minChoices: Math.min(input.min, count), maxChoices: Math.min(input.max, most) }
}

/** A question may ask one more, and no further: the inner group has no follow-ups and an asking one is not inner. */
async function checkFollowUps(ctx: Ctx, id: string, input: z.output<typeof GroupInput>) {
  const follow = [...new Set(input.options.flatMap((o) => o.followGroupId ?? []))]
  if (follow.length === 0) return
  const tooDeep = () => conflict('nested_too_deep', 'Options can be inside options only one level deep')
  if (follow.includes(id)) throw tooDeep()
  const found = await ctx.tx
    .selectFrom('catalog.optionGroup')
    .select('id')
    .where('id', 'in', follow)
    .where('status', '=', 'active')
    .execute()
  if (found.length !== follow.length) throw notFound('Option group')
  const deeper = await ctx.tx
    .selectFrom('catalog.option')
    .select('id')
    .where('status', '=', 'active')
    .where((eb) =>
      eb.or([
        eb.and([eb('groupId', 'in', follow), eb('followGroupId', 'is not', null)]),
        eb('followGroupId', '=', id),
      ]),
    )
    .executeTakeFirst()
  if (deeper) throw tooDeep()
}

export async function saveGroup(ctx: Ctx, id: string, input: z.output<typeof GroupInput>) {
  await lockMenus(ctx)
  const { tx, companyId } = ctx
  const before = await tx.selectFrom('catalog.option').selectAll().where('groupId', '=', id).execute()
  const old = new Map(before.map((o) => [o.id, o]))
  const changed = input.options.filter((o) => (old.get(o.id)?.priceFils ?? 0) !== o.priceFils)
  if (changed.length > 0) ctx.require('catalog.manage_prices')

  await checkFollowUps(ctx, id, input)

  // Dishes that ask this group, either directly or inside one of their options.
  const using = await tx
    .selectFrom('catalog.itemOptionGroup as l')
    .select('l.itemId')
    .distinct()
    .where((eb) =>
      eb.or([
        eb('l.groupId', '=', id),
        eb(
          'l.groupId',
          'in',
          eb.selectFrom('catalog.option').select('groupId').where('followGroupId', '=', id),
        ),
      ]),
    )
    .execute()
  const said = new Map(
    (
      await tx
        .selectFrom('catalog.option')
        .select(['id', 'addsAllergens'])
        .where('groupId', '=', id)
        .execute()
    ).map((o) => [o.id, o.addsAllergens]),
  )
  await keepingLiveMenusLawful(
    ctx,
    async () => {
      const values = {
        kind: input.kind,
        name: input.name,
        nameAr: blankToNull(input.nameAr),
        // Left out means nobody has looked.
        allergensChecked: input.allergensChecked ?? false,
        ...(input.onMenu === undefined ? {} : { onMenu: input.onMenu }),
        spice: input.kind === 'choice' && (input.spice ?? false),
        status: 'active' as const,
        ...limits(input),
      }
      await tx
        .insertInto('catalog.optionGroup')
        .values({ id, companyId, ...values })
        .onConflict((c) => c.column('id').doUpdateSet(values))
        .execute()
      // Options are never deleted: old orders and recipes point at them.
      await tx.updateTable('catalog.option').set({ status: 'archived' }).where('groupId', '=', id).execute()
      let defaults = values.maxChoices
      for (const [position, option] of input.options.entries()) {
        const isDefault = option.isDefault && defaults > 0
        if (isDefault) defaults -= 1
        const row = {
          name: option.name,
          nameAr: blankToNull(option.nameAr),
          priceFils: option.priceFils,
          isDefault,
          maxQty: input.kind === 'size' || input.kind === 'remove' ? 1 : option.maxQty,
          addsAllergens: option.addsAllergens,
          removesAllergens: option.removesAllergens,
          removesTag: option.removesTag,
          calories: option.calories,
          followGroupId: option.followGroupId ?? null,
          position,
          status: 'active' as const,
        }
        const saved = await tx
          .insertInto('catalog.option')
          .values({ id: option.id, companyId, groupId: id, ...row })
          .onConflict((c) => c.column('id').doUpdateSet(row).where('catalog.option.groupId', '=', id))
          .returning('id')
          .executeTakeFirst()
        if (!saved) throw notFound('Option')
      }
    },
    () => using.map((u) => u.itemId),
  )

  const prices: PriceChange[] = changed
    .filter((o) => old.has(o.id))
    .map((o) => ({
      itemId: id,
      optionId: o.id,
      itemName: input.name,
      optionName: o.name,
      oldFils: old.get(o.id)?.priceFils ?? null,
      newFils: o.priceFils,
    }))
  await recordPrices(ctx, 'edit', prices)
  const more = input.options.some((o) => o.addsAllergens.some((a) => !said.get(o.id)?.includes(a)))
  if (more && using.length > 0) {
    await ctx.emit('catalog.allergens_changed', { itemIds: [...new Set(using.map((u) => u.itemId))] })
  }
  await ctx.audit('catalog.options_saved', {
    entity: 'optionGroup',
    entityId: id,
    details: { name: input.name },
  })
  await menuChanged(ctx, id)
  return { ok: true as const }
}

export async function archiveGroup(ctx: Ctx, id: string) {
  await lockMenus(ctx)
  const used = await ctx.tx
    .selectFrom('catalog.itemOptionGroup as l')
    .innerJoin('catalog.item as i', 'i.id', 'l.itemId')
    .select('i.name')
    .where('l.groupId', '=', id)
    .where('i.status', '=', 'active')
    .executeTakeFirst()
  if (used) throw conflict('group_in_use', `${used.name} still asks this`, { about: used.name })
  const asking = await ctx.tx
    .selectFrom('catalog.option as o')
    .innerJoin('catalog.optionGroup as g', 'g.id', 'o.groupId')
    .select('g.name')
    .where('o.followGroupId', '=', id)
    .where('o.status', '=', 'active')
    .where('g.status', '=', 'active')
    .executeTakeFirst()
  if (asking) throw conflict('group_in_use', `${asking.name} still asks this`, { about: asking.name })
  const row = await ctx.tx
    .updateTable('catalog.optionGroup')
    .set({ status: 'archived' })
    .where('id', '=', id)
    .returning('name')
    .executeTakeFirst()
  if (!row) throw notFound('Option group')
  await ctx.audit('catalog.options_removed', {
    entity: 'optionGroup',
    entityId: id,
    details: { name: row.name },
  })
  await menuChanged(ctx, id)
  return { ok: true as const }
}
