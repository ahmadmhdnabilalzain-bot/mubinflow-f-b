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
import {
  addMonths,
  financialYear,
  monthOf,
  monthRange,
  profitPeriods,
  type Range,
  shareOf,
  splitByMonth,
} from '../domain/periods.ts'
import { ensureChart, within } from './accounts.ts'
import { ofEntityLines } from './entity-lines.ts'
import { ledgerSettings } from './forecast.ts'
import { retainedAccount } from './year-end.ts'

export async function today(ctx: Ctx, branchId?: string): Promise<string> {
  const branch = branchId ? await getBranch(ctx, branchId) : (await listBranches(ctx))[0]
  return businessDay(ctx.now, branch?.closingHour ?? 5)
}

interface Filter extends Range {
  branchId?: string | undefined
  brandId?: string | undefined
  group?: AccountGroup | 'cash' | undefined
  accountId?: string | undefined
}

/** Income and expense lines with their entry and account, narrowed as the person asked. */
function resultLines(ctx: Ctx, f: Filter) {
  let select = ctx.tx
    .selectFrom('ledger.line as l')
    .innerJoin('ledger.entry as e', 'e.id', 'l.entryId')
    .innerJoin('ledger.account as a', 'a.id', 'l.accountId')
    .where('a.type', 'in', ['income', 'expense'])
  if (f.branchId) select = select.where('l.forBranchId', '=', f.branchId)
  if (f.brandId) select = select.where('l.brandId', '=', f.brandId)
  // Cash over or short has a line of its own, so it is not among the other costs behind that figure.
  if (f.group === 'cash') select = select.where('a.key', '=', CASH)
  else if (f.group) select = select.where('a.grp', '=', f.group)
  if (f.group === 'other') select = select.where(sql<boolean>`a.key is distinct from ${CASH}`)
  if (f.accountId) select = select.where('a.id', '=', f.accountId)
  return select
}

// Lines booked on a day and costs that cover a month are read apart, so that each finds its rows through an index. The
// company is named because the indexes start with it, and the row policies alone do not let the database use them.
const onDays = (ctx: Ctx, f: Filter) =>
  resultLines(ctx, f)
    .where('l.companyId', '=', ctx.companyId)
    .where('l.date', '>=', f.from)
    .where('l.date', '<=', f.to)
    .where('e.spreadFrom', 'is', null)

const overMonths = (ctx: Ctx, f: Filter) =>
  resultLines(ctx, f)
    .where('e.companyId', '=', ctx.companyId)
    .where('e.spreadFrom', '<=', f.to)
    .where('e.spreadTo', '>=', f.from)

/** Income is shown as credit, cost as debit, so both read as positive numbers. */
const signed = (type: string, debit: number, credit: number) =>
  type === 'income' ? credit - debit : debit - credit

const columns = [
  'e.id as entryId',
  'l.date',
  'e.memoKey',
  'e.memo',
  'e.note',
  'e.spreadFrom',
  'e.spreadTo',
  'a.name',
  'a.nameAr',
  'a.type',
  'l.debitFils',
  'l.creditFils',
] as const

/** The newest income and expense lines of a period. Costs that cover a month count for the asked days only. */
export async function periodLines(ctx: Ctx, f: Filter, limit: number) {
  const newestFirst = (select: ReturnType<typeof onDays>) =>
    select.select(columns).orderBy('l.date', 'desc').orderBy('e.id', 'desc').limit(limit).execute()
  const rows = [...(await newestFirst(onDays(ctx, f))), ...(await newestFirst(overMonths(ctx, f)))]
  return rows
    .sort((a, b) => b.date.localeCompare(a.date) || b.entryId.localeCompare(a.entryId))
    .slice(0, limit)
    .map((r) => {
      const full = signed(r.type, r.debitFils, r.creditFils)
      const amountFils =
        r.spreadFrom && r.spreadTo ? shareOf(full, { from: r.spreadFrom, to: r.spreadTo }, f) : full
      return { ...r, amountFils }
    })
}

/** What the profit figures are added up from: one sum per day and kind, and every cost that covers a month by itself. */
async function periodSums(ctx: Ctx, f: Filter) {
  const booked = await onDays(ctx, f)
    .select(['l.date', 'a.type', 'a.grp', 'a.key'])
    .select((eb) => [
      sql<number>`sum(${eb.ref('l.debitFils')})::bigint`.as('debit'),
      sql<number>`sum(${eb.ref('l.creditFils')})::bigint`.as('credit'),
    ])
    .groupBy(['l.date', 'a.type', 'a.grp', 'a.key'])
    .execute()
  const spread = await overMonths(ctx, f)
    .select(['a.type', 'a.grp', 'a.key', 'e.spreadFrom', 'e.spreadTo', 'l.debitFils', 'l.creditFils'])
    .execute()
  return {
    /** The lines of a stretch inside what was read. */
    of(range: Range) {
      return [
        ...booked
          .filter((r) => r.date >= range.from && r.date <= range.to)
          .map((r) => ({ grp: r.grp, key: r.key, amountFils: signed(r.type, r.debit, r.credit) })),
        ...spread.flatMap((r) => {
          const term = { from: r.spreadFrom as string, to: r.spreadTo as string }
          if (term.from > range.to || term.to < range.from) return []
          return [
            {
              grp: r.grp,
              key: r.key,
              amountFils: shareOf(signed(r.type, r.debitFils, r.creditFils), term, range),
            },
          ]
        }),
      ]
    },
  }
}

/** What each month's approved payroll came to, newest first. */
async function payrollMonths(ctx: Ctx, branchId: string | undefined) {
  let select = ctx.tx
    .selectFrom('ledger.entry as e')
    .innerJoin('ledger.line as l', 'l.entryId', 'e.id')
    .innerJoin('ledger.account as a', 'a.id', 'l.accountId')
    .select([
      'e.spreadFrom',
      (eb) => sql<string>`sum(${eb.ref('l.debitFils')} - ${eb.ref('l.creditFils')})`.as('fils'),
    ])
    .where('e.companyId', '=', ctx.companyId)
    .where('e.sourceType', '=', 'payroll')
    .where('a.grp', '=', 'staff')
    .groupBy('e.spreadFrom')
    .orderBy('e.spreadFrom', 'desc')
  if (branchId) select = select.where('l.forBranchId', '=', branchId)
  return select.execute()
}

/**
 * Wages are booked once a month. Until a month's payroll is approved its days are estimated from the last one.
 */
function staffEstimate(payrolls: Awaited<ReturnType<typeof payrollMonths>>, f: Range): number {
  let estimate = 0
  for (let month = monthOf(f.from); month <= monthOf(f.to); month = addMonths(month, 1)) {
    const range = monthRange(month)
    if (payrolls.some((p) => p.spreadFrom === range.from)) continue
    const last = payrolls.find((p) => p.spreadFrom && p.spreadFrom < range.from)
    if (last) estimate += shareOf(Number(last.fils), range, f)
  }
  return estimate
}

function figuresOf(
  lines: { grp: string; key: string | null; amountFils: number }[],
  payrolls: Awaited<ReturnType<typeof payrollMonths>>,
  f: Filter,
): Figures {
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
      cashFils: null,
      leftFils: salesFils - foodFils,
      staffEstimated: false,
    }
  }
  const estimate = staffEstimate(payrolls, f)
  const staffFils = sum('staff') + estimate
  const cashFils = lines.filter((l) => l.key === CASH).reduce((s, l) => s + l.amountFils, 0)
  const otherFils = sum('other') - cashFils
  return {
    salesFils,
    foodFils,
    staffFils,
    otherFils,
    cashFils,
    leftFils: salesFils - foodFils - staffFils - otherFils - cashFils,
    staffEstimated: estimate !== 0,
  }
}

export async function profitNowFigures(ctx: Ctx, f: Filter): Promise<Figures> {
  const sums = await periodSums(ctx, f)
  return figuresOf(sums.of(f), await payrollMonths(ctx, f.branchId), f)
}

const FEES = new Set<string | null>(['card_fees', 'commission'])
const CASH = 'cash_differences'

/** One day's money taken by card, online and on delivery apps, and the fees the books already hold for the day. */
export async function dayTakings(ctx: Ctx, f: Filter) {
  const sums = await periodSums(ctx, f)
  const fees = sums.of(f).filter((l) => FEES.has(l.key))
  const bookedFeesFils = fees.reduce((s, l) => s + l.amountFils, 0)
  const bookedCommissionFils = fees
    .filter((l) => l.key === 'commission')
    .reduce((s, l) => s + l.amountFils, 0)
  let select = ctx.tx
    .selectFrom('ledger.line as l')
    .innerJoin('ledger.account as a', 'a.id', 'l.accountId')
    .select(['a.key', (eb) => sql<string>`sum(${eb.ref('l.debitFils')})`.as('fils')])
    .where('l.companyId', '=', ctx.companyId)
    .where('l.date', '>=', f.from)
    .where('l.date', '<=', f.to)
    .where('a.key', 'in', ['card_clearing', 'online_clearing', 'aggregator_receivable'])
    .groupBy('a.key')
  if (f.branchId) select = select.where('l.forBranchId', '=', f.branchId)
  const taken = await select.execute()
  const of = (...keys: string[]) =>
    taken.filter((r) => keys.includes(r.key as string)).reduce((s, r) => s + Number(r.fils), 0)
  return {
    cardFils: of('card_clearing', 'online_clearing'),
    appFils: of('aggregator_receivable'),
    bookedFeesFils,
    bookedCommissionFils,
  }
}

export async function profitNow(
  ctx: Ctx,
  query: { branchId?: string | undefined; brandId?: string | undefined },
): Promise<ProfitNow> {
  within(ctx, 'ledger.view', query.branchId)
  await ensureChart(ctx)
  const asked = profitPeriods(await today(ctx, query.branchId))
  const days = asked.flatMap((p) => [p.from, p.to, p.previousFrom, p.previousTo]).sort()
  // Read once: the six stretches overlap.
  const sums = await periodSums(ctx, { ...query, from: days[0] as string, to: days.at(-1) as string })
  const payrolls = await payrollMonths(ctx, query.branchId)
  const figures = (range: Range) => figuresOf(sums.of(range), payrolls, { ...query, ...range })
  return {
    periods: asked.map((p) => ({
      ...p,
      current: figures({ from: p.from, to: p.to }),
      previous: figures({ from: p.previousFrom, to: p.previousTo }),
    })),
  }
}

export async function ledgerLines(
  ctx: Ctx,
  f: Filter & { limit: number },
): Promise<{ items: LedgerLine[]; total: number }> {
  within(ctx, 'ledger.view', f.branchId)
  const lines = await periodLines(ctx, f, f.limit)
  const count = async (select: ReturnType<typeof onDays>) =>
    Number((await select.select((eb) => eb.fn.countAll().as('n')).executeTakeFirstOrThrow()).n)
  const total = (await count(onDays(ctx, f))) + (await count(overMonths(ctx, f)))
  const items = lines.map((l) => ({
    entryId: l.entryId,
    date: l.date,
    memoKey: l.memoKey,
    memo: l.memo as LedgerLine['memo'],
    note: l.note,
    accountName: l.name,
    accountNameAr: l.nameAr,
    amountFils: l.amountFils,
  }))
  return { items, total }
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
  range: { from?: string; to?: string; branchId?: string | undefined; entityId?: string | undefined },
): Promise<Balance[]> {
  await ensureChart(ctx)
  // The monthly totals are kept by branch. What belongs to one company is added up from the lines themselves.
  if (range.entityId) return balancesOfEntity(ctx, range, range.entityId)
  // Lines written earlier in this transaction are added to the totals now, not when it commits.
  await sql`set constraints ledger.add_to_month immediate`.execute(ctx.tx)
  await sql`set constraints ledger.add_to_month deferred`.execute(ctx.tx)
  const { months, edges } = splitByMonth(range)
  const branch = range.branchId ?? null
  const company = ctx.companyId
  const parts = [
    ...(months
      ? [
          sql`select account_id, debit_fils, credit_fils from ledger.month_total
               where company_id = ${company}
                 and (${months.from}::date is null or month >= ${months.from}::date)
                 and (${months.to}::date is null or month <= ${months.to}::date)
                 and (${branch}::uuid is null or for_branch_id = ${branch}::uuid)`,
        ]
      : []),
    ...edges.map(
      (e) => sql`select account_id, debit_fils, credit_fils from ledger.line
                  where company_id = ${company} and date >= ${e.from}::date and date <= ${e.to}::date
                    and (${branch}::uuid is null or for_branch_id = ${branch}::uuid)`,
    ),
  ]
  if (parts.length === 0) return []
  const { rows } = await sql<Balance>`
    select a.id as "account_id", a.code, a.name, a.name_ar, a.type, a.grp as "group", a.money,
           coalesce(sum(l.debit_fils), 0)::bigint as debit, coalesce(sum(l.credit_fils), 0)::bigint as credit
      from ledger.account a
      join (${sql.join(parts, sql` union all `)}) l on l.account_id = a.id
     group by a.id
     order by a.code`.execute(ctx.tx)
  return rows
}

async function balancesOfEntity(
  ctx: Ctx,
  range: { from?: string; to?: string; branchId?: string | undefined },
  entityId: string,
): Promise<Balance[]> {
  const theirs = await ofEntityLines(ctx, [entityId], 'l')
  const branch = range.branchId ?? null
  const { rows } = await sql<Balance>`
    select a.id as "account_id", a.code, a.name, a.name_ar, a.type, a.grp as "group", a.money,
           sum(l.debit_fils)::bigint as debit, sum(l.credit_fils)::bigint as credit
      from ledger.account a
      join ledger.line l on l.account_id = a.id
     where (${range.from ?? null}::date is null or l.date >= ${range.from ?? null}::date)
       and (${range.to ?? null}::date is null or l.date <= ${range.to ?? null}::date)
       and (${branch}::uuid is null or l.for_branch_id = ${branch}::uuid) and ${theirs}
     group by a.id
     order by a.code`.execute(ctx.tx)
  return rows
}

/**
 * The accounts as they stand on a day: income and costs since the financial year began, and what the earlier years
 * earned in the one account kept for it. Worked out when read, so that a late entry in an old year is carried too.
 */
async function atYearEnd(
  ctx: Ctx,
  query: { to: string; branchId?: string | undefined; entityId?: string | undefined },
): Promise<Balance[]> {
  const month = (await ledgerSettings(ctx)).yearEndMonth ?? 12
  const start = financialYear(query.to, month).from
  const about = { branchId: query.branchId, entityId: query.entityId }
  const all = await balances(ctx, { to: query.to, ...about })
  const before = await balances(ctx, { to: addDays(start, -1), ...about })
  const isOld = (b: Balance) => b.type === 'income' || b.type === 'expense'
  const old = new Map(before.filter(isOld).map((b) => [b.accountId, b]))
  const carried = [...old.values()].reduce((s, b) => s + b.credit - b.debit, 0)
  const out = all.map((b) => {
    const past = old.get(b.accountId)
    return past ? { ...b, debit: b.debit - past.debit, credit: b.credit - past.credit } : b
  })
  if (carried === 0) return out
  const retained = await retainedAccount(ctx)
  const held = out.find((b) => b.accountId === retained.id)
  const add = { debit: Math.max(-carried, 0), credit: Math.max(carried, 0) }
  if (held) {
    held.debit += add.debit
    held.credit += add.credit
    return out
  }
  const row: Balance = {
    accountId: retained.id,
    code: retained.code,
    name: retained.name,
    nameAr: retained.nameAr,
    type: 'equity',
    group: 'balance',
    money: false,
    ...add,
  }
  return [...out, row].sort((a, b) => a.code.localeCompare(b.code))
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
  query: { from: string; to: string; branchId?: string | undefined; entityId?: string | undefined },
): Promise<Statements> {
  within(ctx, 'ledger.view', query.branchId)
  const { entityId } = query
  const theirs = entityId ? await ofEntityLines(ctx, [entityId], 'l') : sql<boolean>`true`
  const period = await balances(ctx, query)
  const ever = await atYearEnd(ctx, query)
  const before = await balances(ctx, { to: addDays(query.from, -1), branchId: query.branchId, entityId })
  const cash = (list: Balance[]) => list.filter((b) => b.money).reduce((s, b) => s + b.debit - b.credit, 0)
  // Money entered against the opening balances account is what the business started with, not money that came in,
  // also when it is dated inside the period.
  const opening = sql<boolean>`exists (select 1 from ledger.line o join ledger.account oa on oa.id = o.account_id
                                       where o.entry_id = e.id and oa.key = 'opening')`
  const flow = await sql<{ sourceType: string; opening: boolean; amountFils: number }>`
    select e.source_type, ${opening} as opening, sum(l.debit_fils - l.credit_fils)::bigint as "amount_fils"
      from ledger.line l
      join ledger.entry e on e.id = l.entry_id
      join ledger.account a on a.id = l.account_id
     where a.money and l.date between ${query.from}::date and ${query.to}::date
       and (${query.branchId ?? null}::uuid is null or l.for_branch_id = ${query.branchId ?? null}::uuid)
       and ${theirs}
     group by 1, 2
    having sum(l.debit_fils - l.credit_fils) <> 0
     order by 1`.execute(ctx.tx)
  const startedWith = flow.rows.filter((r) => r.opening).reduce((sum, r) => sum + r.amountFils, 0)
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
    cashFlow: {
      openingFils: cash(before) + startedWith,
      closingFils: cash(ever),
      rows: flow.rows
        .filter((r) => !r.opening)
        .map(({ sourceType, amountFils }) => ({ sourceType, amountFils })),
    },
  }
}
