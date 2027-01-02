import type { Allergen, Diet, ItemType, PrintableMenu, SoldBy, WeeklySchedule } from '@mubinflow/contracts'
import { DAILY_KCAL, menuRules } from '@mubinflow/uae-rules'
import { consumerNotice } from '../../../platform/consumer.ts'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { recipeMarks } from '../../../platform/recipe-marks.ts'
import { getBranch, listBrands } from '../../identity/index.ts'
import { feeProfile } from '../../tax/index.ts'
import { type PriceRule, priceNow } from '../domain/pricing.ts'
import { branchChanges } from './branch-menu.ts'
import { shownFacts } from './dish-facts.ts'
import { menuStyle } from './menu-style.ts'
import { marked } from './recipe-marks.ts'
import { shownStyles } from './section-style.ts'
import { today } from './shared.ts'
import { approvedTranslations } from './translations.ts'

/**
 * A menu as it is printed for one branch: usual prices of that branch, without timed offers, and dishes with
 * pork listed apart.
 */
export async function printableMenu(ctx: Ctx, menuId: string): Promise<PrintableMenu> {
  const { tx } = ctx
  const menu = await tx.selectFrom('catalog.menu').selectAll().where('id', '=', menuId).executeTakeFirst()
  if (!menu) throw notFound('Menu')
  const branch = await getBranch(ctx)
  const brand = (await listBrands(ctx)).find((b) => b.id === menu.brandId)
  const noAlcohol = menuRules(branch, today(ctx)).some((r) => r.requirement === 'no_alcohol')
  const sections = await tx
    .selectFrom('catalog.section')
    .selectAll()
    .where('menuId', '=', menuId)
    .orderBy('position')
    .execute()
  const rows = await tx
    .selectFrom('catalog.sectionItem as p')
    .innerJoin('catalog.section as s', 's.id', 'p.sectionId')
    .innerJoin('catalog.item as i', 'i.id', 'p.itemId')
    .selectAll('i')
    .select('p.sectionId')
    .where('s.menuId', '=', menuId)
    .where('i.status', '=', 'active')
    .orderBy('p.position')
    .execute()
  const marks = await recipeMarks(ctx)
  const own = await branchChanges(ctx)
  const items = rows
    .map((r) => marked(r, marks))
    .filter(
      (i) =>
        !i.notInBranches.includes(branch.id) &&
        !own.hides(i.id) &&
        !(noAlcohol && (i.type === 'alcohol' || i.containsAlcohol)),
    )
    .map((i) => ({ ...i, priceFils: own.priceOf(i.id, i.priceFils) }))
  const sizes =
    items.length === 0
      ? []
      : await tx
          .selectFrom('catalog.itemOptionGroup as l')
          .innerJoin('catalog.optionGroup as g', 'g.id', 'l.groupId')
          .innerJoin('catalog.option as o', 'o.groupId', 'g.id')
          .select(['l.itemId', 'g.kind', 'o.name', 'o.nameAr', 'o.priceFils'])
          .where(
            'l.itemId',
            'in',
            items.map((i) => i.id),
          )
          .where((eb) => eb.or([eb('g.kind', '=', 'size'), eb('g.onMenu', '=', true)]))
          .where('o.status', '=', 'active')
          .orderBy('o.position')
          .execute()
  // Offers limited to certain times do not belong on paper.
  const rules = (
    await tx.selectFrom('catalog.priceRule').selectAll().where('status', '=', 'active').execute()
  )
    .filter((r) => r.schedule === null)
    .map((r): PriceRule => ({ ...r, kind: r.kind, schedule: r.schedule as WeeklySchedule | null }))
  const where = { branchId: branch.id, channel: 'waiter' as const, at: ctx.now }
  const sizesOf = Map.groupBy(
    sizes.filter((s) => s.kind === 'size'),
    (s) => s.itemId,
  )
  const extrasOf = Map.groupBy(
    sizes.filter((s) => s.kind !== 'size'),
    (s) => s.itemId,
  )
  const styles = await shownStyles(ctx, sections)
  const style = await menuStyle(ctx)
  // Names in the venue's third language, where somebody has approved them.
  const translated = style.thirdLanguage
    ? ((await approvedTranslations(ctx, [...sections.map((s) => s.id), ...items.map((i) => i.id)]))[
        style.thirdLanguage
      ] ?? {})
    : {}
  const third = (id: string) => (translated[id] ? { third: translated[id].name } : {})
  const day = today(ctx)

  const dish = (item: (typeof items)[number]) => {
    const { priceFils } = priceNow(
      {
        id: item.id,
        type: item.type as ItemType,
        priceFils: item.priceFils,
        sectionIds: [item.sectionId],
        noDiscounts: item.noDiscounts,
      },
      rules,
      where,
    )
    const extras = (extrasOf.get(item.id) ?? []).map((e) => ({
      name: e.name,
      nameAr: e.nameAr,
      priceFils: e.priceFils,
    }))
    return {
      ...shownFacts(item, day),
      ...third(item.id),
      ...(extras.length > 0 ? { extras } : {}),
      ...(item.imageFileId ? { imageFileId: item.imageFileId } : {}),
      id: item.id,
      name: item.name,
      nameAr: item.nameAr,
      description: item.description,
      descriptionAr: item.descriptionAr,
      soldBy: item.soldBy as SoldBy,
      priceUnit: item.priceUnit as 'kg' | '100g',
      marketPrice: item.marketPrice,
      minQty: item.minQty,
      perPerson: item.perPerson,
      priceFils,
      sizes: (sizesOf.get(item.id) ?? []).map((s) => ({
        name: s.name,
        nameAr: s.nameAr,
        priceFils: priceFils + s.priceFils,
      })),
      allergens: item.allergens as Allergen[],
      diets: item.diets as Diet[],
      containsAlcohol: item.containsAlcohol || item.type === 'alcohol',
      containsPork: item.containsPork,
      calories: item.calories,
      ...(item.diets.includes('healthy') && item.healthyApprovedOn ? { healthyApproved: true } : {}),
      ...(item.nutriMark ? { nutriMark: item.nutriMark as 'a' | 'b' | 'c' | 'd' | 'e' } : {}),
    }
  }
  const part = (pork: boolean) =>
    sections
      .map((s) => ({
        ...styles.get(s.id),
        ...third(s.id),
        id: s.id,
        name: s.name,
        nameAr: s.nameAr,
        pork,
        items: items.filter((i) => i.sectionId === s.id && i.containsPork === pork).map(dish),
      }))
      .filter((s) => s.items.length > 0)
  const fees = await feeProfile(ctx, { channel: 'waiter' })
  return {
    serviceChargeBp: fees.serviceChargeBp,
    municipalityFeeBp: fees.municipalityFeeBp,
    feeInPrices: fees.priceBasis === 'all_inclusive',
    fees: {
      vatBp: fees.vatBp,
      serviceChargeBp: fees.serviceChargeBp,
      municipalityFeeBp: fees.municipalityFeeBp,
      priceBasis: fees.priceBasis,
    },
    schedule: menu.schedule as WeeklySchedule | null,
    today: day,
    minimumChargeFils: (await consumerNotice(ctx)).minimumChargeFils,
    name: menu.name,
    nameAr: menu.nameAr,
    brandName: brand?.name ?? '',
    brandNameAr: brand?.nameAr ?? null,
    logoFileId: brand?.logoFileId ?? null,
    style,
    dailyKcal: items.some((i) => i.calories !== null) ? DAILY_KCAL : null,
    sections: [...part(false), ...part(true)],
  }
}
