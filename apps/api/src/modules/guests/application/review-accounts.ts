/** A branch's account with a review site. Connected, fetched and answered from the cloud only. */
import type { ReviewSettings } from '@mubinflow/contracts'
import { infoOf, missingFields, outsideTransport } from '../../../platform/connectors/connector.ts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { reviewCompanies, reviewCompany } from '../infrastructure/reviews/registry.ts'
import type { ReviewSite } from '../infrastructure/reviews/site.ts'

const offered = (ctx: Ctx) =>
  reviewCompanies.filter((c) => c.id !== 'test' || ctx.services.config.env !== 'production')

const held = (ctx: Ctx, branchId: string) =>
  ctx.tx
    .selectFrom('guests.reviewAccount')
    .selectAll()
    .where('outletBranchId', '=', branchId)
    .executeTakeFirst()

export async function reviewSettings(ctx: Ctx): Promise<ReviewSettings> {
  const row = await held(ctx, ctx.branch)
  return {
    provider: row?.provider ?? null,
    values: (row?.fields ?? {}) as Record<string, string>,
    saved: row?.secretKeys ?? [],
    companies: offered(ctx).map(infoOf),
    fetchedAt: row?.fetchedAt ?? null,
    problem: row?.problem ?? null,
  }
}

const secretsOf = async (ctx: Ctx, sealed: string | null | undefined) => {
  const [plain = '{}'] = await ctx.unseal(sealed ? [sealed] : [])
  return JSON.parse(plain) as Record<string, string>
}

export async function saveReviewAccount(
  ctx: Ctx,
  provider: string | null,
  typed: Record<string, string>,
): Promise<void> {
  await ctx.lock(`guests.review_account:${ctx.branch}`)
  if (provider === null) {
    await ctx.tx.deleteFrom('guests.reviewAccount').where('outletBranchId', '=', ctx.branch).execute()
    await ctx.audit('guests.review_account_removed', {})
    return ctx.live('guests', { branchId: null })
  }
  const company = offered(ctx).find((c) => c.id === provider)
  if (!company) throw invalid('unknown_company', 'This company is not on the list')
  const before = await held(ctx, ctx.branch)
  const same = before?.provider === provider ? before : undefined
  const kept = (same?.fields ?? {}) as Record<string, string>
  const saved = await secretsOf(ctx, same?.sealedFields)
  const fields: Record<string, string> = {}
  const secrets: Record<string, string> = {}
  for (const f of company.fields) {
    const value = typed[f.key]?.trim() ?? ''
    if (!f.secret) fields[f.key] = value || kept[f.key] || ''
    else if (value || saved[f.key]) secrets[f.key] = value || (saved[f.key] as string)
  }
  if (missingFields(company, { ...fields, ...secrets }).length) {
    throw invalid('connection_incomplete', 'Fill in everything this company asks for')
  }
  const values = {
    provider,
    fields: JSON.stringify(fields),
    sealedFields: await ctx.seal(JSON.stringify(secrets)),
    secretKeys: Object.keys(secrets),
    problem: null,
  }
  await ctx.tx
    .insertInto('guests.reviewAccount')
    .values({ id: ctx.newId(), companyId: ctx.companyId, outletBranchId: ctx.branch, ...values })
    .onConflict((c) => c.columns(['companyId', 'outletBranchId']).doUpdateSet(values))
    .execute()
  await ctx.audit('guests.review_account_saved', { details: { provider } })
  await ctx.live('guests', { branchId: null })
}

/** What speaks with the review site of a branch, or null when none is connected. */
export async function reviewSite(ctx: Ctx, branchId: string): Promise<ReviewSite | null> {
  const row = await held(ctx, branchId)
  const company = row && reviewCompany(row.provider)
  if (!row || !company || !offered(ctx).includes(company)) return null
  const values = { ...(row.fields as Record<string, string>), ...(await secretsOf(ctx, row.sealedFields)) }
  return company.connect(values, { send: outsideTransport, now: ctx.now })
}
