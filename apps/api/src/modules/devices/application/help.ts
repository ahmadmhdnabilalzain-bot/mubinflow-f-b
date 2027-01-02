import type { Ctx } from '../../../platform/context.ts'
import type { HelpAction } from '../../../platform/help-actions.ts'
import { listDevices, restartScreen } from '../../identity/index.ts'
import { rowsOfBranch } from './hardware.ts'
import { testPeripheral } from './printing.ts'

/** What support may ask a venue to let it press: a screen loading again, and a test page. */
export const restartHelp: HelpAction = {
  targets: async (ctx: Ctx) =>
    (await listDevices(ctx))
      .filter((d) => d.pairedAt && d.kind !== 'bridge')
      .map(({ id, name }) => ({ id, name })),
  run: (ctx, id) => restartScreen(ctx, id),
}

export const testPrintHelp: HelpAction = {
  // Printers only: a card terminal or a scale is not something to poke from outside.
  targets: async (ctx: Ctx) =>
    (await rowsOfBranch(ctx)).filter((p) => p.kind === 'printer').map(({ id, name }) => ({ id, name })),
  run: (ctx, id) => testPeripheral(ctx, id),
}
