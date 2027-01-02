import type { GatewayCheck, GatewayInput } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { AppError, invalid } from '../../../platform/errors.ts'
import { type AccountField, GatewayRefused, GatewayUnreachable } from '../infrastructure/gateway.ts'
import { companyNamed } from '../infrastructure/registry.ts'
import { accountOf, activeAccount, gatewayFor } from './account.ts'

/** A key copied from the wrong line of a dashboard is turned away before it is saved. */
const looksWrong = (field: AccountField, value: string) => {
  if (field.shape && !new RegExp(`^(?:${field.shape})$`).test(value)) return true
  if (!field.secret || value.startsWith('-----')) return false
  // Too short to be any secret, a sentence, an address, or the key that is meant to be public.
  return value.length < 8 || /^pk[_-]|^https?:|@/.test(value) || (value.length <= 120 && /\s/.test(value))
}

export function requireKeyShapes(input: z.output<typeof GatewayInput>): void {
  const company = input.provider ? companyNamed(input.provider) : undefined
  if (!company || input.off) return
  const typed: Record<string, string | undefined> = {
    ...input.fields,
    ...(input.secretKey ? { secretKey: input.secretKey } : {}),
    ...(input.webhookSecret ? { webhookSecret: input.webhookSecret } : {}),
  }
  for (const field of company.fields) {
    const value = typed[field.key]?.trim()
    if (value && !field.generated && !field.options && looksWrong(field, value)) {
      throw invalid('key_shape', `This does not look like the ${field.label.en}`, { field: field.key })
    }
  }
}

/** "Check connection": whether the saved keys are taken by the company, asked without touching any money. */
export async function checkKeys(ctx: Ctx, provider?: string): Promise<GatewayCheck> {
  const account = provider ? await accountOf(ctx, provider) : await activeAccount(ctx)
  if (!account?.active) throw invalid('online_payments_off', 'Online payment is not set up')
  const refused: GatewayCheck = {
    ok: false,
    problem: 'keys',
    fields: (companyNamed(account.provider)?.fields ?? [])
      .filter((field) => field.need === 'pay' && !field.generated)
      .map((field) => field.key),
  }
  const gateway = await gatewayFor(ctx, account)
  try {
    await gateway.check()
    return { ok: true, problem: null, fields: [] }
  } catch (error) {
    if (error instanceof GatewayUnreachable) return { ok: false, problem: 'unreachable', fields: [] }
    if (error instanceof GatewayRefused) return refused
    // Keys in a shape the driver cannot even use, such as a broken private key.
    if (!(error instanceof AppError)) return refused
    throw error
  }
}
