/**
 * Reading a menu from a photo or PDF. The file is sent to the company's model from the queue, what comes back is
 * held for a person, and only dishes that person has ticked are added. Allergens are never taken from a picture:
 * each new dish waits for somebody to say them, and cannot be published until then.
 */
import type { ApplyMenuReading, GroupInput, MenuReading, ReadDish } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { z } from 'zod'
import { aiJobKind, aiJobState, queueAiJob, useAiJob } from '../../../platform/ai/ask.ts'
import { AiError } from '../../../platform/ai/types.ts'
import type { Ctx } from '../../../platform/context.ts'
import { AppError, conflict, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import {
  type FoundDish,
  foundDishes,
  MENU_READING_INSTRUCTIONS,
  MENU_READING_SCHEMA,
  MenuAnswer,
  practiceMenu,
} from '../domain/menu-reading.ts'
import { keepingLiveMenusLawful } from './checks.ts'
import { saveGroup } from './groups.ts'
import { sectionFor } from './import.ts'
import { writeItem } from './items.ts'
import { placeItems } from './menus.ts'
import { lockMenus, menuChanged } from './shared.ts'

const KIND = 'menu.read'
const READABLE = /^(application\/pdf|image\/(webp|jpeg|png))$/
type Input = { fileId: string }

aiJobKind(KIND, {
  prepare: async (ctx, { fileId }: Input) => {
    const file = await ctx.tx
      .selectFrom('platform.file')
      .select('mime')
      .where('id', '=', fileId)
      .executeTakeFirst()
    if (!file) throw new AiError('file_type')
    return {
      instructions: MENU_READING_INSTRUCTIONS,
      text: 'Copy the dishes of the attached menu.',
      files: [{ data: await ctx.services.files.read(fileId), mime: file.mime }],
      schema: MENU_READING_SCHEMA,
      maxOutputTokens: 16_000,
      practice: practiceMenu,
    }
  },
  finish: async (_ctx, _input, answer) => {
    const read = MenuAnswer.safeParse(answer)
    if (!read.success) throw new AiError('no_answer')
    const dishes = foundDishes(read.data)
    if (dishes.length === 0) throw new AiError('nothing_read')
    return { dishes }
  },
})

export async function readMenu(ctx: Ctx, fileId: string): Promise<{ id: string }> {
  const file = await ctx.tx
    .selectFrom('platform.file')
    .select('mime')
    .where('id', '=', fileId)
    .executeTakeFirst()
  if (!file) throw notFound('File')
  if (!READABLE.test(file.mime)) throw invalid('menu_file_type', 'Choose a photo or a PDF of the menu')
  // Also refuses somebody else's private file, such as a scan of an ID, which must not be sent anywhere.
  await protectFile(ctx, fileId, 'catalog.manage_menu')
  const job = await queueAiJob(ctx, KIND, { fileId })
  await ctx.audit('catalog.menu_read_asked', { details: {} })
  return job
}

async function reading(ctx: Ctx, id: string) {
  const job = await aiJobState(ctx, id)
  if (!job || job.kind !== KIND) throw notFound('Reading')
  return job
}

const same = (name: string) => name.trim().toLowerCase()

async function namesOf(ctx: Ctx, brandIds?: string) {
  let query = ctx.tx.selectFrom('catalog.item').select('name').where('status', '=', 'active')
  if (brandIds) query = query.where('brandId', '=', brandIds)
  return new Set((await query.execute()).map((i) => same(i.name)))
}

export async function menuReading(ctx: Ctx, id: string): Promise<z.input<typeof MenuReading>> {
  const job = await reading(ctx, id)
  const have = await namesOf(ctx)
  const dishes = ((job.result as { dishes?: FoundDish[] } | null)?.dishes ?? []).map((d) => ({
    ...d,
    doubts: have.has(same(d.name)) ? [...d.doubts, 'on_menu' as const] : d.doubts,
  }))
  return {
    id,
    status: job.status as z.input<typeof MenuReading>['status'],
    problem: job.problem,
    used: job.usedAt !== null,
    fileId: (job.input as Input).fileId,
    dishes,
  }
}

const EXTRAS = { en: 'Extras', ar: 'الإضافات' }
const SIZES = { en: 'Size', ar: 'الحجم' }

/** The sizes and extras of one dish as groups of options, and the price the dish starts from. */
async function groupsFor(ctx: Ctx, dish: ReadDish): Promise<{ priceFils: number; groupIds: string[] }> {
  const groupIds: string[] = []
  const priced = [...dish.sizes, ...dish.extras]
  if (priced.some((c) => c.priceFils === null))
    throw invalid('reading_price', 'Give every size and extra its price')
  const prices = dish.sizes.map((s) => s.priceFils ?? 0)
  const base = prices.length > 0 ? Math.min(...prices) : dish.priceFils
  if (base === null) throw invalid('reading_price', 'Give every size and extra its price')

  const group = async (kind: 'size' | 'extra', of: ReadDish['sizes'], from: number) => {
    const name = kind === 'size' ? SIZES : EXTRAS
    const standard = of.findIndex((c) => (c.priceFils ?? 0) === from)
    const input: z.output<typeof GroupInput> = {
      kind,
      name: `${dish.name}: ${name.en}`.slice(0, 120),
      nameAr: dish.nameAr ? `${dish.nameAr}: ${name.ar}`.slice(0, 120) : name.ar,
      min: kind === 'size' ? 1 : 0,
      max: kind === 'size' ? 1 : Math.min(of.length, 20),
      options: of.map((c, i) => ({
        id: ctx.newId(),
        name: c.name,
        nameAr: c.nameAr || null,
        priceFils: (c.priceFils ?? 0) - (kind === 'size' ? from : 0),
        isDefault: kind === 'size' && i === standard,
        maxQty: 1,
        addsAllergens: [],
        removesAllergens: [],
        removesTag: null,
        calories: null,
      })),
    }
    const id = ctx.newId()
    await saveGroup(ctx, id, input)
    groupIds.push(id)
  }
  if (dish.sizes.length > 0) await group('size', dish.sizes, base)
  if (dish.extras.length > 0) await group('extra', dish.extras, 0)
  return { priceFils: base, groupIds }
}

/** Adds the ticked dishes. A dish whose name the brand has already is left as it is. */
export async function applyMenuReading(ctx: Ctx, id: string, input: z.output<typeof ApplyMenuReading>) {
  await lockMenus(ctx)
  await reading(ctx, id)
  const { brandId, menuId } = input
  if (menuId) {
    const menu = await ctx.tx
      .selectFrom('catalog.menu')
      .select('id')
      .where('id', '=', menuId)
      .where('brandId', '=', brandId)
      .executeTakeFirst()
    if (!menu) throw notFound('Menu')
  }
  if (!(await useAiJob(ctx, id)))
    throw conflict('reading_used', 'These dishes have been added already, or the reading is not finished')

  const have = await namesOf(ctx, brandId)
  const rows: { name: string; action: 'create' | 'skip'; code: string | null }[] = []
  for (const dish of input.dishes) {
    const skip = (code: string) => rows.push({ name: dish.name, action: 'skip', code })
    if (have.has(same(dish.name))) {
      skip('on_menu')
      continue
    }
    await sql`savepoint reading_dish`.execute(ctx.tx)
    try {
      const { priceFils, groupIds } = await groupsFor(ctx, dish)
      const itemId = await writeItem(
        ctx,
        null,
        {
          brandId,
          type: 'food',
          soldBy: 'portion',
          priceUnit: 'kg',
          minQty: 1,
          perPerson: false,
          marketPrice: false,
          name: dish.name,
          nameAr: dish.nameAr || null,
          description: dish.description || null,
          descriptionAr: null,
          priceFils,
          vatCategory: 'S',
          prepArea: 'kitchen',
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
          groupIds,
          comboSteps: [],
        },
        'import',
      )
      if (menuId) {
        const section = dish.section || 'Menu'
        const sectionId = await sectionFor(ctx, menuId, section, dish.sectionAr || undefined)
        await keepingLiveMenusLawful(
          ctx,
          () => placeItems(ctx, sectionId, [itemId]),
          () => [itemId],
        )
      }
      await sql`release savepoint reading_dish`.execute(ctx.tx)
      have.add(same(dish.name))
      rows.push({ name: dish.name, action: 'create', code: null })
    } catch (error) {
      if (!(error instanceof AppError) || error.status === 403) throw error
      await sql`rollback to savepoint reading_dish`.execute(ctx.tx)
      skip(error.code)
    }
  }
  const added = rows.filter((r) => r.action === 'create').length
  await ctx.audit('catalog.items_imported', { details: { count: added, skipped: rows.length - added } })
  await menuChanged(ctx)
  return { rows }
}
