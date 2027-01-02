import type { Popup } from '@mubinflow/contracts'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { createBranch, getBranch, updateBranch } from '../../identity/index.ts'
import { POPUP, requireVenue } from './venue.ts'

const COLUMNS = ['id', 'branchRef', 'name', 'day', 'place', 'open'] as const

export const listPopups = (ctx: Ctx): Promise<Popup[]> =>
  ctx.tx.selectFrom('segments.popup').select(COLUMNS).orderBy('day', 'desc').limit(100).execute()

const find = (ctx: Ctx, id: string) =>
  ctx.tx.selectFrom('segments.popup').select(COLUMNS).where('id', '=', id).executeTakeFirst()

/**
 * A branch of its own for the day, so its orders, drawer, stock and fees are kept apart and it runs on a phone's
 * connection like any cloud branch. Taken over from the truck or kitchen it sets out from.
 */
export async function openPopup(
  ctx: Ctx,
  id: string,
  input: { fromBranchId: string; day: string; place: string; emirate: string },
): Promise<Popup> {
  await ctx.lock(`segments.popup:${id}`)
  const before = await find(ctx, id)
  if (before) return before
  const from = await getBranch(ctx, input.fromBranchId)
  if (!from.venueTypes.some((t) => (POPUP as readonly string[]).includes(t))) {
    throw invalid('pack_off', 'This is not switched on for this kind of venue')
  }
  const name = `${input.place} ${input.day}`.slice(0, 120)
  const branch = await createBranch(ctx, {
    name,
    emirate: input.emirate as typeof from.emirate,
    zone: 'mainland',
    address: input.place,
    venueTypes: ['food_truck'],
    insideHotel: false,
    alcoholLicensed: false,
    shishaLicensed: false,
    closingHour: from.closingHour,
    tradeLicenceNo: from.tradeLicenceNo,
    status: 'active',
  })
  await ctx.tx
    .insertInto('segments.popup')
    .values({ id, companyId: ctx.companyId, branchRef: branch.id, name, day: input.day, place: input.place })
    .execute()
  await ctx.audit('segments.popup_opened', { entity: 'branch', entityId: branch.id, details: { name } })
  await ctx.live('segments', { branchId: null })
  return (await find(ctx, id)) as Popup
}

export async function closePopup(ctx: Ctx, id: string) {
  await ctx.lock(`segments.popup:${id}`)
  const popup = await find(ctx, id)
  if (!popup) throw notFound('Place')
  if (!popup.open) return { ok: true as const }
  const branch = await getBranch(ctx, popup.branchRef)
  const { id: _id, runMode: _run, ...values } = branch as typeof branch & { id: string; runMode?: string }
  await updateBranch(ctx, popup.branchRef, { ...values, status: 'closed' })
  await ctx.tx.updateTable('segments.popup').set({ open: false }).where('id', '=', id).execute()
  await ctx.audit('segments.popup_closed', { entity: 'branch', entityId: popup.branchRef })
  await ctx.live('segments', { branchId: null })
  return { ok: true as const }
}

const CASHLESS = 'segments.cashless'
const Cashless = z.object({ on: z.boolean() })

export const cashless = (ctx: Ctx) => ctx.setting(CASHLESS, Cashless, { on: false })

export async function saveCashless(ctx: Ctx, on: boolean): Promise<void> {
  await requireVenue(ctx, POPUP)
  await ctx.saveSetting(CASHLESS, { on })
  await ctx.audit('segments.cashless_set', { entity: 'branch', entityId: ctx.branch, details: { on } })
  await ctx.live('segments')
}

/** A stall with no float and nowhere safe to keep notes takes none. */
export async function assertTakesCash(ctx: Ctx, method: string): Promise<void> {
  if (method === 'cash' && (await cashless(ctx)).on) {
    throw conflict('cashless_here', 'This branch takes no cash')
  }
}
