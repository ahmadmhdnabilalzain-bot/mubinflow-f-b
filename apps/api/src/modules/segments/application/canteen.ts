import type { MealAccount, MealAccountInput, MealImportResult, MealImportRow } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { checkForPayment } from '../../ordering/index.ts'
import { payFromAccount, receiveForAccount, returnStoredMoney } from '../../payments/index.ts'
import { mealTake } from '../domain/counter.ts'
import { CANTEEN, requireVenue, tradingDay } from './venue.ts'

const balances = async (ctx: Ctx, ids: readonly string[]) => {
  if (ids.length === 0) return new Map<string, number>()
  const rows = await ctx.tx
    .selectFrom('segments.mealMovement')
    .select(['accountId', sql<number>`sum(amount_fils)::bigint`.as('fils')])
    .where('accountId', 'in', [...ids])
    .groupBy('accountId')
    .execute()
  return new Map(rows.map((r) => [r.accountId as string, Number(r.fils)]))
}

export async function listAccounts(ctx: Ctx, search: string | undefined): Promise<MealAccount[]> {
  await requireVenue(ctx, CANTEEN)
  let query = ctx.tx
    .selectFrom('segments.mealAccount')
    .select(['id', 'name', 'code', 'kind', 'payer', 'dailyLimitFils', 'active'])
    .orderBy('name')
    .limit(200)
  const wanted = search?.trim()
  if (wanted) {
    const like = `%${wanted.replace(/[%_\\]/g, '\\$&')}%`
    query = query.where((eb) => eb.or([eb('name', 'ilike', like), eb('code', 'ilike', like)]))
  }
  const rows = await query.execute()
  const money = await balances(
    ctx,
    rows.map((r) => r.id),
  )
  return rows.map((r) => {
    const sum = money.get(r.id) ?? 0
    // A company account's movements are negative until its bill is paid: show what is owed.
    return { ...r, kind: r.kind as MealAccount['kind'], balanceFils: r.kind === 'company' ? -sum || 0 : sum }
  })
}

export async function saveAccount(ctx: Ctx, id: string, input: z.output<typeof MealAccountInput>) {
  await requireVenue(ctx, CANTEEN)
  if (input.kind === 'company' && !input.payer) throw invalid('payer_needed', 'Say who pays the bill')
  await ctx.lock('segments.meal_codes')
  const taken = await ctx.tx
    .selectFrom('segments.mealAccount')
    .select('id')
    .where('code', '=', input.code)
    .where('id', '<>', id)
    .executeTakeFirst()
  if (taken) throw conflict('code_taken', 'Another account has this number')
  const values = { ...input, payer: input.payer || null, dailyLimitFils: input.dailyLimitFils ?? null }
  await ctx.tx
    .insertInto('segments.mealAccount')
    .values({ id, companyId: ctx.companyId, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('segments.meal_account_saved', {
    entity: 'meal_account',
    entityId: id,
    details: { code: input.code, kind: input.kind },
  })
  await ctx.live('segments', { branchId: null })
  return { ok: true as const }
}

const lockAccount = async (ctx: Ctx, id: string) => {
  await ctx.lock(`segments.meal:${id}`)
  const account = await ctx.tx
    .selectFrom('segments.mealAccount')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirst()
  if (!account) throw notFound('Account')
  return account
}

async function addMovement(
  ctx: Ctx,
  movement: {
    accountId: string | null
    payer: string | null
    kind: 'top_up' | 'meal' | 'refund' | 'bill_paid' | 'given_back'
    amountFils: number
    paymentId: string
    checkId: string | null
  },
) {
  await ctx.tx
    .insertInto('segments.mealMovement')
    .values({
      ...movement,
      id: ctx.newId(),
      companyId: ctx.companyId,
      takenAtBranchId: ctx.branch,
      at: ctx.now.toISOString(),
      businessDay: await tradingDay(ctx),
    })
    .onConflict((c) => c.columns(['companyId', 'paymentId', 'kind']).doNothing())
    .execute()
  await ctx.live('segments', { branchId: null })
}

type Money = { paymentId: string; method: 'cash' | 'card' | 'bank_transfer'; amountFils: number }

export async function topUp(ctx: Ctx, accountId: string, input: Money) {
  await requireVenue(ctx, CANTEEN)
  ctx.require('payments.take')
  const account = await lockAccount(ctx, accountId)
  if (account.kind !== 'prepaid') throw invalid('not_prepaid', 'Only prepaid accounts take money in advance')
  await receiveForAccount(ctx, {
    ...input,
    purpose: 'store_credit',
    referenceId: accountId,
    detail: `${account.code} · ${account.name}`,
  })
  await addMovement(ctx, {
    accountId,
    payer: null,
    kind: 'top_up',
    amountFils: input.amountFils,
    paymentId: input.paymentId,
    checkId: null,
  })
  return { ok: true as const }
}

export async function payMeal(ctx: Ctx, checkId: string, input: { paymentId: string; accountId: string }) {
  await requireVenue(ctx, CANTEEN)
  const account = await lockAccount(ctx, input.accountId)
  const balance = async () => (await balances(ctx, [account.id])).get(account.id) ?? 0
  const shown = async () => (account.kind === 'company' ? -(await balance()) || 0 : balance())
  const done = await ctx.tx
    .selectFrom('segments.mealMovement')
    .select('amountFils')
    .where('paymentId', '=', input.paymentId)
    .where('kind', '=', 'meal')
    .executeTakeFirst()
  const check = await checkForPayment(ctx, checkId)
  if (!check) throw notFound('Check')
  if (done) return { usedFils: -done.amountFils, openFils: check.openFils, balanceFils: await shown() }
  if (!account.active) throw invalid('account_off', 'This account is switched off')
  const today = await tradingDay(ctx)
  const { taken } = await ctx.tx
    .selectFrom('segments.mealMovement')
    .select(sql<number>`coalesce(-sum(amount_fils), 0)::bigint`.as('taken'))
    .where('accountId', '=', account.id)
    .where('kind', 'in', ['meal', 'refund'])
    .where('businessDay', '=', today)
    .executeTakeFirstOrThrow()
  const use = mealTake({
    kind: account.kind as 'prepaid',
    openFils: check.openFils,
    balanceFils: await balance(),
    dailyLimitFils: account.dailyLimitFils,
    takenTodayFils: Number(taken),
  })
  if (use === 0) throw conflict('nothing_left', 'Nothing is left on this plan for today')
  const result = await payFromAccount(ctx, checkId, {
    paymentId: input.paymentId,
    method: account.kind === 'prepaid' ? 'store_credit' : 'house_account',
    amountFils: use,
    tipFils: 0,
    detail: `${account.code} · ${account.name}`,
  })
  await addMovement(ctx, {
    accountId: account.id,
    payer: account.payer,
    kind: 'meal',
    amountFils: -use,
    paymentId: input.paymentId,
    checkId,
  })
  return { usedFils: use, openFils: result.openFils, balanceFils: await shown() }
}

/** Money given back on a meal returns to the plan it came from. */
export async function onMealRefund(
  ctx: Ctx,
  refund: { refundId: string; paymentId: string; amountFils: number },
): Promise<void> {
  const meal = await ctx.tx
    .selectFrom('segments.mealMovement')
    .selectAll()
    .where('paymentId', '=', refund.paymentId)
    .where('kind', '=', 'meal')
    .executeTakeFirst()
  if (!meal) return
  await addMovement(ctx.inBranch(meal.takenAtBranchId), {
    accountId: meal.accountId,
    payer: meal.payer,
    kind: 'refund',
    amountFils: refund.amountFils,
    paymentId: refund.refundId,
    checkId: meal.checkId,
  })
}

export async function statements(ctx: Ctx, month: string) {
  await requireVenue(ctx, CANTEEN)
  const first = `${month}-01`
  const next = `${addDays(first, 32).slice(0, 7)}-01`
  const rows = await ctx.tx
    .selectFrom('segments.mealMovement as m')
    .innerJoin('segments.mealAccount as a', 'a.id', 'm.accountId')
    .select([
      'a.id as accountId',
      'a.name',
      'a.code',
      'm.payer',
      sql<number>`count(*) filter (where m.kind = 'meal')::int`.as('meals'),
      sql<number>`(-sum(m.amount_fils))::bigint`.as('fils'),
    ])
    .where('a.kind', '=', 'company')
    .where('m.businessDay', '>=', first)
    .where('m.businessDay', '<', next)
    .groupBy(['a.id', 'a.name', 'a.code', 'm.payer'])
    .orderBy('a.name')
    .execute()
  const byPayer = new Map<
    string,
    { accountId: string; name: string; code: string; meals: number; fils: number }[]
  >()
  for (const { payer, fils, ...r } of rows) {
    const people = byPayer.get(payer ?? '') ?? []
    people.push({ ...r, fils: Number(fils) })
    byPayer.set(payer ?? '', people)
  }
  return [...byPayer].map(([payer, people]) => ({
    payer,
    totalFils: people.reduce((s, p) => s + p.fils, 0),
    people,
  }))
}

export async function billPaid(ctx: Ctx, input: Money & { payer: string }) {
  await requireVenue(ctx, CANTEEN)
  if (input.method === 'bank_transfer') await ctx.allow('payments.on_account')
  else ctx.require('payments.take')
  await receiveForAccount(ctx, {
    paymentId: input.paymentId,
    method: input.method,
    amountFils: input.amountFils,
    purpose: 'house_account',
    referenceId: input.paymentId,
    detail: input.payer,
  })
  await addMovement(ctx, {
    accountId: null,
    payer: input.payer,
    kind: 'bill_paid',
    amountFils: input.amountFils,
    paymentId: input.paymentId,
    checkId: null,
  })
  await ctx.audit('segments.meal_bill_paid', {
    details: { payer: input.payer, amountFils: input.amountFils },
  })
  return { ok: true as const }
}

export async function giveBack(
  ctx: Ctx,
  accountId: string,
  input: { refundId: string; amountFils: number; reason: string; cardDone: boolean },
) {
  await requireVenue(ctx, CANTEEN)
  await ctx.allow('payments.refund')
  const account = await lockAccount(ctx, accountId)
  if (account.kind !== 'prepaid') throw invalid('not_prepaid', 'Only prepaid accounts take money in advance')
  const done = await ctx.tx
    .selectFrom('segments.mealMovement')
    .select('id')
    .where('paymentId', '=', input.refundId)
    .where('kind', '=', 'given_back')
    .executeTakeFirst()
  if (done) return { ok: true as const }
  const balance = (await balances(ctx, [accountId])).get(accountId) ?? 0
  if (input.amountFils > balance) {
    throw conflict('more_than_left', 'That is more than is left on this account')
  }
  await returnStoredMoney(ctx, { ...input, referenceId: accountId })
  await addMovement(ctx, {
    accountId,
    payer: null,
    kind: 'given_back',
    amountFils: -input.amountFils,
    paymentId: input.refundId,
    checkId: null,
  })
  await ctx.audit('segments.meal_money_back', {
    entity: 'meal_account',
    entityId: accountId,
    details: { amountFils: input.amountFils, reason: input.reason },
  })
  return { ok: true as const }
}

/** All rows or none: a half-imported staff list is harder to put right than one that was refused. */
export async function importAccounts(ctx: Ctx, rows: readonly MealImportRow[]): Promise<MealImportResult> {
  await requireVenue(ctx, CANTEEN)
  await ctx.lock('segments.meal_codes')
  const known = new Map(
    (await ctx.tx.selectFrom('segments.mealAccount').select(['id', 'code', 'kind', 'active']).execute()).map(
      (a) => [a.code, a],
    ),
  )
  const problems: MealImportResult['problems'] = []
  const seen = new Set<string>()
  const ready = rows.flatMap((raw, i) => {
    const row = i + 1
    const [name, code, payer] = [
      raw.name.trim().slice(0, 120),
      raw.code.trim().slice(0, 20),
      raw.payer.trim(),
    ]
    const limit = raw.dailyLimit.trim().replace(',', '.')
    const bad = (problem: MealImportResult['problems'][number]['code']) => {
      problems.push({ row, code: problem })
      return []
    }
    if (!name) return bad('name_needed')
    if (!code) return bad('code_needed')
    if (seen.has(code)) return bad('code_twice')
    seen.add(code)
    if (limit && !/^\d{1,6}(\.\d{1,2})?$/.test(limit)) return bad('bad_amount')
    const kind = payer ? ('company' as const) : ('prepaid' as const)
    const before = known.get(code)
    // Money already hangs on the account: who pays it is not changed from a spreadsheet.
    if (before && before.kind !== kind) return bad('kind_differs')
    return [
      {
        id: before?.id ?? ctx.newId(),
        name,
        code,
        kind,
        payer: payer || null,
        dailyLimitFils: limit ? Math.round(Number(limit) * 100) || null : null,
        isNew: !before,
      },
    ]
  })
  const added = ready.filter((r) => r.isNew).length
  const result = { added, changed: ready.length - added, problems }
  if (problems.length > 0) return { ...result, added: 0, changed: 0 }
  for (const { isNew, id, ...values } of ready) {
    await ctx.tx
      .insertInto('segments.mealAccount')
      .values({ id, companyId: ctx.companyId, ...values })
      .onConflict((c) => c.column('id').doUpdateSet(values))
      .execute()
  }
  await ctx.audit('segments.meal_accounts_imported', { details: { added, changed: result.changed } })
  await ctx.live('segments', { branchId: null })
  return result
}
