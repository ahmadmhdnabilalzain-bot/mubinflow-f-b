import type { PictureOrigin } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

export interface MenuPicture {
  menuItemId: string
  fileId: string
  /** own, licensed or ai. AI pictures may not be sent to delivery apps that refuse them. */
  origin: PictureOrigin
  credit: string | null
}

/** The pictures of these items with where they came from. Items without a picture are left out. */
export async function menuPictures(ctx: Ctx, menuItemIds: readonly string[]): Promise<MenuPicture[]> {
  if (menuItemIds.length === 0) return []
  const rows = await ctx.tx
    .selectFrom('catalog.item as i')
    .leftJoin('catalog.picture as p', 'p.fileId', 'i.imageFileId')
    .select(['i.id', 'i.imageFileId', 'p.origin', 'p.credit'])
    .where('i.id', 'in', menuItemIds)
    .where('i.imageFileId', 'is not', null)
    .execute()
  return rows.map((r) => ({
    menuItemId: r.id,
    fileId: r.imageFileId as string,
    origin: (r.origin ?? 'own') as PictureOrigin,
    credit: r.credit,
  }))
}
