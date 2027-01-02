import type { GatewayInput, GatewayProvider, GatewaySettings } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import type { PaymentGateway } from '../infrastructure/gateway.ts'
import { stripeGateway } from '../infrastructure/stripe.ts'
import { testGateway } from '../infrastructure/test-gateway.ts'
import { ziinaGateway } from '../infrastructure/ziina.ts'

/** The practice gateway lets anybody "pay" without money, so a live system never offers it. */
const testAvailable = (ctx: Ctx) => ctx.services.config.env !== 'production'

export const webhookPath = (accountId: string) => `/api/payments/webhooks/${accountId}`
export const testPayPath = (ref: string) => `/api/payments/test-pay/${ref}`

const rows = (ctx: Ctx) =>
  ctx.tx.selectFrom('payments.gateway').selectAll().where('companyId', '=', ctx.companyId)

export type AccountRow = Awaited<ReturnType<ReturnType<typeof rows>['executeTakeFirstOrThrow']>>

export const accountOf = (ctx: Ctx, provider: string) =>
  rows(ctx)
    .where('provider', '=', provider as GatewayProvider)
    .executeTakeFirst()

export const activeAccount = (ctx: Ctx) => rows(ctx).where('active', '=', true).executeTakeFirst()

function missingOf(ctx: Ctx, account: AccountRow): GatewaySettings['missing'] {
  if (account.provider === 'test') return testAvailable(ctx) ? [] : ['secret_key']
  return [
    ...(account.secretSealed ? [] : ['secret_key' as const]),
    ...(account.webhookSealed ? [] : ['webhook_secret' as const]),
  ]
}

export async function gatewaySettings(ctx: Ctx): Promise<GatewaySettings> {
  const account = await activeAccount(ctx)
  return {
    provider: (account?.provider as GatewayProvider | undefined) ?? null,
    testMode: account?.testMode ?? false,
    keyHint: account?.keyHint ?? null,
    hasWebhookSecret: Boolean(account?.webhookSealed),
    webhookUrl: account ? `${ctx.services.guestUrl()}${webhookPath(account.id)}` : null,
    missing: account ? missingOf(ctx, account) : [],
    testAvailable: testAvailable(ctx),
  }
}

export async function saveGateway(ctx: Ctx, input: z.output<typeof GatewayInput>): Promise<GatewaySettings> {
  const { provider } = input
  if (provider === 'test' && !testAvailable(ctx)) {
    throw invalid('test_gateway_off', 'The practice gateway is not available on a live system')
  }
  await ctx.lock('payments.gateway')
  await ctx.tx
    .updateTable('payments.gateway')
    .set({ active: false })
    .where('companyId', '=', ctx.companyId)
    .where('active', '=', true)
    .execute()
  if (provider) {
    const before = await accountOf(ctx, provider)
    const values = {
      active: true,
      testMode: input.testMode,
      secretSealed: input.secretKey ? await ctx.seal(input.secretKey) : (before?.secretSealed ?? null),
      webhookSealed: input.webhookSecret
        ? await ctx.seal(input.webhookSecret)
        : // The practice gateway makes up its own.
          (before?.webhookSealed ?? (provider === 'test' ? await ctx.seal(ctx.newId()) : null)),
      keyHint: input.secretKey ? input.secretKey.slice(-4) : (before?.keyHint ?? null),
    }
    await ctx.tx
      .insertInto('payments.gateway')
      .values({
        id: sql<string>`platform.stable_id(${ctx.companyId}::text, 'payments.gateway', ${provider})`,
        companyId: ctx.companyId,
        provider,
        ...values,
      })
      .onConflict((c) => c.columns(['companyId', 'provider']).doUpdateSet(values))
      .execute()
  }
  await ctx.audit('payments.gateway_saved', {
    details: { provider, testMode: input.testMode, newKey: Boolean(input.secretKey) },
  })
  return gatewaySettings(ctx)
}

/** The client for one account. Missing keys keep the real ones off, and say so. */
export async function gatewayFor(ctx: Ctx, account: AccountRow): Promise<PaymentGateway> {
  if (missingOf(ctx, account).includes('secret_key')) {
    throw invalid('online_payments_off', 'Online payment is not set up')
  }
  if (account.provider === 'test') {
    return testGateway(ctx, (ref) => `${ctx.services.guestUrl()}${testPayPath(ref)}`)
  }
  const [key = ''] = await ctx.unseal([account.secretSealed as string])
  return account.provider === 'ziina' ? ziinaGateway(key, account.testMode) : stripeGateway(key)
}

export async function webhookSecretOf(ctx: Ctx, account: AccountRow): Promise<string | null> {
  if (!account.webhookSealed) return null
  const [secret] = await ctx.unseal([account.webhookSealed])
  return secret ?? null
}
