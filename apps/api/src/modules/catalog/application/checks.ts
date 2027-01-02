import type { Branch, CheckProblem } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { recipeMarks } from '../../../platform/recipe-marks.ts'
import { porkStatusOf, storedAnswers } from '../../compliance/index.ts'
import { checkMenu, type ItemFacts, type MenuFacts } from '../domain/checks.ts'
import { branchesHoldingHealthyRule } from './menu-style.ts'
import { marked } from './recipe-marks.ts'
import { openBranches, today } from './shared.ts'

/** Loads what the publishing rules look at, for some menus. itemIds limits it to those items. */
async function menuFacts(
  ctx: Ctx,
  menuIds: readonly string[],
  itemIds?: readonly string[],
): Promise<MenuFacts[]> {
  const { tx } = ctx
  if (menuIds.length === 0) return []
  const menus = await tx.selectFrom('catalog.menu').selectAll().where('id', 'in', menuIds).execute()
  const sections = await tx
    .selectFrom('catalog.section')
    .selectAll()
    .where('menuId', 'in', menuIds)
    .orderBy('position')
    .execute()
  let placedQuery = tx
    .selectFrom('catalog.sectionItem as s')
    .innerJoin('catalog.item as i', 'i.id', 's.itemId')
    .innerJoin('catalog.section as sec', 'sec.id', 's.sectionId')
    .select(['s.sectionId', 's.itemId'])
    .where('sec.menuId', 'in', menuIds)
    .where('i.status', '=', 'active')
    .orderBy('s.position')
  if (itemIds) placedQuery = placedQuery.where('s.itemId', 'in', itemIds.length > 0 ? itemIds : [null])
  const placed = await placedQuery.execute()
  const ids = [...new Set(placed.map((p) => p.itemId))]
  const items = await itemFacts(ctx, ids)
  const branches = await Promise.all(
    (await openBranches(ctx)).map(async (b) => ({
      ...b,
      porkStatus: await porkStatusOf(ctx, b as Branch),
      tourismLicensed: (await storedAnswers(ctx, b.id))?.answers.tourism_licence,
    })),
  )
  // Each branch writes its menus its own way. One that asks to be held to the rule is enough for a menu it sells.
  const held = new Set(await branchesHoldingHealthyRule(ctx))
  return menus.map((menu) => ({
    holdHealthyRule: branches.some(
      (b) => held.has(b.id) && (!menu.branchIds || menu.branchIds.includes(b.id)),
    ),
    id: menu.id,
    name: menu.name,
    nameAr: menu.nameAr,
    branches: branches.filter((b) => !menu.branchIds || menu.branchIds.includes(b.id)),
    sections: sections
      .filter((s) => s.menuId === menu.id)
      .map((s) => ({
        id: s.id,
        name: s.name,
        nameAr: s.nameAr,
        items: placed.filter((p) => p.sectionId === s.id).flatMap((p) => items.get(p.itemId) ?? []),
      })),
  }))
}

async function itemFacts(ctx: Ctx, ids: readonly string[]): Promise<Map<string, ItemFacts>> {
  const { tx } = ctx
  if (ids.length === 0) return new Map()
  const marks = await recipeMarks(ctx)
  const items = (await tx.selectFrom('catalog.item').selectAll().where('id', 'in', ids).execute()).map((i) =>
    marked(i, marks),
  )
  const options = await tx
    .selectFrom('catalog.itemOptionGroup as l')
    .innerJoin('catalog.optionGroup as g', 'g.id', 'l.groupId')
    .innerJoin('catalog.option as o', 'o.groupId', 'g.id')
    .select(['l.itemId', 'g.id', 'g.name', 'g.nameAr', 'o.name as optionName', 'o.nameAr as optionNameAr'])
    .where('l.itemId', 'in', ids)
    .where('g.status', '=', 'active')
    .where('o.status', '=', 'active')
    .execute()
  const choices = await tx
    .selectFrom('catalog.comboStep as s')
    .leftJoin('catalog.comboChoice as c', 'c.stepId', 's.id')
    .leftJoin('catalog.item as i', (j) => j.onRef('i.id', '=', 'c.itemId').on('i.status', '=', 'active'))
    .select(({ fn }) => [
      's.id',
      's.itemId',
      's.minChoices',
      fn.count<number>('i.id').as('choices'),
      sql<number>`count(i.id) filter (where i.contains_alcohol or i.type = 'alcohol')`.as('alcoholChoices'),
    ])
    .where('s.itemId', 'in', ids)
    .groupBy(['s.id', 's.itemId', 's.minChoices'])
    .execute()
  const groupsOf = Map.groupBy(options, (o) => o.itemId)
  return new Map(
    items.map((item) => [
      item.id,
      {
        ...item,
        groups: [...Map.groupBy(groupsOf.get(item.id) ?? [], (o) => o.id).values()].map((rows) => ({
          id: rows[0]?.id ?? '',
          name: rows[0]?.name ?? '',
          nameAr: rows[0]?.nameAr ?? null,
          options: rows.map((r) => ({ name: r.optionName, nameAr: r.optionNameAr })),
        })),
        comboSteps: choices
          .filter((c) => c.itemId === item.id)
          .map((c) => ({
            min: c.minChoices,
            choices: Number(c.choices),
            alcoholChoices: Number(c.alcoholChoices),
          })),
      },
    ]),
  )
}

export async function problemsOf(
  ctx: Ctx,
  menuIds: readonly string[],
  itemIds?: readonly string[],
): Promise<CheckProblem[]> {
  const day = today(ctx)
  return (await menuFacts(ctx, menuIds, itemIds)).flatMap((menu) => checkMenu(menu, day))
}

const key = (p: CheckProblem) => `${p.code}:${p.id}`

/**
 * Runs a change and refuses it when it would put something in front of guests that the rules forbid: a dish
 * with no Arabic name added to a live menu, allergens unticked, alcohol reaching a Sharjah branch. Problems
 * that were already there do not stop unrelated work. Pass itemIds to look only at those items.
 */
export async function keepingLiveMenusLawful<T>(
  ctx: Ctx,
  change: () => Promise<T>,
  itemIds?: () => readonly string[],
): Promise<T> {
  const errors = async () => {
    const live = await ctx.tx.selectFrom('catalog.menu').select('id').where('status', '=', 'live').execute()
    const only = itemIds?.()
    const found = await problemsOf(
      ctx,
      live.map((m) => m.id),
      only,
    )
    // With a few items loaded, menus and sections look emptier than they are, so only item problems count.
    return found.filter((p) => p.severity === 'error' && (!only || p.kind === 'item' || p.kind === 'group'))
  }
  const before = new Set((await errors()).map(key))
  const result = await change()
  const added = (await errors()).filter((p) => !before.has(key(p)))
  if (added.length > 0) {
    const first = added[0] as CheckProblem
    throw invalid(`publish_${first.code}`, `${first.name}: ${first.code.replaceAll('_', ' ')}`, {
      about: first.name,
      problems: added,
    })
  }
  return result
}
