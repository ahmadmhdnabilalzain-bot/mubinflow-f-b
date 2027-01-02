import type {
  AccountGroup,
  AccountType,
  Figures,
  LedgerLine,
  ProfitNow,
  StatementRow,
  Statements,
} from '@mubinflow/contracts'
import { addDays, businessDay } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { getBranch, listBranches } from '../../identity/index.ts'
import { addMonths, monthOf, monthRange, profitPeriods, type Range, shareOf } from '../domain/periods.ts'
import { ensureChart, within } from './accounts.ts'

export async function today(ctx: Ctx, branchId?: string): Promise<string> {
  const branch = branchId ? await getBranch(ctx, branchId) : (await listBranches(ctx))[0]
  return businessDay(ctx.now, branch?.closingHour ?? 5)
}

interface Filter extends Range {
  branchId?: string | undefined
  brandId?: string | undefined
  group?: AccountGroup | undefined
  accountId?: string | undefined
}

/** Income and expense lines of a period. Costs that cover a month count for the asked days only. */
async function periodLines(ctx: Ctx, f: Filter) {
  let select = ctx.tx
    .selectFrom('ledger.line as l')
    .innerJoin('ledger.entry as e', 'e.id', 'l.entryId')
    .innerJoin('ledger.account as a', 'a.id', 'l.accountId')
    .select([
      'e.id as entryId',
      'l.date',
      'e.memoKey',
      'e.memo',
      'e.note',
      'e.spreadFrom',
      'e.spreadTo',
      'a.name',
      'a.nameAr',
      'a.grp',
      'a.type',
      'a.key',
      'l.debitFils',
      'l.creditFils',
    ])
    .where('a.type', 'in', ['income', 'expense'])
    .where((eb) =>
      eb.or([
        eb.and([eb('e.spreadFrom', 'is', null), eb('l.date', '>=', f.from), eb('l.date', '<=', f.to)]),
        eb.and([eb('e.spreadFrom', '<=', f.to), eb('e.spreadTo', '>=', f.from)]),
      ]),
    )
  if (f.branchId) select = select.where('l.forBranchId', '=', f.branchId)
  if (f.brandId) select = select.where('l.brandId', '=', f.brandId)
  if (f.group) select = select.where('a.grp', '=', f.group)
  if (f.accountId) select = select.where('a.id', '=', f.accountId)
  const rows = await select.orderBy('l.date', 'desc').orderBy('e.id', 'desc').execute()
  return rows.map((r) => {
    // Income is shown as credit, cost as debit, so both read as positive numbers.
    const full = r.type === 'income' ? r.creditFils - r.debitFils : r.debitFils - r.creditFils
    const amountFils =
      r.spreadFrom && r.spreadTo ? shareOf(full, { from: r.spreadFrom, to: r.spreadTo }, f) : full
    return { ...r, amountFils }
  })
}

/**
 * Wages are booked once a month. Until a month's payroll is approved its days are estimated from the last one.
 */
async function staffEstimate(ctx: Ctx, f: Filter): Promise<number> {
  let select = ctx.tx
    .selectFrom('ledger.entry as e')
    .innerJoin('ledger.line as l', 'l.entryId', 'e.id')
    .innerJoin('ledger.account as a', 'a.id', 'l.accountId')
    .select([
      'e.spreadFrom',
      (eb) => sql<string>`sum(${eb.ref('l.debitFils')} - ${eb.ref('l.creditFils')})`.as('fils'),
    ])
    .where('e.sourceType', '=', 'payroll')
    .where('a.grp', '=', 'staff')
    .groupBy('e.spreadFrom')
    .orderBy('e.spreadFrom', 'desc')
  if (f.branchId) select = select.where('l.forBranchId', '=', f.branchId)
  const payrolls = await select.execute()
  let estimate = 0
  for (let month = monthOf(f.from); month <= monthOf(f.to); month = addMonths(month, 1)) {
    const range = monthRange(month)
    if (payrolls.some((p) => p.spreadFrom === range.from)) continue
    const last = payrolls.find((p) => p.spreadFrom && p.spreadFrom < range.from)
    if (last) estimate += shareOf(Number(last.fils), range, f)
  }
  return estimate
}

export async function profitNowFigures(ctx: Ctx, f: Filter): Promise<Figures> {
  const lines = await periodLines(ctx, f)
  const sum = (group: AccountGroup) =>
    lines.filter((l) => l.grp === group && l.key !== 'corporate_tax').reduce((s, l) => s + l.amountFils, 0)
  const salesFils = sum('sales')
  const foodFils = sum('food')
  if (f.brandId) {
    return {
      salesFils,
      foodFils,
      staffFils: null,
      otherFils: null,
      leftFils: salesFils - foodFils,
      staffEstimated: false,
    }
  }
  const estimate = await staffEstimate(ctx, f)
  const staffFils = sum('staff') + estimate
  const otherFils = sum('other')
  return {
    salesFils,
    foodFils,
    staffFils,
    otherFils,
    leftFils: salesFils - foodFils - staffFils - otherFils,
    staffEstimated: estimate !== 0,
  }
}

export async function profitNow(
  ctx: Ctx,
  query: { branchId?: string | undefined; brandId?: string | undefined },
): Promise<ProfitNow> {
  within(ctx, 'ledger.view', query.branchId)
  await ensureChart(ctx)
  const periods = []
  for (const p of profitPeriods(await today(ctx, query.branchId))) {
    periods.push({
      ...p,
      current: await profitNowFigures(ctx, { ...query, from: p.from, to: p.to }),
      previous: await profitNowFigures(ctx, { ...query, from: p.previousFrom, to: p.previousTo }),
    })
  }
  return { periods }
}

export async function ledgerLines(ctx: Ctx, f: Filter): Promise<LedgerLine[]> {
  within(ctx, 'ledger.view', f.branchId)
  const lines = await periodLines(ctx, f)
  return lines.slice(0, 500).map((l) => ({
    entryId: l.entryId,
    date: l.date,
    memoKey: l.memoKey,
    memo: l.memo as LedgerLine['memo'],
    note: l.note,
    accountName: l.name,
    accountNameAr: l.nameAr,
    amountFils: l.amountFils,
  }))
}

interface Balance {
  accountId: string
  code: string
  name: string
  nameAr: string
  type: AccountType
  group: AccountGroup
  money: boolean
  debit: number
  credit: number
}

/** Debits and credits per account between two days. Without a start: since the beginning. */
export async function balances(
  ctx: Ctx,
  range: { from?: string; to?: string; branchId?: string | undefined },
): Promise<Balance[]> {
  await ensureChart(ctx)
  const { rows } = await sql<Balance>`
    select a.id as "account_id", a.code, a.name, a.name_ar, a.type, a.grp as "group", a.money,
           coalesce(sum(l.debit_fils), 0)::bigint as debit, coalesce(sum(l.credit_fils), 0)::bigint as credit
      from ledger.account a
      join ledger.line l on l.account_id = a.id
     where (${range.from ?? null}::date is null or l.date >= ${range.from ?? null}::date)
       and (${range.to ?? null}::date is null or l.date <= ${range.to ?? null}::date)
       and (${range.branchId ?? null}::uuid is null or l.for_branch_id = ${range.branchId ?? null}::uuid)
     group by a.id
     order by a.code`.execute(ctx.tx)
  return rows
}

const natural = (b: Balance) =>
  b.type === 'asset' || b.type === 'expense' ? b.debit - b.credit : b.credit - b.debit

const row = (b: Balance): StatementRow => ({
  accountId: b.accountId,
  code: b.code,
  name: b.name,
  nameAr: b.nameAr,
  type: b.type,
  group: b.group,
  amountFils: natural(b),
})

const isResult = (b: Balance) => b.type === 'income' || b.type === 'expense'
const resultOf = (list: Balance[]) => list.filter(isResult).reduce((s, b) => s + b.credit - b.debit, 0)

export async function statements(
  ctx: Ctx,
  query: { from: string; to: string; branchId?: string | undefined },
): Promise<Statements> {
  within(ctx, 'ledger.view', query.branchId)
  const period = await balances(ctx, query)
  const ever = await balances(ctx, { to: query.to, branchId: query.branchId })
  const before = await balances(ctx, { to: addDays(query.from, -1), branchId: query.branchId })
  const cash = (list: Balance[]) => list.filter((b) => b.money).reduce((s, b) => s + b.debit - b.credit, 0)
  const flow = await sql<{ sourceType: string; amountFils: number }>`
    select e.source_type, sum(l.debit_fils - l.credit_fils)::bigint as "amount_fils"
      from ledger.line l
      join ledger.entry e on e.id = l.entry_id
      join ledger.account a on a.id = l.account_id
     where a.money and l.date between ${query.from}::date and ${query.to}::date
       and (${query.branchId ?? null}::uuid is null or l.for_branch_id = ${query.branchId ?? null}::uuid)
     group by e.source_type
    having sum(l.debit_fils - l.credit_fils) <> 0
     order by 1`.execute(ctx.tx)
  return {
    from: query.from,
    to: query.to,
    profitAndLoss: period.filter(isResult).map(row),
    profitFils: resultOf(period),
    balanceSheet: ever.filter((b) => !isResult(b) && b.debit !== b.credit).map(row),
    earningsFils: resultOf(ever),
    trialBalance: ever
      .filter((b) => b.debit !== b.credit)
      .map((b) => {
        const { amountFils: _, ...about } = row(b)
        const net = b.debit - b.credit
        return { ...about, debitFils: Math.max(net, 0), creditFils: Math.max(-net, 0) }
      }),
    cashFlow: { openingFils: cash(before), closingFils: cash(ever), rows: flow.rows },
  }
}
