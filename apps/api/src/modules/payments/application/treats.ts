/**
 * Treat a friend (E51). The money is an ordinary deposit under the treat's id, so the till takes it off the friend's
 * bill, the books hold it as money owed, and the company's own choice about a tax invoice for money taken ahead
 * applies. What is refused or runs out goes back to the card that paid: nothing is kept by forgetting.
 */
import type {
  TreatBought,
  TreatGift,
  TreatInput,
  TreatItem,
  TreatPage,
  TreatSettings,
  TreatSettingsView,
  TreatState,
} from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { json, withSystem } from '../../../platform/db.ts'
import { AppError, conflict, invalid, notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { assertSelling, getBranch, listBrands } from '../../identity/index.ts'
import { menuFor } from '../../ordering/index.ts'
import { activeAccount } from './account.ts'
import { linkKey } from './address-key.ts'
import { lockDeposit, openDeposits } from './deposits.ts'
import { onlinePayment, startOnlinePayment } from './online.ts'
import { returnOnlineDeposit } from './refunds.ts'
import { treatCode } from './treat-detail.ts'

const DAYS = 30

const settingsRow = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('payments.giftPage')
    .select(['treats', 'treatDays'])
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()

export async function treatSettings(ctx: Ctx): Promise<TreatSettingsView> {
  const row = await settingsRow(ctx)
  return {
    online: row?.treats ?? false,
    days: row?.treatDays ?? DAYS,
    url: `${ctx.services.guestUrl()}/treat/${ctx.branch}`,
    payable: !!(await activeAccount(ctx)),
  }
}

export async function saveTreatSettings(ctx: Ctx, input: TreatSettings): Promise<TreatSettingsView> {
  if (input.online && !(await activeAccount(ctx))) {
    throw invalid('online_payments_off', 'Online payment is not set up')
  }
  const values = { treats: input.online, treatDays: input.days }
  await ctx.tx
    .insertInto('payments.giftPage')
    .values({ id: ctx.newId(), companyId: ctx.companyId, branchId: ctx.branch, ...values })
    .onConflict((c) => c.columns(['companyId', 'branchId']).doUpdateSet(values))
    .execute()
  await ctx.audit('payments.treats_saved', { details: input })
  await ctx.live('payments')
  return treatSettings(ctx)
}

/** Runs for a guest in the company that owns the branch. A branch without the page looks like no page at all. */
async function forGuest<T>(ctx: PublicCtx, branchId: string, work: (c: Ctx) => Promise<T>): Promise<T> {
  const row = await withSystem(ctx.services.db, (tx) =>
    tx
      .selectFrom('payments.giftPage')
      .select('companyId')
      .where('branchId', '=', branchId)
      .executeTakeFirst(),
  )
  if (!row) throw notFound('Treat page')
  const actor = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Treat a friend' }
  return runAs(ctx.services, { companyId: row.companyId, branchId, actor }, work)
}

const venue = async (ctx: Ctx) => {
  const branch = await getBranch(ctx, ctx.branch)
  const [brand] = await listBrands(ctx)
  return {
    venueName: brand?.name ?? branch.name,
    venueNameAr: brand?.nameAr ?? null,
    branchName: branch.name,
    branchNameAr: branch.nameAr,
    brand: { logoFileId: brand?.logoFileId ?? null, color: brand?.color ?? null },
  }
}

/** Dishes with one price and nothing to choose, from the online menu: it has no alcohol or shisha on it. */
async function onOffer(ctx: Ctx) {
  const menu = await menuFor(ctx, 'shop')
  const listed = new Set(menu.sections.flatMap((s) => s.itemIds))
  return menu.items.filter(
    (i) =>
      listed.has(i.id) &&
      !i.askStaff &&
      i.priceFils > 0 &&
      i.comboSteps.length === 0 &&
      i.groups.every((g) => g.min === 0 || g.options.some((o) => o.isDefault)),
  )
}

async function open(ctx: Ctx) {
  const row = await settingsRow(ctx)
  const branch = await getBranch(ctx, ctx.branch)
  if (!row?.treats || branch.status !== 'active' || !(await activeAccount(ctx))) {
    throw notFound('Treat page')
  }
  return row
}

const lastDay = (ctx: Ctx, days: number) => addDays(localDate(ctx.now), days)

export function treatPage(ctx: PublicCtx, branchId: string): Promise<TreatPage> {
  return forGuest(ctx, branchId, async (c) => {
    const { treatDays } = await open(c)
    return {
      ...(await venue(c)),
      items: (await onOffer(c)).map((i) => ({
        id: i.id,
        name: i.name,
        nameAr: i.nameAr,
        priceFils: i.priceFils,
      })),
      usableUntil: lastDay(c, treatDays),
    }
  })
}

const treatRow = (ctx: Ctx, id: string) =>
  ctx.tx
    .selectFrom('payments.treat')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()

/**
 * A treat's money is found by its id, so the id is one no caller can choose: the phone's own request id could be
 * that of a booking, and what was paid for the booking would then be the treat's to give back.
 */
async function treatId(ctx: Ctx, requestId: string): Promise<string> {
  const h = await ctx.keyedHash(`payments.treat:${ctx.branch}:${requestId}`)
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}

const sameItems = (a: unknown, b: TreatItem[]) => {
  const of = (items: TreatItem[]) =>
    items
      .map((i) => `${i.menuItemId}:${i.qty}`)
      .sort()
      .join()
  return of(a as TreatItem[]) === of(b)
}

export function buyTreat(
  ctx: PublicCtx,
  branchId: string,
  input: z.output<typeof TreatInput>,
): Promise<{ payUrl: string }> {
  return forGuest(ctx, branchId, async (c) => {
    const { treatDays } = await open(c)
    await assertSelling(c)
    const id = await treatId(c, input.requestId)
    await c.lock(`payments.treat:${id}`)
    const before = await treatRow(c, id)
    if (before && (await held(c, id)) !== null) {
      throw conflict('check_paid', 'This is already paid')
    }
    const offered = new Map((await onOffer(c)).map((i) => [i.id, i]))
    const items: TreatItem[] = input.items.map(({ menuItemId, qty }) => {
      const item = offered.get(menuItemId)
      if (!item) throw conflict('not_sold_here', 'This is not sold here')
      return { menuItemId, name: item.name, nameAr: item.nameAr, qty, unitFils: item.priceFils }
    })
    const words = {
      buyerName: input.buyerName,
      friendName: input.friendName,
      note: input.note || null,
      items: json(items),
      amountFils: items.reduce((s, i) => s + i.qty * i.unitFils, 0),
      language: input.language,
      expiresOn: lastDay(c, treatDays),
    }
    // A page already open may still be paid, so what it is for does not change under it.
    if (before && (before.amountFils !== words.amountFils || !sameItems(before.items, items))) {
      throw conflict('treat_changed', 'You changed what you chose. Send it again')
    }
    await c.tx
      .insertInto('payments.treat')
      .values({
        id,
        companyId: c.companyId,
        branchId: c.branch,
        createdAt: c.now.toISOString(),
        ...words,
      })
      .onConflict((oc) => oc.column('id').doUpdateSet(words))
      .execute()
    const { paymentId, payUrl } = await startOnlinePayment(c, {
      purpose: 'deposit',
      reference: id,
      amountFils: words.amountFils,
      tipFils: 0,
      returnPath: `/treat/${c.branch}?treat=${input.requestId}`,
      language: input.language,
    })
    await c.tx.updateTable('payments.treat').set({ paymentId }).where('id', '=', id).execute()
    return { payUrl }
  })
}

/** What is left of a treat's money, or null when none has arrived. */
async function held(ctx: Ctx, treatId: string): Promise<number | null> {
  const taken = await ctx.tx
    .selectFrom('payments.payment')
    .select('id')
    .where('referenceId', '=', treatId)
    .where('purpose', '=', 'deposit')
    .executeTakeFirst()
  if (!taken) return null
  return (await openDeposits(ctx, taken.id))[0]?.leftFils ?? 0
}

type Row = NonNullable<Awaited<ReturnType<typeof treatRow>>>

async function about(ctx: Ctx, row: Row) {
  let left = await held(ctx, row.id)
  let failed = false
  if (left === null && row.paymentId) {
    // Asks the payment company when nothing has been heard, which may bring the money in right now.
    failed = (await onlinePayment(ctx, row.paymentId)).state === 'failed'
    left = await held(ctx, row.id)
  }
  const state: TreatState =
    left === null
      ? failed
        ? 'failed'
        : 'waiting'
      : ((row.returnedWhy as 'refused' | 'expired' | null) ?? (left > 0 ? 'open' : 'used'))
  return {
    state,
    buyerName: row.buyerName,
    friendName: row.friendName,
    note: row.note,
    items: row.items as unknown as TreatItem[],
    amountFils: row.amountFils,
    leftFils: row.returnedWhy ? 0 : (left ?? 0),
    usableUntil: row.expiresOn,
  }
}

/** The part of the friend's link that only we can make: the treat's id and a key for it. */
const tokenOf = async (ctx: Ctx, id: string) => `${id}.${await linkKey(ctx, id)}`

async function behind(ctx: Ctx, token: string): Promise<Row> {
  const [id = ''] = token.split('.')
  const row = /^[0-9a-f-]{36}$/i.test(id) ? await treatRow(ctx, id) : undefined
  if (!row || (await tokenOf(ctx, row.id)) !== token) throw notFound('Treat')
  return row
}

export function treatBought(ctx: PublicCtx, branchId: string, requestId: string): Promise<TreatBought> {
  return forGuest(ctx, branchId, async (c) => {
    const id = await treatId(c, requestId)
    const row = await treatRow(c, id)
    if (!row?.paymentId) throw notFound('Treat')
    const seen = await about(c, row)
    return {
      ...seen,
      giftUrl:
        seen.state === 'open'
          ? `${c.services.guestUrl()}/treat/${c.branch}?gift=${await tokenOf(c, id)}`
          : null,
    }
  })
}

export function treatGift(ctx: PublicCtx, branchId: string, token: string): Promise<TreatGift> {
  return forGuest(ctx, branchId, async (c) => {
    const row = await behind(c, token)
    const seen = await about(c, row)
    // Nothing to show a friend until the money is there.
    if (seen.state === 'waiting' || seen.state === 'failed') throw notFound('Treat')
    return { ...(await venue(c)), ...seen, code: await treatCode(c, row.id) }
  })
}

/** Sends what is left back the way it came and notes why. Safe to do again. */
async function sendBack(ctx: Ctx, id: string, why: 'refused' | 'expired'): Promise<boolean> {
  const taken = await ctx.tx
    .selectFrom('payments.payment')
    .select('id')
    .where('referenceId', '=', id)
    .where('purpose', '=', 'deposit')
    .executeTakeFirst()
  if (!taken) return false
  await lockDeposit(ctx, taken.id)
  const left = (await openDeposits(ctx, taken.id))[0]?.leftFils ?? 0
  if (left <= 0) return false
  const requestId = (
    await sql<{ id: string }>`select platform.stable_id(${id}::text, 'treat_back') as id`.execute(ctx.tx)
  ).rows[0]?.id as string
  await sql`savepoint treat_back`.execute(ctx.tx)
  try {
    const sent = await returnOnlineDeposit(ctx, taken.id, left, {
      requestId,
      reason: why === 'refused' ? 'The friend said no thank you' : 'The treat was not used in time',
    })
    if (!sent) throw conflict('refund_refused', 'The payment company refused the refund')
    await sql`release savepoint treat_back`.execute(ctx.tx)
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    await sql`rollback to savepoint treat_back`.execute(ctx.tx)
    return false
  }
  await ctx.tx.updateTable('payments.treat').set({ returnedWhy: why }).where('id', '=', id).execute()
  await ctx.audit('payments.treat_returned', {
    entity: 'payment',
    entityId: taken.id,
    details: { why, left },
  })
  await ctx.live('payments')
  return true
}

export function refuseTreat(ctx: PublicCtx, branchId: string, token: string): Promise<{ ok: true }> {
  return forGuest(ctx, branchId, async (c) => {
    const row = await behind(c, token)
    await c.lock(`payments.treat:${row.id}`)
    const seen = await about(c, (await treatRow(c, row.id)) as Row)
    if (seen.state === 'refused') return { ok: true as const }
    if (seen.state !== 'open') throw conflict('nothing_left', 'Nothing is left to give back')
    if (!(await sendBack(c, row.id, 'refused'))) {
      throw new AppError(502, 'gateway_unreachable', 'The payment company did not answer. Try again')
    }
    return { ok: true as const }
  })
}

/** Treats past their last day: the money goes back by itself. What the company will not take is told to staff. */
export async function expireTreats(ctx: Ctx): Promise<void> {
  const due = await ctx.tx
    .selectFrom('payments.treat as t')
    .innerJoin('payments.payment as p', (join) =>
      join.onRef('p.referenceId', '=', 't.id').on('p.purpose', '=', 'deposit'),
    )
    .select(['t.id', 't.friendName', 't.amountFils', 'p.id as depositId'])
    .where('t.branchId', '=', ctx.branch)
    .where('t.returnedWhy', 'is', null)
    .where('t.expiresOn', '<', localDate(ctx.now))
    .execute()
  for (const treat of due) {
    if ((await openDeposits(ctx, treat.depositId))[0] === undefined) continue
    if (await sendBack(ctx, treat.id, 'expired')) continue
    await ctx.notify({
      kind: 'payments.treat_to_return',
      severity: 'warning',
      permission: 'payments.refund',
      params: { name: treat.friendName, amountFils: treat.amountFils },
      link: '/pos/deposits',
      dedupeKey: `payments.treat_return:${treat.id}`,
    })
  }
}
