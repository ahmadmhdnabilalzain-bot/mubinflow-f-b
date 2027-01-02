import type { BodyOf, GuestCall, GuestSettings, guestOrderingApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../../platform/context.ts'
import { conflict, notFound } from '../../../../platform/errors.ts'
import { listTables } from '../../../floor/index.ts'
import { LIMITS } from '../../domain/guest.ts'
import { requestBill } from '../orders.ts'
import { assertInCharge } from '../state.ts'
import { type Answer, recordRating, visitNames, visitOver } from './rating.ts'
import { shopSettings } from './shop.ts'
import {
  assertNotOver,
  blockedBy,
  GUEST_SETTINGS,
  guestPause,
  guestSettings,
  lockVisit,
  standing,
  todayCode,
  visitData,
} from './visit.ts'

/** A guest types the code on their table. A wrong one is counted, per phone and per table. */
export async function enterTableCode(
  ctx: Ctx,
  input: BodyOf<typeof guestOrderingApi.tableCode>,
): Promise<{ ok: boolean }> {
  await assertInCharge(ctx)
  const data = visitData(ctx)
  const visit = await lockVisit(ctx)
  if (data.tableId) await ctx.lock(`ordering.table_code:${data.tableId}`)
  const { tries } = await ctx.tx
    .selectFrom('ordering.guestVisit')
    .select((eb) => eb.fn.sum<number>('codeTries').as('tries'))
    .where('branchId', '=', ctx.branch)
    .where('tableId', '=', data.tableId)
    .where('startedAt', '>', new Date(ctx.now.getTime() - 24 * 3_600_000).toISOString())
    .executeTakeFirstOrThrow()
  await ctx.lock(`ordering.table_codes:${ctx.branch}`)
  const everywhere = await ctx.tx
    .selectFrom('ordering.guestVisit')
    .select((eb) => eb.fn.sum<number>('codeTries').as('tries'))
    .where('branchId', '=', ctx.branch)
    .where('startedAt', '>', new Date(ctx.now.getTime() - LIMITS.codeBranchHours * 3_600_000).toISOString())
    .executeTakeFirstOrThrow()
  if (
    visit.codeTries >= LIMITS.codeTries ||
    Number(tries) >= LIMITS.codeTriesPerTable ||
    Number(everywhere.tries) >= LIMITS.codeTriesPerBranch
  ) {
    throw conflict('code_locked', 'Too many wrong codes. Please ask our staff')
  }
  const ok = input.code === (await todayCode(ctx))
  await ctx.tx
    .updateTable('ordering.guestVisit')
    .set(ok ? { codeOk: true } : { codeTries: visit.codeTries + 1 })
    .where('id', '=', visit.id)
    .execute()
  return { ok }
}

/**
 * "Call the waiter", "the bill, please" and, quietly, "I am not happy", which only those who answer such guests see.
 * Asking twice is one call until somebody went.
 */
export async function callStaff(
  ctx: Ctx,
  { kind }: BodyOf<typeof guestOrderingApi.call>,
): Promise<{ ok: true }> {
  await assertInCharge(ctx)
  const data = visitData(ctx)
  if (!data.tableId) throw conflict('no_table', 'There is no table to come to')
  const visit = await lockVisit(ctx)
  await ctx.lock(`ordering.table:${data.tableId}`)
  const at = await standing(ctx, visit)
  assertNotOver(at)
  const wantsBill = kind !== 'waiter' && kind !== 'manager'
  const settings = await guestSettings(ctx)
  if ((kind === 'waiter' && !settings.callWaiter) || (kind === 'manager' && !settings.callManager)) {
    throw conflict('no_calls', 'Please catch the eye of our staff')
  }
  // Somebody at home with a photograph must not ask for another table's bill, or send the manager to it.
  if (kind !== 'waiter' && (await blockedBy(ctx, visit, at))) {
    throw conflict('table_code_needed', 'Please ask our staff')
  }
  const open = await ctx.tx
    .selectFrom('ordering.guestCall')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('tableId', '=', data.tableId)
    .where('kind', '=', kind)
    .where('doneAt', 'is', null)
    .executeTakeFirst()
  if (wantsBill && at.orderId) await requestBill(ctx, at.orderId)
  if (open) return { ok: true }
  const id = ctx.newId()
  await ctx.tx
    .insertInto('ordering.guestCall')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      visitId: visit.id,
      tableId: data.tableId,
      orderId: at.orderId,
      kind,
      at: ctx.now.toISOString(),
    })
    .execute()
  const table = data.tableName ?? ''
  await ctx.notify({
    ...(kind === 'manager'
      ? {
          kind: 'ordering.guest_unhappy',
          permission: 'ordering.answer_unhappy',
          severity: 'warning' as const,
          away: {
            en: `A guest at table ${table} is not happy and asks for the manager.`,
            ar: `ضيف على الطاولة ${table} غير راضٍ ويطلب المدير.`,
          },
        }
      : {
          kind: kind === 'waiter' ? 'ordering.guest_call' : 'ordering.guest_bill',
          permission: 'ordering.take_orders',
        }),
    params: { table },
    link: at.orderId ? `/pos/order/${at.orderId}` : '/pos',
    dedupeKey: `ordering.guest_call:${id}`,
  })
  await ctx.live('ordering', { id })
  await ctx.live('ordering.calls', { id })
  return { ok: true }
}

/** How was it? Asked of a phone whose bill was paid. */
export async function rateVisit(ctx: Ctx, answer: Answer): Promise<{ ok: true; reviewUrl: string | null }> {
  await assertInCharge(ctx)
  const visit = await lockVisit(ctx)
  if (!visit.orderId || !(await visitOver(ctx, visit.orderId))) {
    throw conflict('not_rated_yet', 'Tell us once you have had your food')
  }
  return recordRating(ctx, await visitNames(ctx, visit), answer, {
    guestId: visit.guestId,
    invoiceId: null,
    source: 'table_order',
  })
}

export async function desk(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('ordering.guestCall')
    .select(['id', 'kind', 'tableId', 'orderId', 'at'])
    .where('branchId', '=', ctx.branch)
    .where('doneAt', 'is', null)
    // Yesterday's calls are nobody's business any more.
    .where('at', '>', new Date(ctx.now.getTime() - 3 * 3_600_000).toISOString())
    // An unhappy guest is for the manager alone: the waiter may be what they are unhappy about.
    .$if(!ctx.can('ordering.answer_unhappy'), (q) => q.where('kind', '!=', 'manager'))
    .orderBy('at')
    .execute()
  const names = new Map(rows.length ? (await listTables(ctx)).map((t) => [t.id, t.name]) : [])
  const settings = await guestSettings(ctx)
  const shop = await shopSettings(ctx)
  const pause = await guestPause(ctx)
  const used = await ctx.tx
    .selectFrom('ordering.guestVisit')
    .select('place')
    .distinct()
    .where('branchId', '=', ctx.branch)
    .where('startedAt', '>', new Date(ctx.now.getTime() - 30 * 86_400_000).toISOString())
    .execute()
  const way = (place: 'table' | 'kiosk') =>
    pause[place] ? ('paused' as const) : used.some((u) => u.place === place) ? ('open' as const) : null
  return {
    tables: way('table'),
    kiosk: way('kiosk'),
    calls: rows.map(
      (r): GuestCall => ({
        id: r.id,
        kind: r.kind,
        tableName: names.get(r.tableId) ?? '',
        orderId: r.orderId,
        at: r.at,
      }),
    ),
    todayCode: settings.tableCheck === 'daily_code' ? await todayCode(ctx) : null,
    shop: !shop.enabled
      ? ('off' as const)
      : shop.paused
        ? ('paused' as const)
        : shop.busy
          ? ('busy' as const)
          : ('open' as const),
  }
}

export async function answerCall(ctx: Ctx, id: string): Promise<{ ok: true }> {
  await assertInCharge(ctx)
  const done = await ctx.tx
    .updateTable('ordering.guestCall')
    .set({ doneAt: ctx.now.toISOString(), doneBy: ctx.actor.name })
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .$if(!ctx.can('ordering.answer_unhappy'), (q) => q.where('kind', '!=', 'manager'))
    .returning('id')
    .executeTakeFirst()
  if (!done) throw notFound('Call')
  await ctx.live('ordering', { id })
  await ctx.live('ordering.calls', { id })
  return { ok: true }
}

export async function getGuestSettings(ctx: Ctx) {
  return { ...(await guestSettings(ctx)), todayCode: await todayCode(ctx) }
}

export async function saveGuestSettings(ctx: Ctx, settings: GuestSettings): Promise<{ ok: true }> {
  await ctx.saveSetting(GUEST_SETTINGS, settings, ctx.branch)
  await ctx.audit('ordering.guest_settings_changed', {
    entity: 'branch',
    entityId: ctx.branch,
    details: { tableCheck: settings.tableCheck, mode: settings.defaultMode },
  })
  await ctx.live('ordering')
  await ctx.live('ordering.calls')
  return { ok: true }
}
