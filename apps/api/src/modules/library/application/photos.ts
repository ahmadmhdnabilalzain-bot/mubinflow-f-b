import sharp from 'sharp'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { saveFile } from '../../../platform/files.ts'
import { itemIndex, setItemPicture } from '../../catalog/index.ts'
import { matchFiles } from '../domain/photos.ts'

const SIDE = 1_200
/** Below this the average pixel counts as a dim picture, as indoor evening photos are. */
const DIM = 105

/**
 * Crops a photo to a square around what stands out, which on a photo of food is the plate, and lifts it a little.
 * The result is a new file; the photo as taken stays.
 */
export async function preparePhoto(ctx: Ctx, fileId: string): Promise<string> {
  const file = await ctx.tx
    .selectFrom('platform.file')
    .select(['mime', 'isPublic', 'permission'])
    .where('id', '=', fileId)
    .executeTakeFirst()
  // Only a menu picture: the copy is public, so a protected scan must never come through here.
  if (!file?.isPublic || file.permission || !file.mime.startsWith('image/')) throw notFound('Picture')
  const original = await ctx.services.files.read(fileId)
  const upright = await sharp(original).rotate().toBuffer({ resolveWithObject: true })
  const side = Math.min(SIDE, upright.info.width, upright.info.height)
  const square = await sharp(upright.data)
    .resize({ width: side, height: side, fit: 'cover', position: sharp.strategy.attention })
    .toBuffer()
  const { channels } = await sharp(square).stats()
  const mean = channels.slice(0, 3).reduce((sum, c) => sum + c.mean, 0) / Math.min(3, channels.length)
  const data = await sharp(square)
    .modulate({ brightness: mean < DIM ? 1.18 : 1.04, saturation: 1.06 })
    .png()
    .toBuffer()
  const { id } = await saveFile(ctx, {
    data,
    mime: 'image/png',
    name: 'dish.png',
    origin: 'enhanced_photo',
    isPublic: true,
  })
  return id
}

export async function matchPhotos(ctx: Ctx, brandId: string, names: readonly string[]) {
  const items = (await itemIndex(ctx)).filter((i) => i.brandId === brandId && i.status === 'active')
  const found = matchFiles(names, items)
  return names.map((name, at) => ({ name, itemId: found[at] ?? null }))
}

export async function applyPhotos(ctx: Ctx, photos: readonly { itemId: string; fileId: string }[]) {
  for (const photo of photos) {
    const fileId = await preparePhoto(ctx, photo.fileId)
    await setItemPicture(ctx, photo.itemId, { fileId, origin: 'own', credit: null })
  }
  await ctx.audit('library.photos_added', { details: { count: photos.length } })
  return { applied: photos.length }
}
