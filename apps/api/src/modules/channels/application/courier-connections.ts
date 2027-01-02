/** The keys of a courier account and the driver that uses them, on the server that books the riders. */
import { missingFields, outsideTransport } from '../../../platform/connectors/connector.ts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { type Courier, practiceCourier } from '../infrastructure/couriers.ts'
import { courierCompany } from '../infrastructure/riders/registry.ts'
import { stableId } from './shared.ts'

const held = (ctx: Ctx, courierId: string) =>
  ctx.tx
    .selectFrom('channels.courierConnection')
    .selectAll()
    .where('courierId', '=', courierId)
    .executeTakeFirst()

/** What the settings screen may see: never a secret, only which ones are saved. */
export async function courierSummary(ctx: Ctx, courierId: string) {
  const row = await held(ctx, courierId)
  return { values: (row?.fields ?? {}) as Record<string, string>, saved: row?.secretKeys ?? [] }
}

const secretsOf = async (ctx: Ctx, sealed: string | null | undefined) => {
  const [plain = '{}'] = await ctx.unseal(sealed ? [sealed] : [])
  return JSON.parse(plain) as Record<string, string>
}

const practiceHere = (ctx: Ctx) => ctx.services.config.env !== 'production'

export async function saveCourierConnection(
  ctx: Ctx,
  courierId: string,
  provider: string,
  typed: Record<string, string>,
): Promise<void> {
  if (provider === 'practice') {
    if (!practiceHere(ctx)) {
      throw invalid('courier_not_here', 'The practice courier is not offered on a live system')
    }
    return
  }
  const company = courierCompany(provider)
  if (!company?.connect) {
    throw invalid('courier_partner_only', 'This company connects only its partners. Book it in its own app')
  }
  const before = await held(ctx, courierId)
  // Saving the rules from the other server, where the keys are not, leaves them alone.
  if (!(await runsThisBranch(ctx))) {
    if (Object.keys(typed).length === 0) return
    throw conflict('branch_elsewhere', 'This branch takes its orders on its own server')
  }
  const kept = (before?.fields ?? {}) as Record<string, string>
  const saved = await secretsOf(ctx, before?.sealedFields)
  const fields: Record<string, string> = {}
  const secrets: Record<string, string> = {}
  for (const f of company.fields) {
    const value = typed[f.key]?.trim() ?? ''
    if (!f.secret) fields[f.key] = value || kept[f.key] || (f.options?.[0]?.value ?? '')
    else if (value || saved[f.key]) secrets[f.key] = value || (saved[f.key] as string)
  }
  if (missingFields(company, { ...fields, ...secrets }).length) {
    throw invalid('connection_incomplete', 'Fill in everything this company asks for')
  }
  const values = {
    fields: JSON.stringify(fields),
    sealedFields: await ctx.seal(JSON.stringify(secrets)),
    secretKeys: Object.keys(secrets),
  }
  await ctx.tx
    .insertInto('channels.courierConnection')
    .values({
      id: await stableId(ctx, 'courier_connection', courierId),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      courierId,
      ...values,
    })
    .onConflict((c) => c.column('courierId').doUpdateSet(values))
    .execute()
}

/** Who books riders for this account, or null when nothing on this server can. */
export async function courierFor(ctx: Ctx, row: { id: string; provider: string }): Promise<Courier | null> {
  if (row.provider === 'practice') return practiceHere(ctx) ? practiceCourier : null
  const company = courierCompany(row.provider)
  const account = company?.connect ? await held(ctx, row.id) : undefined
  if (!company?.connect || !account) return null
  const values = {
    ...(account.fields as Record<string, string>),
    ...(await secretsOf(ctx, account.sealedFields)),
  }
  return company.connect(values, { send: outsideTransport })
}
