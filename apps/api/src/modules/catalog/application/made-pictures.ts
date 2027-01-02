import type { MadePicture, MadePictures } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile, saveFile } from '../../../platform/files.ts'
import { imageMaker } from '../infrastructure/image-maker.ts'
import { clearItemPicture, setItemPicture } from './items.ts'

const KEY = 'catalog.made_pictures'
const Settings = z.object({ enabled: z.boolean() })
const readSettings = (ctx: Ctx) => ctx.setting(KEY, Settings, { enabled: false })

export async function saveMadePictures(ctx: Ctx, input: { enabled: boolean }) {
  await ctx.saveSetting(KEY, input, null)
  await ctx.audit('catalog.made_pictures_saved', { details: input })
  await ctx.live('catalog', { branchId: null })
  return { ok: true as const }
}

/** What an item shows now. A photo of any kind that a person chose leaves it out. */
function shows(row: { imageFileId: string | null; fileOrigin: string | null }): MadePicture['shows'] | null {
  if (!row.imageFileId) return 'nothing'
  if (row.fileOrigin === 'library_illustration') return 'drawing'
  return row.fileOrigin === 'ai_image' ? 'made' : null
}

const itemRows = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('catalog.item as i')
    .leftJoin('platform.file as f', 'f.id', 'i.imageFileId')
    .leftJoin('catalog.pictureDraft as d', 'd.itemId', 'i.id')
    .select([
      'i.id',
      'i.name',
      'i.nameAr',
      'i.description',
      'i.imageFileId',
      'f.origin as fileOrigin',
      'd.fileId as draftFileId',
    ])
    .where('i.status', '=', 'active')

export async function madePictures(ctx: Ctx): Promise<MadePictures> {
  const { enabled } = await readSettings(ctx)
  const rows = await itemRows(ctx).orderBy('i.name').execute()
  return {
    enabled,
    canMake: imageMaker(ctx.services) !== null,
    items: rows.flatMap((row) => {
      const now = shows(row)
      return now
        ? [
            {
              itemId: row.id,
              name: row.name,
              nameAr: row.nameAr,
              shows: now,
              fileId: row.imageFileId,
              draftFileId: row.draftFileId,
            },
          ]
        : []
    }),
  }
}

/** The item, if it may be given a made picture. */
async function eligible(ctx: Ctx, id: string) {
  const row = await itemRows(ctx).where('i.id', '=', id).executeTakeFirst()
  if (!row) throw notFound('Item')
  const now = shows(row)
  if (!now) throw conflict('has_photo', 'This dish has a photo of its own')
  return { ...row, shows: now }
}

export async function makePicture(ctx: Ctx, id: string) {
  if (!(await readSettings(ctx)).enabled) {
    throw invalid('made_pictures_off', 'Pictures made by a computer are switched off')
  }
  const maker = imageMaker(ctx.services)
  if (!maker) throw invalid('no_image_maker', 'No service that makes pictures is connected')
  const item = await eligible(ctx, id)
  const data = await maker.make({ name: item.name, description: item.description })
  // Private until a person approves it: guests and delivery apps cannot reach it.
  const { id: fileId } = await saveFile(ctx, {
    data,
    mime: 'image/jpeg',
    name: 'made.jpg',
    origin: 'ai_image',
    isPublic: false,
  })
  await protectFile(ctx, fileId, 'catalog.manage_menu')
  await ctx.tx
    .insertInto('catalog.pictureDraft')
    .values({
      id: sql<string>`platform.stable_id('catalog.picture_draft', ${ctx.companyId}::text, ${id}::text)`,
      companyId: ctx.companyId,
      itemId: id,
      fileId,
    })
    .onConflict((c) => c.columns(['companyId', 'itemId']).doUpdateSet({ fileId }))
    .execute()
  await ctx.live('catalog', { branchId: null })
  return { fileId }
}

const dropDraft = (ctx: Ctx, id: string) =>
  ctx.tx.deleteFrom('catalog.pictureDraft').where('itemId', '=', id).execute()

export async function approvePicture(ctx: Ctx, id: string, seen: string) {
  await ctx.lock(`catalog.picture_draft:${id}`)
  const item = await eligible(ctx, id)
  // What is approved is what was looked at.
  if (item.draftFileId !== seen) throw conflict('picture_changed', 'Another picture is waiting now')
  const { id: fileId } = await saveFile(ctx, {
    data: await ctx.services.files.read(seen),
    mime: 'image/webp',
    name: 'made.webp',
    origin: 'ai_image',
    isPublic: true,
  })
  // Refused if somebody put a photo there in the meantime.
  await setItemPicture(ctx, id, { fileId, origin: 'ai', credit: null })
  await dropDraft(ctx, id)
  await ctx.audit('catalog.made_picture_approved', {
    entity: 'item',
    entityId: id,
    details: { name: item.name },
  })
  await ctx.live('catalog', { branchId: null })
  return { ok: true as const }
}

/** Throws the waiting picture away; with none waiting, takes the approved one off the dish. */
export async function refusePicture(ctx: Ctx, id: string) {
  const item = await eligible(ctx, id)
  if (item.draftFileId) {
    await dropDraft(ctx, id)
  } else if (item.shows === 'made' && item.imageFileId) {
    await clearItemPicture(ctx, id, item.imageFileId)
    await ctx.audit('catalog.made_picture_removed', {
      entity: 'item',
      entityId: id,
      details: { name: item.name },
    })
  }
  await ctx.live('catalog', { branchId: null })
  return { ok: true as const }
}
