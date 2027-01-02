import type {
  BottleInput,
  CloakInput,
  CloakTicket,
  CoatStatus,
  LostClose,
  LostInput,
} from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import type { PublicCtx } from '../../../platform/http.ts'
import { listBrands } from '../../identity/index.ts'
import { forGuest, linkToken } from './guest-link.ts'
import { guestPhone } from './privacy.ts'
import { readSettings, tradingDay } from './shared.ts'

const ticket = async (
  ctx: Ctx,
  r: {
    id: string
    number: number
    businessDate: string
    items: number
    note: string | null
    wristband: string | null
    place: string | null
    outAt: string
    returnedAt: string | null
  },
): Promise<CloakTicket> => ({
  id: r.id,
  number: r.number,
  businessDay: r.businessDate,
  items: r.items,
  note: r.note,
  wristband: r.wristband,
  place: r.place,
  url: `${ctx.services.guestUrl()}/coat/${ctx.branch}/${await linkToken(ctx, 'nightlife.cloak', r.id)}`,
  outAt: r.outAt,
  returnedAt: r.returnedAt,
})

const cloakRows = (ctx: Ctx) =>
  ctx.tx.selectFrom('nightlife.cloak').selectAll().where('branchId', '=', ctx.branch)

export async function cloakList(ctx: Ctx): Promise<CloakTicket[]> {
  const day = await tradingDay(ctx)
  const rows = await cloakRows(ctx)
    .where((eb) => eb.or([eb('businessDate', '=', day), eb('returnedAt', 'is', null)]))
    .orderBy('businessDate', 'desc')
    .orderBy('number', 'desc')
    .limit(500)
    .execute()
  return Promise.all(rows.map((r) => ticket(ctx, r)))
}

export async function takeCoat(ctx: Ctx, input: z.output<typeof CloakInput>): Promise<CloakTicket> {
  const day = await tradingDay(ctx)
  const row = await ctx.tx
    .insertInto('nightlife.cloak')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      businessDate: day,
      number: await ctx.nextNumber(`nightlife.cloak.${day}`),
      items: input.items,
      note: input.note || null,
      wristband: input.wristband || null,
      place: input.place || null,
      outAt: ctx.now.toISOString(),
    })
    .returningAll()
    .executeTakeFirstOrThrow()
  await ctx.live('nightlife')
  return ticket(ctx, row)
}

export function coatStatus(ctx: PublicCtx, branchId: string, token: string): Promise<CoatStatus> {
  return forGuest(ctx, 'nightlife.cloak', branchId, token, async (c, id) => {
    const coat = await cloakRows(c).where('id', '=', id).executeTakeFirstOrThrow()
    const [brand] = await listBrands(c)
    return {
      venueName: brand?.name ?? '',
      venueNameAr: brand?.nameAr ?? null,
      number: coat.number,
      items: coat.items,
      handedBack: coat.returnedAt !== null,
    }
  })
}

export async function returnCoat(ctx: Ctx, id: string): Promise<void> {
  const done = await ctx.tx
    .updateTable('nightlife.cloak')
    .set({ returnedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .where('returnedAt', 'is', null)
    .returning('id')
    .executeTakeFirst()
  if (!done) throw conflict('already_returned', 'This ticket was already handed back')
  await ctx.live('nightlife')
}

export async function lostList(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('nightlife.lostItem')
    .select(['id', 'description', 'place', 'foundAt', 'state', 'claimedBy'])
    .where('branchId', '=', ctx.branch)
    .orderBy('foundAt', 'desc')
    .limit(300)
    .execute()
  return rows.map((r) => ({ ...r, state: r.state as 'held' | 'returned' | 'discarded' }))
}

export async function found(ctx: Ctx, input: z.output<typeof LostInput>): Promise<void> {
  await ctx.tx
    .insertInto('nightlife.lostItem')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      description: input.description,
      place: input.place || null,
      foundAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.live('nightlife')
}

export async function closeLost(ctx: Ctx, id: string, input: z.output<typeof LostClose>): Promise<void> {
  const done = await ctx.tx
    .updateTable('nightlife.lostItem')
    .set({ state: input.state, claimedBy: input.claimedBy || null, closedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .where('state', '=', 'held')
    .returning('id')
    .executeTakeFirst()
  if (!done) throw notFound('Item')
  await ctx.audit('nightlife.lost_closed', { entity: 'lost', entityId: id, details: { state: input.state } })
  await ctx.live('nightlife')
}

export async function bottleList(ctx: Ctx) {
  const today = localDate(ctx.now)
  const rows = await ctx.tx
    .selectFrom('nightlife.bottle')
    .select(['id', 'guestName', 'phone', 'itemName', 'levelPct', 'place', 'storedAt', 'expiresOn', 'state'])
    .where('branchId', '=', ctx.branch)
    .orderBy('state', 'desc')
    .orderBy('expiresOn')
    .limit(500)
    .execute()
  return rows.map((r) => ({
    ...r,
    phone: guestPhone(ctx, r.phone),
    state: r.state as 'stored' | 'returned' | 'discarded',
    expired: r.state === 'stored' && r.expiresOn < today,
  }))
}

export async function storeBottle(ctx: Ctx, input: z.output<typeof BottleInput>): Promise<void> {
  const { bottleDays } = await readSettings(ctx)
  const id = ctx.newId()
  await ctx.tx
    .insertInto('nightlife.bottle')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      guestName: input.guestName,
      phone: input.phone || null,
      itemName: input.itemName,
      levelPct: input.levelPct,
      place: input.place || null,
      storedAt: ctx.now.toISOString(),
      expiresOn: addDays(localDate(ctx.now), bottleDays),
    })
    .execute()
  await ctx.audit('nightlife.bottle_stored', {
    entity: 'bottle',
    entityId: id,
    details: { item: input.itemName },
  })
  await ctx.live('nightlife')
}

export async function closeBottle(ctx: Ctx, id: string, state: 'returned' | 'discarded'): Promise<void> {
  const done = await ctx.tx
    .updateTable('nightlife.bottle')
    .set({ state, closedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .where('state', '=', 'stored')
    .returning('itemName')
    .executeTakeFirst()
  if (!done) throw notFound('Bottle')
  await ctx.audit(`nightlife.bottle_${state}`, {
    entity: 'bottle',
    entityId: id,
    details: { item: done.itemName },
  })
  await ctx.live('nightlife')
}
