import type {
  Allergen,
  Diet,
  ItemDetail,
  ItemInput,
  ItemRow,
  ItemType,
  PictureOrigin,
  PrepArea,
  SoldBy,
} from '@mubinflow/contracts'
import { alcoholMinAge } from '@mubinflow/uae-rules'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { listBrands } from '../../identity/index.ts'
import { keepingLiveMenusLawful } from './checks.ts'
import { factColumns, factsOf } from './dish-facts.ts'
import { placeItems } from './menus.ts'
import {
  assertBranches,
  blankToNull,
  lockMenus,
  menuChanged,
  openBranches,
  type PriceChange,
  recordPrices,
} from './shared.ts'

export type ItemValues = z.output<typeof ItemInput>

/** Each section once, in both languages. */
function sectionNamesOf(placements: readonly { name: string; nameAr: string | null }[]) {
  const once = [...new Map(placements.map((p) => [p.name, p.nameAr || p.name]))]
  return { sectionNames: once.map(([name]) => name), sectionNamesAr: once.map(([, nameAr]) => nameAr) }
}

/** Items with their picture and the sections they are in. Without ids: every item of the company. */
export async function itemRows(ctx: Ctx, ids?: readonly string[]): Promise<ItemRow[]> {
  const { tx } = ctx
  let query = tx
    .selectFrom('catalog.item as i')
    .leftJoin('catalog.picture as p', 'p.fileId', 'i.imageFileId')
    .selectAll('i')
    .select(['p.origin as pictureOrigin', 'p.credit as pictureCredit'])
    .orderBy('i.name')
  if (ids) query = query.where('i.id', 'in', ids.length > 0 ? ids : [null])
  const rows = await query.execute()
  const placed = await tx
    .selectFrom('catalog.sectionItem as p')
    .innerJoin('catalog.section as s', 's.id', 'p.sectionId')
    .innerJoin('catalog.menu as m', 'm.id', 's.menuId')
    .select(['p.itemId', 's.name', 's.nameAr'])
    .where('m.status', '!=', 'archived')
    .orderBy('m.position')
    .orderBy('s.position')
    .execute()
  const sectionsOf = Map.groupBy(placed, (p) => p.itemId)
  return rows.map((row) => ({
    id: row.id,
    brandId: row.brandId,
    name: row.name,
    nameAr: row.nameAr,
    description: row.description,
    descriptionAr: row.descriptionAr,
    type: row.type as ItemType,
    soldBy: row.soldBy as SoldBy,
    priceFils: row.priceFils,
    priceUnit: row.priceUnit as ItemRow['priceUnit'],
    minQty: row.minQty,
    perPerson: row.perPerson,
    marketPrice: row.marketPrice,
    vatCategory: row.vatCategory as ItemRow['vatCategory'],
    prepArea: row.prepArea as PrepArea,
    picture: row.imageFileId
      ? {
          fileId: row.imageFileId,
          origin: (row.pictureOrigin ?? 'own') as PictureOrigin,
          credit: row.pictureCredit,
        }
      : null,
    allergens: row.allergens as Allergen[],
    allergensConfirmed: row.allergensConfirmed,
    diets: row.diets as Diet[],
    tags: row.tags,
    containsAlcohol: row.containsAlcohol,
    containsPork: row.containsPork,
    minAge: row.minAge,
    calories: row.calories,
    calorieMethod: row.calorieMethod as ItemDetail['calorieMethod'],
    calorieEvidenceFileId: row.calorieEvidenceFileId,
    forChildren: row.forChildren,
    healthyApproval: row.healthyApprovedOn
      ? { on: row.healthyApprovedOn, reference: row.healthyApprovalRef ?? '' }
      : null,
    nutriMark: row.nutriMark as ItemDetail['nutriMark'],
    portionGrams: row.portionGrams,
    pieces: row.pieces,
    sizePhotoFileId: row.sizePhotoFileId,
    prepMinutes: row.prepMinutes,
    barcode: row.barcode,
    sku: row.sku,
    notInBranches: row.notInBranches,
    ...factsOf(row),
    status: row.status,
    ...sectionNamesOf(sectionsOf.get(row.id) ?? []),
  }))
}

export async function getItem(ctx: Ctx, id: string): Promise<ItemDetail> {
  const { tx } = ctx
  const [row] = await itemRows(ctx, [id])
  if (!row) throw notFound('Item')
  const { version } = await tx
    .selectFrom('catalog.item')
    .select('rowVersion as version')
    .where('id', '=', id)
    .executeTakeFirstOrThrow()
  const groups = await tx
    .selectFrom('catalog.itemOptionGroup')
    .select('groupId')
    .where('itemId', '=', id)
    .orderBy('position')
    .execute()
  const steps = await tx
    .selectFrom('catalog.comboStep')
    .selectAll()
    .where('itemId', '=', id)
    .orderBy('position')
    .execute()
  const choices = await tx
    .selectFrom('catalog.comboChoice as c')
    .innerJoin('catalog.comboStep as s', 's.id', 'c.stepId')
    .select(['c.stepId', 'c.itemId', 'c.surchargeFils'])
    .where('s.itemId', '=', id)
    .orderBy('c.position')
    .execute()
  const placements = await tx
    .selectFrom('catalog.sectionItem as p')
    .innerJoin('catalog.section as s', 's.id', 'p.sectionId')
    .innerJoin('catalog.menu as m', 'm.id', 's.menuId')
    .select([
      'm.id as menuId',
      'm.name as menuName',
      'm.nameAr as menuNameAr',
      'm.status as menuStatus',
      's.id as sectionId',
      's.name as sectionName',
      's.nameAr as sectionNameAr',
    ])
    .where('p.itemId', '=', id)
    .where('m.status', '!=', 'archived')
    .orderBy('m.position')
    .execute()
  const { sectionNames: _, sectionNamesAr: __, ...item } = row
  return {
    ...item,
    version,
    groupIds: groups.map((g) => g.groupId),
    comboSteps: steps.map((s) => ({
      id: s.id,
      name: s.name,
      nameAr: s.nameAr,
      min: s.minChoices,
      max: s.maxChoices,
      choices: choices
        .filter((c) => c.stepId === s.id)
        .map((c) => ({ itemId: c.itemId, surchargeFils: c.surchargeFils })),
    })),
    placements,
  }
}

/** Items copied from the dish library that have no picture. */
export async function bareLibraryItems(ctx: Ctx): Promise<{ id: string; libraryKey: string }[]> {
  const rows = await ctx.tx
    .selectFrom('catalog.item')
    .select(['id', 'libraryKey'])
    .where('status', '=', 'active')
    .where('libraryKey', 'is not', null)
    .where('imageFileId', 'is', null)
    .execute()
  return rows.map((r) => ({ id: r.id, libraryKey: r.libraryKey as string }))
}

/**
 * Gives an item another picture. With replacing, only while it still shows that file (or, for null, still none), so that a
 * picture a person put there meanwhile stays.
 */
export async function setItemPicture(
  ctx: Ctx,
  id: string,
  picture: NonNullable<ItemValues['picture']>,
  replacing?: string | null,
): Promise<boolean> {
  await lockMenus(ctx)
  const item = await ctx.tx
    .selectFrom('catalog.item')
    .select('imageFileId')
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!item) throw notFound('Item')
  if (replacing !== undefined && item.imageFileId !== replacing) return false
  await savePicture(ctx, picture)
  await ctx.tx.updateTable('catalog.item').set({ imageFileId: picture.fileId }).where('id', '=', id).execute()
  await menuChanged(ctx, id)
  return true
}

/** Takes the picture off an item, while it still shows that one. */
export async function clearItemPicture(ctx: Ctx, id: string, showing: string): Promise<void> {
  await lockMenus(ctx)
  const done = await ctx.tx
    .updateTable('catalog.item')
    .set({ imageFileId: null })
    .where('id', '=', id)
    .where('imageFileId', '=', showing)
    .returning('id')
    .executeTakeFirst()
  if (done) await menuChanged(ctx, id)
}

/** Keeps the record of where a picture came from. The file itself was uploaded through the file service. */
async function savePicture(ctx: Ctx, picture: NonNullable<ItemValues['picture']>): Promise<void> {
  const file = await ctx.tx
    .selectFrom('platform.file')
    .select(['mime', 'isPublic'])
    .where('id', '=', picture.fileId)
    .executeTakeFirst()
  // Guests see menu pictures without signing in, so the file has to be public.
  if (!file?.mime.startsWith('image/') || !file.isPublic) {
    throw invalid('not_a_picture', 'Upload a picture first')
  }
  const values = { origin: picture.origin, credit: blankToNull(picture.credit) }
  await ctx.tx
    .insertInto('catalog.picture')
    .values({ id: ctx.newId(), companyId: ctx.companyId, fileId: picture.fileId, ...values })
    .onConflict((c) => c.columns(['companyId', 'fileId']).doUpdateSet(values))
    .execute()
}

async function assertReferences(ctx: Ctx, id: string, input: ItemValues): Promise<void> {
  const { tx } = ctx
  if (!(await listBrands(ctx)).some((b) => b.id === input.brandId)) throw notFound('Brand')
  await assertBranches(ctx, input.notInBranches)
  if (input.barcode) {
    const other = await tx
      .selectFrom('catalog.item')
      .select('name')
      .where('barcode', '=', input.barcode)
      .where('status', '=', 'active')
      .where('id', '!=', id)
      .executeTakeFirst()
    if (other)
      throw conflict('barcode_taken', `${other.name} already has this barcode`, { about: other.name })
  }
  const groupIds = [...new Set(input.groupIds)]
  if (groupIds.length > 0) {
    const groups = await tx
      .selectFrom('catalog.optionGroup')
      .select('kind')
      .where('id', 'in', groupIds)
      .where('status', '=', 'active')
      .execute()
    if (groups.length !== groupIds.length) throw notFound('Option group')
    if (groups.filter((g) => g.kind === 'size').length > 1) {
      throw invalid('one_size_group', 'An item can have only one group of sizes')
    }
  }
  const choiceIds = [...new Set(input.comboSteps.flatMap((s) => s.choices.map((c) => c.itemId)))]
  if (choiceIds.length === 0) return
  const dishes = await tx
    .selectFrom('catalog.item')
    .select('id')
    .where('id', 'in', choiceIds)
    .where('status', '=', 'active')
    .where('brandId', '=', input.brandId)
    .where('soldBy', '=', 'portion')
    .execute()
  const nested = await tx
    .selectFrom('catalog.comboStep')
    .select('id')
    .where('itemId', 'in', choiceIds)
    .executeTakeFirst()
  const usedInside = await tx
    .selectFrom('catalog.comboChoice')
    .select('id')
    .where('itemId', '=', id)
    .executeTakeFirst()
  if (dishes.length !== choiceIds.length || choiceIds.includes(id) || nested || usedInside) {
    throw invalid('bad_set_choice', 'A set menu is made of single dishes sold by the portion')
  }
}

async function saveParts(ctx: Ctx, id: string, input: ItemValues): Promise<void> {
  const { tx, companyId } = ctx
  await tx.deleteFrom('catalog.itemOptionGroup').where('itemId', '=', id).execute()
  const groupIds = [...new Set(input.groupIds)]
  if (groupIds.length > 0) {
    await tx
      .insertInto('catalog.itemOptionGroup')
      .values(
        groupIds.map((groupId, position) => ({ id: ctx.newId(), companyId, itemId: id, groupId, position })),
      )
      .execute()
  }
  // Steps keep their ids, because open orders point at them.
  const keep = input.comboSteps.map((s) => s.id)
  let gone = tx.deleteFrom('catalog.comboStep').where('itemId', '=', id)
  if (keep.length > 0) gone = gone.where('id', 'not in', keep)
  await gone.execute()
  for (const [position, step] of input.comboSteps.entries()) {
    const values = {
      name: step.name,
      nameAr: blankToNull(step.nameAr),
      minChoices: step.min,
      maxChoices: step.max,
      position,
    }
    const saved = await tx
      .insertInto('catalog.comboStep')
      .values({ id: step.id, companyId, itemId: id, ...values })
      .onConflict((c) => c.column('id').doUpdateSet(values).where('catalog.comboStep.itemId', '=', id))
      .returning('id')
      .executeTakeFirst()
    if (!saved) throw notFound('Step')
    await tx.deleteFrom('catalog.comboChoice').where('stepId', '=', step.id).execute()
    await tx
      .insertInto('catalog.comboChoice')
      .values(
        [...new Map(step.choices.map((c) => [c.itemId, c])).values()].map((c, i) => ({
          id: ctx.newId(),
          companyId,
          stepId: step.id,
          itemId: c.itemId,
          surchargeFils: c.surchargeFils,
          position: i,
        })),
      )
      .execute()
  }
}

const columns = (input: ItemValues, alcoholAge: number) => ({
  brandId: input.brandId,
  name: input.name,
  nameAr: blankToNull(input.nameAr),
  description: blankToNull(input.description),
  descriptionAr: blankToNull(input.descriptionAr),
  type: input.type,
  soldBy: input.soldBy,
  priceFils: input.priceFils,
  priceUnit: input.priceUnit ?? 'kg',
  // By weight and open amounts are not counted in portions.
  minQty: input.soldBy === 'portion' ? (input.minQty ?? 1) : 1,
  perPerson: input.perPerson ?? false,
  marketPrice: input.soldBy !== 'open' && (input.marketPrice ?? false),
  vatCategory: input.vatCategory,
  prepArea: input.prepArea,
  imageFileId: input.picture?.fileId ?? null,
  allergens: input.allergens,
  allergensConfirmed: input.allergensConfirmed,
  diets: input.diets,
  tags: [...new Set(input.tags)],
  containsAlcohol: input.containsAlcohol || input.type === 'alcohol',
  containsPork: input.containsPork,
  // Alcohol always carries an age, the strictest of the branches when the owner gave none.
  minAge: input.minAge ?? (input.type === 'alcohol' ? alcoholAge : null),
  calories: input.calories,
  // Left out keeps what was there.
  ...(input.calorieMethod === undefined ? {} : { calorieMethod: input.calorieMethod }),
  ...(input.calorieEvidenceFileId === undefined
    ? {}
    : { calorieEvidenceFileId: input.calorieEvidenceFileId }),
  ...(input.forChildren === undefined ? {} : { forChildren: input.forChildren }),
  ...(input.healthyApproval === undefined
    ? {}
    : {
        healthyApprovedOn: input.healthyApproval?.on ?? null,
        healthyApprovalRef: input.healthyApproval?.reference || null,
      }),
  ...(input.nutriMark === undefined ? {} : { nutriMark: input.nutriMark }),
  ...(input.portionGrams === undefined ? {} : { portionGrams: input.portionGrams }),
  ...(input.pieces === undefined ? {} : { pieces: input.pieces }),
  ...(input.sizePhotoFileId === undefined ? {} : { sizePhotoFileId: input.sizePhotoFileId }),
  prepMinutes: input.prepMinutes,
  barcode: blankToNull(input.barcode),
  sku: blankToNull(input.sku),
  notInBranches: input.notInBranches,
  ...factColumns(input),
})

/** What the choices of a set menu now cost on top of it, where that changed. */
async function surchargeChanges(
  ctx: Ctx,
  id: string,
  input: ItemValues,
  before: readonly ItemValues['comboSteps'][number][],
): Promise<PriceChange[]> {
  const costs = (steps: readonly ItemValues['comboSteps'][number][]) =>
    new Map(steps.flatMap((s) => s.choices.map((c) => [c.itemId, c.surchargeFils] as const)))
  const was = costs(before)
  const changed = [...costs(input.comboSteps)].filter(([item, fils]) => (was.get(item) ?? 0) !== fils)
  if (changed.length === 0) return []
  const names = await ctx.tx
    .selectFrom('catalog.item')
    .select(['id', 'name'])
    .where(
      'id',
      'in',
      changed.map(([item]) => item),
    )
    .execute()
  return changed.map(([item, fils]) => ({
    itemId: id,
    optionId: item,
    itemName: input.name,
    optionName: names.find((n) => n.id === item)?.name,
    oldFils: was.get(item) ?? null,
    newFils: fils,
    where: { surcharge: true },
  }))
}

const surcharges = (steps: ItemValues['comboSteps']) =>
  JSON.stringify(
    steps
      .flatMap((s) => s.choices.filter((c) => c.surchargeFils > 0).map((c) => [c.itemId, c.surchargeFils]))
      .sort(),
  )

/**
 * Creates or changes an item. The only way item content is written, so permissions, price history and the
 * publishing rules cannot be skipped. Returns the item's id.
 */
export async function writeItem(
  ctx: Ctx,
  existing: string | null,
  input: ItemValues,
  source: 'edit' | 'import' = 'edit',
): Promise<string> {
  const { tx } = ctx
  const id = existing ?? ctx.newId()
  const before = existing
    ? await tx.selectFrom('catalog.item').selectAll().where('id', '=', id).forUpdate().executeTakeFirst()
    : undefined
  if (existing && !before) throw notFound('Item')
  if (before && input.version !== undefined && before.rowVersion !== input.version) {
    throw conflict('changed_meanwhile', 'Someone else changed this item. Open it again')
  }
  const oldSteps = existing ? (await getItem(ctx, id)).comboSteps : []
  if (
    (before ? before.priceFils !== input.priceFils : input.priceFils > 0) ||
    surcharges(input.comboSteps) !== surcharges(oldSteps)
  ) {
    ctx.require('catalog.manage_prices')
  }
  await assertReferences(ctx, id, input)
  if (input.picture) await savePicture(ctx, input.picture)
  // A lab report or a supplier's sheet is not for every colleague's eyes.
  if (input.calorieEvidenceFileId) await protectFile(ctx, input.calorieEvidenceFileId, 'catalog.manage_menu')
  // Guests see it too, so it is held to the same rule as the dish's picture, and is the venue's own.
  if (input.sizePhotoFileId) {
    await savePicture(ctx, { fileId: input.sizePhotoFileId, origin: 'own' })
  }

  const alcoholAge = Math.max(...(await openBranches(ctx)).map((b) => alcoholMinAge(b.emirate)))
  await keepingLiveMenusLawful(
    ctx,
    async () => {
      if (before)
        await tx.updateTable('catalog.item').set(columns(input, alcoholAge)).where('id', '=', id).execute()
      else {
        await tx
          .insertInto('catalog.item')
          .values({ id, companyId: ctx.companyId, ...columns(input, alcoholAge) })
          .execute()
      }
      await saveParts(ctx, id, input)
      if (!before && input.sectionId) await placeItems(ctx, input.sectionId, [id])
    },
    () => [id],
  )

  const price: PriceChange[] =
    !before || before.priceFils !== input.priceFils
      ? [{ itemId: id, itemName: input.name, oldFils: before?.priceFils ?? null, newFils: input.priceFils }]
      : []
  await recordPrices(ctx, source, [...price, ...(await surchargeChanges(ctx, id, input, oldSteps))])
  if (before && input.allergens.some((a) => !before.allergens.includes(a))) {
    await ctx.emit('catalog.allergens_changed', { itemIds: [id] })
  }
  await ctx.audit(before ? 'catalog.item_changed' : 'catalog.item_created', {
    entity: 'item',
    entityId: id,
    details: { name: input.name },
  })
  return id
}

export async function createItem(ctx: Ctx, input: ItemValues): Promise<{ id: string }> {
  await lockMenus(ctx)
  const id = await writeItem(ctx, null, input)
  await menuChanged(ctx, id)
  return { id }
}

export async function updateItem(ctx: Ctx, id: string, input: ItemValues) {
  await lockMenus(ctx)
  await writeItem(ctx, id, input)
  await menuChanged(ctx, id)
  return { ok: true as const }
}

/** A copy to start a similar dish from. It is not on any menu yet, so guests do not see it. */
export async function copyItem(ctx: Ctx, id: string): Promise<{ id: string }> {
  await lockMenus(ctx)
  const { id: _, status: __, version: ___, placements: ____, ...item } = await getItem(ctx, id)
  const copy = await writeItem(ctx, null, {
    ...item,
    name: `${item.name} (2)`.slice(0, 120),
    nameAr: item.nameAr ? `${item.nameAr} (2)`.slice(0, 120) : null,
    barcode: null,
    sku: null,
    // The authority approved a recipe, not a copy that has none yet.
    healthyApproval: null,
    // Two dishes with one number would send the wrong one to the kitchen.
    dishNumber: null,
    comboSteps: item.comboSteps.map((s) => ({ ...s, id: ctx.newId() })),
  })
  await menuChanged(ctx, copy)
  return { id: copy }
}

/** A dish whose recipe changed has to be approved again before it carries the healthy mark. */
export async function clearHealthyApproval(ctx: Ctx, itemIds: readonly string[]): Promise<void> {
  if (itemIds.length === 0) return
  const cleared = await ctx.tx
    .updateTable('catalog.item')
    .set({ healthyApprovedOn: null, healthyApprovalRef: null })
    .where('id', 'in', itemIds)
    .where('healthyApprovedOn', 'is not', null)
    .returning(['id', 'name'])
    .execute()
  for (const item of cleared) {
    await ctx.audit('catalog.healthy_approval_cleared', {
      entity: 'item',
      entityId: item.id,
      details: { name: item.name },
    })
  }
}

export async function setItemStatus(ctx: Ctx, id: string, status: 'active' | 'archived') {
  await lockMenus(ctx)
  const before = await ctx.tx
    .selectFrom('catalog.item')
    .select(['name', 'barcode'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!before) throw notFound('Item')
  // Archiving a dish can leave a set menu with a step nobody can fill, which the check catches.
  await keepingLiveMenusLawful(ctx, () =>
    ctx.tx.updateTable('catalog.item').set({ status }).where('id', '=', id).execute(),
  )
  const action = status === 'archived' ? 'catalog.item_archived' : 'catalog.item_restored'
  await ctx.audit(action, { entity: 'item', entityId: id, details: { name: before.name } })
  await menuChanged(ctx, id)
  return { ok: true as const }
}
