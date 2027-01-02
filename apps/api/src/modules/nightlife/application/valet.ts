import type { CarStatus, ValetInput, ValetStatus, ValetTicket } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import type { PublicCtx } from '../../../platform/http.ts'
import { alcoholicItems } from '../../catalog/index.ts'
import { listBrands } from '../../identity/index.ts'
import { orderView } from '../../ordering/index.ts'
import { forGuest, linkToken } from './guest-link.ts'
import { readSettings, tradingDay } from './shared.ts'

const cars = (ctx: Ctx) =>
  ctx.tx.selectFrom('nightlife.valetTicket').selectAll().where('branchId', '=', ctx.branch)

async function view(ctx: Ctx, row: Awaited<ReturnType<ReturnType<typeof cars>['executeTakeFirstOrThrow']>>) {
  return {
    id: row.id,
    number: row.number,
    plate: row.plate,
    car: row.car,
    status: row.status as ValetStatus,
    orderId: row.orderId,
    tableNames: row.orderId ? (await orderView(ctx, row.orderId)).tableNames : [],
    parkedAt: row.parkedAt,
    askedAt: row.askedAt,
    url: `${ctx.services.guestUrl()}/car/${ctx.branch}/${await linkToken(ctx, 'nightlife.valet', row.id)}`,
  } satisfies ValetTicket
}

/** Cars still here: those waiting to be brought first, the longest waiting at the top. */
export async function valetList(ctx: Ctx): Promise<ValetTicket[]> {
  const rows = await cars(ctx)
    .where('status', '<>', 'returned')
    .orderBy('askedAt')
    .orderBy('number')
    .execute()
  const rank = { asked: 0, ready: 1, parked: 2, overnight: 3, returned: 4 }
  const list: ValetTicket[] = []
  for (const row of rows) list.push(await view(ctx, row))
  return list.sort((a, b) => rank[a.status] - rank[b.status])
}

export async function park(ctx: Ctx, input: z.output<typeof ValetInput>): Promise<ValetTicket> {
  // A bill of this branch, or nothing.
  if (input.orderId) await orderView(ctx, input.orderId)
  // One car is here once: typed with other spaces, dashes or letters large or small, it is the same plate.
  await ctx.lock(`nightlife.valet:${ctx.branch}`)
  const plain = (plate: string) => plate.toUpperCase().replace(/[^\p{L}\p{N}]/gu, '')
  const here = await cars(ctx).where('status', '<>', 'returned').execute()
  const same = here.find((c) => plain(c.plate) === plain(input.plate))
  if (same) {
    throw conflict('plate_here', `This car is already here, number ${same.number}`, { number: same.number })
  }
  const day = await tradingDay(ctx)
  const row = await ctx.tx
    .insertInto('nightlife.valetTicket')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      businessDate: day,
      number: await ctx.nextNumber(`nightlife.valet.${day}`),
      plate: input.plate,
      car: input.car || null,
      orderId: input.orderId ?? null,
      parkedAt: ctx.now.toISOString(),
    })
    .returningAll()
    .executeTakeFirstOrThrow()
  await ctx.audit('nightlife.car_parked', {
    entity: 'car',
    entityId: row.id,
    details: { number: row.number },
  })
  await ctx.live('nightlife')
  return view(ctx, row)
}

async function lockCar(ctx: Ctx, id: string) {
  const row = await cars(ctx).where('id', '=', id).forUpdate().executeTakeFirst()
  if (!row) throw notFound('Car')
  return row
}

export async function markCar(
  ctx: Ctx,
  id: string,
  status: 'asked' | 'ready' | 'returned' | 'overnight',
): Promise<void> {
  const car = await lockCar(ctx, id)
  if (car.status === status) return
  if (car.status === 'returned') throw conflict('car_gone', 'This car has been given back')
  // A car already on its way or at the door is not asked for again.
  if (status === 'asked' && car.status !== 'parked' && car.status !== 'overnight') return
  await ctx.tx
    .updateTable('nightlife.valetTicket')
    .set({
      status,
      ...(status === 'asked' ? { askedAt: ctx.now.toISOString() } : {}),
      ...(status === 'returned' ? { returnedAt: ctx.now.toISOString() } : {}),
    })
    .where('id', '=', id)
    .execute()
  if (status === 'asked') {
    await ctx.notify({
      kind: 'nightlife.car_asked',
      severity: 'warning',
      permission: 'nightlife.door',
      params: { number: car.number, plate: car.plate },
      link: '/pos/valet',
      dedupeKey: `nightlife.car_asked:${id}`,
    })
  }
  if (status === 'overnight') {
    await ctx.notify({
      kind: 'nightlife.car_stays',
      permission: 'nightlife.door',
      params: { number: car.number, plate: car.plate },
      link: '/pos/valet',
      dedupeKey: `nightlife.car_stays:${id}`,
    })
  }
  await ctx.live('nightlife')
}

export async function tieCar(ctx: Ctx, id: string, orderId: string | null): Promise<void> {
  await lockCar(ctx, id)
  if (orderId) await orderView(ctx, orderId)
  await ctx.tx.updateTable('nightlife.valetTicket').set({ orderId }).where('id', '=', id).execute()
  await ctx.live('nightlife')
}

const ofOrder = (ctx: Ctx, orderId: string) =>
  cars(ctx)
    .where('orderId', '=', orderId)
    .where('status', '<>', 'returned')
    .orderBy('number')
    .executeTakeFirst()

const taxi = async (ctx: Ctx) => (await readSettings(ctx)).taxiPhone || null

/** Only a bill with something alcoholic on it is reason to offer a ride home. */
async function hadDrinks(ctx: Ctx, orderId: string): Promise<boolean> {
  const { lines } = await orderView(ctx, orderId)
  const ids = lines
    .filter((l) => l.state === 'sent' || l.state === 'draft')
    .flatMap((l) => l.menuItemId ?? [])
  return ids.length > 0 && (await alcoholicItems(ctx, ids)).size > 0
}

export async function carOfOrder(ctx: Ctx, orderId: string) {
  const row = await ofOrder(ctx, orderId)
  const phone = await taxi(ctx)
  return {
    car: row ? await view(ctx, row) : null,
    taxiPhone: phone && (await hadDrinks(ctx, orderId)) ? phone : null,
  }
}

export async function stayForOrder(ctx: Ctx, orderId: string): Promise<void> {
  const row = await ofOrder(ctx, orderId)
  if (row) await markCar(ctx, row.id, 'overnight')
}

export async function askForOrder(ctx: Ctx, orderId: string): Promise<void> {
  const row = await ofOrder(ctx, orderId)
  if (row) await markCar(ctx, row.id, 'asked')
}

export function carStatus(ctx: PublicCtx, branchId: string, token: string): Promise<CarStatus> {
  return forGuest(ctx, 'nightlife.valet', branchId, token, async (c, id) => {
    const car = await cars(c).where('id', '=', id).executeTakeFirstOrThrow()
    const [brand] = await listBrands(c)
    return {
      venueName: brand?.name ?? '',
      venueNameAr: brand?.nameAr ?? null,
      number: car.number,
      plate: car.plate,
      status: car.status as ValetStatus,
      taxiPhone: await taxi(c),
    }
  })
}

export function leaveCar(ctx: PublicCtx, branchId: string, token: string): Promise<{ ok: true }> {
  return forGuest(ctx, 'nightlife.valet', branchId, token, async (c, id) => {
    const car = await lockCar(c, id)
    if (car.status === 'returned') throw conflict('car_gone', 'This car has been given back')
    await markCar(c, id, 'overnight')
    return { ok: true as const }
  })
}

export function bringCar(ctx: PublicCtx, branchId: string, token: string): Promise<{ ok: true }> {
  return forGuest(ctx, 'nightlife.valet', branchId, token, async (c, id) => {
    const car = await lockCar(c, id)
    if (car.status === 'returned') throw conflict('car_gone', 'This car has been given back')
    await markCar(c, id, 'asked')
    return { ok: true as const }
  })
}
