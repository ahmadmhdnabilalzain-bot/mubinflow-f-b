import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { type DishPicture, drawingOf, libraryDish, pictureOf } from '@mubinflow/dish-library'
import { sql } from 'kysely'
import sharp from 'sharp'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { saveFile } from '../../../platform/files.ts'
import { drawnItems, setItemPicture } from '../../catalog/index.ts'

/** Where fetched photos lie. A test points it elsewhere. */
export const fetched = {
  dir: path.join(import.meta.dirname, '../../../../../../packages/dish-library/pictures'),
}

/** The picture of a library key as it is served: a drawing as SVG, a fetched one as it was saved. */
export async function libraryImage(key: string): Promise<{ data: Buffer; mime: string } | null> {
  const drawing = drawingOf(key)
  if (drawing) return { data: Buffer.from(drawing), mime: 'image/svg+xml' }
  const dish = libraryDish(key)
  const file = dish && pictureOf(dish).file
  if (!file) return null
  const mime = file.endsWith('.png') ? 'image/png' : 'image/jpeg'
  return { data: await readFile(path.join(fetched.dir, path.basename(file))), mime }
}

/** The company's copy of a library picture, stored the first time a dish that uses it is taken. */
export async function pictureFile(ctx: Ctx, picture: DishPicture): Promise<string> {
  await ctx.lock('library.pictures')
  const held = await ctx.tx
    .selectFrom('library.pictureFile as p')
    .innerJoin('platform.file as f', 'f.id', 'p.fileId')
    .select('p.fileId')
    .where('p.pictureKey', '=', picture.key)
    .executeTakeFirst()
  if (held) return held.fileId

  const image = await libraryImage(picture.key)
  if (!image) throw notFound('Picture')
  const drawn = picture.file === null
  // A drawing becomes an ordinary picture, so that every screen and printout can show it.
  const data = drawn ? await sharp(image.data).png().toBuffer() : image.data
  const { id } = await saveFile(ctx, {
    data,
    mime: drawn ? 'image/png' : image.mime,
    name: `${picture.key}.${drawn ? 'png' : 'jpg'}`,
    origin: drawn ? 'library_illustration' : 'licensed_photo',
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
 * Puts the library's newest picture on items that still show an older drawing of it: a photo that has since been
 * fetched, or a better drawing. A picture a person chose is never touched.
 */
export async function freshenPictures(ctx: Ctx): Promise<number> {
  const drawn = await drawnItems(ctx)
  if (drawn.length === 0) return 0
  const held = new Map(
    (await ctx.tx.selectFrom('library.pictureFile').select(['fileId', 'pictureKey']).execute()).map((p) => [
      p.fileId,
      p.pictureKey,
    ]),
  )
  let changed = 0
  for (const item of drawn) {
    const dish = libraryDish(item.libraryKey)
    if (!dish) continue
    const picture = pictureOf(dish)
    if (held.get(item.fileId) === picture.key) continue
    const fileId = await pictureFile(ctx, picture)
    const done = await setItemPicture(
      ctx,
      item.id,
      { fileId, origin: picture.kind, credit: picture.credit },
      item.fileId,
    )
    if (done) changed += 1
  }
  return changed
}
