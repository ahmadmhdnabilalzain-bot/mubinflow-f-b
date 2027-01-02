import type {
  Allergen,
  Channel,
  Diet,
  ItemType,
  PrepArea,
  SellableItem,
  SellableMenu,
  WeeklySchedule,
} from '@mubinflow/contracts'
import { creditToShow } from '@mubinflow/contracts'
import { businessDay, endsAt, localDate, localTime, notServedYet } from '@mubinflow/core'
import { menuRules, SERVING } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { recipeMarks } from '../../../platform/recipe-marks.ts'
import { getBranch } from '../../identity/index.ts'
import { appliesHere, type PriceRule, priceNow, type Selling } from '../domain/pricing.ts'
import { availabilityNow } from './availability.ts'
import { branchChanges } from './branch-menu.ts'
import { shownFacts } from './dish-facts.ts'
import { loadRules } from './price-history.ts'
import { marked } from './recipe-marks.ts'
import { shownStyles } from './section-style.ts'
import { stockAllergens } from './stock-allergens.ts'
import { followsStock, stockFacts } from './stock-follow.ts'

const byPosition = <T extends { position: number }>(a: T, b: T) => a.position - b.position
function groupBy<T, K extends keyof T>(rows: readonly T[], key: K): Map<T[K], T[]> {
  const map = new Map<T[K], T[]>()
  for (const row of rows) map.set(row[key], [...(map.get(row[key]) ?? []), row])
  return map
}

/** A price that runs by the clock. A standing branch or area price is just the price. */
function offerOf(rule: PriceRule | null, at: Date): SellableItem['offer'] {
  if (!rule?.schedule) return null
  return { name: rule.name, nameAr: rule.nameAr, until: endsAt(rule.schedule, at)?.toISOString() ?? null }
}

/** What the branch sells right now on one channel: live menus, current prices and what is sold out. */
export async function sellableMenu(
  ctx: Ctx,
  input: {
    channel: Channel
    brandId?: string | undefined
    areaId?: string | undefined
    guestTags?: readonly string[] | string | undefined
    /** When the order is wanted, if that is later: menus and offers of that hour apply. */
    at?: Date | undefined
  },
): Promise<SellableMenu> {
  const { tx } = ctx
  const guestTags = typeof input.guestTags === 'string' ? input.guestTags.split(',') : input.guestTags
  const where = {
    branchId: ctx.branch,
    channel: input.channel,
    at: input.at ?? ctx.now,
    areaId: input.areaId,
    guestTags,
  }
  const menus = (await tx.selectFrom('catalog.menu').selectAll().where('status', '=', 'live').execute())
    .filter((m) => !input.brandId || m.brandId === input.brandId)
    .filter((m) => appliesHere({ ...m, schedule: m.schedule as WeeklySchedule | null }, where))
    .sort(byPosition)
  if (menus.length === 0) return { menus: [], items: [] }

  const sections = await tx
    .selectFrom('catalog.section')
    .selectAll()
    .where(
      'menuId',
      'in',
      menus.map((m) => m.id),
    )
    .orderBy('position')
    .execute()
  const placed =
    sections.length === 0
      ? []
      : await tx
          .selectFrom('catalog.sectionItem')
          .select(['sectionId', 'itemId', 'position'])
          .where(
            'sectionId',
            'in',
            sections.map((s) => s.id),
          )
          .orderBy('position')
          .execute()
  const items = await loadItems(ctx, [...new Set(placed.map((p) => p.itemId))], where, placed)
  const hidden = await hiddenByStock(ctx, items)
  const active = new Set(items.filter((i) => !hidden.has(i.id)).map((i) => i.id))
  const styles = await shownStyles(ctx, sections)
  const sectionsOf = groupBy(sections, 'menuId')
  const itemsOf = groupBy(placed, 'sectionId')
  return {
    menus: menus.map((m) => ({
      id: m.id,
      brandId: m.brandId,
      name: m.name,
      nameAr: m.nameAr,
      sections: (sectionsOf.get(m.id) ?? [])
        .map((s) => ({
          ...styles.get(s.id),
          id: s.id,
          name: s.name,
          nameAr: s.nameAr,
          itemIds: (itemsOf.get(s.id) ?? []).map((p) => p.itemId).filter((id) => active.has(id)),
        }))
        .filter((s) => s.itemIds.length > 0),
    })),
    items,
  }
}

async function hiddenByStock(ctx: Ctx, items: readonly SellableItem[]): Promise<ReadonlySet<string>> {
  // A branch whose menu does not follow its stock hides nothing, and an order is not the place to read stock figures.
  if (!(await followsStock(ctx))) return new Set()
  const stock = await stockFacts(ctx)
  if (stock.settings.show !== 'hide') return new Set()
  const emptied = (item: SellableItem) =>
    item.groups.some((g) => g.min > 0 && g.options.length > 0 && g.options.every((o) => stock.off(o.id)))
  return new Set(items.filter((i) => stock.off(i.id) || emptied(i)).map((i) => i.id))
}

/** Items with everything needed to sell them, including the items inside set menus. */
async function loadItems(
  ctx: Ctx,
  ids: string[],
  where: Selling,
  placed: readonly { sectionId: string; itemId: string }[],
): Promise<SellableItem[]> {
  const { tx } = ctx
  if (ids.length === 0) return []
  const steps = await tx
    .selectFrom('catalog.comboStep')
    .selectAll()
    .where('itemId', 'in', ids)
    .orderBy('position')
    .execute()
  const choices =
    steps.length === 0
      ? []
      : await tx
          .selectFrom('catalog.comboChoice')
          .selectAll()
          .where(
            'stepId',
            'in',
            steps.map((s) => s.id),
          )
          .orderBy('position')
          .execute()
  const all = [...new Set([...ids, ...choices.map((c) => c.itemId)])]
  const branch = await getBranch(ctx)
  const own = await branchChanges(ctx)
  const noAlcohol = menuRules(branch, localDate(ctx.now)).some((r) => r.requirement === 'no_alcohol')
  const marks = await recipeMarks(ctx)
  const rows = (
    await tx
      .selectFrom('catalog.item')
      .selectAll()
      .where('id', 'in', all)
      .where('status', '=', 'active')
      .orderBy('name')
      .execute()
  )
    .map((r) => marked(r, marks))
    .filter(
      (r) =>
        !r.notInBranches.includes(branch.id) &&
        !own.hides(r.id) &&
        !(noAlcohol && (r.type === 'alcohol' || r.containsAlcohol)),
    )
    // The branch's own price is what offers are taken off.
    .map((r) => ({ ...r, priceFils: own.priceOf(r.id, r.priceFils) }))
  const sold = new Set(rows.map((r) => r.id))
  const links = await tx
    .selectFrom('catalog.itemOptionGroup as l')
    .innerJoin('catalog.optionGroup as g', 'g.id', 'l.groupId')
    .select([
      'l.itemId',
      'l.position',
      'g.id',
      'g.kind',
      'g.name',
      'g.nameAr',
      'g.minChoices',
      'g.maxChoices',
      'g.allergensChecked',
      'g.onMenu',
      'g.spice',
    ])
    .where('l.itemId', 'in', all)
    .orderBy('l.position')
    .execute()
  const optionRows = (groupIds: string[]) =>
    groupIds.length === 0
      ? Promise.resolve([])
      : tx
          .selectFrom('catalog.option')
          .selectAll()
          .where('groupId', 'in', [...new Set(groupIds)])
          .where('status', '=', 'active')
          .orderBy('position')
          .execute()
  const options = await optionRows(links.map((l) => l.id))
  // What the options ask in turn, one level deep.
  const followIds = [...new Set(options.flatMap((o) => o.followGroupId ?? []))]
  const followGroups =
    followIds.length === 0
      ? []
      : await tx
          .selectFrom('catalog.optionGroup')
          .select([
            'id',
            'kind',
            'name',
            'nameAr',
            'minChoices',
            'maxChoices',
            'allergensChecked',
            'onMenu',
            'spice',
          ])
          .where('id', 'in', followIds)
          .where('status', '=', 'active')
          .execute()
  const followOptions = await optionRows(followGroups.map((g) => g.id))
  const rules = await loadRules(ctx)
  // One read for both kinds that change what is shown: whom to credit, and what a machine made.
  const noted = await tx
    .selectFrom('catalog.picture')
    .select(['fileId', 'origin', 'credit'])
    .where('origin', 'in', ['licensed', 'ai'])
    .execute()
  const pictures = new Map(
    noted.filter((p) => p.origin === 'licensed').map((p) => [p.fileId, creditToShow(p.origin, p.credit)]),
  )
  const made = new Set(noted.filter((p) => p.origin === 'ai').map((p) => p.fileId))
  const stateOf = await availabilityNow(ctx)
  const upsellRules = new Map(
    (await tx.selectFrom('catalog.upsell').select(['targetId', 'itemIds']).execute()).map((r) => [
      r.targetId,
      r.itemIds,
    ]),
  )
  /** The dish's own suggestions, else those of the categories it is listed in. Only what is sold here. */
  const upsellsOf = (id: string, sectionIds: readonly string[]) =>
    [...new Set(upsellRules.get(id) ?? sectionIds.flatMap((s) => upsellRules.get(s) ?? []))].filter(
      (other) => other !== id && sold.has(other),
    )
  const isOut = (id: string) => stateOf(id).status === 'sold_out'
  const sectionIdsOf = groupBy(placed, 'itemId')
  const linksOf = groupBy(links, 'itemId')
  const optionsOf = groupBy(options, 'groupId')
  const followOptionsOf = groupBy(followOptions, 'groupId')
  const sellableOption = (o: (typeof options)[number]) => ({
    id: o.id,
    name: o.name,
    nameAr: o.nameAr,
    priceFils: o.priceFils,
    isDefault: o.isDefault,
    maxQty: o.maxQty,
    soldOut: isOut(o.id),
    // What the recipe of an extra holds counts as much as what was ticked on it.
    addsAllergens: [
      ...new Set([...(o.addsAllergens as Allergen[]), ...(marks.options.get(o.id)?.allergens ?? [])]),
    ],
    removesAllergens: o.removesAllergens as Allergen[],
    removesTag: o.removesTag,
    calories: o.calories,
  })
  const groupShape = (g: (typeof followGroups)[number]) => ({
    id: g.id,
    kind: g.kind as SellableItem['groups'][number]['kind'],
    name: g.name,
    nameAr: g.nameAr,
    min: g.minChoices,
    max: g.maxChoices,
    allergensChecked: g.allergensChecked,
    ...(g.onMenu ? { onMenu: true } : {}),
    spice: g.spice,
  })
  const followUpOf = new Map(
    followGroups.map((g) => [
      g.id,
      { ...groupShape(g), options: (followOptionsOf.get(g.id) ?? []).map(sellableOption) },
    ]),
  )
  const stepsOf = groupBy(steps, 'itemId')
  const choicesOf = groupBy(choices, 'stepId')

  const swapped = await stockAllergens(ctx)
  const marketIds = rows.filter((r) => r.marketPrice).map((r) => r.id)
  const today = new Map(
    marketIds.length === 0
      ? []
      : (
          await tx
            .selectFrom('catalog.dayPrice')
            .select(['itemId', 'priceFils'])
            .where('branchId', '=', branch.id)
            .where('businessDay', '=', businessDay(ctx.now, branch.closingHour))
            .where('itemId', 'in', marketIds)
            .execute()
        ).map((p) => [p.itemId, p.priceFils]),
  )
  const clock = {
    day: businessDay(ctx.now, branch.closingHour),
    time: localTime(ctx.now),
    closingHour: branch.closingHour,
  }
  const built = rows.map((row) => {
    const type = row.type as ItemType
    // A market price is the price of the day: a happy hour or a percentage comes off it like off any other. A rule
    // that names a figure of its own does not replace it, and a price nobody has set has nothing to take off.
    const usual = row.marketPrice ? today.get(row.id) : row.priceFils
    const now =
      usual === undefined
        ? { priceFils: 0, rule: null }
        : priceNow(
            {
              id: row.id,
              type,
              priceFils: usual,
              sectionIds: (sectionIdsOf.get(row.id) ?? []).map((p) => p.sectionId),
              noDiscounts: row.noDiscounts,
            },
            row.marketPrice ? rules.filter((r) => r.kind !== 'fixed') : rules,
            where,
          )
    const notYet = notServedYet(row, clock)
    return {
      ...shownFacts(row, clock.day),
      ...(notYet ? { notYet: true } : {}),
      id: row.id,
      brandId: row.brandId,
      name: row.name,
      nameAr: row.nameAr,
      description: row.description,
      descriptionAr: row.descriptionAr,
      type,
      soldBy: row.soldBy as SellableItem['soldBy'],
      priceFils: now.priceFils,
      usualPriceFils: usual !== undefined && now.priceFils < usual ? usual : null,
      priceUnit: row.priceUnit as 'kg' | '100g',
      minQty: row.minQty,
      perPerson: row.perPerson,
      marketPrice: row.marketPrice,
      priced: !row.marketPrice || today.has(row.id),
      offer: offerOf(now.rule, where.at),
      vatCategory: row.vatCategory as SellableItem['vatCategory'],
      prepArea: row.prepArea as PrepArea,
      imageFileId: row.imageFileId,
      pictureCredit: pictures.get(row.imageFileId ?? '') ?? null,
      ...(row.imageFileId && made.has(row.imageFileId) ? { pictureMade: true } : {}),
      ...(row.portionGrams ? { portionGrams: row.portionGrams } : {}),
      ...(row.pieces ? { pieces: row.pieces } : {}),
      ...(row.sizePhotoFileId ? { sizePhotoFileId: row.sizePhotoFileId } : {}),
      allergens: [...new Set([...(row.allergens as Allergen[]), ...(swapped.get(row.id) ?? [])])],
      substituteAllergens: (swapped.get(row.id) ?? []).filter((a) => !row.allergens.includes(a)),
      allergensConfirmed: row.allergensConfirmed,
      diets: row.diets as Diet[],
      tags: row.tags,
      containsAlcohol: row.containsAlcohol || type === 'alcohol',
      containsPork: row.containsPork,
      ...(row.forChildren ? { forChildren: true } : {}),
      // The law's age where it is higher than, or missing from, the item's: screens ask for ID by this.
      minAge:
        row.containsAlcohol || type === 'alcohol'
          ? Math.max(row.minAge ?? 0, SERVING.alcohol.minAge)
          : type === 'shisha'
            ? (row.minAge ?? SERVING.shisha.minAge)
            : row.minAge,
      calories: row.calories,
      ...(row.healthyApprovedOn && row.diets.includes('healthy') ? { healthyApproved: true } : {}),
      ...(row.nutriMark ? { nutriMark: row.nutriMark as NonNullable<SellableItem['nutriMark']> } : {}),
      prepMinutes: row.prepMinutes,
      barcode: row.barcode,
      soldOut: notYet || isOut(row.id),
      remaining: stateOf(row.id).remaining,
      upsellIds: upsellsOf(
        row.id,
        (sectionIdsOf.get(row.id) ?? []).map((p) => p.sectionId),
      ),
      groups: (linksOf.get(row.id) ?? []).map((g) => ({
        ...groupShape(g),
        options: (optionsOf.get(g.id) ?? []).map((o) => {
          const followUp = o.followGroupId ? followUpOf.get(o.followGroupId) : undefined
          return { ...sellableOption(o), ...(followUp ? { followUp } : {}) }
        }),
      })),
      comboSteps: (stepsOf.get(row.id) ?? []).map((s) => ({
        id: s.id,
        name: s.name,
        nameAr: s.nameAr,
        min: s.minChoices,
        max: s.maxChoices,
        choices: (choicesOf.get(s.id) ?? [])
          .filter((c) => sold.has(c.itemId))
          .map((c) => ({
            itemId: c.itemId,
            surchargeFils: c.surchargeFils,
          })),
      })),
    }
  })
  return withoutWhatCannotBeMade(built)
}

/** A dish whose must-choose group has nothing left cannot be ordered, and neither can such a set menu. */
function withoutWhatCannotBeMade(items: SellableItem[]): SellableItem[] {
  const nothingLeft = (min: number, soldOut: boolean[]) =>
    min > 0 && soldOut.filter((out) => !out).length < min
  const first = items.map((item) =>
    item.groups.some((g) =>
      nothingLeft(
        g.min,
        g.options.map((o) => o.soldOut),
      ),
    )
      ? { ...item, soldOut: true }
      : item,
  )
  const gone = new Set(first.filter((i) => i.soldOut).map((i) => i.id))
  return first.map((item) =>
    item.comboSteps.some((s) =>
      nothingLeft(
        s.min,
        s.choices.map((c) => gone.has(c.itemId)),
      ),
    )
      ? { ...item, soldOut: true }
      : item,
  )
}
