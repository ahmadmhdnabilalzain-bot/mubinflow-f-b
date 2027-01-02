import type { AccountStatement, Buyer, OpeningChargeInput } from '@mubinflow/contracts'
import {
  type AccountReceiptInput,
  type HouseAccount,
  HouseAccountInput,
  type OpenItem,
} from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { type Selectable, sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import type { DB } from '../../../platform/db-types.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { branchesRunHere, runsCompanyWork } from '../../../platform/responsibility.ts'
import { entityAt, listLegalEntities } from '../../identity/index.ts'
import { ageOf, oldestFirst, overdueOf } from '../domain/receivables.ts'
import { accountIds, within } from './accounts.ts'
import { checkSigner, peopleForTill } from './company-guests.ts'
import { writeEntry } from './journal.ts'

type Row = Selectable<DB['ledger.houseAccount']>

/** Tenders that an account pays later. A room charge is one: the hotel pays it. */
const SIGNED: readonly string[] = ['house_account', 'room_charge']

/** One account's debt changes in one place at a time. */
const lockAccount = (ctx: Ctx, id: string) => ctx.lock(`ledger.house:${id}`)

async function find(ctx: Ctx, id: string): Promise<Row> {
  const row = await ctx.tx
    .selectFrom('ledger.houseAccount')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirst()
  if (!row) throw notFound('Account')
  return row
}

/** Charges less what was paid off with money. A refund is a charge itself, so its allocations do not count here. */
async function owedByRows(ctx: Ctx, accountId: string): Promise<number> {
  const { rows } = await sql<{ fils: number }>`
    select (coalesce((select sum(amount_fils) from ledger.charge where account_id = ${accountId}), 0)
          - coalesce((select sum(amount_fils) from ledger.allocation
                       where account_id = ${accountId} and kind <> 'refund'), 0))::bigint as fils`.execute(
    ctx.tx,
  )
  return rows[0]?.fils ?? 0
}

/** Charges of each branch added up. */
async function chargedByBranch(ctx: Ctx, accountId: string): Promise<Record<string, number>> {
  const { rows } = await sql<{ branchId: string; fils: number }>`
    select branch_id, sum(amount_fils)::bigint as fils from ledger.charge
     where account_id = ${accountId} and branch_id is not null group by branch_id`.execute(ctx.tx)
  return Object.fromEntries(rows.map((r) => [r.branchId, r.fils]))
}

/**
 * What they owe as far as this server knows. The cloud adds up everything. A server in a venue takes the cloud's last
 * figure and adds what it has charged itself beyond what that figure holds.
 */
async function owedNow(ctx: Ctx, account: Row): Promise<number> {
  if (await runsCompanyWork(ctx)) return owedByRows(ctx, account.id)
  const counted = account.counted as Record<string, number>
  const here = await branchesRunHere(ctx)
  const charged = await chargedByBranch(ctx, account.id)
  return here.reduce((sum, branch) => sum + (charged[branch] ?? 0) - (counted[branch] ?? 0), account.owedFils)
}

/** Keeps the figure the venues receive up to date. Only the cloud may write the account. */
export async function refreshOwed(ctx: Ctx, accountId: string): Promise<void> {
  if (!(await runsCompanyWork(ctx))) return
  await ctx.tx
    .updateTable('ledger.houseAccount')
    .set({
      owedFils: await owedByRows(ctx, accountId),
      counted: json(await chargedByBranch(ctx, accountId)),
    })
    .where('id', '=', accountId)
    .execute()
  await ctx.live('ledger', { branchId: null })
}

/** Rows of a venue reached the cloud: the accounts they belong to owe something else now. */
export async function chargesArrived(ctx: Ctx, table: string, ids: string[]): Promise<void> {
  if (table !== 'ledger.charge' || !(await runsCompanyWork(ctx))) return
  const rows = await ctx.tx
    .selectFrom('ledger.charge')
    .select('accountId')
    .distinct()
    .where('id', 'in', ids)
    .execute()
  for (const { accountId } of rows) {
    await allocateRefunds(ctx, accountId)
    await refreshOwed(ctx, accountId)
  }
}

async function openItems(ctx: Ctx, accountId?: string): Promise<(OpenItem & { accountId: string })[]> {
  const { rows } = await sql<OpenItem & { accountId: string }>`
    select c.id as charge_id, c.account_id, c.number, c.invoice_number, c.date::text as date,
           c.due_date::text as due_date, c.amount_fils,
           (c.amount_fils - coalesce((select sum(a.amount_fils) from ledger.allocation a where a.charge_id = c.id), 0))::bigint
             as open_fils
      from ledger.charge c
     where c.amount_fils > 0 and (${accountId ?? null}::uuid is null or c.account_id = ${accountId ?? null}::uuid)
     order by c.due_date, c.created_at, c.id`.execute(ctx.tx)
  return rows.filter((r) => r.openFils > 0)
}

/** Which company each charge of an account belongs to. Empty while the business is one company. */
async function companyOfCharges(ctx: Ctx, accountId: string): Promise<Map<string, string>> {
  if ((await listLegalEntities(ctx)).length === 1) return new Map()
  const { rows } = await sql<{ id: string; branchId: string | null; date: string; saleId: string | null }>`
    select c.id, c.branch_id, c.date::text as date, s.id as sale_id
      from ledger.charge c
      left join ledger.charge s on c.source_type = 'refund' and s.payment_id = c.payment_id and s.source_type = 'sale'
     where c.account_id = ${accountId}
     order by c.amount_fils desc`.execute(ctx.tx)
  const known = new Map<string, string>()
  const of = new Map<string, string>()
  for (const r of rows) {
    // A refund is the company's that sold, even after its branch has moved to another.
    const sold = r.saleId ? of.get(r.saleId) : undefined
    const key = `${r.branchId}:${r.date}`
    const company = sold ?? known.get(key) ?? (await entityAt(ctx, r.branchId, r.date)).id
    known.set(key, company)
    of.set(r.id, company)
  }
  return of
}

async function describe(ctx: Ctx, rows: Row[]): Promise<HouseAccount[]> {
  const today = localDate(ctx.now)
  const open = await openItems(ctx)
  const reminders = await ctx.tx
    .selectFrom('ledger.reminder')
    .select(['accountId', (eb) => eb.fn.max('sentAt').as('at')])
    .groupBy('accountId')
    .execute()
  const out: HouseAccount[] = []
  for (const r of rows) {
    const ages = ageOf(
      open.filter((o) => o.accountId === r.id),
      today,
    )
    const at = reminders.find((m) => m.accountId === r.id)?.at
    out.push({
      id: r.id,
      name: r.name,
      nameAr: r.nameAr,
      trn: r.trn,
      address: r.address,
      contactName: r.contactName,
      phone: r.phone,
      email: r.email,
      limitFils: r.limitFils,
      termsDays: r.termsDays,
      blocked: r.blocked,
      owedFils: await owedNow(ctx, r),
      overdueFils: overdueOf(ages),
      ages,
      remindedAt: at ? new Date(at).toISOString() : null,
    })
  }
  return out
}

const allAccounts = (ctx: Ctx) =>
  ctx.tx.selectFrom('ledger.houseAccount').selectAll().orderBy('name').execute()

export async function listHouseAccounts(ctx: Ctx): Promise<HouseAccount[]> {
  within(ctx, 'ledger.receivables', null)
  return describe(ctx, await allAccounts(ctx))
}

export async function houseAccountChoices(ctx: Ctx) {
  const rows = await allAccounts(ctx)
  const signers = await peopleForTill(ctx, localDate(ctx.now))
  const out = []
  for (const r of rows) {
    const owed = await owedNow(ctx, r)
    out.push({
      ...signers(r.id),
      id: r.id,
      name: r.name,
      nameAr: r.nameAr,
      blocked: r.blocked,
      owedFils: owed,
      availableFils: r.limitFils === null ? null : Math.max(0, r.limitFils - owed),
    })
  }
  return out
}

export async function saveHouseAccount(ctx: Ctx, id: string, raw: HouseAccountInput): Promise<void> {
  within(ctx, 'ledger.receivables', null)
  const input = HouseAccountInput.parse(raw)
  await ctx.lock('ledger.house_accounts')
  const same = await ctx.tx
    .selectFrom('ledger.houseAccount')
    .select('id')
    .where(sql<boolean>`lower(name) = lower(${input.name})`)
    .where('id', '<>', id)
    .executeTakeFirst()
  if (same) throw conflict('account_name_taken', 'Another account has this name')
  const values = {
    name: input.name,
    nameAr: input.nameAr ?? null,
    trn: input.trn ?? null,
    address: input.address ?? null,
    contactName: input.contactName ?? null,
    phone: input.phone ?? null,
    email: input.email ?? null,
    limitFils: input.limitFils,
    termsDays: input.termsDays,
    blocked: input.blocked,
  }
  await ctx.tx
    .insertInto('ledger.houseAccount')
    .values({ id, companyId: ctx.companyId, createdAt: ctx.now.toISOString(), ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('ledger.account_saved', {
    entity: 'house_account',
    entityId: id,
    details: { name: input.name },
  })
  await ctx.live('ledger', { branchId: null })
}

/**
 * A bill goes on an account. Called by payments in the same transaction that takes the money, so the limit holds also
 * when two tills charge the same account at once. Without accounts set up, a bill on account needs no account.
 */
export async function chargeHouseAccount(
  ctx: Ctx,
  charge: {
    accountId?: string | null | undefined
    paymentId: string
    amountFils: number
    number: string
    date: string
    /** Who of the company signs, on an account that names its people. */
    personId?: string | null | undefined
  },
): Promise<void> {
  if (!charge.accountId) {
    const any = await ctx.tx.selectFrom('ledger.houseAccount').select('id').limit(1).executeTakeFirst()
    if (any) throw invalid('account_required', 'Choose the account')
    return
  }
  await lockAccount(ctx, charge.accountId)
  const account = await find(ctx, charge.accountId)
  if (account.blocked) throw conflict('account_blocked', 'This account may not be charged')
  if (account.limitFils !== null) {
    const owed = await owedNow(ctx, account)
    if (owed + charge.amountFils > account.limitFils) {
      throw conflict('over_credit_limit', 'More than this account may owe', {
        availableFils: Math.max(0, account.limitFils - owed),
      })
    }
  }
  // A payment sent again is the same signature: it is not counted against the month a second time.
  const known = await ctx.tx
    .selectFrom('ledger.charge')
    .select('id')
    .where('paymentId', '=', charge.paymentId)
    .where('sourceType', '=', 'sale')
    .executeTakeFirst()
  const personId = known
    ? null
    : await checkSigner(ctx, account.id, charge.personId, charge.amountFils, charge.date)
  await ctx.tx
    .insertInto('ledger.charge')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      accountId: account.id,
      personId,
      sourceType: 'sale',
      sourceId: charge.paymentId,
      paymentId: charge.paymentId,
      number: charge.number,
      date: charge.date,
      dueDate: addDays(charge.date, account.termsDays),
      amountFils: charge.amountFils,
      createdAt: ctx.now.toISOString(),
    })
    .onConflict((c) => c.doNothing())
    .execute()
  if (await runsCompanyWork(ctx)) await allocateRefunds(ctx, account.id)
  await refreshOwed(ctx, account.id)
}

/** Which of these payments no account carries yet. */
export async function paymentsOnNoAccount(ctx: Ctx, paymentIds: readonly string[]): Promise<Set<string>> {
  if (paymentIds.length === 0) return new Set()
  const rows = await ctx.tx
    .selectFrom('ledger.charge')
    .select('paymentId')
    .where('paymentId', 'in', [...paymentIds])
    .execute()
  const carried = new Set(rows.map((r) => r.paymentId))
  return new Set(paymentIds.filter((id) => !carried.has(id)))
}

/** The sale's invoice number goes on the charge, for the statement. */
export async function noteInvoice(
  ctx: Ctx,
  invoice: { number: string; payments: { paymentId: string; method: string }[] },
): Promise<void> {
  const ids = invoice.payments.filter((p) => SIGNED.includes(p.method)).map((p) => p.paymentId)
  if (ids.length === 0) return
  await ctx.tx
    .updateTable('ledger.charge')
    .set({ invoiceNumber: invoice.number })
    .where('paymentId', 'in', ids)
    .where('sourceType', '=', 'sale')
    .execute()
}

/** Money given back on a bill that went on an account: the account owes that much less. */
export async function refundCharge(
  ctx: Ctx,
  refund: {
    refundId: string
    paymentId: string
    method: string
    amountFils: number
    tipFils: number
    businessDay: string
  },
): Promise<void> {
  if (!SIGNED.includes(refund.method)) return
  const original = await ctx.tx
    .selectFrom('ledger.charge')
    .selectAll()
    .where('paymentId', '=', refund.paymentId)
    .where('sourceType', '=', 'sale')
    .executeTakeFirst()
  if (!original) return
  await lockAccount(ctx, original.accountId)
  await ctx.tx
    .insertInto('ledger.charge')
    .values({
      id: sql<string>`platform.stable_id(${ctx.companyId}::text, 'ledger.refund_charge', ${refund.refundId}::text)`,
      companyId: ctx.companyId,
      branchId: original.branchId,
      accountId: original.accountId,
      sourceType: 'refund',
      sourceId: refund.refundId,
      paymentId: refund.paymentId,
      number: original.number,
      invoiceNumber: original.invoiceNumber,
      date: refund.businessDay,
      dueDate: refund.businessDay,
      amountFils: -(refund.amountFils + refund.tipFils),
      createdAt: ctx.now.toISOString(),
    })
    .onConflict((c) => c.doNothing())
    .execute()
  if (!(await runsCompanyWork(ctx))) return
  await allocateRefunds(ctx, original.accountId)
  await refreshOwed(ctx, original.accountId)
}

/**
 * Takes each refund off the invoice it belongs to, and what that invoice no longer needs off the oldest unpaid ones, so
 * that nothing refunded is ever asked for. The cloud's work.
 */
async function allocateRefunds(ctx: Ctx, accountId: string): Promise<void> {
  await lockAccount(ctx, accountId)
  const { rows } = await sql<{ id: string; chargeId: string | null; date: string; fils: number }>`
    select r.id, s.id as charge_id, r.date::text as date,
           (-r.amount_fils - coalesce((select sum(a.amount_fils) from ledger.allocation a where a.source_id = r.id), 0))::bigint
             as fils
      from ledger.charge r
      left join ledger.charge s on s.payment_id = r.payment_id and s.source_type = 'sale'
     where r.account_id = ${accountId} and r.source_type in ('refund', 'till')
     order by r.created_at, r.id`.execute(ctx.tx)
  const of = await companyOfCharges(ctx, accountId)
  for (const refund of rows) {
    if (refund.fils <= 0) continue
    // Money and refunds of one company never pay the invoices of another.
    const company = of.get(refund.id)
    const open = (await openItems(ctx, accountId)).filter((o) => of.get(o.chargeId) === company)
    open.sort((a, b) => Number(b.chargeId === refund.chargeId) - Number(a.chargeId === refund.chargeId))
    let left = refund.fils
    for (const item of open) {
      const fils = Math.min(left, item.openFils)
      if (fils <= 0) break
      await ctx.tx
        .insertInto('ledger.allocation')
        .values({
          id: ctx.newId(),
          companyId: ctx.companyId,
          accountId,
          chargeId: item.chargeId,
          sourceId: refund.id,
          kind: 'refund',
          date: refund.date,
          amountFils: fils,
        })
        .execute()
      left -= fils
    }
  }
}

export async function addOpeningCharge(
  ctx: Ctx,
  accountId: string,
  input: z.infer<typeof OpeningChargeInput>,
): Promise<void> {
  within(ctx, 'ledger.receivables', null)
  await lockAccount(ctx, accountId)
  const account = await find(ctx, accountId)
  if (input.date > localDate(ctx.now)) throw invalid('future_date', 'The date is in the future')
  const taken = await ctx.tx
    .selectFrom('ledger.charge')
    .select('id')
    .where('accountId', '=', accountId)
    .where('sourceType', '=', 'opening')
    .where('number', '=', input.number)
    .executeTakeFirst()
  if (taken) throw conflict('charge_duplicate', 'This invoice was already entered')
  const id = ctx.newId()
  await ctx.tx
    .insertInto('ledger.charge')
    .values({
      id,
      companyId: ctx.companyId,
      accountId,
      sourceType: 'opening',
      sourceId: id,
      number: input.number,
      invoiceNumber: input.number,
      date: input.date,
      dueDate: addDays(input.date, account.termsDays),
      amountFils: input.amountFils,
      createdAt: ctx.now.toISOString(),
    })
    .execute()
  const ids = await accountIds(ctx)
  await writeEntry(ctx, {
    sourceType: 'opening_charge',
    sourceKey: id,
    date: localDate(ctx.now),
    memoKey: 'opening_charge',
    memo: { party: account.name, number: input.number },
    branchId: null,
    lines: [
      { accountId: ids.house_receivable, fils: input.amountFils, partyId: accountId },
      { accountId: ids.opening, fils: -input.amountFils },
    ],
  })
  await allocateRefunds(ctx, accountId)
  await refreshOwed(ctx, accountId)
}

export async function receiveFromAccount(
  ctx: Ctx,
  accountId: string,
  input: AccountReceiptInput,
): Promise<void> {
  within(ctx, 'ledger.receivables', null)
  await lockAccount(ctx, accountId)
  const account = await find(ctx, accountId)
  if (input.date > localDate(ctx.now)) throw invalid('future_date', 'The date is in the future')
  await allocateRefunds(ctx, accountId)
  // Money paid to one company settles that company's invoices only. Left out: the business itself.
  const paidTo = input.entityId ?? ctx.companyId
  if (!(await listLegalEntities(ctx)).some((e) => e.id === paidTo)) throw notFound('Company')
  const of = await companyOfCharges(ctx, accountId)
  const open = (await openItems(ctx, accountId)).filter((o) => of.size === 0 || of.get(o.chargeId) === paidTo)
  const other = paidTo === ctx.companyId ? undefined : paidTo
  let shares: { chargeId: string; fils: number }[]
  if (input.allocations) {
    shares = input.allocations.map((a) => {
      const item = open.find((o) => o.chargeId === a.chargeId)
      if (!item || a.amountFils > item.openFils) {
        throw conflict('more_than_open', 'More than is still open on this invoice')
      }
      return { chargeId: a.chargeId, fils: a.amountFils }
    })
    if (new Set(shares.map((s) => s.chargeId)).size !== shares.length) {
      throw invalid('bill_twice', 'An invoice is listed twice')
    }
  } else {
    shares = oldestFirst(open, input.amountFils).map((s) => ({ chargeId: s.item.chargeId, fils: s.fils }))
  }
  const placed = shares.reduce((s, a) => s + a.fils, 0)
  if (placed !== input.amountFils) {
    if (!input.allocations) throw conflict('more_than_open', 'More than this account owes')
    throw invalid('payments_differ', 'The invoices chosen must add up to the amount')
  }
  const id = ctx.newId()
  await ctx.tx
    .insertInto('ledger.receipt')
    .values({
      id,
      companyId: ctx.companyId,
      accountId,
      entityId: other ?? null,
      date: input.date,
      method: input.method,
      reference: input.reference ?? null,
      amountFils: input.amountFils,
      createdAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.tx
    .insertInto('ledger.allocation')
    .values(
      shares.map((s) => ({
        id: ctx.newId(),
        companyId: ctx.companyId,
        accountId,
        chargeId: s.chargeId,
        sourceId: id,
        kind: 'receipt' as const,
        date: input.date,
        amountFils: s.fils,
      })),
    )
    .execute()
  const ids = await accountIds(ctx)
  const into = { bank: ids.bank, cash: ids.cash_safe, cheque: ids.cheques_received }[input.method]
  await writeEntry(
    ctx,
    {
      sourceType: 'account_receipt',
      sourceKey: id,
      date: input.date,
      memoKey: 'account_paid',
      memo: { party: account.name },
      branchId: null,
      lines: [
        { accountId: into, fils: input.amountFils, entityId: other },
        { accountId: ids.house_receivable, fils: -input.amountFils, partyId: accountId, entityId: other },
      ],
    },
    true,
  )
  if (input.method === 'cheque') {
    await ctx.tx
      .insertInto('ledger.cheque')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        direction: 'received',
        purpose: 'customer',
        number: input.reference as string,
        bankName: input.bankName ?? null,
        date: input.chequeDate as string,
        amountFils: input.amountFils,
        party: account.name,
        paymentId: id,
        houseAccountId: accountId,
      })
      .execute()
  }
  await refreshOwed(ctx, accountId)
  await ctx.audit('ledger.account_paid', {
    entity: 'house_account',
    entityId: accountId,
    details: { name: account.name, amountFils: input.amountFils, method: input.method },
  })
}

/** A cheque that did not go through leaves the invoices it had paid open again. */
export async function returnReceipt(
  ctx: Ctx,
  receiptId: string,
  accountId: string,
  date: string,
): Promise<void> {
  await lockAccount(ctx, accountId)
  const paid = await ctx.tx
    .selectFrom('ledger.allocation')
    .select(['chargeId', 'amountFils'])
    .where('sourceId', '=', receiptId)
    .where('kind', '=', 'receipt')
    .execute()
  if (paid.length > 0) {
    await ctx.tx
      .insertInto('ledger.allocation')
      .values(
        paid.map((p) => ({
          id: ctx.newId(),
          companyId: ctx.companyId,
          accountId,
          chargeId: p.chargeId,
          sourceId: receiptId,
          kind: 'returned' as const,
          date,
          amountFils: -p.amountFils,
        })),
      )
      .execute()
  }
  // A reopened invoice may now take up money a refund had left over.
  if (await runsCompanyWork(ctx)) await allocateRefunds(ctx, accountId)
  await refreshOwed(ctx, accountId)
}

async function movements(ctx: Ctx, id: string): Promise<Movement[]> {
  const { rows } = await sql<Movement>`
    select date::text as date, case source_type when 'till' then 'receipt' else source_type end as kind,
           coalesce(invoice_number, number) as number,
           amount_fils as fils, created_at as at
      from ledger.charge where account_id = ${id}
    union all
    select date::text, 'receipt', coalesce(reference, ''), -amount_fils, created_at
      from ledger.receipt where account_id = ${id}
    union all
    select a.date::text, 'returned', coalesce(r.reference, ''), sum(-a.amount_fils)::bigint, r.created_at
      from ledger.allocation a join ledger.receipt r on r.id = a.source_id
     where a.account_id = ${id} and a.kind = 'returned'
     group by a.date, r.reference, r.created_at
     order by 1, 5`.execute(ctx.tx)
  return rows
}

/**
 * One company's part: what it charged, and what was paid, given back or bounced against exactly those charges, as the
 * money was placed on them.
 */
async function movementsOf(ctx: Ctx, id: string, charges: Set<string>): Promise<Movement[]> {
  const mine = [...charges]
  if (mine.length === 0) return []
  const { rows } = await sql<Movement>`
    select date::text as date, source_type as kind, coalesce(invoice_number, number) as number,
           amount_fils as fils, created_at as at
      from ledger.charge where account_id = ${id} and id in (${sql.join(mine)})
    union all
    select a.date::text, case a.kind when 'refund' then 'refund' when 'returned' then 'returned' else 'receipt' end,
           coalesce(r.reference, c.invoice_number, c.number), (-a.amount_fils)::bigint, coalesce(r.created_at, c.created_at)
      from ledger.allocation a
      join ledger.charge c on c.id = a.charge_id
      left join ledger.receipt r on r.id = a.source_id
     where a.account_id = ${id} and a.charge_id in (${sql.join(mine)})
     order by 1, 5`.execute(ctx.tx)
  return rows
}

/** The charges of an account that one of the companies made: by where and when each was made. */
async function chargesOf(ctx: Ctx, accountId: string, entityId: string): Promise<Set<string>> {
  const { rows } = await sql<{ id: string; branchId: string | null; date: string }>`
    select id, branch_id, date::text as date from ledger.charge
     where account_id = ${accountId} and amount_fils > 0`.execute(ctx.tx)
  const known = new Map<string, string>()
  const mine = new Set<string>()
  for (const r of rows) {
    const key = `${r.branchId}:${r.date}`
    const of = known.get(key) ?? (await entityAt(ctx, r.branchId, r.date)).id
    known.set(key, of)
    if (of === entityId) mine.add(r.id)
  }
  return mine
}

interface Movement {
  date: string
  kind: string
  number: string
  fils: number
  at: string
}

export async function accountStatement(
  ctx: Ctx,
  id: string,
  query: { from?: string | undefined; to?: string | undefined; entityId?: string | undefined },
): Promise<AccountStatement> {
  within(ctx, 'ledger.receivables', null)
  const row = await find(ctx, id)
  const to = query.to ?? localDate(ctx.now)
  const from = query.from ?? addDays(to, -90)
  const entities = await listLegalEntities(ctx)
  const chosen = entities.find((e) => e.id === query.entityId) ?? entities[0]
  if (!chosen) throw notFound('Company')
  const split = entities.length > 1
  const rows = split
    ? await movementsOf(ctx, id, await chargesOf(ctx, id, chosen.id))
    : await movements(ctx, id)
  const openingFils = rows.filter((r) => r.date < from).reduce((s, r) => s + r.fils, 0)
  let balance = openingFils
  const lines = rows
    .filter((r) => r.date >= from && r.date <= to)
    .map((r) => {
      balance += r.fils
      return {
        date: r.date,
        kind: r.kind as AccountStatement['lines'][number]['kind'],
        number: r.number,
        amountFils: r.fils,
        balanceFils: balance,
      }
    })
  const [account] = await describe(ctx, [row])
  const open = (await openItems(ctx, id)).map(({ accountId: _, ...o }) => o)
  const closingFils = balance
  // With several companies the figures at the top are this company's too.
  const theirs = split ? await chargesOf(ctx, id, chosen.id) : null
  const owed = theirs ? open.filter((o) => theirs.has(o.chargeId)) : open
  const ages = ageOf(owed, localDate(ctx.now))
  return {
    account: theirs
      ? {
          ...(account as HouseAccount),
          owedFils: owed.reduce((s, o) => s + o.openFils, 0),
          overdueFils: overdueOf(ages),
          ages,
        }
      : (account as HouseAccount),
    seller: { legalName: chosen.name, legalNameAr: chosen.nameAr, trn: chosen.trn },
    companies: split ? entities.map((e) => ({ id: e.id, name: e.name })) : [],
    from,
    to,
    openingFils,
    lines,
    closingFils,
    open: owed,
  }
}

export async function recordReminder(ctx: Ctx, id: string): Promise<void> {
  within(ctx, 'ledger.receivables', null)
  const [account] = await describe(ctx, [await find(ctx, id)])
  if (!account || account.overdueFils <= 0)
    throw invalid('nothing_overdue', 'Nothing is overdue on this account')
  await ctx.tx
    .insertInto('ledger.reminder')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      accountId: id,
      sentAt: ctx.now.toISOString(),
      sentBy: ctx.actor.name,
      overdueFils: account.overdueFils,
    })
    .execute()
  await ctx.audit('ledger.reminder_sent', { entity: 'house_account', entityId: id })
  await ctx.live('ledger', { branchId: null })
}

/** Runs daily: tells the accountant about accounts that are late, once a week each. */
export async function warnOverdue(ctx: Ctx): Promise<void> {
  const today = localDate(ctx.now)
  const weekStart = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7))
  for (const account of await describe(ctx, await allAccounts(ctx))) {
    if (account.overdueFils <= 0) continue
    await ctx.notify({
      kind: 'ledger.debt_overdue',
      severity: 'warning',
      params: { name: account.name },
      link: '/money/customer-accounts',
      permission: 'ledger.receivables',
      branchId: null,
      dedupeKey: `overdue:${account.id}:${weekStart}`,
    })
  }
}

/** Accounts with this name or tax number, as buyers for an invoice. */
/** The name of one account, for whoever is asked to approve money on it. */
export async function houseAccountName(ctx: Ctx, id: string): Promise<string | null> {
  const row = await ctx.tx
    .selectFrom('ledger.houseAccount')
    .select('name')
    .where('id', '=', id)
    .executeTakeFirst()
  return row?.name ?? null
}

export async function houseAccountCompanies(ctx: Ctx, search: string): Promise<Buyer[]> {
  const wanted = search.toLowerCase()
  return (await allAccounts(ctx))
    .filter((a) => [a.name, a.nameAr, a.trn].some((v) => v?.toLowerCase().includes(wanted)))
    .map((a) => ({ name: a.name, nameAr: a.nameAr, trn: a.trn, address: a.address, email: a.email }))
}

/**
 * Money an account brings to the till, already counted into the shift by payments, which also announces it for the
 * books. Here it comes off what they owe: the oldest invoices first.
 */
export async function collectFromAccount(
  ctx: Ctx,
  collected: { accountId: string; paymentId: string; amountFils: number; date: string },
): Promise<{ name: string }> {
  await lockAccount(ctx, collected.accountId)
  const account = await find(ctx, collected.accountId)
  let owed = await owedNow(ctx, account)
  if ((await listLegalEntities(ctx)).length > 1) {
    const here = (await entityAt(ctx, ctx.branch, collected.date)).id
    const of = await companyOfCharges(ctx, account.id)
    const theirs = (await openItems(ctx, account.id)).filter((o) => of.get(o.chargeId) === here)
    owed = Math.min(
      owed,
      theirs.reduce((s, o) => s + o.openFils, 0),
    )
  }
  if (collected.amountFils > owed) {
    throw conflict('more_than_open', 'More than this account owes')
  }
  await ctx.tx
    .insertInto('ledger.charge')
    .values({
      id: sql<string>`platform.stable_id(${ctx.companyId}::text, 'ledger.till_receipt', ${collected.paymentId}::text)`,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      accountId: account.id,
      sourceType: 'till',
      sourceId: collected.paymentId,
      number: '',
      date: collected.date,
      dueDate: collected.date,
      amountFils: -collected.amountFils,
      createdAt: ctx.now.toISOString(),
    })
    .onConflict((c) => c.doNothing())
    .execute()
  if (await runsCompanyWork(ctx)) await allocateRefunds(ctx, account.id)
  await refreshOwed(ctx, account.id)
  return { name: account.name }
}
