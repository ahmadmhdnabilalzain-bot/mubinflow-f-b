import type { PayQr } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { onlinePaymentsOn } from '../../payments/index.ts'
import { lockCheck } from './checks.ts'
import { checkPayToken } from './guest/links.ts'
import { guestBase } from './web-address.ts'

/** Why a bill has no code to pay with, or the address the code holds. */
export async function payQr(ctx: Ctx, checkId: string): Promise<PayQr> {
  const { order, check } = await lockCheck(ctx, checkId, 'read')
  const none = (why: NonNullable<PayQr['why']>): PayQr => ({ url: null, openFils: check.openFils, why })
  if (order.practice) return none('practice')
  if (!(await onlinePaymentsOn(ctx))) return none('off')
  if (check.row.status === 'paid' || check.openFils <= 0 || order.status !== 'open') return none('paid')
  const { token, until } = await checkPayToken(ctx, checkId)
  return { url: `${await guestBase(ctx)}/bill/${token}`, openFils: check.openFils, until }
}
