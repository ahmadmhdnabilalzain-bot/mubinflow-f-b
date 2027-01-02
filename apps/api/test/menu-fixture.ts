import type { Insertable } from 'kysely'
import type { DB } from '../src/platform/db-types.ts'
import type { TestApp, TestCompany } from './harness.ts'

/**
 * A small live menu for tests of modules that sell things: pizza with sizes, extras and "no onion", a latte with
 * milk choices, a mojito, steak by weight and a lunch set. Prices in fils.
 */
/** brandId: a second brand's own copy of the menu. */
export async function seedMenu(t: TestApp, company: TestCompany, brandId?: string) {
  return t.as(company, async (ctx) => {
    const { companyId } = ctx
    const brand = brandId
      ? { id: brandId }
      : await ctx.tx.selectFrom('identity.brand').select('id').executeTakeFirstOrThrow()
    const menuId = ctx.newId()
    await ctx.tx
      .insertInto('catalog.menu')
      .values({
        id: menuId,
        companyId,
        brandId: brand.id,
        name: 'Main menu',
        nameAr: 'القائمة الرئيسية',
        status: 'live',
      })
      .execute()
    const sectionId = ctx.newId()
    await ctx.tx
      .insertInto('catalog.section')
      .values({ id: sectionId, companyId, menuId, name: 'All' })
      .execute()

    const group = async (
      kind: 'size' | 'choice' | 'extra' | 'remove',
      name: string,
      limits: [number, number],
      options: {
        name: string
        priceFils?: number
        isDefault?: boolean
        removesTag?: string
        maxQty?: number
        addsAllergens?: string[]
        removesAllergens?: string[]
      }[],
    ) => {
      const id = ctx.newId()
      await ctx.tx
        .insertInto('catalog.optionGroup')
        .values({ id, companyId, kind, name, minChoices: limits[0], maxChoices: limits[1] })
        .execute()
      const rows = options.map((o, position) => ({ id: ctx.newId(), companyId, groupId: id, position, ...o }))
      await ctx.tx.insertInto('catalog.option').values(rows).execute()
      return { id, options: Object.fromEntries(rows.map((r) => [r.name, r.id])) as Record<string, string> }
    }
    const size = await group(
      'size',
      'Size',
      [1, 1],
      [
        { name: 'Regular', isDefault: true },
        { name: 'Large', priceFils: 1_500 },
      ],
    )
    const extras = await group(
      'extra',
      'Extras',
      [0, 3],
      [
        { name: 'Extra cheese', priceFils: 700, maxQty: 2 },
        { name: 'Cashew pesto', priceFils: 900, addsAllergens: ['tree_nuts'] },
      ],
    )
    const without = await group('remove', 'Leave out', [0, 5], [{ name: 'No onion', removesTag: 'onion' }])
    const milk = await group(
      'choice',
      'Milk',
      [1, 1],
      [
        { name: 'Full fat', isDefault: true },
        { name: 'Oat', priceFils: 400, removesAllergens: ['milk'], addsAllergens: ['gluten'] },
      ],
    )

    let position = 0
    type Columns = Omit<Insertable<DB['catalog.item']>, 'id' | 'companyId' | 'brandId'>
    const item = async (values: Columns & { groups?: string[] }) => {
      const { groups = [], ...columns } = values
      const id = ctx.newId()
      await ctx.tx
        .insertInto('catalog.item')
        .values({ id, companyId, brandId: brand.id, allergensConfirmed: true, ...columns })
        .execute()
      position += 1
      await ctx.tx
        .insertInto('catalog.sectionItem')
        .values({ id: ctx.newId(), companyId, sectionId, itemId: id, position })
        .execute()
      for (const [i, groupId] of groups.entries()) {
        await ctx.tx
          .insertInto('catalog.itemOptionGroup')
          .values({ id: ctx.newId(), companyId, itemId: id, groupId, position: i })
          .execute()
      }
      return id
    }
    const margherita = await item({
      name: 'Margherita',
      nameAr: 'مارغريتا',
      priceFils: 4_500,
      prepArea: 'pizza',
      allergens: ['gluten', 'milk'],
      tags: ['tomato', 'onion'],
      groups: [size.id, extras.id, without.id],
    })
    const latte = await item({
      name: 'Latte',
      nameAr: 'لاتيه',
      priceFils: 2_000,
      type: 'drink',
      prepArea: 'coffee',
      allergens: ['milk'],
      groups: [milk.id],
    })
    const mojito = await item({
      name: 'Mojito',
      nameAr: 'موهيتو',
      priceFils: 5_500,
      type: 'alcohol',
      prepArea: 'bar',
      minAge: 21,
    })
    const steak = await item({
      name: 'Steak by weight',
      nameAr: 'ستيك بالوزن',
      priceFils: 32_000,
      soldBy: 'weight',
      prepArea: 'grill',
    })
    const lunch = await item({ name: 'Lunch set', nameAr: 'وجبة الغداء', priceFils: 5_900 })
    const step = async (name: string, choices: [string, number][], order: number) => {
      const id = ctx.newId()
      await ctx.tx
        .insertInto('catalog.comboStep')
        .values({ id, companyId, itemId: lunch, name, position: order })
        .execute()
      await ctx.tx
        .insertInto('catalog.comboChoice')
        .values(
          choices.map(([itemId, surchargeFils]) => ({
            id: ctx.newId(),
            companyId,
            stepId: id,
            itemId,
            surchargeFils,
          })),
        )
        .execute()
      return id
    }
    const main = await step('Main', [[margherita, 0]], 0)
    const drink = await step(
      'Drink',
      [
        [latte, 0],
        [mojito, 2_000],
      ],
      1,
    )
    return {
      brandId: brand.id,
      menuId,
      sectionId,
      items: { margherita, latte, mojito, steak, lunch },
      options: { ...size.options, ...extras.options, ...without.options, ...milk.options },
      steps: { main, drink },
    }
  })
}
export type SeededMenu = Awaited<ReturnType<typeof seedMenu>>
