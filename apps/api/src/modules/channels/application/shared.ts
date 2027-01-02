import { AppPricing, AppRules, AppTerms, type DeliveryAppKey } from '@mubinflow/contracts'
import { type Selectable, sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import type { DB } from '../../../platform/db-types.ts'
import { notFound } from '../../../platform/errors.ts'
import { followsCloud } from '../../../platform/responsibility.ts'

export type AppRow = Selectable<DB['channels.app']>
export type AppOrderRow = Selectable<DB['channels.appOrder']>

export interface Account
  extends Omit<AppRow, 'rules' | 'terms' | 'pricing' | 'app' | 'appCompany' | 'vatSeller'> {
  app: DeliveryAppKey
  vatSeller: 'restaurant' | 'app'
  appCompany: { name: string; trn: string; address: string } | null
  rules: AppRules
  terms: AppTerms
  pricing: AppPricing
}

export const toAccount = (row: AppRow): Account => ({
  ...row,
  app: row.app as DeliveryAppKey,
  vatSeller: row.vatSeller as Account['vatSeller'],
  appCompany: row.appCompany as Account['appCompany'],
  rules: AppRules.parse(row.rules),
  terms: AppTerms.parse(row.terms),
  pricing: AppPricing.parse(row.pricing),
})

/** An account of the branch being worked in. */
export async function account(ctx: Ctx, id: string): Promise<Account> {
  const row = await ctx.tx
    .selectFrom('channels.app')
    .selectAll()
    .where('id', '=', id)
    .$if(ctx.branchId !== null, (q) => q.where('branchId', '=', ctx.branch))
    .executeTakeFirst()
  if (!row) throw notFound('Delivery app')
  return toAccount(row)
}

export async function branchAccounts(ctx: Ctx): Promise<Account[]> {
  const rows = await ctx.tx
    .selectFrom('channels.app')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('archivedAt', 'is', null)
    .orderBy('name')
    .orderBy('id')
    .execute()
  return rows.map(toAccount)
}

/** The same id for the same thing on every server of the company, so that it is written once. */
export async function stableId(ctx: Ctx, ...parts: string[]): Promise<string> {
  const { rows } = await sql<{ id: string }>`select platform.stable_id(${sql.join(
    [ctx.companyId, 'channels', ...parts].map((p) => sql`${p}::text`),
  )}) as id`.execute(ctx.tx)
  return (rows[0] as { id: string }).id
}

/** A venue calls its cloud every quarter of a minute. Silent for this long, it cannot be reached. */
const SILENT_MS = 60_000

/**
 * Whether orders cannot get from the apps to this branch's till. The cloud asks this about a branch with its own
 * server, and a venue server about its cloud. A branch that runs in the cloud is never cut off.
 */
export async function cutOff(ctx: Ctx): Promise<boolean> {
  const venue = await followsCloud(ctx.services, ctx.tx)
  if (!venue) {
    const branch = await ctx.tx
      .selectFrom('identity.branch')
      .select('runMode')
      .where('id', '=', ctx.branch)
      .executeTakeFirst()
    if (branch?.runMode !== 'venue') return false
  }
  let query = ctx.tx
    .selectFrom('platform.syncPeer')
    .select('lastSeenAt')
    .where('kind', '=', venue ? 'cloud' : 'venue')
    .where('revokedAt', 'is', null)
  if (!venue) query = query.where('branchId', '=', ctx.branch)
  const peer = await query.executeTakeFirst()
  return !peer?.lastSeenAt || ctx.now.getTime() - Date.parse(peer.lastSeenAt) > SILENT_MS
}
