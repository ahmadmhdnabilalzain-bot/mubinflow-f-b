import type { GatewayInput, GatewaySettings } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { AppError, invalid } from '../../../platform/errors.ts'
import {
  type AccountField,
  type GatewayCompany,
  GatewayRefused,
  GatewayUnreachable,
  type PaymentGateway,
} from '../infrastructure/gateway.ts'
import { companies, companyNamed } from '../infrastructure/registry.ts'

/** A live system never offers the practice company. */
const offered = (ctx: Ctx, company: GatewayCompany) =>
  !company.practice || ctx.services.config.env !== 'production'

export const webhookPath = (accountId: string) => `/api/payments/webhooks/${accountId}`

const rows = (ctx: Ctx) =>
  ctx.tx.selectFrom('payments.gateway').selectAll().where('companyId', '=', ctx.companyId)

export type AccountRow = Awaited<ReturnType<ReturnType<typeof rows>['executeTakeFirstOrThrow']>>

export const accountOf = (ctx: Ctx, provider: string) =>
  rows(ctx).where('provider', '=', provider).executeTakeFirst()

/** The account a bill is paid into. One of each kind of company can be on at the same time. */
export async function activeAccount(
  ctx: Ctx,
  kind: GatewayCompany['kind'] = 'card',
): Promise<AccountRow | undefined> {
  const active = await rows(ctx).where('active', '=', true).execute()
  return active.find((account) => companyNamed(account.provider)?.kind === kind)
}

/** "secretKey" and "webhookSecret" have their own columns, as before companies declared their fields. */
function storedValue(account: AccountRow | undefined, field: AccountField): string | null {
  if (!account) return null
  if (field.key === 'secretKey') return account.secretSealed
  if (field.key === 'webhookSecret') return account.webhookSealed
  return (account.fields as Record<string, string>)[field.key] ?? null
}

/** What was typed in, opened. Never sent to a screen or a log. */
async function valuesOf(ctx: Ctx, account: AccountRow, company: GatewayCompany) {
  const values: Record<string, string> = {}
  const sealed: [string, string][] = []
  for (const field of company.fields) {
    const stored = storedValue(account, field)
    if (!stored) continue
    if (field.secret) sealed.push([field.key, stored])
    else values[field.key] = stored
  }
  const opened = await ctx.unseal(sealed.map(([, text]) => text))
  sealed.forEach(([key], index) => {
    values[key] = opened[index] as string
  })
  return values
}

const missingOf = (ctx: Ctx, account: AccountRow, company: GatewayCompany | undefined) => {
  if (!company || !offered(ctx, company)) return ['secretKey']
  return company.fields
    .filter((field) => field.need !== 'optional' && !storedValue(account, field))
    .map((field) => field.key)
}

const described = (company: GatewayCompany): GatewaySettings['companies'][number] => ({
  id: company.id,
  name: company.name,
  kind: company.kind,
  ...(company.asksPhone ? { asksPhone: true } : {}),
  fields: company.fields.filter((field) => !field.generated).map(({ generated: _, ...field }) => field),
  can: company.can,
  confirmed: company.confirmed,
})

/** What a screen may see of the fields stored for one account. */
function storedOf(account: AccountRow, company: GatewayCompany | undefined) {
  const shown = company?.fields.filter((field) => !field.generated) ?? []
  return {
    values: Object.fromEntries(
      shown.flatMap((field) => {
        const value = field.secret ? null : storedValue(account, field)
        return value ? [[field.key, value]] : []
      }),
    ),
    saved: shown.filter((field) => field.secret && storedValue(account, field)).map((field) => field.key),
  }
}

/** The ways to pay that are on beside cards, and have what they need to work. */
export async function otherWays(ctx: Ctx): Promise<GatewayCompany[]> {
  const active = await rows(ctx).where('active', '=', true).execute()
  return active.flatMap((account) => {
    const company = companyNamed(account.provider)
    if (!company || company.kind === 'card' || !offered(ctx, company)) return []
    return company.fields.some((f) => f.need === 'pay' && !storedValue(account, f)) ? [] : [company]
  })
}

export async function gatewaySettings(ctx: Ctx): Promise<GatewaySettings> {
  const account = await activeAccount(ctx)
  const company = account ? companyNamed(account.provider) : undefined
  const beside = (await rows(ctx).where('active', '=', true).execute()).flatMap((other) => {
    const its = companyNamed(other.provider)
    if (!its || its.kind === 'card') return []
    return [
      {
        provider: other.provider,
        testMode: other.testMode,
        ...storedOf(other, its),
        missing: missingOf(ctx, other, its),
      },
    ]
  })
  return {
    provider: account?.provider ?? null,
    testMode: account?.testMode ?? false,
    keyHint: account?.keyHint ?? null,
    ...(account ? storedOf(account, company) : { values: {}, saved: [] }),
    beside,
    webhookUrl:
      account && company?.can.news === 'webhook'
        ? `${ctx.services.guestUrl()}${webhookPath(account.id)}`
        : null,
    missing: account ? missingOf(ctx, account, company) : [],
    companies: companies
      .filter((entry) => offered(ctx, entry))
      .map(described)
      .sort(
        (a, b) => Number(a.id === 'test') - Number(b.id === 'test') || a.name.en.localeCompare(b.name.en),
      ),
  }
}

export async function saveGateway(ctx: Ctx, input: z.output<typeof GatewayInput>): Promise<GatewaySettings> {
  const { provider } = input
  const company = provider ? companyNamed(provider) : undefined
  if (provider && !company) throw invalid('unknown_company', 'This payment company is not known')
  if (company && !offered(ctx, company)) {
    throw invalid('test_gateway_off', 'The practice gateway is not available on a live system')
  }
  await ctx.lock('payments.gateway')
  if (company && input.off) {
    await ctx.tx
      .updateTable('payments.gateway')
      .set({ active: false })
      .where('companyId', '=', ctx.companyId)
      .where('provider', '=', company.id)
      .execute()
    await ctx.audit('payments.gateway_saved', { details: { provider, off: true } })
    return gatewaySettings(ctx)
  }
  // Turning one on turns off the others of its kind. Turning online payment off turns off all.
  // One card company at a time; the ways beside cards stand next to each other.
  const replaced = (await rows(ctx).where('active', '=', true).execute()).filter(
    (other) => !company || (company.kind === 'card' && companyNamed(other.provider)?.kind === 'card'),
  )
  if (replaced.length) {
    await ctx.tx
      .updateTable('payments.gateway')
      .set({ active: false })
      .where(
        'id',
        'in',
        replaced.map((other) => other.id),
      )
      .execute()
  }
  const typed: Record<string, string | undefined> = {
    ...input.fields,
    ...(input.secretKey ? { secretKey: input.secretKey } : {}),
    ...(input.webhookSecret ? { webhookSecret: input.webhookSecret } : {}),
  }
  if (company) {
    const before = await accountOf(ctx, company.id)
    let secretSealed = before?.secretSealed ?? null
    let webhookSealed = before?.webhookSealed ?? null
    let keyHint = before?.keyHint ?? null
    const fields = { ...((before?.fields ?? {}) as Record<string, string>) }
    let hinted = false
    for (const field of company.fields) {
      let value = typed[field.key]?.trim()
      if (field.generated) value = storedValue(before, field) ? undefined : ctx.newId()
      // An empty secret keeps the stored one: the screen cannot show it. An empty text field is cleared.
      if (value === undefined) continue
      if (!value) {
        if (!field.secret) delete fields[field.key]
        continue
      }
      if (field.options && !field.options.some((option) => option.value === value)) {
        throw invalid('bad_choice', 'Choose one of the choices offered')
      }
      const stored = field.secret ? await ctx.seal(value) : value
      if (field.key === 'secretKey') secretSealed = stored
      else if (field.key === 'webhookSecret') webhookSealed = stored
      else fields[field.key] = stored
      // The last characters of the first key that opens the account, to recognise it.
      if (field.secret && !field.generated && field.need === 'pay' && !hinted) {
        keyHint = value.slice(-4)
        hinted = true
      }
    }
    const values = {
      active: true,
      testMode: input.testMode,
      secretSealed,
      webhookSealed,
      keyHint,
      fields: json(fields),
    }
    await ctx.tx
      .insertInto('payments.gateway')
      .values({
        id: sql<string>`platform.stable_id(${ctx.companyId}::text, 'payments.gateway', ${company.id})`,
        companyId: ctx.companyId,
        provider: company.id,
        ...values,
      })
      .onConflict((c) => c.columns(['companyId', 'provider']).doUpdateSet(values))
      .execute()
  }
  await ctx.audit('payments.gateway_saved', {
    details: {
      provider,
      testMode: input.testMode,
      newKey: company?.fields.some((field) => field.secret && typed[field.key]) ?? false,
    },
  })
  return gatewaySettings(ctx)
}

/** The client for one account. Missing keys keep it off, and say so. */
export async function gatewayFor(ctx: Ctx, account: AccountRow): Promise<PaymentGateway> {
  const company = companyNamed(account.provider)
  const off = () => invalid('online_payments_off', 'Online payment is not set up')
  if (!company || !offered(ctx, company)) throw off()
  if (company.fields.some((field) => field.need === 'pay' && !storedValue(account, field))) throw off()
  return company.connect(
    { values: await valuesOf(ctx, account, company), testMode: account.testMode },
    { send: fetch, now: ctx.now, ctx, guestUrl: ctx.services.guestUrl() },
  )
}

/** "Check connection": whether the saved keys are taken by the company, asked without touching any money. */
export async function checkGateway(
  ctx: Ctx,
): Promise<{ ok: boolean; problem: 'keys' | 'unreachable' | null }> {
  const account = await activeAccount(ctx)
  if (!account) throw invalid('online_payments_off', 'Online payment is not set up')
  const gateway = await gatewayFor(ctx, account)
  try {
    await gateway.check()
    return { ok: true, problem: null }
  } catch (error) {
    if (error instanceof GatewayUnreachable) return { ok: false, problem: 'unreachable' }
    if (error instanceof GatewayRefused) return { ok: false, problem: 'keys' }
    // Keys in a shape the driver cannot even use, such as a broken private key.
    if (!(error instanceof AppError)) return { ok: false, problem: 'keys' }
    throw error
  }
}

/** For the practice company's own page and for tests, which sign as the company would. */
export async function webhookSecretOf(ctx: Ctx, account: AccountRow): Promise<string | null> {
  if (!account.webhookSealed) return null
  const [secret] = await ctx.unseal([account.webhookSealed])
  return secret ?? null
}
