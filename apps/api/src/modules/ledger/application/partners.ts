import type {
  BodyOf,
  Partner,
  PartnerMonth,
  PartnerStatement,
  Partners,
  partnersApi,
} from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { listNames } from '../../identity/index.ts'
import { CHART } from '../domain/chart.ts'
import { monthsFrom, nextMonth, overShared, shareHeld, splitProfit } from '../domain/partners.ts'
import { accountIds } from './accounts.ts'
import { lockedThrough, reverse, writeEntry } from './journal.ts'
import { balances, today } from './reports.ts'

const firstDay = (month: string) => `${month}-01`
const monthOf = (day: string) => day.slice(0, 7)

async function everyPartner(ctx: Ctx) {
  const partners = await ctx.tx.selectFrom('ledger.partner').selectAll().orderBy('id').execute()
  const shares = await ctx.tx.selectFrom('ledger.partnerShare').selectAll().execute()
  return partners.map((p) => ({
    id: p.id,
    name: p.name,
    userId: p.userId,
    fromMonth: monthOf(p.fromMonth),
    endedMonth: p.endedMonth ? monthOf(p.endedMonth) : null,
    shares: shares
      .filter((s) => s.partnerId === p.id)
      .map((s) => ({ fromMonth: monthOf(s.fromMonth), shareBp: s.shareBp, setAt: `${s.setAt} ${s.id}` })),
  }))
}
type Holder = Awaited<ReturnType<typeof everyPartner>>[number]

/** What the whole business earned or lost in each of these months, from the books. */
async function profits(ctx: Ctx, months: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  for (const month of months) {
    const list = await balances(ctx, { from: firstDay(month), to: addDays(firstDay(nextMonth(month)), -1) })
    out.set(
      month,
      list
        .filter((b) => b.type === 'income' || b.type === 'expense')
        .reduce((s, b) => s + b.credit - b.debit, 0),
    )
  }
  return out
}

const paymentRows = (ctx: Ctx) =>
  ctx.tx.selectFrom('ledger.partnerPayment').selectAll().orderBy('date').orderBy('id').execute()
type Payment = Awaited<ReturnType<typeof paymentRows>>[number]

/** One partner's months, from the month they joined to `to`. */
function monthsOf(
  partner: Holder,
  all: readonly Holder[],
  profit: Map<string, number>,
  payments: readonly Payment[],
  to: string,
): PartnerMonth[] {
  let balance = 0
  return monthsFrom(partner.fromMonth, to).map((month) => {
    const profitFils = profit.get(month) ?? 0
    const shares = all.map((p) => shareHeld(p, month))
    const parts = splitProfit(profitFils, shares)
    const at = all.findIndex((p) => p.id === partner.id)
    const of = (kind: string) =>
      payments
        .filter(
          (x) => x.partnerId === partner.id && !x.cancelled && x.kind === kind && monthOf(x.date) === month,
        )
        .reduce((s, x) => s + x.amountFils, 0)
    const paidOutFils = of('paid_out')
    const shareFils = parts[at] ?? 0
    balance += shareFils - paidOutFils
    return {
      month,
      profitFils,
      shareBp: shares[at] ?? 0,
      shareFils,
      paidOutFils,
      putInFils: of('put_in'),
      balanceFils: balance,
    }
  })
}

const earliest = (partners: readonly Holder[]) => partners.map((p) => p.fromMonth).sort()[0]

export async function listPartners(ctx: Ctx): Promise<Partners> {
  const all = await everyPartner(ctx)
  const now = monthOf(await today(ctx))
  const start = earliest(all)
  const profit = start ? await profits(ctx, monthsFrom(start, now)) : new Map<string, number>()
  const payments = await paymentRows(ctx)
  const people = await listNames(ctx)
  const name = new Map(people.map((p) => [p.id, p.name]))
  const partners: Partner[] = all.map((p) => ({
    id: p.id,
    name: p.name,
    userId: p.userId,
    userName: p.userId ? (name.get(p.userId) ?? null) : null,
    fromMonth: p.fromMonth,
    endedMonth: p.endedMonth,
    shareBp: shareHeld(p, now),
    balanceFils: monthsOf(p, all, profit, payments, now).at(-1)?.balanceFils ?? 0,
  }))
  await accountIds(ctx)
  const drawings = (await balances(ctx, {})).find((b) => b.code === CHART.owner_drawings.code)
  const assigned = payments
    .filter((x) => x.kind === 'paid_out' && !x.cancelled)
    .reduce((s, x) => s + x.amountFils, 0)
  return {
    partners,
    sharedBp: partners.reduce((s, p) => s + p.shareBp, 0),
    unassignedOutFils: (drawings ? drawings.debit - drawings.credit : 0) - assigned,
    users: people.filter((p) => p.active).map(({ id, name }) => ({ id, name })),
  }
}

async function checkShares(ctx: Ctx, changed: Holder, since: string) {
  const others = (await everyPartner(ctx)).filter((p) => p.id !== changed.id)
  if (overShared([...others, changed], since)) {
    throw invalid('partner_shares_over', 'Together the partners would hold more than the whole business')
  }
}

async function checkUser(ctx: Ctx, userId: string | null | undefined) {
  if (userId && !(await listNames(ctx)).some((p) => p.id === userId)) {
    throw invalid('unknown_person', 'Choose a person who works here')
  }
}

export async function addPartner(ctx: Ctx, input: BodyOf<typeof partnersApi.add>) {
  await checkUser(ctx, input.userId)
  // One at a time, so that two people cannot each give away the same part.
  await ctx.lock('ledger.partners')
  const id = ctx.newId()
  const share = { fromMonth: input.fromMonth, shareBp: input.shareBp, setAt: ctx.now.toISOString() }
  await checkShares(
    ctx,
    { id, name: input.name, userId: null, fromMonth: input.fromMonth, endedMonth: null, shares: [share] },
    input.fromMonth,
  )
  await ctx.tx
    .insertInto('ledger.partner')
    .values({
      id,
      companyId: ctx.companyId,
      name: input.name,
      userId: input.userId ?? null,
      fromMonth: firstDay(input.fromMonth),
    })
    .execute()
  await addShare(ctx, id, input.fromMonth, input.shareBp)
  await ctx.audit('ledger.partner_added', {
    entity: 'partner',
    entityId: id,
    details: { name: input.name, shareBp: input.shareBp },
  })
  await ctx.live('ledger')
  return { id }
}

async function addShare(ctx: Ctx, partnerId: string, month: string, shareBp: number) {
  await ctx.tx
    .insertInto('ledger.partnerShare')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      partnerId,
      fromMonth: firstDay(month),
      shareBp,
      setByName: ctx.actor.name,
      setAt: ctx.now.toISOString(),
    })
    .execute()
}

async function partnerOf(ctx: Ctx, id: string) {
  const found = (await everyPartner(ctx)).find((p) => p.id === id)
  if (!found) throw notFound('Partner')
  return found
}

export async function changePartner(ctx: Ctx, id: string, body: BodyOf<typeof partnersApi.change>) {
  await checkUser(ctx, body.userId)
  await ctx.lock('ledger.partners')
  const partner = await partnerOf(ctx, id)
  if (body.endedMonth && body.endedMonth < partner.fromMonth) {
    throw invalid('partner_ends_early', 'The last month cannot be before the first')
  }
  await checkShares(ctx, { ...partner, endedMonth: body.endedMonth }, partner.fromMonth)
  await ctx.tx
    .updateTable('ledger.partner')
    .set({
      name: body.name,
      userId: body.userId,
      endedMonth: body.endedMonth ? firstDay(body.endedMonth) : null,
    })
    .where('id', '=', id)
    .execute()
  await ctx.audit('ledger.partner_changed', { entity: 'partner', entityId: id, details: body })
  await ctx.live('ledger')
  return { ok: true as const }
}

export async function setShare(ctx: Ctx, id: string, body: BodyOf<typeof partnersApi.share>) {
  await ctx.lock('ledger.partners')
  const partner = await partnerOf(ctx, id)
  if (body.fromMonth < partner.fromMonth) {
    throw invalid('partner_ends_early', 'The last month cannot be before the first')
  }
  const share = { fromMonth: body.fromMonth, shareBp: body.shareBp, setAt: `${ctx.now.toISOString()} z` }
  await checkShares(ctx, { ...partner, shares: [...partner.shares, share] }, body.fromMonth)
  // A month whose books are closed keeps what was shared.
  const closed = await lockedThrough(ctx)
  if (closed && firstDay(body.fromMonth) <= closed) {
    throw invalid('partner_month_closed', 'The books of that month are closed')
  }
  await addShare(ctx, id, body.fromMonth, body.shareBp)
  await ctx.audit('ledger.partner_share_set', { entity: 'partner', entityId: id, details: body })
  await ctx.live('ledger')
  return { ok: true as const }
}

export async function payPartner(ctx: Ctx, id: string, body: BodyOf<typeof partnersApi.pay>) {
  const partner = await partnerOf(ctx, id)
  if (body.date > (await today(ctx))) throw invalid('date_in_future', 'The date cannot be in the future')
  const ids = await accountIds(ctx)
  const paymentId = ctx.newId()
  const out = body.kind === 'paid_out'
  const entryId = await writeEntry(
    ctx,
    {
      sourceType: 'partner',
      sourceKey: paymentId,
      date: body.date,
      memoKey: out ? 'partner_out' : 'partner_in',
      memo: { name: partner.name },
      note: body.note ?? null,
      branchId: null,
      lines: out
        ? [
            { accountId: ids.owner_drawings, fils: body.amountFils },
            { accountId: ids[body.money], fils: -body.amountFils },
          ]
        : [
            { accountId: ids[body.money], fils: body.amountFils },
            { accountId: ids.owner_capital, fils: -body.amountFils },
          ],
    },
    true,
  )
  await ctx.tx
    .insertInto('ledger.partnerPayment')
    .values({
      id: paymentId,
      companyId: ctx.companyId,
      partnerId: id,
      date: body.date,
      kind: body.kind,
      amountFils: body.amountFils,
      money: body.money,
      note: body.note || null,
      entryId: entryId as string,
      recordedByName: ctx.actor.name,
    })
    .execute()
  await ctx.audit('ledger.partner_paid', {
    entity: 'partner',
    entityId: id,
    details: { kind: body.kind, amountFils: body.amountFils },
  })
  await ctx.live('ledger')
  return { ok: true as const }
}

export async function cancelPartnerPayment(ctx: Ctx, id: string, unmatch = false) {
  const payment = await ctx.tx
    .selectFrom('ledger.partnerPayment')
    .select(['entryId', 'cancelled'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!payment) throw notFound('Payment')
  if (payment.cancelled) throw conflict('already_cancelled', 'This is cancelled already')
  await reverse(ctx, payment.entryId, await today(ctx), unmatch)
  await ctx.tx.updateTable('ledger.partnerPayment').set({ cancelled: true }).where('id', '=', id).execute()
  await ctx.audit('ledger.partner_payment_cancelled', { entity: 'partner_payment', entityId: id })
  await ctx.live('ledger')
  return { ok: true as const }
}

async function statementOf(ctx: Ctx, partner: Holder, all: readonly Holder[], month: string | undefined) {
  const now = monthOf(await today(ctx))
  const wanted = month && month < now ? month : now
  // Months compare as text, and none before they joined is shown.
  const shown = [wanted, partner.fromMonth].sort()[1] ?? wanted
  const start = earliest(all) ?? partner.fromMonth
  const profit = await profits(ctx, monthsFrom(start, shown))
  const payments = await paymentRows(ctx)
  const history = monthsOf(partner, all, profit, payments, shown)
  const thisMonth = history.at(-1) as PartnerMonth
  const closed = await lockedThrough(ctx)
  const end = addDays(firstDay(nextMonth(shown)), -1)
  const statement: PartnerStatement = {
    partnerId: partner.id,
    name: partner.name,
    month: shown,
    soFar: shown === now || closed === null || closed < end,
    openingFils: history.at(-2)?.balanceFils ?? 0,
    thisMonth,
    payments: payments
      .filter((x) => x.partnerId === partner.id && monthOf(x.date) === shown)
      .map((x) => ({
        id: x.id,
        date: x.date,
        kind: x.kind as 'paid_out',
        amountFils: x.amountFils,
        money: x.money as 'bank',
        note: x.note,
        cancelled: x.cancelled,
        byName: x.recordedByName,
      })),
    history: history.slice(-24).reverse(),
  }
  return statement
}

export async function partnerStatement(ctx: Ctx, id: string, month: string | undefined) {
  const all = await everyPartner(ctx)
  const partner = all.find((p) => p.id === id)
  if (!partner) throw notFound('Partner')
  return statementOf(ctx, partner, all, month)
}

/** Only what is linked to the person asking, whatever they ask for. */
export async function myShare(ctx: Ctx, month: string | undefined) {
  const all = await everyPartner(ctx)
  const statements: PartnerStatement[] = []
  for (const partner of all.filter((p) => p.userId === ctx.actor.id)) {
    statements.push(await statementOf(ctx, partner, all, month))
  }
  return statements
}
