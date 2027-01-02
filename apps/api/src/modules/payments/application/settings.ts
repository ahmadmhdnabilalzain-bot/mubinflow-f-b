import { TillSettings } from '@mubinflow/contracts'
import { roundToCoin } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { hasTerminal } from '../../devices/index.ts'

const KEY = 'payments.till'

const STANDARD: TillSettings = {
  coinFils: 25,
  explainAboveFils: 100,
  terminal: 'manual',
  offlineCardFils: 20_000,
  refundLimitFils: 50_000,
  refundedCardMonths: 12,
  payOutLimitFils: 20_000,
  currencies: [],
}

export const tillSettings = (ctx: Ctx) => ctx.setting(KEY, TillSettings, STANDARD)

/** What a sum comes to when it is paid in cash: to the coin of the till. For whoever collects it away from the till. */
export async function cashRounding(ctx: Ctx): Promise<(fils: number) => number> {
  const { coinFils } = await tillSettings(ctx)
  return (fils) => roundToCoin(fils, coinFils).payable
}

export async function saveTillSettings(ctx: Ctx, input: TillSettings): Promise<TillSettings> {
  if (input.terminal === 'connected' && !(await hasTerminal(ctx))) {
    throw invalid('no_terminal', 'No card terminal is connected')
  }
  await ctx.saveSetting(KEY, input)
  await ctx.audit('payments.till_settings_saved', { details: { ...input } })
  await ctx.live('payments')
  return input
}
