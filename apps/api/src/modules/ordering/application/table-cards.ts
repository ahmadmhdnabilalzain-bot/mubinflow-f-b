/**
 * A card on a table promises what a phone there can do. The words follow the switches, and what each printed card
 * said is kept, so that a changed switch can name the cards that are no longer true.
 */
import type { TableCards } from '@mubinflow/contracts'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { listTables } from '../../floor/index.ts'
import { onlinePaymentsOn } from '../../payments/index.ts'
import { ordersByPhone, paysByPhone } from '../domain/guest.ts'
import { guestSettings } from './guest/visit.ts'

const PRINTED = 'ordering.printed_cards'
/** By table id: what its card said. */
const Printed = z.record(z.string(), z.object({ order: z.boolean(), pay: z.boolean() }))

export async function tableCards(ctx: Ctx): Promise<TableCards> {
  const settings = await guestSettings(ctx)
  const online = await onlinePaymentsOn(ctx)
  const printed = await ctx.setting(PRINTED, Printed, {})
  let payOff = false
  const cards = (await listTables(ctx)).map((table) => {
    const mode = settings.areaModes[table.areaId] ?? settings.defaultMode
    payOff ||= paysByPhone(mode) && !online
    const now = { order: ordersByPhone(mode), pay: paysByPhone(mode) && online }
    const said = printed[table.id]
    const outdated = said !== undefined && (said.order !== now.order || said.pay !== now.pay)
    return { tableId: table.id, name: table.name, ...now, outdated }
  })
  return { payOff, cards }
}

export async function noteCardsPrinted(ctx: Ctx, tableIds: readonly string[]): Promise<{ ok: true }> {
  await ctx.lock(`${PRINTED}:${ctx.branch}`)
  const now = new Map((await tableCards(ctx)).cards.map((c) => [c.tableId, { order: c.order, pay: c.pay }]))
  const printed = { ...(await ctx.setting(PRINTED, Printed, {})) }
  for (const id of tableIds) {
    const card = now.get(id)
    if (card) printed[id] = card
  }
  await ctx.saveSetting(PRINTED, printed, ctx.branch)
  await ctx.live('ordering')
  return { ok: true }
}
