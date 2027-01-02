import { TillSettings } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { terminalAvailable } from '../infrastructure/terminal.ts'

const KEY = 'payments.till'

const STANDARD: TillSettings = { coinFils: 25, explainAboveFils: 100, terminal: 'manual' }

export const tillSettings = (ctx: Ctx) => ctx.setting(KEY, TillSettings, STANDARD)

export async function saveTillSettings(ctx: Ctx, input: TillSettings): Promise<TillSettings> {
  if (input.terminal === 'connected' && !terminalAvailable(ctx.services)) {
    throw invalid('no_terminal', 'No card terminal is connected')
  }
  await ctx.saveSetting(KEY, input)
  await ctx.audit('payments.till_settings_saved', { details: { ...input } })
  await ctx.live('payments')
  return input
}
