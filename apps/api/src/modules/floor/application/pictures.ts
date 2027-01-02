import type { AddPictureInput, BodyOf, floorApi, VenuePicture } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile, saveFile } from '../../../platform/files.ts'
import { roomPictureMaker } from '../infrastructure/room-picture-maker.ts'
import { getFloorPlan } from './tables.ts'

const MOST_PER_SUBJECT = 20

const live = (ctx: Ctx) =>
  ctx.tx.selectFrom('floor.picture').where('branchId', '=', ctx.branch).where('archivedAt', 'is', null)

const COLUMNS = [
  'id',
  'subject',
  'subjectId',
  'fileId',
  'altEn',
  'altAr',
  'position',
  'view',
  'source',
  'status',
] as const

async function list(ctx: Ctx, id?: string): Promise<VenuePicture[]> {
  let query = live(ctx).select(COLUMNS).orderBy('position').orderBy('id')
  if (id) query = query.where('id', '=', id)
  return (await query.execute()) as VenuePicture[]
}

async function one(ctx: Ctx, id: string): Promise<VenuePicture> {
  const [found] = await list(ctx, id)
  if (!found) throw notFound('Picture')
  return found
}

export async function pictures(ctx: Ctx) {
  return { pictures: await list(ctx), canMake: roomPictureMaker() !== null }
}

/** What guests see: approved pictures of things that still exist. */
export async function guestPictures(ctx: Ctx): Promise<VenuePicture[]> {
  const { areas, tables } = await getFloorPlan(ctx)
  const here = new Set([ctx.branch, ...areas.map((a) => a.id), ...tables.map((t) => t.id)])
  return (await list(ctx)).filter((p) => p.status === 'approved' && here.has(p.subjectId))
}

async function subjectOf(ctx: Ctx, input: Pick<AddPictureInput, 'subject' | 'subjectId'>): Promise<string> {
  if (input.subject === 'venue') return ctx.branch
  const { areas, tables } = await getFloorPlan(ctx)
  const known = input.subject === 'area' ? areas : tables
  const found = known.find((x) => x.id === input.subjectId)
  if (!found) throw notFound(input.subject === 'area' ? 'Area' : 'Table')
  return found.id
}

/** Adding and sorting happen one at a time in a branch, so that two pictures never get the same place. */
const lockPictures = (ctx: Ctx) => ctx.lock(`floor.pictures:${ctx.branch}`)

async function insert(
  ctx: Ctx,
  values: Omit<VenuePicture, 'id' | 'position'> & { peopleConsent: boolean },
): Promise<VenuePicture> {
  await lockPictures(ctx)
  const others = await live(ctx).select('position').where('subjectId', '=', values.subjectId).execute()
  if (others.length >= MOST_PER_SUBJECT) {
    throw invalid('too_many_pictures', 'There are enough pictures here already. Take one away first')
  }
  const id = ctx.newId()
  await ctx.tx
    .insertInto('floor.picture')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      position: others.reduce((last, o) => Math.max(last, o.position + 1), 0),
      ...values,
    })
    .execute()
  await ctx.audit('floor.picture_added', { entity: 'picture', entityId: id })
  await ctx.live('floor', { id })
  return one(ctx, id)
}

export async function addPicture(ctx: Ctx, input: AddPictureInput) {
  if (input.showsPeople && !input.consent) {
    throw invalid('consent_needed', 'Photos that show people need their agreement first')
  }
  // Guests open it without signing in, so it must have been put up as a picture for guests, by this company.
  const file = await ctx.tx
    .selectFrom('platform.file')
    .select(['mime', 'isPublic'])
    .where('id', '=', input.fileId)
    .executeTakeFirst()
  if (!file?.isPublic || !file.mime.startsWith('image/')) {
    throw invalid('picture_missing', 'Upload the picture first')
  }
  return insert(ctx, {
    subject: input.subject,
    subjectId: await subjectOf(ctx, input),
    fileId: input.fileId,
    altEn: input.altEn,
    altAr: input.altAr,
    view: input.view,
    source: 'photo',
    status: 'approved',
    peopleConsent: input.showsPeople,
  })
}

export async function savePicture(ctx: Ctx, id: string, input: BodyOf<typeof floorApi.savePicture>) {
  await one(ctx, id)
  await ctx.tx.updateTable('floor.picture').set(input).where('id', '=', id).execute()
  await ctx.live('floor', { id })
  return one(ctx, id)
}

export async function sortPictures(ctx: Ctx, input: BodyOf<typeof floorApi.sortPictures>) {
  await lockPictures(ctx)
  const all = await list(ctx)
  const subjects = new Set(input.ids.map((id) => all.find((p) => p.id === id)?.subjectId))
  if (subjects.size !== 1 || subjects.has(undefined)) throw notFound('Picture')
  for (const [position, id] of input.ids.entries()) {
    await ctx.tx.updateTable('floor.picture').set({ position }).where('id', '=', id).execute()
  }
  await ctx.live('floor')
  return { ok: true as const }
}

export async function removePicture(ctx: Ctx, id: string) {
  await one(ctx, id)
  await ctx.tx
    .updateTable('floor.picture')
    .set({ archivedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .execute()
  await ctx.audit('floor.picture_removed', { entity: 'picture', entityId: id })
  await ctx.live('floor', { id })
  return { ok: true as const }
}

/** The room in words, for an image model. No guest and no person is in it. */
async function describe(ctx: Ctx, areaId: string) {
  const { areas, tables } = await getFloorPlan(ctx)
  const area = areas.find((a) => a.id === areaId)
  if (!area) throw notFound('Area')
  const here = tables.filter((t) => t.areaId === areaId)
  const things = new Map<string, number>()
  for (const e of area.room.elements) things.set(e.kind, (things.get(e.kind) ?? 0) + 1)
  const size =
    area.room.width && area.room.height
      ? `${area.room.width / 100} by ${area.room.height / 100} metres, `
      : ''
  return [
    `An ${area.outdoor ? 'outdoor' : 'indoor'} dining area, ${size}empty of people.`,
    `${here.length} tables: ${here.map((t) => `${t.shape} for ${t.seats} at ${t.x},${t.y} cm`).join('; ')}.`,
    things.size ? `It has ${[...things].map(([kind, n]) => `${n} ${kind}`).join(', ')}.` : '',
  ].join(' ')
}

export async function makeAreaPicture(ctx: Ctx, areaId: string) {
  const maker = roomPictureMaker()
  if (!maker) throw invalid('no_image_maker', 'No service that makes pictures is connected')
  const layout = await describe(ctx, areaId)
  const photos = (await list(ctx)).filter((p) => p.source === 'photo' && p.subjectId === areaId)
  if (photos.length === 0) {
    throw invalid('needs_photo', 'Add at least one photo of this area first')
  }
  const made = await maker.make({
    photos: await Promise.all(photos.slice(0, 4).map((p) => ctx.services.files.read(p.fileId))),
    layout,
  })
  // Private until the owner has looked at it.
  const { id: fileId } = await saveFile(ctx, {
    ...made,
    name: 'made.webp',
    origin: 'ai_image',
    isPublic: false,
  })
  await protectFile(ctx, fileId, 'floor.manage')
  const area = (await getFloorPlan(ctx)).areas.find((a) => a.id === areaId)
  return insert(ctx, {
    subject: 'area',
    subjectId: areaId,
    fileId,
    altEn: `Illustration of ${area?.name ?? ''}`,
    altAr: `رسم توضيحي: ${area?.nameAr ?? area?.name ?? ''}`,
    view: false,
    source: 'made',
    status: 'waiting',
    peopleConsent: false,
  })
}

export async function approvePicture(ctx: Ctx, id: string) {
  await lockPictures(ctx)
  const picture = await one(ctx, id)
  if (picture.status !== 'waiting') throw conflict('already_approved', 'Guests already see this picture')
  const { id: fileId } = await saveFile(ctx, {
    data: await ctx.services.files.read(picture.fileId),
    mime: 'image/webp',
    name: 'made.webp',
    origin: 'ai_image',
    isPublic: true,
  })
  await ctx.tx.updateTable('floor.picture').set({ fileId, status: 'approved' }).where('id', '=', id).execute()
  await ctx.audit('floor.picture_approved', { entity: 'picture', entityId: id })
  await ctx.live('floor', { id })
  return one(ctx, id)
}
