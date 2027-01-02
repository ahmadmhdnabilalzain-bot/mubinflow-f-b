import { buffetApi, catalogApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import type { DemoVenue } from './venue.ts'

/** The weekend brunch: its prices per person and a party sitting at it now, for the buffet page. */
export async function holdBrunch(venue: DemoVenue): Promise<void> {
  const { owner, brandId } = venue
  const menu = await owner.call(catalogApi.createMenu, {
    body: {
      brandId,
      name: 'Weekend brunch',
      nameAr: 'فطور نهاية الأسبوع المفتوح',
      channels: ['waiter'],
      branchIds: null,
      schedule: null,
    },
  })
  const rows = [
    { name: 'Brunch, adult', nameAr: 'فطور مفتوح للبالغين', price: '195' },
    { name: 'Brunch, child', nameAr: 'فطور مفتوح للأطفال', price: '95' },
  ]
  const result = await owner.call(catalogApi.importItems, {
    body: {
      brandId,
      menuId: menu.id,
      apply: true,
      rows: rows.map((r) => ({
        section: 'Brunch',
        sectionAr: 'الفطور المفتوح',
        ...r,
        type: 'food',
        prepArea: 'none',
        allergens: 'gluten, milk, eggs, sesame, tree_nuts',
        allergensConfirmed: 'yes',
        calories: '900',
      })),
    },
  })
  if (!result.applied) throw new Error('The brunch menu was not accepted')
  await owner.call(catalogApi.publishMenu, { params: { id: menu.id } })
  const items = await owner.call(catalogApi.listItems)
  const idOf = (name: string) => items.find((i) => i.name === name)?.id ?? null
  await owner.call(buffetApi.saveRules, {
    body: {
      adultItemId: idOf('Brunch, adult'),
      childItemId: idOf('Brunch, child'),
      drinksItemId: null,
      childBy: 'age',
      freeUnder: 4,
      childUpTo: 11,
      minutes: 150,
      warnMinutes: 20,
    },
  })
  await owner.call(buffetApi.seat, { params: { id: newId() }, body: { adults: 4, children: [2, 8] } })
}
