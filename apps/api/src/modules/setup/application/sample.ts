import type { SetupStatus } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { getItem, listMenus, publishMenu, updateItem } from '../../catalog/index.ts'
import { getBranch } from '../../identity/index.ts'
import { starterRecipes } from '../../library/index.ts'
import { sampleDishes } from '../domain/samples.ts'
import { runImport } from './imports.ts'

const PREFIX = 'sample:'

export async function sampleFor(ctx: Ctx) {
  return sampleDishes(await getBranch(ctx, ctx.branch))
}

/** The sample menu that is here now, if one was taken and not thrown away. */
export async function currentSample(ctx: Ctx): Promise<SetupStatus['sample']> {
  const run = await ctx.tx
    .selectFrom('setup.importRun')
    .select(['id', 'source'])
    .where('branchId', '=', ctx.branch)
    .where('kind', '=', 'menu')
    .where('source', 'like', `${PREFIX}%`)
    .where('undoneAt', 'is', null)
    .orderBy('at', 'desc')
    .limit(1)
    .executeTakeFirst()
  if (!run) return null
  const changes = await ctx.tx
    .selectFrom('setup.importChange')
    .select(['what', 'recordId'])
    .where('runId', '=', run.id)
    .execute()
  const menuId = changes.find((c) => c.what === 'menu')?.recordId
  const menu = (await listMenus(ctx)).find((m) => m.id === menuId)
  if (!menu) return null
  return {
    runId: run.id,
    menuId: menu.id,
    published: menu.status === 'live',
    type: run.source.slice(PREFIX.length),
    items: changes.filter((c) => c.what === 'item').length,
  }
}

/** Puts the sample dishes on a draft menu. Taking it twice gives the one menu. */
export async function takeSample(ctx: Ctx): Promise<void> {
  await ctx.lock('setup.sample')
  if (await currentSample(ctx)) return
  const { type, dishes } = await sampleFor(ctx)
  const outcome = await runImport(ctx, {
    kind: 'menu',
    apply: true,
    fileName: `${PREFIX}${type}`,
    consentConfirmed: false,
    rows: dishes.map((d) => ({
      section: d.section,
      sectionAr: d.sectionAr,
      name: d.name,
      nameAr: d.nameAr,
      price: String(d.priceFils / 100),
      type: d.type,
      allergens: d.allergens.join(', '),
      ...(d.sizes ? { sizes: d.sizes } : {}),
      ...(d.choice ? { choice: d.choice } : {}),
      ...(d.description ? { description: d.description, descriptionAr: d.descriptionAr } : {}),
    })),
  })
  // A company that already sells dishes of these names would have them changed: say so and leave them alone.
  if (outcome.rows.some((r) => r.action !== 'create')) {
    throw conflict('sample_clashes', 'Some of these dishes are on your menu already')
  }
  await costTheSample(ctx, dishes)
}

/**
 * The owner has read what the sample dishes are marked as holding and says it is right for this kitchen. That is
 * noted on every dish, and the menu goes live.
 */
export async function publishSample(ctx: Ctx): Promise<void> {
  ctx.require('catalog.manage_menu')
  const sample = await currentSample(ctx)
  if (!sample) throw conflict('no_sample', 'There is no sample menu')
  const items = await ctx.tx
    .selectFrom('setup.importChange')
    .select('recordId')
    .where('runId', '=', sample.runId)
    .where('what', '=', 'item')
    .orderBy('position')
    .execute()
  for (const { recordId } of items) {
    const { id: _, status, version: __, placements: ___, ...item } = await getItem(ctx, recordId)
    if (status === 'active' && !item.allergensConfirmed) {
      await updateItem(ctx, recordId, { ...item, allergensConfirmed: true })
    }
  }
  await publishMenu(ctx, sample.menuId)
  await ctx.audit('setup.sample_published', { entity: 'menu', entityId: sample.menuId })
}

/** Gives the sample dishes their starter recipes, so that each shows what it costs from the first day. */
async function costTheSample(
  ctx: Ctx,
  dishes: Awaited<ReturnType<typeof sampleFor>>['dishes'],
): Promise<void> {
  // Whoever may not keep the store room takes the menu without them.
  if (!ctx.can('stock.manage') || !ctx.can('stock.recipes')) return
  const sample = await currentSample(ctx)
  if (!sample) return
  const items = await ctx.tx
    .selectFrom('setup.importChange')
    .select('recordId')
    .where('runId', '=', sample.runId)
    .where('what', '=', 'item')
    .orderBy('position')
    .execute()
  const keys = new Map(dishes.map((d) => [d.name, d.libraryKey]))
  const wanted: { itemId: string; key: string }[] = []
  for (const { recordId } of items) {
    const key = keys.get((await getItem(ctx, recordId)).name)
    if (key) wanted.push({ itemId: recordId, key })
  }
  await starterRecipes(ctx, wanted)
}
