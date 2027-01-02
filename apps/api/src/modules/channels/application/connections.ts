/**
 * The keys of a connected delivery app and the driver that uses them. Only the cloud holds them: it is the one the apps
 * can call, and the one that answers.
 */
import { infoOf, missingFields, outsideTransport } from '../../../platform/connectors/connector.ts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { followsCloud } from '../../../platform/responsibility.ts'
import { type DeliveryApp, testAllowed, testApp } from '../infrastructure/apps.ts'
import { deliveryCompanies, deliveryCompany } from '../infrastructure/delivery/registry.ts'
import { stableId } from './shared.ts'

export const deliveryCompanyList = () => deliveryCompanies.map(infoOf)

const held = (ctx: Ctx, appId: string) =>
  ctx.tx.selectFrom('channels.appConnection').selectAll().where('appId', '=', appId).executeTakeFirst()

/** What the settings screen may see: never a secret, only which ones are saved. */
export async function connectionSummary(ctx: Ctx, appId: string) {
  const row = await held(ctx, appId)
  return {
    connector: row?.connector ?? null,
    values: (row?.fields ?? {}) as Record<string, string>,
    saved: row?.secretKeys ?? [],
  }
}

async function secretsOf(ctx: Ctx, sealed: string | null | undefined): Promise<Record<string, string>> {
  const [plain = '{}'] = await ctx.unseal(sealed ? [sealed] : [])
  return JSON.parse(plain) as Record<string, string>
}

export async function saveConnection(
  ctx: Ctx,
  appId: string,
  connector: string | null | undefined,
  typed: Record<string, string>,
  wasConnected: boolean,
): Promise<void> {
  if (await followsCloud(ctx.services)) {
    // The venue may change the rules of a connected app; its keys are not here to be changed.
    if (wasConnected && Object.keys(typed).length === 0) return
    throw invalid('connect_in_cloud', 'Connect the app from the cloud, not from the venue computer')
  }
  const before = await held(ctx, appId)
  const company = deliveryCompany(connector ?? before?.connector ?? '')
  if (!company?.connect) {
    throw invalid('app_not_ready', 'This app has not approved the connection yet. Type its orders in for now')
  }
  const same = before?.connector === company.id ? before : undefined
  const saved = await secretsOf(ctx, same?.sealedFields)
  const fields: Record<string, string> = {}
  const secrets: Record<string, string> = {}
  for (const f of company.fields) {
    const value = typed[f.key]?.trim() ?? ''
    const kept = ((same?.fields ?? {}) as Record<string, string>)[f.key]
    if (!f.secret) fields[f.key] = value || kept || (f.options?.[0]?.value ?? '')
    else if (value || saved[f.key]) secrets[f.key] = value || (saved[f.key] as string)
  }
  if (missingFields(company, { ...fields, ...secrets }).length) {
    throw invalid('connection_incomplete', 'Fill in everything this company asks for')
  }
  const values = {
    connector: company.id,
    fields: JSON.stringify(fields),
    sealedFields: await ctx.seal(JSON.stringify(secrets)),
    secretKeys: Object.keys(secrets),
  }
  await ctx.tx
    .insertInto('channels.appConnection')
    .values({ id: await stableId(ctx, 'connection', appId), companyId: ctx.companyId, appId, ...values })
    .onConflict((c) => c.column('appId').doUpdateSet(values))
    .execute()
}

/** What speaks with the app of this account, or null when nothing here does. */
export async function connectionFor(
  ctx: Ctx,
  app: { id: string; mode: string },
): Promise<DeliveryApp | null> {
  if (app.mode === 'test') return testAllowed(ctx.services.config) ? testApp : null
  if (app.mode !== 'connected') return null
  const row = await held(ctx, app.id)
  const company = row && deliveryCompany(row.connector)
  if (!row || !company?.connect) return null
  const values = {
    ...(row.fields as Record<string, string>),
    ...(await secretsOf(ctx, row.sealedFields)),
  }
  return company.connect(values, { send: outsideTransport, now: ctx.now })
}
