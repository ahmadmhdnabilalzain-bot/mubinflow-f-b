import type { HelpKind } from '@mubinflow/contracts'
import type { Ctx } from './context.ts'

/** Something support may ask a venue to let it press. Which things there are is the contract's, and neither touches money. */
export interface HelpAction {
  targets: (ctx: Ctx) => Promise<{ id: string; name: string }[]>
  run: (ctx: Ctx, targetId: string) => Promise<unknown>
}

const actions = new Map<HelpKind, HelpAction>()

// In the platform, not in upkeep: modules register as they load, as with their health lines.
export const addHelpAction = (kind: HelpKind, action: HelpAction): void => {
  actions.set(kind, action)
}
export const helpActions = (): ReadonlyMap<HelpKind, HelpAction> => actions
