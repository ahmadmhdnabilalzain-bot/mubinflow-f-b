import type { BookEntry, BookPage } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { itemIndex } from '../../catalog/index.ts'
import { loadBook } from './book.ts'
import { recipeAsOrdered } from './cards.ts'

const approvals = async (ctx: Ctx) =>
  new Map(
    (await ctx.tx.selectFrom('stock.recipeApproval').selectAll().execute()).map((a) => [a.menuItemId, a]),
  )

/** The dishes on sale that somebody has written a recipe for. */
export async function recipeBook(ctx: Ctx): Promise<BookEntry[]> {
  const book = await loadBook(ctx)
  const approved = await approvals(ctx)
  return (await itemIndex(ctx))
    .filter((i) => i.status === 'active' && book.recipes.has(`item:${i.id}`))
    .map((i) => ({ menuItemId: i.id, name: i.name, nameAr: i.nameAr, approved: approved.has(i.id) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export async function recipeBookPage(ctx: Ctx, menuItemId: string): Promise<BookPage> {
  const entry = (await recipeBook(ctx)).find((e) => e.menuItemId === menuItemId)
  if (!entry) throw notFound('Recipe')
  const recipe = await recipeAsOrdered(ctx, { menuItemId, qty: 1_000, options: [] })
  const approval = (await approvals(ctx)).get(menuItemId)
  const photos = await ctx.tx
    .selectFrom('stock.recipePhoto')
    .select(['id', 'fileId'])
    .where('menuItemId', '=', menuItemId)
    .orderBy('id')
    .execute()
  return {
    ...entry,
    ingredients: recipe.ingredients,
    steps: (recipe.method ?? '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean),
    photos,
    approvedBy: approval?.approvedBy ?? null,
    approvedAt: approval?.approvedAt ?? null,
  }
}

/** An approved recipe is not changed until somebody who may unlocks it. */
export async function assertUnlocked(ctx: Ctx, menuItemId: string): Promise<void> {
  const locked = await ctx.tx
    .selectFrom('stock.recipeApproval')
    .select('approvedBy')
    .where('menuItemId', '=', menuItemId)
    .executeTakeFirst()
  if (locked) {
    throw conflict('recipe_locked', 'This recipe is approved and locked. Unlock it first', {
      name: locked.approvedBy,
    })
  }
}

export async function approveRecipe(ctx: Ctx, menuItemId: string, approved: boolean): Promise<BookPage> {
  // The same lock as saving a recipe, so that nothing changes while it is approved.
  await ctx.lock('stock.recipes')
  await recipeBookPage(ctx, menuItemId)
  if (approved) {
    await ctx.tx
      .insertInto('stock.recipeApproval')
      .values({
        id: sql<string>`platform.stable_id('stock.recipe_approval', ${ctx.companyId}::text, ${menuItemId}::text)`,
        companyId: ctx.companyId,
        menuItemId,
        approvedBy: ctx.actor.name,
        approvedAt: ctx.now.toISOString(),
      })
      .onConflict((c) => c.doNothing())
      .execute()
  } else {
    await ctx.tx.deleteFrom('stock.recipeApproval').where('menuItemId', '=', menuItemId).execute()
  }
  await ctx.audit(approved ? 'stock.recipe_approved' : 'stock.recipe_unlocked', {
    entity: 'recipe',
    entityId: menuItemId,
  })
  await ctx.live('stock', { branchId: null })
  return recipeBookPage(ctx, menuItemId)
}

export async function addRecipePhoto(ctx: Ctx, menuItemId: string, fileId: string): Promise<BookPage> {
  await ctx.lock('stock.recipes')
  await recipeBookPage(ctx, menuItemId)
  await assertUnlocked(ctx, menuItemId)
  // Private: only those who may read the book open it.
  await protectFile(ctx, fileId, 'stock.recipe_book')
  await ctx.tx
    .insertInto('stock.recipePhoto')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      menuItemId,
      fileId,
    })
    .onConflict((c) => c.doNothing())
    .execute()
  await ctx.live('stock', { branchId: null })
  return recipeBookPage(ctx, menuItemId)
}

export async function removeRecipePhoto(ctx: Ctx, photoId: string) {
  await ctx.lock('stock.recipes')
  const photo = await ctx.tx
    .selectFrom('stock.recipePhoto')
    .select('menuItemId')
    .where('id', '=', photoId)
    .executeTakeFirst()
  if (!photo) throw notFound('Photo')
  await assertUnlocked(ctx, photo.menuItemId)
  await ctx.tx.deleteFrom('stock.recipePhoto').where('id', '=', photoId).execute()
  await ctx.live('stock', { branchId: null })
  return { ok: true as const }
}
