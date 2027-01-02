/**
 * Pictures of dishes made by an image model. Proposals are made in the queue, outside any transaction, and stay
 * private until a person approves the one they look at. Where each came from is kept with it.
 */
import { type MadePicture, MadePictureSettings, type MadePictures } from '@mubinflow/contracts'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { imageQuote, recordUse, releaseHold, reserveImages } from '../../../platform/ai/account.ts'
import { aiWorkKind, queueAiWork } from '../../../platform/ai/ask.ts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile, saveFile } from '../../../platform/files.ts'
import { runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { improvePrompt, picturePrompt, STYLE_VERSION } from '../domain/house-style.ts'
import { makePictures } from '../infrastructure/image-maker.ts'
import { clearItemPicture, setItemPicture } from './items.ts'

const KEY = 'catalog.made_pictures'
const WORK = 'catalog.picture'
const DEFAULTS: MadePictureSettings = {
  enabled: false,
  provider: 'gemini',
  style: 'daylight',
  perDish: 2,
  editModel: null,
}
const readSettings = (ctx: Ctx) => ctx.setting(KEY, MadePictureSettings, DEFAULTS)

export async function saveMadePictures(ctx: Ctx, input: MadePictureSettings) {
  await ctx.saveSetting(KEY, input, null)
  await ctx.audit('catalog.made_pictures_saved', { details: input })
  await ctx.live('catalog', { branchId: null })
  return { ok: true as const }
}

/** What an item shows now, from where its picture file came. */
function shows(row: { imageFileId: string | null; fileOrigin: string | null }): MadePicture['shows'] {
  if (!row.imageFileId) return 'nothing'
  return row.fileOrigin === 'ai_image' ? 'made' : 'own'
}

const itemRows = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('catalog.item as i')
    .leftJoin('platform.file as f', 'f.id', 'i.imageFileId')
    .select(['i.id', 'i.name', 'i.nameAr', 'i.description', 'i.imageFileId', 'f.origin as fileOrigin'])
    .where('i.status', '=', 'active')

async function itemRow(ctx: Ctx, id: string) {
  const row = await itemRows(ctx).where('i.id', '=', id).executeTakeFirst()
  if (!row) throw notFound('Item')
  return { ...row, shows: shows(row) }
}

interface Work {
  itemId: string
  improve: boolean
  holdId: string
}

/** The latest queued work of each dish. */
async function latestWork(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('platform.aiJob')
    .select(['input', 'status', 'problem'])
    .where('kind', '=', WORK)
    .orderBy('createdAt')
    .orderBy('id')
    .execute()
  return new Map(rows.map((r) => [(r.input as Work).itemId, r]))
}

const busy = (status: string | undefined) => status === 'waiting' || status === 'working'

export async function madePictures(ctx: Ctx): Promise<MadePictures> {
  const settings = await readSettings(ctx)
  const quote = await imageQuote(ctx, settings.provider)
  const rows = await itemRows(ctx).orderBy('i.name').orderBy('i.id').execute()
  const drafts = await ctx.tx
    .selectFrom('catalog.pictureDraft')
    .select(['itemId', 'fileId'])
    .orderBy('id')
    .execute()
  const work = await latestWork(ctx)
  return {
    settings,
    problem: quote.problem,
    canImprove: settings.provider === 'gemini' || editPrice(ctx, settings) !== null,
    pricePerPictureFils: quote.pricePerImageFils,
    usedFils: quote.usedFils,
    limitFils: quote.limitFils,
    items: rows.map((row) => {
      const waiting = drafts.filter((d) => d.itemId === row.id).map((d) => d.fileId)
      const last = work.get(row.id)
      return {
        itemId: row.id,
        name: row.name,
        nameAr: row.nameAr,
        shows: shows(row),
        fileId: row.imageFileId,
        drafts: waiting,
        making: busy(last?.status),
        problem: last?.status === 'failed' && waiting.length === 0 ? last.problem : null,
      }
    }),
  }
}

/** For the page of connections: which service is chosen, and whether it could be asked now. */
export async function pictureService(ctx: Ctx) {
  const settings = await readSettings(ctx)
  const { problem } = await imageQuote(ctx, settings.provider)
  return { enabled: settings.enabled, provider: settings.provider, problem }
}

/** fal improves a photo with another model than it draws with, which needs a price of its own. */
function editPrice(ctx: Ctx, settings: MadePictureSettings): number | null {
  const model = settings.editModel
  return model ? (ctx.services.config.ai.prices[model]?.image ?? null) : null
}

async function enabledSettings(ctx: Ctx) {
  const settings = await readSettings(ctx)
  if (!settings.enabled) throw invalid('made_pictures_off', 'Pictures made by a computer are switched off')
  return settings
}

/** Sets the cost of one dish's proposals aside, which refuses when the month's limit would be passed. */
async function queue(ctx: Ctx, settings: MadePictureSettings, itemId: string, improve: boolean) {
  const { holdId } = await reserveImages(ctx, settings.provider, settings.perDish)
  await queueAiWork(ctx, WORK, { itemId, improve, holdId } satisfies Work)
}

export async function queuePictures(ctx: Ctx, itemIds: string[]) {
  const settings = await enabledSettings(ctx)
  await ctx.lock('catalog.pictures')
  const work = await latestWork(ctx)
  let queued = 0
  // All of them or none: one dish past the limit undoes the whole batch.
  for (const id of new Set(itemIds)) {
    const item = await itemRow(ctx, id)
    if (item.shows === 'own') throw conflict('has_photo', 'This dish has a photo of its own')
    if (busy(work.get(id)?.status)) continue
    await queue(ctx, settings, id, false)
    queued += 1
  }
  await ctx.live('catalog', { branchId: null })
  return { queued }
}

export async function queueImprovement(ctx: Ctx, id: string) {
  const settings = await enabledSettings(ctx)
  if (settings.provider === 'fal' && editPrice(ctx, settings) === null) {
    throw invalid('no_edit_model', 'Choose a model that improves photos, and give it a price')
  }
  await ctx.lock('catalog.pictures')
  const item = await itemRow(ctx, id)
  if (item.shows !== 'own') throw conflict('no_photo', 'There is no photo of your own to improve')
  if (busy((await latestWork(ctx)).get(id)?.status)) return { queued: 0 }
  await queue(ctx, settings, id, true)
  await ctx.live('catalog', { branchId: null })
  return { queued: 1 }
}

/** One dish from the queue. Nothing is held open while the service works. */
async function make(services: Services, who: { companyId: string; branchId?: string | null }, work: Work) {
  const inCompany = <T>(run: (ctx: Ctx) => Promise<T>) =>
    runAs(services, { companyId: who.companyId, branchId: who.branchId ?? null, actor: SYSTEM_ACTOR }, run)

  const ready = await inCompany(async (ctx) => {
    await releaseHold(ctx, work.holdId)
    const settings = await enabledSettings(ctx)
    const item = await itemRow(ctx, work.itemId)
    if (work.improve ? item.shows !== 'own' : item.shows === 'own') {
      throw conflict('picture_changed', 'The dish was given another picture meanwhile')
    }
    const { grant, holdId } = await reserveImages(ctx, settings.provider, settings.perDish)
    const model = work.improve && settings.provider === 'fal' ? (settings.editModel as string) : grant.model
    return {
      settings,
      grant: { ...grant, model },
      holdId,
      sourceFileId: work.improve ? item.imageFileId : null,
      prompt: work.improve ? improvePrompt(settings.style) : picturePrompt(settings.style, item),
    }
  })
  const { settings, grant, holdId, sourceFileId } = ready
  const release = () => inCompany((ctx) => releaseHold(ctx, holdId))
  try {
    const photo = sourceFileId
      ? { data: await services.files.read(sourceFileId), mime: 'image/webp' }
      : undefined
    const pictures = await makePictures(
      services.config.ai,
      settings.provider,
      { prompt: ready.prompt, photo, count: settings.perDish },
      grant,
    )
    // Paid for as soon as it came back, whatever happens to it afterwards.
    await inCompany((ctx) =>
      recordUse(
        ctx,
        grant,
        'picture.make',
        { inputTokens: 0, outputTokens: 0, images: pictures.length },
        holdId,
      ),
    )
    await inCompany(async (ctx) => {
      await ctx.tx.deleteFrom('catalog.pictureDraft').where('itemId', '=', work.itemId).execute()
      for (const data of pictures) {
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
            id: ctx.newId(),
            companyId: ctx.companyId,
            itemId: work.itemId,
            fileId,
            provider: settings.provider,
            model: grant.model,
            style: settings.style,
            styleVersion: STYLE_VERSION,
            sourceFileId,
          })
          .execute()
      }
      await ctx.live('catalog', { branchId: null })
    })
    return { made: pictures.length }
  } finally {
    await release()
    await inCompany((ctx) => ctx.live('catalog', { branchId: null }))
  }
}
aiWorkKind(WORK, make)

const dropDrafts = (ctx: Ctx, id: string) =>
  ctx.tx.deleteFrom('catalog.pictureDraft').where('itemId', '=', id).execute()

export async function approvePicture(ctx: Ctx, id: string, seen: string) {
  await ctx.lock(`catalog.picture_draft:${id}`)
  const item = await itemRow(ctx, id)
  // What is approved is what was looked at.
  const draft = await ctx.tx
    .selectFrom('catalog.pictureDraft')
    .selectAll()
    .where('itemId', '=', id)
    .where('fileId', '=', seen)
    .executeTakeFirst()
  if (!draft) throw conflict('picture_changed', 'Another picture is waiting now')
  // A proposal made from words never replaces a photo; an improved photo replaces only the one it was made from.
  if (item.shows === 'own' && draft.sourceFileId !== item.imageFileId) {
    throw conflict('has_photo', 'This dish has a photo of its own')
  }
  const { id: fileId } = await saveFile(ctx, {
    data: await ctx.services.files.read(seen),
    mime: 'image/webp',
    name: 'made.webp',
    origin: 'ai_image',
    isPublic: true,
  })
  await setItemPicture(ctx, id, { fileId, origin: 'ai', credit: null })
  await ctx.tx
    .updateTable('catalog.picture')
    .set({
      provider: draft.provider,
      model: draft.model,
      style: draft.style,
      styleVersion: draft.styleVersion,
      sourceFileId: draft.sourceFileId,
    })
    .where('fileId', '=', fileId)
    .execute()
  await dropDrafts(ctx, id)
  await ctx.audit('catalog.made_picture_approved', {
    entity: 'item',
    entityId: id,
    details: { name: item.name, provider: draft.provider, model: draft.model, style: draft.style },
  })
  await ctx.live('catalog', { branchId: null })
  return { ok: true as const }
}

/** Throws the waiting proposals away; with none waiting, takes a made picture off the dish. */
export async function refusePicture(ctx: Ctx, id: string) {
  await ctx.lock(`catalog.picture_draft:${id}`)
  const item = await itemRow(ctx, id)
  const dropped = await ctx.tx
    .deleteFrom('catalog.pictureDraft')
    .where('itemId', '=', id)
    .returning('id')
    .execute()
  if (dropped.length === 0 && item.shows === 'made' && item.imageFileId) {
    // An improved photo goes back to the photo as the venue took it.
    const source = await ctx.tx
      .selectFrom('catalog.picture as p')
      .innerJoin('catalog.picture as o', 'o.fileId', 'p.sourceFileId')
      .select(['o.fileId', 'o.origin', 'o.credit'])
      .where('p.fileId', '=', item.imageFileId)
      .executeTakeFirst()
    if (source) {
      await setItemPicture(
        ctx,
        id,
        { fileId: source.fileId, origin: source.origin as 'own', credit: source.credit },
        item.imageFileId,
      )
    } else await clearItemPicture(ctx, id, item.imageFileId)
    await ctx.audit('catalog.made_picture_removed', {
      entity: 'item',
      entityId: id,
      details: { name: item.name },
    })
  }
  await ctx.live('catalog', { branchId: null })
  return { ok: true as const }
}
