import type { Ctx } from '../../../platform/context.ts'
import { keepingLiveMenusLawful } from './checks.ts'
import { sectionFor } from './import.ts'
import { type ItemValues, writeItem } from './items.ts'
import { placeItems } from './menus.ts'
import { menuChanged } from './shared.ts'

export { lockMenus } from './shared.ts'

/** The dish library entries a brand already has on its item list, each with the item made from it. */
export async function libraryItems(ctx: Ctx, brandId: string): Promise<Map<string, string>> {
  const rows = await ctx.tx
    .selectFrom('catalog.item')
    .select(['id', 'libraryKey'])
    .where('brandId', '=', brandId)
    .where('status', '=', 'active')
    .where('libraryKey', 'is not', null)
    .execute()
  return new Map(rows.map((r) => [r.libraryKey as string, r.id]))
}

/** A section of a menu, by its id or by its name. A name that is not there yet becomes a new section. */
export type LibraryPlace =
  { menuId: string; sectionId: string } | { menuId: string; name: string; nameAr: string }

/**
 * An item copied from the dish library. It is written like any item, so prices, permissions and the publishing
 * rules hold. The caller takes lockMenus first, so that the same entry is not added twice.
 */
export async function addLibraryItem(
  ctx: Ctx,
  libraryKey: string,
  values: ItemValues,
  place: LibraryPlace | null,
): Promise<string> {
  const id = await writeItem(ctx, null, values)
  await ctx.tx.updateTable('catalog.item').set({ libraryKey }).where('id', '=', id).execute()
  if (place) {
    const sectionId =
      'sectionId' in place ? place.sectionId : await sectionFor(ctx, place.menuId, place.name, place.nameAr)
    await keepingLiveMenusLawful(
      ctx,
      () => placeItems(ctx, sectionId, [id]),
      () => [id],
    )
  }
  await menuChanged(ctx, id)
  return id
}
