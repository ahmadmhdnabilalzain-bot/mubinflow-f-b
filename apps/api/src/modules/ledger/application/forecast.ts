import { type CashForecast, LedgerSettings } from '@mubinflow/contracts'
import { addDays, daysBetween, localDate } from '@mubinflow/core'
import { VAT_RETURN } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { type DatedAmount, forecast, WEEKS } from '../domain/forecast.ts'
import { addMonths, monthOf, monthRange } from '../domain/periods.ts'
import { within } from './accounts.ts'
import { moneyBalances } from './money.ts'
import { unpaidBills } from './payables.ts'
import { renewalRows } from './renewals.ts'
import { balances } from './reports.ts'

export const DEFAULT_SETTINGS: LedgerSettings = {
  minimumCashFils: 0,
  vatPeriodMonths: 3,
  vatFirstMonth: 1,
}
export const ledgerSettings = (ctx: Ctx) => ctx.setting('ledger.settings', LedgerSettings, DEFAULT_SETTINGS)

export async function saveLedgerSettings(ctx: Ctx, input: LedgerSettings): Promise<LedgerSettings> {
  within(ctx, 'ledger.manage', null)
  // The year end is set on its own page: saving the cash settings leaves it as it was.
  const next = { ...input, yearEndMonth: input.yearEndMonth ?? (await ledgerSettings(ctx)).yearEndMonth }
  await ctx.saveSetting('ledger.settings', next, null)
  await ctx.audit('ledger.settings_changed', { details: { ...next } })
  return next
}

/** The VAT period, chosen where the return is made: a company files it whether or not it keeps its books here. */
export async function saveFilingPeriod(
  ctx: Ctx,
  period: Pick<LedgerSettings, 'vatPeriodMonths' | 'vatFirstMonth'>,
): Promise<void> {
  await ctx.saveSetting('ledger.settings', { ...(await ledgerSettings(ctx)), ...period }, null)
  await ctx.audit('ledger.settings_changed', { details: { ...period } })
}

/** How far back the usual pattern is taken from. */
const HISTORY_DAYS = 56

/** VAT still to be paid for each period whose payment day is ahead of us. */
async function vatDue(ctx: Ctx, today: string, settings: LedgerSettings): Promise<DatedAmount[]> {
  const net = async (from: string, to: string) => {
    const { rows } = await sql<{ net: number }>`
      select coalesce(sum(l.credit_fils - l.debit_fils), 0)::bigint as net
        from ledger.line l join ledger.account a on a.id = l.account_id join ledger.entry e on e.id = l.entry_id
       where l.company_id = ${ctx.companyId} and a.key in ('vat_output', 'vat_input')
         and l.date between ${from}::date and ${to}::date
         and e.source_type not in ('manual', 'bank_line')`.execute(ctx.tx)
    return rows[0]?.net ?? 0
  }
  const recent = await net(addDays(today, -HISTORY_DAYS), today)
  const owed = (await balances(ctx, {}))
    .filter((b) => b.code === '2200' || b.code === '1500')
    .reduce((s, b) => s + b.credit - b.debit, 0)
  const length = settings.vatPeriodMonths
  // The start of the period that today falls in, then one back and five ahead.
  let start = monthOf(today)
  while ((Number(start.slice(5)) - settings.vatFirstMonth + 12) % length !== 0) start = addMonths(start, -1)
  const items: DatedAmount[] = []
  let unpaid = Math.max(owed, 0)
  for (let i = -1; i <= 5; i++) {
    const from = `${addMonths(start, i * length)}-01`
    const to = monthRange(addMonths(start, i * length + length - 1)).to
    const due = addDays(to, VAT_RETURN.dueDays)
    if (due < today || due > addDays(today, WEEKS * 7)) continue
    let amount: number
    if (to < today) {
      amount = Math.min(Math.max(await net(from, to), 0), unpaid)
      unpaid -= amount
    } else if (from <= today) {
      const elapsed = daysBetween(from, today) + 1
      const booked = await net(from, today)
      amount = booked + Math.round((recent / HISTORY_DAYS) * (daysBetween(from, to) + 1 - elapsed))
    } else {
      amount = Math.round((recent / HISTORY_DAYS) * (daysBetween(from, to) + 1))
    }
    if (amount > 0) items.push({ date: due, amountFils: -amount, kind: 'vat' })
  }
  return items
}

async function wagesDue(ctx: Ctx, today: string): Promise<DatedAmount[]> {
  const items: DatedAmount[] = []
  const totals = await balances(ctx, {})
  const firstOfNext = (month: string) => `${addMonths(month, 1)}-01`
  const owed = totals.filter((b) => b.code === '2100').reduce((s, b) => s + b.credit - b.debit, 0)
  const last = await ctx.tx
    .selectFrom('ledger.entry as e')
    .innerJoin('ledger.line as l', 'l.entryId', 'e.id')
    .innerJoin('ledger.account as a', 'a.id', 'l.accountId')
    .select(['e.spreadFrom', 'l.creditFils'])
    .where('e.companyId', '=', ctx.companyId)
    .where('e.sourceType', '=', 'payroll')
    .where('a.key', '=', 'wages_payable')
    .orderBy('e.spreadFrom', 'desc')
    .execute()
  const newest = last[0]?.spreadFrom
  // Approved wages are due on the 1st of the following month.
  if (owed > 0) {
    items.push({ date: newest ? firstOfNext(monthOf(newest)) : today, amountFils: -owed, kind: 'wages' })
  }
  if (!newest) return items
  const usual = last.filter((l) => l.spreadFrom === newest).reduce((s, l) => s + l.creditFils, 0)
  let month = addMonths(monthOf(newest), 1)
  while (month < monthOf(today)) month = addMonths(month, 1)
  for (let i = 0; i < 4; i++) {
    items.push({ date: firstOfNext(addMonths(month, i)), amountFils: -usual, kind: 'wages' })
  }
  return items
}

async function salesByWeekday(ctx: Ctx, today: string): Promise<number[]> {
  const from = addDays(today, -HISTORY_DAYS)
  const { rows } = await sql<{ date: string; fils: number }>`
    select l.date, sum(l.debit_fils - l.credit_fils)::bigint as fils
      from ledger.line l join ledger.account a on a.id = l.account_id join ledger.entry e on e.id = l.entry_id
     where l.company_id = ${ctx.companyId} and e.source_type in ('payment', 'refund')
       and (a.money or a.key in ('card_clearing', 'online_clearing', 'aggregator_receivable'))
       and l.date >= ${from}::date and l.date < ${today}::date
     group by l.date`.execute(ctx.tx)
  const first = rows.map((r) => r.date).sort()[0]
  const sums = Array.from({ length: 7 }, () => 0)
  if (!first) return sums
  const counts = Array.from({ length: 7 }, () => 0)
  // A day without takings counts too: the venue may be closed on it.
  for (let day = first; day < today; day = addDays(day, 1)) {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
    counts[weekday] = (counts[weekday] ?? 0) + 1
    sums[weekday] = (sums[weekday] ?? 0) + (rows.find((r) => r.date === day)?.fils ?? 0)
  }
  const overall = Math.round(sums.reduce((s, v) => s + v, 0) / counts.reduce((s, v) => s + v, 0))
  return sums.map((sum, i) => (counts[i] ? Math.round(sum / (counts[i] as number)) : overall))
}

export async function cashForecast(
  ctx: Ctx,
  whatIf: {
    amountFils?: number | undefined
    date?: string | undefined
    monthly?: 'true' | 'false' | undefined
    salesBp?: number | undefined
  } = {},
): Promise<CashForecast> {
  within(ctx, 'ledger.view', null)
  const today = localDate(ctx.now)
  const settings = await ledgerSettings(ctx)
  const accounts = await moneyBalances(ctx)
  const nowFils = accounts.reduce((s, a) => s + a.balanceFils, 0)
  const totals = await balances(ctx, {})
  const held = (code: string) =>
    totals.filter((b) => b.code === code).reduce((s, b) => s + b.debit - b.credit, 0)

  const items: DatedAmount[] = []
  const cards = held('1200') + held('1210')
  if (cards > 0) items.push({ date: addDays(today, 2), amountFils: cards, kind: 'settlements' })
  const apps = held('1220')
  if (apps > 0) items.push({ date: addDays(today, 10), amountFils: apps, kind: 'settlements' })

  const bills = await unpaidBills(ctx)
  for (const b of bills) items.push({ date: b.dueDate, amountFils: -b.openFils, kind: 'bills' })

  const cheques = await ctx.tx
    .selectFrom('ledger.cheque')
    .selectAll()
    .where('status', '=', 'pending')
    .execute()
  for (const c of cheques) {
    items.push(
      c.direction === 'received'
        ? { date: c.date, amountFils: c.amountFils, kind: 'cheques_in' }
        : {
            date: c.date,
            amountFils: -c.amountFils,
            kind: c.purpose === 'recurring' ? 'rent' : 'cheques_out',
            cheque: c.party,
          },
    )
  }
  const monthly = await ctx.tx
    .selectFrom('ledger.recurring')
    .selectAll()
    .where('payMonthly', '=', true)
    .where('stoppedOn', 'is', null)
    .execute()
  for (const r of monthly) {
    const end = addMonths(monthOf(r.startsOn), r.months - 1)
    for (let i = 1; i <= 3; i++) {
      const month = addMonths(monthOf(today), i)
      if (month >= monthOf(r.startsOn) && month <= end) {
        items.push({ date: `${month}-01`, amountFils: -Math.round(r.totalFils / r.months), kind: 'rent' })
      }
    }
  }
  items.push(...(await wagesDue(ctx, today)), ...(await vatDue(ctx, today, settings)))

  const instalments = await ctx.tx
    .selectFrom('ledger.instalment')
    .selectAll()
    .where('paidOn', 'is', null)
    .execute()
  for (const i of instalments) {
    items.push({ date: i.dueDate, amountFils: -(i.principalFils + i.interestFils), kind: 'loans' })
  }

  // Licences, visas, permits and flights with a price. Without one they are listed on the page, not counted.
  for (const r of await renewalRows(ctx, today)) {
    if (r.costFils) items.push({ date: r.date, amountFils: -r.costFils, kind: 'renewals' })
  }

  const since = addDays(today, -HISTORY_DAYS)
  const billed = await ctx.tx
    .selectFrom('ledger.bill')
    .select((eb) => eb.fn.sum<string>('totalFils').as('fils'))
    .where('date', '>', since)
    .executeTakeFirst()
  const spent = await ctx.tx
    .selectFrom('ledger.expense')
    .select((eb) => eb.fn.sum<string>('grossFils').as('fils'))
    .where('date', '>', since)
    .where('cancelled', '=', false)
    .executeTakeFirst()
  const weekly = (fils: string | null | undefined) => Math.round(Number(fils ?? 0) / (HISTORY_DAYS / 7))

  return {
    today,
    nowFils,
    accounts,
    limitFils: settings.minimumCashFils,
    ...forecast({
      today,
      openingFils: nowFils,
      limitFils: settings.minimumCashFils,
      items,
      salesByWeekday: await salesByWeekday(ctx, today),
      usual: { suppliersFils: weekly(billed?.fils), runningFils: weekly(spent?.fils) },
      whatIf: whatIf.amountFils
        ? { amountFils: whatIf.amountFils, date: whatIf.date ?? today, monthly: whatIf.monthly === 'true' }
        : null,
      salesBp: whatIf.salesBp ?? 0,
    }),
  }
}

/** Runs daily: says so before the money runs short, once per week it would happen in. */
export async function warnLowCash(ctx: Ctx): Promise<void> {
  const result = await cashForecast(ctx)
  // The cheque itself is named first: a bounced one costs more than a thin week.
  const [first] = result.uncovered
  if (first) {
    await ctx.notify({
      kind: 'ledger.cheque_uncovered',
      severity: 'critical',
      params: { party: first.party, date: first.date },
      link: '/money/cash-flow',
      permission: 'ledger.view',
      branchId: null,
      dedupeKey: `cheque_uncovered:${first.date}:${first.party}`,
    })
  }
  if (!result.warningWeek) return
  await ctx.notify({
    kind: 'ledger.cash_low',
    severity: 'warning',
    params: { date: result.warningWeek },
    link: '/money/cash-flow',
    permission: 'ledger.view',
    branchId: null,
    dedupeKey: `cash_low:${result.warningWeek}`,
  })
}
