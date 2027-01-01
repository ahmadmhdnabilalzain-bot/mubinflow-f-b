import type { Account, AccountGroup, AccountType, Permission } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, forbidden } from '../../../platform/errors.ts'
import { type AccountKey, CHART } from '../domain/chart.ts'

/**
 * Money and books of the whole company, or of one branch. Someone who may only see some branches
 * must name one of them.
 */
export function within(ctx: Ctx, permission: Permission, branchId: string | null | undefined): void {
  const { actor } = ctx
  if (actor.kind === 'system' || actor.everywhere.has(permission)) return
  if (branchId && actor.byBranch.get(branchId)?.has(permission)) return
  throw forbidden(permission)
}

/** The standard chart sets itself up the first time the books are needed. */
export async function ensureChart(ctx: Ctx): Promise<void> {
  const count = () =>
    ctx.tx
      .selectFrom('ledger.account')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('key', 'is not', null)
      .executeTakeFirstOrThrow()
  const wanted = Object.keys(CHART).length
  if (Number((await count()).n) >= wanted) return
  await ctx.lock('ledger.chart')
  await ctx.tx
    .insertInto('ledger.account')
    .values(
      Object.entries(CHART).map(([key, a]) => ({
        // The same on every installation, and marked as a valid version 8 identifier.
        id: sql<string>`overlay(overlay(platform.stable_id(${ctx.companyId}::text, 'ledger.account', ${key})::text
          placing '8' from 15) placing '8' from 20)::uuid`,
        companyId: ctx.companyId,
        code: a.code,
        name: a.en,
        nameAr: a.ar,
        type: a.type,
        grp: a.group,
        key,
        money: 'money' in a && a.money === true,
      })),
    )
    .onConflict((c) => c.doNothing())
    .execute()
}

export async function listAccounts(ctx: Ctx): Promise<Account[]> {
  await ensureChart(ctx)
  const rows = await ctx.tx.selectFrom('ledger.account').selectAll().orderBy('code').execute()
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    nameAr: r.nameAr,
    type: r.type,
    group: r.grp,
    key: r.key,
    money: r.money,
  }))
}

/** Account id by key. */
export async function accountIds(ctx: Ctx): Promise<Record<AccountKey, string>> {
  await ensureChart(ctx)
  const rows = await ctx.tx
    .selectFrom('ledger.account')
    .select(['id', 'key'])
    .where('key', 'is not', null)
    .execute()
  return Object.fromEntries(rows.map((r) => [r.key, r.id])) as Record<AccountKey, string>
}

export async function addAccount(
  ctx: Ctx,
  input: { code: string; name: string; nameAr: string; type: AccountType; group: AccountGroup },
): Promise<Account> {
  await ensureChart(ctx)
  const id = ctx.newId()
  const added = await ctx.tx
    .insertInto('ledger.account')
    .values({
      id,
      companyId: ctx.companyId,
      code: input.code,
      name: input.name,
      nameAr: input.nameAr,
      type: input.type,
      grp: input.type === 'income' || input.type === 'expense' ? input.group : 'balance',
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  if (!added) throw conflict('code_taken', 'Another account has this code')
  await ctx.audit('ledger.account_added', { entity: 'account', entityId: id, details: input })
  return { ...input, id, key: null, money: false }
}
