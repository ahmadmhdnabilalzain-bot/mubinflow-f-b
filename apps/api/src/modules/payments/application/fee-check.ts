import type {
  CardArea,
  CardScheme,
  CheckedPayout,
  FeeCheckReport,
  FeeClaimState,
  FeeRule,
  LateMoney,
} from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { agreedFee, checkPayout, type MoneyIn, ruleFor } from '../domain/fees.ts'

/** How far back payouts are checked. */
const PAYOUTS_SHOWN = 100

export async function feeRules(ctx: Ctx): Promise<FeeRule[]> {
  const rows = await ctx.tx
    .selectFrom('payments.feeRule')
    .select(['id', 'method', 'provider', 'scheme', 'area', 'rateBp', 'fixedFils', 'payoutDays'])
    .where('companyId', '=', ctx.companyId)
    .orderBy('method')
    .orderBy('provider')
    .orderBy('scheme')
    .orderBy('id')
    .execute()
  return rows as FeeRule[]
}

export async function saveFeeRule(ctx: Ctx, id: string, input: Omit<FeeRule, 'id'>): Promise<void> {
  await ctx.lock('payments.fee_rules')
  const same = (await feeRules(ctx)).find(
    (rule) =>
      rule.id !== id &&
      rule.method === input.method &&
      rule.provider.toLowerCase() === input.provider.toLowerCase() &&
      rule.scheme === input.scheme &&
      rule.area === input.area,
  )
  if (same) throw conflict('fee_rule_twice', 'There is already a fee for exactly these payments')
  await ctx.tx
    .insertInto('payments.feeRule')
    .values({ id, companyId: ctx.companyId, ...input })
    .onConflict((c) => c.column('id').doUpdateSet(input))
    .execute()
  await ctx.audit('payments.fee_rule_saved', { entity: 'fee_rule', entityId: id, details: { ...input } })
}

export async function removeFeeRule(ctx: Ctx, id: string): Promise<void> {
  await ctx.tx.deleteFrom('payments.feeRule').where('id', '=', id).execute()
  await ctx.audit('payments.fee_rule_removed', { entity: 'fee_rule', entityId: id })
}

interface Settled {
  settlementId: string
  id: string
  provider: string | null
  cardScheme: string | null
  cardArea: string | null
  amountFils: number
  takenAt: string
  reference: string | null
  invoiceNumber: string | null
}

const moneyIn = (method: 'card' | 'online', provider: string, row: Settled): MoneyIn => ({
  id: row.id,
  method,
  provider,
  scheme: row.cardScheme as CardScheme | null,
  area: row.cardArea as CardArea | null,
  amountFils: row.amountFils,
})

async function checkedPayouts(ctx: Ctx, rules: FeeRule[]): Promise<CheckedPayout[]> {
  const payouts = await ctx.tx
    .selectFrom('payments.settlement as s')
    .leftJoin('payments.feeClaim as c', 'c.settlementId', 's.id')
    .select([
      's.id',
      's.provider',
      's.method',
      's.date',
      's.grossFils',
      's.feeFils',
      's.feeVatFils',
      'c.state',
    ])
    .where('s.companyId', '=', ctx.companyId)
    .orderBy('s.date', 'desc')
    .orderBy('s.id', 'desc')
    .limit(PAYOUTS_SHOWN)
    .execute()
  if (payouts.length === 0) return []
  // Refunds cost no fee of their own, so only the payments in each payout are counted.
  const { rows } = await sql<Settled>`
    select i.settlement_id, p.id, p.provider, p.card_scheme, p.card_area,
      p.amount_fils + p.tip_fils as amount_fils, p.taken_at, p.provider_ref as reference,
      r.number as invoice_number
    from payments.settlement_item i join payments.payment p on p.id = i.item_id
    left join lateral (
      select number from payments.receipt where check_id = p.check_id order by at desc limit 1
    ) r on true
    where i.settlement_id = any(${payouts.map((p) => p.id)}::uuid[])
    order by p.taken_at, p.id
  `.execute(ctx.tx)
  return payouts.map((payout) => {
    const method = payout.method as 'card' | 'online'
    const paid = rows
      .filter((row) => row.settlementId === payout.id)
      // Online the company is known for each payment; a card machine's company is the one that paid out.
      .map((row) => ({
        row,
        money: moneyIn(method, method === 'online' ? (row.provider ?? '') : payout.provider, row),
      }))
    const check = checkPayout(
      paid.map((p) => p.money),
      rules,
      payout,
    )
    return {
      ...payout,
      method,
      ...check,
      state: payout.state as FeeClaimState | null,
      lines: check.overFils
        ? paid.map(({ row, money }) => ({
            takenAt: row.takenAt,
            reference: row.reference,
            invoiceNumber: row.invoiceNumber,
            scheme: money.scheme,
            amountFils: money.amountFils,
            agreedFeeFils: agreedFee(rules, money) ?? 0,
          }))
        : [],
    }
  })
}

async function lateMoney(ctx: Ctx, rules: FeeRule[]): Promise<LateMoney[]> {
  if (rules.length === 0) return []
  const { rows } = await sql<Settled & { method: 'card' | 'online'; businessDay: string }>`
    select p.id, p.method, p.provider, p.provider_ref as reference, p.card_scheme, p.card_area,
      p.taken_at, p.business_day, p.amount_fils + p.tip_fils as amount_fils, r.number as invoice_number
    from payments.payment p
    left join lateral (
      select number from payments.receipt where check_id = p.check_id order by at desc limit 1
    ) r on true
    where p.company_id = ${ctx.companyId} and p.method in ('card', 'online')
      and p.amount_fils + p.tip_fils > 0
      and not exists (select 1 from payments.settlement_item i where i.item_id = p.id)
      -- Money already given back is not waited for.
      and (select coalesce(sum(f.amount_fils + f.tip_fils), 0) from payments.refund f where f.payment_id = p.id)
        < p.amount_fils + p.tip_fils
    order by p.business_day, p.id
    limit 500
  `.execute(ctx.tx)
  const today = localDate(ctx.now)
  return rows.flatMap((row) => {
    const provider = row.method === 'online' ? (row.provider ?? '') : ''
    // A card machine's company is not known until it pays, so the longest agreed wait for a card counts.
    const known = ruleFor(rules, moneyIn(row.method, provider, row))
    const days =
      known?.payoutDays ??
      Math.max(-1, ...rules.filter((rule) => rule.method === row.method).map((rule) => rule.payoutDays))
    if (days < 0) return []
    const dueOn = addDays(row.businessDay, days)
    if (dueOn >= today) return []
    return [
      {
        id: row.id,
        takenAt: row.takenAt,
        businessDay: row.businessDay,
        dueOn,
        method: row.method,
        provider: row.method === 'online' ? (row.provider ?? '') : '',
        reference: row.reference,
        invoiceNumber: row.invoiceNumber,
        amountFils: row.amountFils,
      },
    ]
  })
}

export async function feeCheck(ctx: Ctx): Promise<FeeCheckReport> {
  const rules = await feeRules(ctx)
  const { rows } = await sql<{ provider: string }>`
    select distinct provider from payments.payment where method = 'online' and provider is not null
    union select distinct provider from payments.settlement
    order by provider
  `.execute(ctx.tx)
  return {
    payouts: await checkedPayouts(ctx, rules),
    late: await lateMoney(ctx, rules),
    providers: rows.map((r) => r.provider),
  }
}

export async function saveFeeClaim(ctx: Ctx, settlementId: string, state: FeeClaimState): Promise<void> {
  const payout = await ctx.tx
    .selectFrom('payments.settlement')
    .select('id')
    .where('id', '=', settlementId)
    .executeTakeFirst()
  if (!payout) throw notFound('Payout')
  const values = { state, byName: ctx.actor.name, at: ctx.now.toISOString() }
  await ctx.tx
    .insertInto('payments.feeClaim')
    .values({
      id: sql<string>`platform.stable_id(${ctx.companyId}::text, 'payments.fee_claim', ${settlementId})`,
      companyId: ctx.companyId,
      settlementId,
      ...values,
    })
    .onConflict((c) => c.columns(['companyId', 'settlementId']).doUpdateSet(values))
    .execute()
  await ctx.audit('payments.fee_claim_saved', {
    entity: 'payout',
    entityId: settlementId,
    details: { state },
  })
}
