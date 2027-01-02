import { catalogApi, libraryApi } from '@mubinflow/contracts'
import type { DemoVenue } from './venue.ts'

/**
 * A few dishes the owner took from the dish library after opening, so that the library shows what is already on the
 * menu and recipes join the store room that is there.
 */
export async function takeFromLibrary(venue: DemoVenue): Promise<void> {
  const menu = (await venue.owner.call(catalogApi.listMenus)).find((m) => m.status === 'live')
  if (!menu) return
  const dishes = [
    { key: 'luqaimat', priceFils: 3_200 },
    { key: 'kunafa', priceFils: 3_800 },
    { key: 'saffron-karak', priceFils: 1_400 },
    { key: 'chicken-machboos', priceFils: 6_200 },
  ]
  const { ingredients } = await venue.owner.call(libraryApi.plan, {
    body: { brandId: venue.brandId, keys: dishes.map((d) => d.key) },
  })
  await venue.owner.call(libraryApi.add, {
    body: {
      brandId: venue.brandId,
      menuId: menu.id,
      sectionId: null,
      confirmed: true,
      recipes: true,
      options: true,
      groups: [],
      // Where it is unsure, the owner picked the first thing on the shelf that it could be.
      ingredients: ingredients.flatMap((i) =>
        i.match === 'unsure' ? [{ key: i.key, use: i.candidates[0]?.id ?? 'create' }] : [],
      ),
      dishes,
    },
  })
}
