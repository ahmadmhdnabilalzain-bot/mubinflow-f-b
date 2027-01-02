import { type ImportRequest, type ImportResult, type ItemDetail, ItemInput } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { AppError, invalid, notFound } from '../../../platform/errors.ts'
import { type ImportProblem, type ImportValues, readRow } from '../domain/import.ts'
import { keepingLiveMenusLawful } from './checks.ts'
import { getItem, type ItemValues, writeItem } from './items.ts'
import { placeItems } from './menus.ts'
import { lockMenus, menuChanged } from './shared.ts'
import { keepWaiting } from './waiting.ts'

const same = (a: string) => a.trim().toLowerCase()

/** The item a row is about: the same barcode, else the same code, else the same name in the brand. */
async function findItem(ctx: Ctx, brandId: string, values: ImportValues) {
  const items = await ctx.tx
    .selectFrom('catalog.item')
    .select(['id', 'name', 'nameAr', 'barcode', 'sku'])
    .where('brandId', '=', brandId)
    .where('status', '=', 'active')
    .execute()
  return (
    items.find((i) => values.barcode && i.barcode === values.barcode) ??
    items.find((i) => values.sku && i.sku === values.sku) ??
    items.find((i) => values.name && same(i.name) === same(values.name)) ??
    items.find((i) => !values.name && values.nameAr && i.nameAr?.trim() === values.nameAr.trim())
  )
}

const UNCHECKED = 'allergens_not_checked'

/** The section of the menu with this name, made when there is none. */
export async function sectionFor(ctx: Ctx, menuId: string, name: string, nameAr?: string): Promise<string> {
  const sections = await ctx.tx
    .selectFrom('catalog.section')
    .select(['id', 'name', 'nameAr', 'position'])
    .where('menuId', '=', menuId)
    .execute()
  const found = sections.find((s) => same(s.name) === same(name))
  if (found) {
    if (nameAr && !found.nameAr) {
      await ctx.tx.updateTable('catalog.section').set({ nameAr }).where('id', '=', found.id).execute()
    }
    return found.id
  }
  const id = ctx.newId()
  await ctx.tx
    .insertInto('catalog.section')
    .values({
      id,
      companyId: ctx.companyId,
      menuId,
      name,
      nameAr: nameAr ?? null,
      position: Math.max(-1, ...sections.map((s) => s.position)) + 1,
    })
    .execute()
  return id
}

/** What the row says laid over what the item is now, or over the usual start for a new item. */
async function merged(ctx: Ctx, brandId: string, id: string | undefined, values: ImportValues) {
  const { section: _, sectionAr: __, allergensConfirmed, ...said } = values
  let base: Record<string, unknown>
  if (id) {
    const { status: _s, placements: _p, ...item } = await getItem(ctx, id)
    const allergensDiffer =
      values.allergens && [...values.allergens].sort().join() !== [...item.allergens].sort().join()
    // A new list of allergens has to be confirmed again.
    base = { ...item, allergensConfirmed: allergensDiffer ? false : item.allergensConfirmed }
  } else {
    base = {
      brandId,
      type: 'food',
      soldBy: 'portion',
      priceFils: 0,
      vatCategory: 'S',
      prepArea: said.type === 'drink' || said.type === 'alcohol' ? 'bar' : 'kitchen',
      picture: null,
      allergens: [],
      allergensConfirmed: false,
      diets: [],
      tags: [],
      containsAlcohol: false,
      containsPork: false,
      minAge: null,
      calories: null,
      prepMinutes: null,
      barcode: null,
      sku: null,
      notInBranches: [],
      groupIds: [],
      comboSteps: [],
    }
  }
  return { ...base, ...said, ...(allergensConfirmed === undefined ? {} : { allergensConfirmed }) }
}

/**
 * Takes in a spreadsheet of items. Each row stands on its own: a bad row is reported and the others still go in.
 * With apply=false everything is done the same way and then undone, so the check says exactly what would happen.
 */
export async function importItems(
  ctx: Ctx,
  request: z.output<typeof ImportRequest>,
  /** Told of every item written, with what it was before, for the caller that wants to take the import back. */
  written?: (item: { row: number; id: string; before: ItemDetail | null }) => Promise<void>,
): Promise<z.input<typeof ImportResult>> {
  await lockMenus(ctx)
  const { brandId, menuId, apply } = request
  if (menuId) {
    const menu = await ctx.tx
      .selectFrom('catalog.menu')
      .select('id')
      .where('id', '=', menuId)
      .where('brandId', '=', brandId)
      .executeTakeFirst()
    if (!menu) throw notFound('Menu')
  }
  await sql`savepoint import_all`.execute(ctx.tx)
  const rows: z.input<typeof ImportResult>['rows'] = []
  const seen = new Set<string>()
  for (const [index, row] of request.rows.entries()) {
    const { values, problems } = readRow(row)
    const found = await findItem(ctx, brandId, values)
    const key = found?.id ?? values.barcode ?? same(values.name ?? '')
    const report = (action: 'create' | 'update' | 'skip', more: ImportProblem[] = problems) =>
      rows.push({
        row: index + 1,
        action,
        name: values.name ?? found?.name ?? '',
        // Shown beside the row, so a price read wrongly is seen before it is on a menu.
        ...(values.priceFils === undefined ? {} : { priceFils: values.priceFils }),
        problems: more,
      })
    if (!values.name && !values.nameAr && !found) problems.push({ field: 'name', code: 'needed' })
    const unread = problems.some((p) => p.field === 'price')
    if (!found && !unread && values.priceFils === undefined && values.soldBy !== 'open') {
      problems.push({ field: 'price', code: 'needed' })
    }
    if (menuId && !found && !values.section) problems.push({ field: 'section', code: 'needed' })
    if (key && seen.has(key)) problems.push({ field: 'name', code: 'twice_in_file' })
    seen.add(key)
    if (problems.length > 0) {
      report('skip')
      continue
    }
    await sql`savepoint import_row`.execute(ctx.tx)
    try {
      const parsed = ItemInput.safeParse(await merged(ctx, brandId, found?.id, values))
      if (!parsed.success) {
        const field = String(parsed.error.issues[0]?.path[0] ?? '')
        report('skip', [{ field: field === 'priceFils' ? 'price' : null, code: 'not_valid' }])
        continue
      }
      const input: ItemValues = parsed.data
      const before = written && found ? await getItem(ctx, found.id) : null
      const id = await writeItem(ctx, found?.id ?? null, input, 'import')
      // A selling menu takes only what may be sold. A new dish that may not yet is kept, and its place waits.
      let waits: string | null = null
      if (menuId && values.section) {
        await sql`savepoint import_place`.execute(ctx.tx)
        try {
          const sectionId = await sectionFor(ctx, menuId, values.section, values.sectionAr)
          await keepingLiveMenusLawful(
            ctx,
            () => placeItems(ctx, sectionId, [id]),
            () => [id],
          )
        } catch (error) {
          // Only the check by a person can wait. Anything else wrong with the dish keeps the row out, and is named.
          const wrong =
            error instanceof AppError ? ((error.details?.problems ?? []) as { code: string }[]) : []
          const other = wrong.find((p) => p.code !== UNCHECKED)
          if (other) throw invalid(`publish_${other.code}`, other.code.replaceAll('_', ' '))
          if (found || wrong.length === 0) throw error
          await sql`rollback to savepoint import_place`.execute(ctx.tx)
          await keepWaiting(ctx, {
            menuId,
            itemId: id,
            section: values.section,
            sectionAr: values.sectionAr ?? null,
          })
          waits = `publish_${UNCHECKED}`
        }
      }
      await written?.({ row: index + 1, id, before })
      await sql`release savepoint import_row`.execute(ctx.tx)
      report(found ? 'update' : 'create', waits ? [{ field: null, code: waits }] : [])
      if (waits) Object.assign(rows.at(-1) as object, { waiting: true })
    } catch (error) {
      if (!(error instanceof AppError) || error.status === 403) throw error
      await sql`rollback to savepoint import_row`.execute(ctx.tx)
      report('skip', [{ field: null, code: error.code }])
    }
  }
  if (apply) {
    await sql`release savepoint import_all`.execute(ctx.tx)
    const done = rows.filter((r) => r.action !== 'skip').length
    await ctx.audit('catalog.items_imported', { details: { count: done, skipped: rows.length - done } })
    await menuChanged(ctx)
  } else {
    await sql`rollback to savepoint import_all`.execute(ctx.tx)
  }
  return { applied: apply, rows }
}
