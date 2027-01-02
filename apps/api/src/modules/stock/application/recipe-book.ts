import type { BookEntry, BookPage, CookLanguage } from '@mubinflow/contracts'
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

/** One step a line. */
export const stepLines = (text: string | null) =>
  (text ?? '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)

/**
 * What a cook needs beside the amounts to plate a dish: the photos of it as it should look, and the steps in their
 * own language where somebody wrote them for the recipe as it is now. Steps of an older recipe are never shown.
 */
export async function plateGuide(
  ctx: Ctx,
  menuItemId: string,
  method: string | null,
  language: CookLanguage | undefined,
): Promise<{ photoIds: string[]; steps: string[]; stepsLanguage: CookLanguage | null }> {
  const photoIds = ctx.can('stock.recipe_book')
    ? (
        await ctx.tx
          .selectFrom('stock.recipePhoto')
          .select('fileId')
          .where('menuItemId', '=', menuItemId)
          .orderBy('id')
          .execute()
      ).map((p) => p.fileId)
    : []
  const written = language
    ? await ctx.tx
        .selectFrom('stock.recipeSteps')
        .select(['text', 'source'])
        .where('menuItemId', '=', menuItemId)
        .where('language', '=', language)
        .executeTakeFirst()
    : undefined
  return written && written.source === (method ?? '')
    ? { photoIds, steps: stepLines(written.text), stepsLanguage: language ?? null }
    : { photoIds, steps: stepLines(method), stepsLanguage: null }
}

export async function saveRecipeSteps(
  ctx: Ctx,
  menuItemId: string,
  language: CookLanguage,
  text: string,
): Promise<BookPage> {
  await ctx.lock('stock.recipes')
  await recipeBookPage(ctx, menuItemId)
  await assertUnlocked(ctx, menuItemId)
  const { method } = await recipeAsOrdered(ctx, { menuItemId, qty: 1_000, options: [] })
  if (!text.trim()) {
    await ctx.tx
      .deleteFrom('stock.recipeSteps')
      .where('menuItemId', '=', menuItemId)
      .where('language', '=', language)
      .execute()
  } else {
    const written = { text: text.trim(), source: method ?? '', byName: ctx.actor.name }
    await ctx.tx
      .insertInto('stock.recipeSteps')
      .values({
        id: sql<string>`platform.stable_id('stock.recipe_steps', ${ctx.companyId}::text, ${menuItemId}::text, ${language}::text)`,
        companyId: ctx.companyId,
        menuItemId,
        language,
        ...written,
      })
      .onConflict((c) => c.column('id').doUpdateSet(written))
      .execute()
  }
  await ctx.audit('stock.recipe_steps_written', {
    entity: 'recipe',
    entityId: menuItemId,
    details: { language },
  })
  await ctx.live('stock', { branchId: null })
  return recipeBookPage(ctx, menuItemId)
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
  const translations = await ctx.tx
    .selectFrom('stock.recipeSteps')
    .select(['language', 'text', 'source'])
    .where('menuItemId', '=', menuItemId)
    .orderBy('language')
    .execute()
  return {
    ...entry,
    ingredients: recipe.ingredients,
    steps: stepLines(recipe.method),
    translations: translations.map((t) => ({
      language: t.language as CookLanguage,
      text: t.text,
      stale: t.source !== (recipe.method ?? ''),
    })),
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
