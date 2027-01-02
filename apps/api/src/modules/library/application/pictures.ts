import { readFile } from 'node:fs/promises'
import { type DishPicture, libraryDish } from '@mubinflow/dish-library'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { saveFile } from '../../../platform/files.ts'
import { bareLibraryItems, setItemPicture } from '../../catalog/index.ts'
import { libraryPhoto } from './shared.ts'

/** The photo of a library key as it is served. */
export async function libraryImage(
  dataDir: string,
  key: string,
): Promise<{ data: Buffer; mime: string } | null> {
  const dish = libraryDish(key)
  const photo = dish && libraryPhoto(dataDir, dish)
  if (!photo) return null
  const mime = photo.path.endsWith('.png') ? 'image/png' : 'image/jpeg'
  return { data: await readFile(photo.path), mime }
}

/** The company's copy of a library photo, stored the first time a dish that uses it is taken. */
export async function pictureFile(ctx: Ctx, picture: DishPicture): Promise<string> {
  await ctx.lock('library.pictures')
  const held = await ctx.tx
    .selectFrom('library.pictureFile as p')
    .innerJoin('platform.file as f', 'f.id', 'p.fileId')
    .select('p.fileId')
    .where('p.pictureKey', '=', picture.key)
    .executeTakeFirst()
  if (held) return held.fileId

  const image = await libraryImage(ctx.services.config.dataDir, picture.key)
  if (!image) throw notFound('Picture')
  const { id } = await saveFile(ctx, {
    data: image.data,
    mime: image.mime,
    name: `${picture.key}.${image.mime === 'image/png' ? 'png' : 'jpg'}`,
    origin: picture.kind === 'ai' ? 'ai_image' : 'licensed_photo',
    attribution: picture.credit ?? picture.licence,
    isPublic: true,
  })
  await ctx.tx
    .insertInto('library.pictureFile')
    .values({
      id: sql<string>`platform.stable_id('library.picture', ${ctx.companyId}::text, ${picture.key}::text)`,
      companyId: ctx.companyId,
      pictureKey: picture.key,
      fileId: id,
    })
    .onConflict((c) => c.columns(['companyId', 'pictureKey']).doUpdateSet({ fileId: id }))
    .execute()
  return id
}

/**
 * Gives a photo that has been found since to items taken from the library that have none. A photo the company was
 * given once and took off again is not put back.
 */
export async function freshenPictures(ctx: Ctx): Promise<number> {
  const bare = await bareLibraryItems(ctx)
  if (bare.length === 0) return 0
  const given = new Set(
    (await ctx.tx.selectFrom('library.pictureFile').select('pictureKey').execute()).map((p) => p.pictureKey),
  )
  let changed = 0
  for (const item of bare) {
    const dish = libraryDish(item.libraryKey)
    const picture = dish && libraryPhoto(ctx.services.config.dataDir, dish)
    if (!picture || given.has(picture.key)) continue
    const fileId = await pictureFile(ctx, picture)
    const done = await setItemPicture(
      ctx,
      item.id,
      { fileId, origin: picture.kind, credit: picture.credit },
      null,
    )
    if (done) changed += 1
  }
  return changed
}
